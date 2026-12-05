export function buildLinuxAgentScript(endpoint: string, token: string, intervalSec: number): string {
  const safeInterval = Math.max(15, Math.round(intervalSec || 60));
  return `# PulseProbe Standard Linux Telemetry Agent (KVM / Bare-Metal / Systemd)
(
  set -euo pipefail

  SUDO=""
  if [ "$(id -u)" -ne 0 ]; then
    if command -v sudo >/dev/null 2>&1; then
      SUDO="sudo"
    else
      echo "Error: please run as root or install sudo."
      exit 1
    fi
  fi

  $SUDO tee /usr/local/bin/pulse-probe-agent.sh >/dev/null << 'AGENT_EOF'
#!/usr/bin/env bash
set -euo pipefail
ENDPOINT="${endpoint}"
TOKEN="${token}"
INTERVAL="${safeInterval}"

read_cpu() {
  awk '/^cpu / {print $2+$3+$4+$6+$7+$8, $2+$3+$4+$5+$6+$7+$8}' /proc/stat
}

read_net() {
  awk 'NR>2 && $1 !~ /^lo:/ {rx+=$2; tx+=$10} END {printf "%.0f %.0f\\n", rx, tx}' /proc/net/dev
}

HOSTNAME_VAL="$(hostname 2>/dev/null || echo unknown)"
OS_VAL="$(. /etc/os-release 2>/dev/null && echo "\${PRETTY_NAME:-Linux}" || uname -s)"
KERNEL_VAL="$(uname -r 2>/dev/null || echo '')"
ARCH_VAL="$(uname -m 2>/dev/null || echo '')"
CPU_CORES="$(nproc 2>/dev/null || echo 1)"
CPU_MODEL="$(awk -F: '/model name/ {gsub(/^[ \\t]+/, "", $2); print $2; exit}' /proc/cpuinfo 2>/dev/null || echo '')"

while true; do
  read -r c1_busy c1_total < <(read_cpu)
  read -r n1_rx n1_tx < <(read_net)
  sleep 1
  read -r c2_busy c2_total < <(read_cpu)
  read -r n2_rx n2_tx < <(read_net)

  CPU_PCT="$(awk -v b1="$c1_busy" -v t1="$c1_total" -v b2="$c2_busy" -v t2="$c2_total" 'BEGIN {dt=t2-t1; if (dt<=0) print 0; else printf "%.1f", ((b2-b1)/dt)*100}')"
  NET_RX_BPS=$(( n2_rx > n1_rx ? n2_rx - n1_rx : 0 ))
  NET_TX_BPS=$(( n2_tx > n1_tx ? n2_tx - n1_tx : 0 ))

  read -r MEM_TOTAL MEM_USED < <(awk '/MemTotal:/ {t=$2*1024} /MemAvailable:/ {a=$2*1024} END {printf "%.0f %.0f\\n", t, (t>a ? t-a : 0)}' /proc/meminfo)
  read -r DISK_TOTAL DISK_USED < <(df -P -B1 / | awk 'NR==2 {print $2, $3}')
  read -r L1 L5 L15 _ < /proc/loadavg
  UPTIME_SEC="$(awk '{printf "%.0f", $1}' /proc/uptime)"

  PAYLOAD=$(cat <<JSON
{
  "cpu_percent": \${CPU_PCT},
  "mem_used_bytes": \${MEM_USED},
  "mem_total_bytes": \${MEM_TOTAL},
  "disk_used_bytes": \${DISK_USED},
  "disk_total_bytes": \${DISK_TOTAL},
  "load_1": \${L1},
  "load_5": \${L5},
  "load_15": \${L15},
  "net_rx_bps": \${NET_RX_BPS},
  "net_tx_bps": \${NET_TX_BPS},
  "net_rx_total": \${n2_rx},
  "net_tx_total": \${n2_tx},
  "uptime_sec": \${UPTIME_SEC},
  "meta": {
    "hostname": "\${HOSTNAME_VAL//\\"/}",
    "os": "\${OS_VAL//\\"/}",
    "kernel": "\${KERNEL_VAL//\\"/}",
    "arch": "\${ARCH_VAL//\\"/}",
    "cpu_model": "\${CPU_MODEL//\\"/}",
    "cpu_cores": \${CPU_CORES},
    "agent_version": "1.1.0"
  }
}
JSON
)

  curl -fsS --max-time 10 -X POST "\${ENDPOINT}" \\
    -H "Authorization: Bearer \${TOKEN}" \\
    -H "Content-Type: application/json" \\
    -d "\${PAYLOAD}" >/dev/null || true

  SLEEP_SEC=$(( INTERVAL > 2 ? INTERVAL - 1 : 1 ))
  sleep "\${SLEEP_SEC}"
done
AGENT_EOF

  $SUDO chmod +x /usr/local/bin/pulse-probe-agent.sh

  $SUDO tee /etc/systemd/system/pulse-probe-agent.service >/dev/null << 'UNIT_EOF'
[Unit]
Description=PulseProbe Server Telemetry Agent
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=/usr/local/bin/pulse-probe-agent.sh
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT_EOF

  $SUDO systemctl daemon-reload
  $SUDO systemctl enable --now pulse-probe-agent.service
  echo "PulseProbe standard agent installed and running."
  $SUDO systemctl status pulse-probe-agent.service --no-pager -l | head -n 10
)
`;
}

