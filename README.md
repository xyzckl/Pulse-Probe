<div align="center">

# PulseProbe

**A serverless HTTPS webpage & Linux / Container server monitoring dashboard powered by Cloudflare Workers & D1, crafted with Material Design 3 dynamic theming.**

**English** | [简体中文](./README.zh-CN.md)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/xyzckl/Pulse-Probe)

[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers%20%2B%20D1-F38020?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)

</div>

---

## Screenshots

### Public Status Page

![PulseProbe Public Status Dashboard](./images/image1.png)

> **Note:** Both the **header title** and **logo** (as well as custom navigation links and announcements) are fully customizable in the Admin Console.

### Admin Settings — Dynamic Wallpaper Color Extraction

![PulseProbe Dynamic Color Extraction Settings](./images/image2.png)

> Client-side Material Design 3 (HCT) dynamic theming with real-time controls for wallpaper URLs, dynamic color extraction strength, background blur, dim overlay, surface opacity, and Max FPS limit.

---

## Features

### Material Design 3 & Dynamic Visual Engine
- **Client-Side Dynamic Wallpaper Theming (HCT)**: Supports custom wallpaper URLs — including dynamic/random wallpaper endpoints (e.g., PHP image APIs) — with optional client-side HCT color extraction that adapts the entire MD3 palette in real time.
- **Interruptible Spring Motion**: Smooth, physics-based spring animations across cards, dialogs, pointer callouts, and mobile navigation drawers.
- **Tunable Visual Parameters**: Configure dynamic color strength, background blur, dim overlay, surface translucency, and a configurable **Max FPS** limiter directly in the Admin Console.
- **Adaptive Responsive Layout**: Automatic Light/Dark theme detection, English/Chinese i18n, and a portrait-optimized mobile header with a smoothly animated push-down drawer (controls on Row 1, custom links on Row 2).

### HTTPS Webpage Monitoring
- **Cloudflare Workers Cron Probing**: Automated background sweeps every minute (`* * * * *`) with per-target intervals, `GET`/`HEAD` methods, expected status codes, timeout control, keyword verification, and one-click manual probing.
- **Composable Yellow (`Degraded`) Status Rules**: Attach multiple warning rules per webpage — high latency (`latency_gt`), specific HTTP status codes (`status_code`, e.g. `403,429,503`), anti-bot / human verification detection (`bot_challenge`: Cloudflare Turnstile/IUAM, hCaptcha, reCAPTCHA, AWS WAF, etc.), and response body checks (`body_contains` / `body_missing`).
- **Custom Warning Status Words (≤ 5 chars)**: Give every yellow rule a custom concise badge label (e.g. `Slow`, `WAF`, `Busy`, `人机验证`, `拥挤`) displayed directly on the status card.

### Linux & Container VPS Monitoring
- **Push-Based Telemetry Agent**: Lightweight shell agent reporting to `POST /api/agent/report` with per-server secret tokens — live CPU, Memory, Disk, Load Average, Network I/O, and Uptime metrics with automatic offline heartbeat detection.
- **Container VPS Compatibility (`cgroup v2 / v1`)**: Built-in support for containerized VPS nodes (Docker / LXC / OpenVZ / container hosting without `systemd`). Reads true container CPU quotas (`cpu.max` / `cpu.stat`), working-set memory (`memory.current - inactive_file` vs `memory.max`), container-local EWMA load averages, and PID 1 uptime, with automatic `nohup` daemon fallback.
- **Private Infrastructure Flag**: The container environment setting is strictly admin-only and never exposed to public visitors. Both Standard and Container setup scripts can be toggled and copied at any time in the Admin Console.
- **Server Yellow Warning Rules**: Trigger custom yellow status badges when CPU, Memory, Disk, or 1-minute Load exceeds your thresholds.

### Admin Console & D1 History Management
- **Immutable UUID Targets & Soft Delete**: Renaming or editing URLs preserves full historical telemetry; deleted targets remain inspectable in history until cleaned up.
- **D1 History Explorer & Instant Cleanup**: Paginated history viewer with target, status (`up` / `degraded` / `down`), and time-range filters, configurable auto-retention, and immediate custom record deletion via in-page modal cards.
- **Site Branding**: Customize site title, logo (URL or D1-backed upload synced to browser favicon), navbar links, announcements, and public time window.

---

## One-Click Deploy to Cloudflare

Click the button below to fork and deploy **PulseProbe** directly to your Cloudflare account:

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/xyzckl/Pulse-Probe)

### What Cloudflare Automates for You
1. **Clones the repository** to your GitHub/GitLab account and connects Cloudflare Workers Builds for automatic updates on push.
2. **Provisions a fresh D1 database** (`pulse-probe-db`) automatically based on [`wrangler.jsonc`](./wrangler.jsonc).
3. **Prompts for required secrets** defined in [`.dev.vars.example`](./.dev.vars.example) and [`package.json`](./package.json):
   - `ADMIN_PASSWORD`: Strong password to sign in at `/admin`.
   - `SESSION_SECRET`: Random secret string for HMAC session cookies (e.g. generated with `openssl rand -hex 32`).
