<div align="center">

# PulseProbe

**基于 Cloudflare Workers 与 D1 构建的 Serverless 网页与 Linux / 容器服务器监控探针，深度采用 Material Design 3 动态取色与弹簧动效设计。**

[English](./README.md) | **简体中文**

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/xyzckl/Pulse-Probe)

[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers%20%2B%20D1-F38020?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)

</div>

---

## 界面预览

### 主页状态演示

![PulseProbe 主页状态演示](./images/image1.png)

> **说明：** **页眉标题**与 **Logo**（以及自定义导航链接和顶部公告）均可在管理后台自由自定义。

### 设置页面 — 动态壁纸取色

![PulseProbe 设置页面动态取色](./images/image2.png)

> 支持客户端 Material Design 3（HCT）动态壁纸取色，可在管理后台实时调节壁纸链接、动态取色开关与强度、背景模糊度、暗化遮罩、表面透明度及最大帧率（Max FPS）限制。

---

## 核心特性

### Material Design 3 视觉与动态取色引擎
- **客户端动态壁纸取色（HCT 色彩空间）**：支持自定义静态壁纸链接或动态随机壁纸接口（如 PHP 随机图），开启客户端动态取色开关即可在浏览器端实时提取当前壁纸主色并生成整套 MD3 配色方案。
- **平滑可打断弹簧动画**：卡片悬停、时间线指针引出、页面内弹窗卡片与移动端菜单抽屉均基于可打断物理弹簧模型驱动。
- **后台可调视觉参数**：支持在管理后台精细调节取色强度、背景模糊度、暗化遮罩、卡片表面透明度以及 **最大帧率（Max FPS）** 限制。
- **移动端竖屏深度适配**：自动识别明暗模式与中英文语言；移动端采用吸顶折叠菜单，展开时**第一排为控制按钮（语言/明暗/后台）**、**第二排为自定义导航链接**，并配合同步动画将下方状态容器平滑下推补偿、零遮挡。

### HTTPS 网页连通性监控
- **Cloudflare Workers 定时探测**：基于 Workers Cron（`* * * * *`）自动轮询，支持按目标配置探测间隔、请求方法（`GET` / `HEAD`）、期望状态码、超时时间、正文关键词匹配与即时手动探测。
- **可组合自定义黄色告警（`degraded`）**：支持为每个网页添加多条黄色判定规则，包括高延迟（`latency_gt`）、特定状态码列表（`status_code`，如 `403,429,503`）、人机验证检测（`bot_challenge`，内置识别 Cloudflare Turnstile/IUAM、hCaptcha、reCAPTCHA、AWS WAF 等）以及正文包含/缺失检测（`body_contains` / `body_missing`）。
- **自定义黄色状态词（≤ 5 字）**：每条黄色判定规则均可独立自定义不超过 5 个字符的状态显示词（如 `人机验证`、`拥挤`、`高延迟`、`限流中`），直接展示在状态胶囊中。

### Linux 与容器 VPS 探针监控
- **推送式轻量探针**：服务器通过独立密钥向 `POST /api/agent/report` 上报 CPU、内存、磁盘、系统负载、网络吞吐与运行时长，并自动判定心跳离线。
- **容器服务器兼容模式（`cgroup v2 / v1`）**：专为容器化 VPS（Docker / LXC / OpenVZ / 无 `systemd` 容器）优化，直接读取容器自身 `cpu.max` / `cpu.stat` 配额占用与 `memory.current - inactive_file` 工作集内存、采用容器内 EWMA 负载估算替代宿主机 `/proc/loadavg`、读取 PID 1 容器运行时长，并在无 `systemd` 环境下自动回退 `nohup` 后台守护运行。
- **隐私隐藏与双脚本切换**：是否为容器服务器仅管理后台可见，绝不向公开访客暴露；在后台「探针命令」弹窗中可随时切换查看并复制**标准服务器命令**与**容器服务器命令**。
- **服务器自定义黄色告警**：支持组合设置 CPU 占用、内存占用、磁盘占用或 1 分钟负载阈值，触发自定义 5 字以内黄色告警词。

### 管理后台与 D1 数据管理
- **不可变 UUID 与软删除**：编辑名称或地址不会丢失历史记录；删除目标执行软删除，按保留策略保留历史数据。
- **D1 历史记录查看与即时清理**：支持按目标、状态（正常 / 告警 / 异常）与时间范围分页检索，支持配置自动保留天数及管理员自定义条件**立即删除**指定历史数据（页面内置弹窗卡片确认）。
- **站点个性化定制**：自定义站点名称、Logo（链接或本地上传至 D1，自动同步浏览器标签页图标）、自定义导航链接、顶部公告与首页展示时长。

---

## 一键部署到 Cloudflare

点击下方按钮即可一键复刻并自动部署 **PulseProbe** 到你的 Cloudflare 账号：

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/xyzckl/Pulse-Probe)