export function buildContainerAgentScript(endpoint: string, token: string, intervalSec: number): string {
  const safeInterval = Math.max(15, Math.round(intervalSec || 60));
  return `# PulseProbe Container Telemetry Agent (cgroup v2 / v1 · Docker / LXC / Shared Host)
(
  set -euo pipefail

  SUDO=""
  if [ "$(id -u)" -ne 0 ]; then
    if command -v sudo >/dev/null 2>&1; then
      SUDO="sudo"
    else
      echo "Error: please run as root or install sudo."
      exit 1
    fi
  fi

  $SUDO tee /usr/local/bin/pulse-probe-agent.sh >/dev/null << 'AGENT_EOF'
#!/usr/bin/env bash
set -euo pipefail
ENDPOINT="${endpoint}"
TOKEN="${token}"
INTERVAL="${safeInterval}"

# Detect container CPU quota from cgroup v2 or cgroup v1 (never leaks full rack cores)
detect_cpu_cores() {
  if [ -r /sys/fs/cgroup/cpu.max ]; then
    read -r q p < /sys/fs/cgroup/cpu.max || true
    if [ -n "\${q:-}" ] && [ "\${q}" != "max" ] && [ -n "\${p:-}" ] && [ "\${p}" -gt 0 ] 2>/dev/null; then
      awk -v q="$q" -v p="$p" 'BEGIN {v=q/p; if (v < 0.1) v=0.1; printf "%.2f", v}'
      return
    fi
  elif [ -r /sys/fs/cgroup/cpu/cpu.cfs_quota_us ] && [ -r /sys/fs/cgroup/cpu/cpu.cfs_period_us ]; then
    q="$(cat /sys/fs/cgroup/cpu/cpu.cfs_quota_us 2>/dev/null || echo -1)"
    p="$(cat /sys/fs/cgroup/cpu/cpu.cfs_period_us 2>/dev/null || echo 100000)"
    if [ "$q" -gt 0 ] 2>/dev/null && [ "$p" -gt 0 ] 2>/dev/null; then
      awk -v q="$q" -v p="$p" 'BEGIN {v=q/p; if (v < 0.1) v=0.1; printf "%.2f", v}'
      return
    fi
  fi
  nproc 2>/dev/null || echo 1
}

# Read monotonic container CPU usage in microseconds (cgroup v2 / v1)
read_cgroup_cpu_usec() {
  if [ -r /sys/fs/cgroup/cpu.stat ]; then
    awk '/^usage_usec / {print $2; found=1} END {if (!found) print -1}' /sys/fs/cgroup/cpu.stat
  elif [ -r /sys/fs/cgroup/cpuacct/cpuacct.usage ]; then
    awk '{printf "%.0f", $1/1000}' /sys/fs/cgroup/cpuacct/cpuacct.usage
  else
    echo -1
  fi
}

# Read container memory limit & working-set usage (excludes reclaimable inactive_file cache)
read_cgroup_mem() {
  local host_total
  host_total="$(awk '/^MemTotal:/ {printf "%.0f", $2*1024}' /proc/meminfo)"
  if [ -r /sys/fs/cgroup/memory.current ]; then
    local cur lim inact used
    cur="$(cat /sys/fs/cgroup/memory.current 2>/dev/null || echo 0)"
    lim="$(cat /sys/fs/cgroup/memory.max 2>/dev/null || echo max)"
    if [ "$lim" = "max" ] || ! [ "$lim" -gt 0 ] 2>/dev/null || [ "$lim" -gt "$host_total" ] 2>/dev/null; then
      lim="$host_total"
    fi
    inact="$(awk '/^inactive_file / {print $2; found=1} END {if (!found) print 0}' /sys/fs/cgroup/memory.stat 2>/dev/null || echo 0)"
    used=$(( cur > inact ? cur - inact : cur ))
    if [ "$used" -gt "$lim" ]; then used="$lim"; fi
    echo "$lim $used"
    return
  elif [ -r /sys/fs/cgroup/memory/memory.usage_in_bytes ]; then
    local cur lim inact used
    cur="$(cat /sys/fs/cgroup/memory/memory.usage_in_bytes 2>/dev/null || echo 0)"
    lim="$(cat /sys/fs/cgroup/memory/memory.limit_in_bytes 2>/dev/null || echo "$host_total")"
    if ! [ "$lim" -gt 0 ] 2>/dev/null || [ "$lim" -gt "$host_total" ] 2>/dev/null; then
      lim="$host_total"
    fi
    inact="$(awk '/^total_inactive_file / {v=$2} /^inactive_file / && !v {v=$2} END {printf "%.0f", v+0}' /sys/fs/cgroup/memory/memory.stat 2>/dev/null || echo 0)"
    used=$(( cur > inact ? cur - inact : cur ))
    if [ "$used" -gt "$lim" ]; then used="$lim"; fi
    echo "$lim $used"
    return
  fi
  awk '/^MemTotal:/ {t=$2*1024} /^MemAvailable:/ {a=$2*1024} END {printf "%.0f %.0f\\n", t, (t>a ? t-a : 0)}' /proc/meminfo
}

read_net() {
  awk 'NR>2 && $1 !~ /^lo:/ {rx+=$2; tx+=$10} END {printf "%.0f %.0f\\n", rx, tx}' /proc/net/dev
}

read_container_uptime() {
  local et
  et="$(ps -o etimes= -p 1 2>/dev/null | tr -d '[:space:]' || true)"
  if [ -n "$et" ] && [ "$et" -ge 0 ] 2>/dev/null; then
    echo "$et"
    return
  fi
  if [ -e /proc/1 ]; then
    local born now
    born="$(stat -c %Y /proc/1 2>/dev/null || echo 0)"
    now="$(date +%s)"
    if [ "$born" -gt 0 ] && [ "$now" -ge "$born" ]; then
      echo $(( now - born ))
      return
    fi
  fi
  awk '{printf "%.0f", $1}' /proc/uptime
}

HOSTNAME_VAL="$(hostname 2>/dev/null || echo unknown)"
OS_VAL="$(. /etc/os-release 2>/dev/null && echo "\${PRETTY_NAME:-Linux}" || uname -s)"
KERNEL_VAL="$(uname -r 2>/dev/null || echo '')"
ARCH_VAL="$(uname -m 2>/dev/null || echo '')"
CPU_CORES="$(detect_cpu_cores)"
CPU_MODEL="$(awk -F: '/model name/ {gsub(/^[ \\t]+/, "", $2); print $2; exit}' /proc/cpuinfo 2>/dev/null || echo '')"

L1=""
L5=""
L15=""

while true; do
  u1="$(read_cgroup_cpu_usec)"
  t1="$(date +%s%N)"
  read -r n1_rx n1_tx < <(read_net)
  sleep 1
  u2="$(read_cgroup_cpu_usec)"
  t2="$(date +%s%N)"
  read -r n2_rx n2_tx < <(read_net)

  if [ "$u1" -ge 0 ] 2>/dev/null && [ "$u2" -ge "$u1" ] 2>/dev/null; then
    read -r CPU_PCT INST_LOAD < <(awk -v u1="$u1" -v u2="$u2" -v t1="$t1" -v t2="$t2" -v cores="$CPU_CORES" 'BEGIN {
      dt_us = (t2 - t1) / 1000.0;
      if (dt_us <= 0) dt_us = 1000000.0;
      du = u2 - u1;
      load = du / dt_us;
      pct = (cores > 0) ? (load / cores) * 100.0 : 0;
      if (pct < 0) pct = 0;
      if (pct > 100) pct = 100;
      printf "%.1f %.4f\\n", pct, load;
    }')
  else
    CPU_PCT="0.0"
    INST_LOAD="0.00"
  fi

  # Maintain container-local EWMA load averages (1m / 5m / 15m) instead of host /proc/loadavg
  if [ -z "$L1" ]; then
    L1="$(awk -v x="$INST_LOAD" 'BEGIN {printf "%.2f", x}')"
    L5="$L1"
    L15="$L1"
  else
    read -r L1 L5 L15 < <(awk -v l1="$L1" -v l5="$L5" -v l15="$L15" -v x="$INST_LOAD" -v dt="$INTERVAL" 'BEGIN {
      a1 = exp(-dt / 60.0);
      a5 = exp(-dt / 300.0);
      a15 = exp(-dt / 900.0);
      printf "%.2f %.2f %.2f\\n", l1*a1 + x*(1-a1), l5*a5 + x*(1-a5), l15*a15 + x*(1-a15);
    }')
  fi

  NET_RX_BPS=$(( n2_rx > n1_rx ? n2_rx - n1_rx : 0 ))
  NET_TX_BPS=$(( n2_tx > n1_tx ? n2_tx - n1_tx : 0 ))

  read -r MEM_TOTAL MEM_USED < <(read_cgroup_mem)
  read -r DISK_TOTAL DISK_USED < <(df -P -B1 / 2>/dev/null | awk 'NR==2 {print $2, $3}' || df -P -k / | awk 'NR==2 {printf "%.0f %.0f\\n", $2*1024, $3*1024}')
  UPTIME_SEC="$(read_container_uptime)"

  PAYLOAD=$(cat <<JSON
{
  "cpu_percent": \${CPU_PCT},
  "mem_used_bytes": \${MEM_USED},
  "mem_total_bytes": \${MEM_TOTAL},
  "disk_used_bytes": \${DISK_USED},
  "disk_total_bytes": \${DISK_TOTAL},
  "load_1": \${L1},
  "load_5": \${L5},
  "load_15": \${L15},
  "net_rx_bps": \${NET_RX_BPS},
  "net_tx_bps": \${NET_TX_BPS},
  "net_rx_total": \${n2_rx},
  "net_tx_total": \${n2_tx},
  "uptime_sec": \${UPTIME_SEC},
  "meta": {
    "hostname": "\${HOSTNAME_VAL//\\"/}",
    "os": "\${OS_VAL//\\"/}",
    "kernel": "\${KERNEL_VAL//\\"/}",
    "arch": "\${ARCH_VAL//\\"/}",
    "cpu_model": "\${CPU_MODEL//\\"/}",
    "cpu_cores": \${CPU_CORES},
    "agent_version": "1.1.0-cgroup"
  }
}
JSON
)

  curl -fsS --max-time 10 -X POST "\${ENDPOINT}" \\
    -H "Authorization: Bearer \${TOKEN}" \\
    -H "Content-Type: application/json" \\
    -d "\${PAYLOAD}" >/dev/null || true

  SLEEP_SEC=$(( INTERVAL > 2 ? INTERVAL - 1 : 1 ))
  sleep "\${SLEEP_SEC}"
done
AGENT_EOF

  $SUDO chmod +x /usr/local/bin/pulse-probe-agent.sh

  if [ -d /run/systemd/system ] && command -v systemctl >/dev/null 2>&1; then
    $SUDO tee /etc/systemd/system/pulse-probe-agent.service >/dev/null << 'UNIT_EOF'
[Unit]
Description=PulseProbe Container Telemetry Agent
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=/usr/local/bin/pulse-probe-agent.sh
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT_EOF
    $SUDO systemctl daemon-reload
    $SUDO systemctl enable --now pulse-probe-agent.service
    echo "PulseProbe container agent installed via systemd."
    $SUDO systemctl status pulse-probe-agent.service --no-pager -l | head -n 10
  else
    # Non-systemd container (Docker / tini / Pterodactyl / Altare): run as detached background daemon
    if [ -f /var/run/pulse-probe-agent.pid ]; then
      OLD_PID="$(cat /var/run/pulse-probe-agent.pid 2>/dev/null || true)"
      [ -n "$OLD_PID" ] && kill "$OLD_PID" 2>/dev/null || true
    fi
    pkill -f '/usr/local/bin/pulse-probe-agent.sh' 2>/dev/null || true
    nohup /usr/local/bin/pulse-probe-agent.sh >/var/log/pulse-probe-agent.log 2>&1 </dev/null &
    AGENT_PID=$!
    echo "$AGENT_PID" | $SUDO tee /var/run/pulse-probe-agent.pid >/dev/null 2>&1 || true
    sleep 1
    echo "PulseProbe container agent started in background (PID: $AGENT_PID, log: /var/log/pulse-probe-agent.log)."
    ps -fp "$AGENT_PID" 2>/dev/null || true
  fi
)
`;
}

export function buildSingleShotCurl(endpoint: string, token: string): string {
  return `curl -fsS -X POST "${endpoint}" \\
  -H "Authorization: Bearer ${token}" \\
  -H "Content-Type: application/json" \\
  -d '{"cpu_percent":18.4,"mem_used_bytes":2147483648,"mem_total_bytes":8589934592,"disk_used_bytes":19327352832,"disk_total_bytes":85899345920,"load_1":0.42,"load_5":0.38,"load_15":0.31,"net_rx_bps":128400,"net_tx_bps":64200,"uptime_sec":432000,"meta":{"hostname":"edge-01","os":"Ubuntu 24.04 LTS","arch":"x86_64","cpu_cores":4}}'`;
}