4. **Runs D1 migrations & deploys** via `npm run deploy` (`npm run build && npm run db:migrate:remote && wrangler deploy`), including the `* * * * *` Cron Trigger.

> **Tip (Custom Domain):** After deployment, open **Cloudflare Dashboard → Workers & Pages → `pulse-probe` → Settings → Domains & Routes** to attach your custom domain (e.g. `status.example.com`).

---

## Automatic Deployment via GitHub Actions (Optional)

This repository includes [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml) for automated CI/CD on every push to `main`:

1. Create a D1 database in Cloudflare (`npx wrangler d1 create pulse-probe-db`) and set its `database_id` in [`wrangler.jsonc`](./wrangler.jsonc).
2. Add production secrets once via Wrangler or Cloudflare Dashboard:
   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put SESSION_SECRET
   ```
3. In your GitHub repository **Settings → Secrets and variables → Actions**, add:
   - `CLOUDFLARE_API_TOKEN` (API Token with *Workers Scripts: Edit* and *D1: Edit* permissions)
   - `CLOUDFLARE_ACCOUNT_ID` (Your Cloudflare Account ID)

When these secrets are not configured, the workflow still runs build & typecheck verification cleanly and skips the Cloudflare upload step.

---

## Local Development & Manual CLI Deployment

### Prerequisites
- Node.js `>= 20`
- A Cloudflare account (for remote deployment)

### Local Development
```bash
# 1. Install dependencies
npm install

# 2. Copy local secrets template and edit ADMIN_PASSWORD & SESSION_SECRET
cp .dev.vars.example .dev.vars

# 3. Apply D1 migrations locally
npm run db:migrate:local

# 4. Build frontend assets & start local Worker dev server
npm run build
npm run dev:worker
```
Open:
- Public Status Page: `http://127.0.0.1:8787`
- Admin Console: `http://127.0.0.1:8787/admin`

### Manual Production Deployment
```bash
# 1. Authenticate with Cloudflare
npx wrangler login

# 2. Create a D1 database and paste the returned database_id into wrangler.jsonc
npx wrangler d1 create pulse-probe-db

# 3. Configure production secrets
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SESSION_SECRET

# 4. Build, apply remote D1 migrations, and deploy
npm run deploy
```

> **Note:** If you keep personal overrides (such as custom `routes` or a private `database_id`), you can place them in `wrangler.local.jsonc` (ignored by Git) and run `npx wrangler deploy -c wrangler.local.jsonc`.

---

## Server & Container Probe Agent

1. Sign in to `/admin` and create a new target with type **Server**.
2. Choose the server environment:
   - **Standard Server (Linux / systemd)**: Reads `/proc/stat`, `/proc/meminfo`, `/proc/loadavg`, `df`, and `/proc/net/dev`, managed as a `systemd` service.
   - **Container Server (cgroup v2 / v1)**: Reads container cgroup CPU quota & memory limits, calculates container-local EWMA load averages, reads container PID 1 uptime, and automatically falls back to a background `nohup` daemon when `systemd` is unavailable.
3. Click **Agent Script** on the server card to copy and execute the one-liner install command on your Linux host. You can switch between Standard and Container scripts inside the modal at any time.

---

## Project Structure

```text
.
├── .github/workflows/deploy.yml  # Optional GitHub Actions CI/CD to Cloudflare
├── images/                       # README screenshots
├── migrations/                   # Cloudflare D1 SQL migrations
├── src/
│   ├── client/                   # React 19 + MD3 frontend (HCT theme engine, springs, admin UI)
│   ├── shared/                   # Shared TypeScript types & schemas
│   └── worker/                   # Cloudflare Worker API, Cron prober, D1 query layer
├── .dev.vars.example             # Secret template for local dev & Deploy to Cloudflare
├── package.json                  # Scripts & Cloudflare Deploy button secret metadata
├── vite.config.ts                # Frontend Vite build configuration
└── wrangler.jsonc                # Cloudflare Workers, Assets, Cron & D1 configuration
```

---

## License

This project is open-sourced under the **[MIT License](./LICENSE)**.

You are free to:
- **Use** this software for personal or commercial purposes.
- **Modify** and customize the source code.
- **Distribute** and sublicense copies or derivative works.

Under the following conditions:
- The original **copyright notice** and **[MIT License](./LICENSE)** text must be included in all copies or substantial portions of the software.
- The software is provided **"AS IS"**, without warranty of any kind, express or implied. See [LICENSE](./LICENSE) for the full license text.