### 一键部署自动完成的流程
1. **自动创建仓库并绑定 Cloudflare Workers Builds**：后续推送代码到 `main` 分支可自动触发构建与部署。
2. **自动创建并绑定 D1 数据库**：根据 [`wrangler.jsonc`](./wrangler.jsonc) 自动在你的账号下初始化 `pulse-probe-db`。
3. **引导配置必填密钥**：自动读取 [`.dev.vars.example`](./.dev.vars.example) 与 [`package.json`](./package.json) 中的密钥说明，在网页向导中直接填写：
   - `ADMIN_PASSWORD`：用于登录 `/admin` 管理后台的强密码。
   - `SESSION_SECRET`：用于签名管理员登录会话的随机密钥（可使用 `openssl rand -hex 32` 生成）。
4. **自动执行 D1 数据库迁移并上线**：自动运行 `npm run deploy`（构建前端、应用远程 D1 迁移、发布 Worker 与每分钟 Cron 触发器）。

> **绑定自定义域名：** 部署完成后，进入 **Cloudflare 控制台 → Workers 和 Pages → `pulse-probe` → 设置 → 域和路由** 即可一键添加自定义域名（如 `status.example.com`）。

---

## 通过 GitHub Actions 自动部署（可选）

仓库已内置 [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml)，推送代码至 `main` 分支时自动完成构建、D1 迁移与部署：

1. 在 Cloudflare 中创建 D1 数据库（`npx wrangler d1 create pulse-probe-db`）并将返回的 `database_id` 写入 [`wrangler.jsonc`](./wrangler.jsonc)。
2. 通过 Wrangler 或 Cloudflare 控制台设置一次生产密钥：
   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put SESSION_SECRET
   ```
3. 在 GitHub 仓库的 **Settings → Secrets and variables → Actions** 中添加：
   - `CLOUDFLARE_API_TOKEN`（需包含 *Workers Scripts: Edit* 与 *D1: Edit* 权限）
   - `CLOUDFLARE_ACCOUNT_ID`（你的 Cloudflare 账户 ID）

若尚未配置上述密钥，工作流会自动完成构建与类型检查并安全跳过上传步骤，不会产生报错。

---

## 本地开发与手动 CLI 部署

### 环境要求
- Node.js `>= 20`
- Cloudflare 账号（用于线上部署）

### 本地开发
```bash
# 1. 安装依赖
npm install

# 2. 复制本地密钥模板并修改 ADMIN_PASSWORD 与 SESSION_SECRET
cp .dev.vars.example .dev.vars

# 3. 执行本地 D1 数据库迁移
npm run db:migrate:local

# 4. 构建前端资源并启动本地 Worker 服务
npm run build
npm run dev:worker
```
启动后访问：
- 公开状态页：`http://127.0.0.1:8787`
- 管理后台：`http://127.0.0.1:8787/admin`

### 手动生产部署
```bash
# 1. 登录 Cloudflare
npx wrangler login

# 2. 创建远程 D1 数据库，并将返回的 database_id 填入 wrangler.jsonc
npx wrangler d1 create pulse-probe-db

# 3. 配置生产密钥
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SESSION_SECRET

# 4. 构建、自动应用远程 D1 迁移并部署
npm run deploy
```

> **提示：** 若需在本地保留个人自定义配置（如私人域名 `routes` 或私人 `database_id`），可保存至 `wrangler.local.jsonc`（已被 `.gitignore` 忽略），部署时执行 `npx wrangler deploy -c wrangler.local.jsonc`。

---

## 服务器与容器探针接入

1. 登录 `/admin` 管理后台，新建类型为 **服务器** 的监控目标。
2. 选择服务器运行环境：
   - **标准服务器（Linux / systemd）**：采集常规 `/proc` 指标并自动注册为 `systemd` 后台服务。
   - **容器服务器（cgroup v2 / v1）**：自动适配容器 CPU 配额、工作集内存与容器内负载，无 `systemd` 环境自动使用 `nohup` 后台运行。
3. 点击该目标卡片上的 **探针命令**，复制一键安装命令并在目标服务器执行即可。后续可随时在弹窗中切换查看标准版与容器版两套命令。

---

## 目录结构

```text
.
├── .github/workflows/deploy.yml  # 可选 GitHub Actions 自动部署工作流
├── images/                       # README 展示截图
├── migrations/                   # Cloudflare D1 数据库 SQL 迁移文件
├── src/
│   ├── client/                   # React 19 + MD3 前端（HCT 动态取色、弹簧动效、管理后台）
│   ├── shared/                   # 前后端共享 TypeScript 类型定义
│   └── worker/                   # Cloudflare Worker API、Cron 探测器与 D1 查询层
├── .dev.vars.example             # 本地开发与一键部署密钥模板
├── package.json                  # 构建部署脚本与 Cloudflare 密钥引导元数据
├── vite.config.ts                # Vite 前端构建配置
└── wrangler.jsonc                # Cloudflare Workers、静态资源、Cron 与 D1 配置
```

---

## 开源协议

本项目基于 **[MIT License](./LICENSE)** 开源发布。

你可以自由地：
- **个人或商业使用**：将本项目用于个人站点或商业生产环境。
- **修改与二次开发**：按需修改源码、定制主题或扩展功能。
- **分发与再发布**：自由传播原版或修改后的衍生版本。

使用需遵循以下条件：
- 在所有副本或主要衍生部分中保留原作者**版权声明**及 **[MIT 许可证全文](./LICENSE)**。
- 本软件按**“现状”（AS IS）**提供，不附带任何明示或暗示的担保。完整条款请参阅 [LICENSE](./LICENSE)。
