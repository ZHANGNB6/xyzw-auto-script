# XYZW Auto Script（咸鱼之王云端托管与自动化平台）

<div align="center">

![XYZW Logo](public/xiaoyugan.png)

[![Version](https://img.shields.io/badge/version-2.1.1-blue.svg)](https://github.com/ZHANGNB6/xyzw-auto-script/releases)
[![Vue 3](https://img.shields.io/badge/Vue-3.5-4FC08D?style=flat&logo=vue.js&logoColor=white)](https://vuejs.org/)
[![Vite](https://img.shields.io/badge/Vite-5.4-646CFF?style=flat&logo=vite&logoColor=white)](https://vitejs.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-22%2B%20(24%20推荐)-339933?style=flat&logo=node.js&logoColor=white)](https://nodejs.org/)
[![License](https://img.shields.io/badge/License-CC%20BY--NC--SA%204.0-lightgrey.svg?style=flat)](https://creativecommons.org/licenses/by-nc-sa/4.0/)

基于 Vue 3 + Vite + Express + SQLite 的 XYZW 游戏账号管理、云端任务调度与自动化平台。

</div>

> **当前版本：v2.1.1** · [更新日志](CHANGELOG.md) · [部署指南](DEPLOY.md) · [使用指南](USAGE.md)
>
> 本项目基于 [w1249178256/xyzw_web_helper](https://github.com/w1249178256/xyzw_web_helper)（CC BY-NC-SA 4.0）修改与增强。当前代码包含带账号认证的 Node.js 云端后端（`server/`），与上游早期纯前端版本在数据存储和认证方式上已有明显区别。

## 📸 界面预览

以下为本地全新实例的真实界面截图（使用临时测试管理员，未导入任何游戏 Token）：

| 账号注册页 | 云端任务控制台（全新空状态） |
| :---: | :---: |
| ![账号注册页](docs/images/register.png) | ![云端任务控制台](docs/images/cloud-tasks.png) |

## ✨ 相对上游的主要增强

- **云端账号与凭据同步**：登录后自动从服务端拉取游戏 Token、BIN 登录凭据与阵容配置，支持跨设备衔接。
- **服务端 7×24 定时任务**：基于 cron（固定 `Asia/Shanghai` 时区）在服务端执行，浏览器关闭后仍照常运行；支持执行历史、失败补跑、实时日志与运行快照账号隔离。
- **多用户安全隔离**：Token、BIN、分组、KV 设置、定时任务、连接状态、推关、盐场和强制在线均按用户 ID 隔离；SQLite `kv` 使用 `(key, user_id)` 联合主键。
- **云端阵容保存与切换**：支持 `equipmentSig` 洗练指纹、`role.battleTeam` / `role.lordWeaponId` 实时校验、俱乐部科技重置保护、鱼灵与鱼珠绑定校验。
- **苹果磨砂玻璃 UI 与移动端适配**：云端优先导航、深浅主题、PWA 支持及移动端页面。
- **游戏自动化增强**：日常任务批量执行、怪异塔/咸将塔/营地挑战、月度任务补齐、推关、盐场报名与战斗辅助、强制在线、多开与阵容工具。
- **全量备份与恢复**：导出浏览器本地 Token、BIN 凭据和配置；支持覆盖/合并两种恢复模式，写入前快照、失败回滚。
- **开箱即用的部署方式**：GHCR 预构建镜像（无需本地编译）、Docker 源码构建、Windows NSSM 一键服务部署。

## 🚀 快速部署（推荐：GHCR 预构建镜像）

镜像由 GitHub Actions 在测试通过后自动构建并发布到 GitHub Container Registry：

- `ghcr.io/zhangnb6/xyzw-auto-script-api:2.1.1`
- `ghcr.io/zhangnb6/xyzw-auto-script-web:2.1.1`

无需安装 Node.js、无需本地编译。准备一台已安装 **Docker + Docker Compose v2** 的机器：

```bash
# 1. 下载编排文件与环境变量示例（注意 Docker 用 .env.docker.example）
curl -LO https://raw.githubusercontent.com/ZHANGNB6/xyzw-auto-script/v2.1.1/docker-compose.ghcr.yml
curl -L -o .env https://raw.githubusercontent.com/ZHANGNB6/xyzw-auto-script/v2.1.1/.env.docker.example

# 2. 编辑 .env，至少填入 JWT_SECRET（也可直接导出环境变量）
#    Linux/macOS: openssl rand -hex 32
#    Windows PowerShell: $b=New-Object byte[] 32; $r=[Security.Cryptography.RandomNumberGenerator]::Create(); $r.GetBytes($b); $r.Dispose(); [BitConverter]::ToString($b).Replace('-','').ToLowerInvariant()

# 3. 拉取并启动（默认仅监听 127.0.0.1:8080；当前预构建镜像仅含 linux/amd64）
docker compose -f docker-compose.ghcr.yml pull
docker compose -f docker-compose.ghcr.yml up -d
```

打开 `http://127.0.0.1:8080`，点击「注册」创建首个管理员账号：

- **用户名**：2–20 个字符；**新密码**：12–128 位。
- **首次初始化不要把 `ALLOW_REGISTER` 设为 `false`**。默认留空时仅允许注册数据库中的第一个账号，注册完成后公开注册会自动关闭；也可之后显式改为 `ALLOW_REGISTER=false` 并重启 API 容器。
- **公网部署**：保持 `WEB_BIND=127.0.0.1`，在前面放一层带 HTTPS 的 Nginx/Caddy 反向代理（配置示例见 [DEPLOY.md](DEPLOY.md)）。不要直接用裸 HTTP 暴露登录接口。

## 📦 其他部署方式

### 1. Docker 从源码构建

```bash
git clone https://github.com/ZHANGNB6/xyzw-auto-script.git
cd xyzw-auto-script
cp .env.docker.example .env
# 编辑 .env 填入 JWT_SECRET
docker compose up -d --build
```

### 2. Windows 原生一键服务部署（NSSM）

适合本机或 Windows 服务器自托管，无需 Docker：

```powershell
git clone https://github.com/ZHANGNB6/xyzw-auto-script.git
cd xyzw-auto-script
# 管理员 PowerShell：
Set-ExecutionPolicy -Scope Process Bypass -Force
.\deploy.ps1
```

脚本默认将服务绑定到 `127.0.0.1:3001`，且**不会自动开放防火墙入站端口**。确需局域网访问时显式运行 `.\deploy.ps1 -Install -OpenFirewall`。完整参数、旧服务升级和备份说明见 [DEPLOY.md](DEPLOY.md)。

### 3. 手动运行 Node.js 后端（含前端静态托管）

```bash
pnpm install --frozen-lockfile
npm --prefix server ci
pnpm build

# Linux/macOS
HOST=127.0.0.1 PORT=3001 JWT_SECRET=$(openssl rand -hex 32) npm --prefix server start
```

也可将后端环境变量写入 `.env.server`（参考 [.env.example](.env.example)，该文件已被 Git 忽略），再运行：

```bash
node --env-file=.env.server server/index.js
```

`server/index.js` 检测到 `dist/` 后会同源托管前端静态文件，因此手动运行时访问 `http://127.0.0.1:3001` 即可（无需另起前端静态服务器）。注意后端不会自动读取根目录 `.env`。

### 关于纯静态托管（Cloudflare Pages 等）

仓库保留了 `worker.js`（构建后复制为 `dist/_worker.js`），可用于纯前端页面或部分接口代理。但**服务端定时任务、云端 Token 调度、SQLite 持久化与 `/api/auth` 认证都依赖 Node.js `server/`**，仅部署到 Cloudflare Pages 不能替代完整的 Docker / Node 后端。

## 💻 本地开发

环境要求：

- **Node.js 22 或 24**（推荐 24，与 `.nvmrc` 和 Docker 镜像一致；`better-sqlite3` v12 需要 Node 22+）
- **pnpm 10.19.0**（`corepack enable` 或 `npx pnpm@10.19.0`）

```bash
git clone https://github.com/ZHANGNB6/xyzw-auto-script.git
cd xyzw-auto-script

# 安装前端与后端依赖
pnpm install --frozen-lockfile
npm --prefix server ci

# 终端 1：启动后端（开发默认 0.0.0.0，本机开发建议指定 127.0.0.1）
HOST=127.0.0.1 PORT=3001 npm --prefix server run dev

# 终端 2：启动前端开发服务器（端口 3000，/api 与 /ws 已代理到 localhost:3001）
pnpm dev
```

常用命令：

```bash
pnpm dev              # Vite 开发服务器（3000 端口，/api 与 /ws 代理到 3001）
pnpm build            # 生产构建到 dist/
pnpm preview          # 预览静态构建（不含 Express 后端接口）
npm run test:node     # 后端 Node 原生测试（含多用户安全、认证、SSRF 回归）
npm run test:unit     # 前端 Vitest 单元测试
npm test              # 依次运行后端与前端测试
npm --prefix server test --if-present  # 后端无独立 test 脚本时跳过
```

## 🔐 数据存储与安全边界

本项目同时存在**浏览器存储**和**服务端数据库**，请区分两者的安全边界：

| 位置 | 内容 | 说明 |
|------|------|------|
| 浏览器 `localStorage` / `IndexedDB` | 云端 JWT（`auth_token`）、界面设置、本地缓存的 Token/BIN、主题与本地配置 | 按浏览器源隔离；清除站点数据或执行「备份恢复」前请先导出备份 |
| 服务端 SQLite（Docker 卷 `xyzw-data` 或 `server/data/xyzw.db`） | 用户账号、密码哈希、云端 Token、BIN 二进制数据、定时任务、分组、KV 配置 | 为了让服务端自动连接游戏，Token 与 BIN 在数据库中以可用形态保存，**务必保护数据库文件和备份文件** |

安全机制与运维注意事项：

- **密码与认证**：密码使用 PBKDF2-SHA512（210,000 次迭代，随机盐）哈希存储，列名为 `users.password_hash`；旧版 10,000 次哈希在用户登录成功后自动升级。JWT 采用 HMAC-SHA256、常量时间比较签名与过期校验，默认有效期 30 天。
- **JWT 密钥**：优先使用环境变量 `JWT_SECRET`；未设置时生成随机密钥并持久化到数据库同目录的 `.jwt_secret`（Docker 卷内为 `/app/data/.jwt_secret`）。修改 `JWT_SECRET` 会使所有已签发 JWT 失效（用户重新登录即可，不删除数据）。
- **注册策略（`ALLOW_REGISTER`）**：`true`/`1` 始终开放；`false`/`0` 完全关闭（包括 0 用户时）；未设置时仅当用户数为 0 开放首用户注册。注册流程通过内存队列串行化，避免单实例并发抢注多个“首用户”（多实例部署需额外加外部互斥锁）。登录默认 30 次/15 分钟（仅失败计数），注册默认 10 次/小时，触发后返回 `429` 与 `Retry-After`；内存限流重启清零、多实例各自计数。
- **用户隔离**：服务端不信任前端传入的 `userId`，统一从 JWT 获取 `userId`；批量操作只要混入一个非本人 `tokenId` 即整批拒绝。定时任务创建、编辑、重试及历史快照执行时都会二次过滤账号归属。
- **SSRF 防护**：自定义 Token 刷新地址 `sourceUrl` 仅允许 HTTP(S) 公网地址，自定义连接地址 `wsUrl` 默认仅允许 `wss://` 公网地址；拒绝内嵌凭据、本机/内网/链路本地/保留地址（含 `169.254.169.254` 云元数据地址），固定已验证 IP 防止 DNS rebinding，重定向逐跳重新校验（最多 3 跳、10 秒超时、256 KB 响应上限）。仅在可信单用户环境中才考虑设置 `ALLOW_PRIVATE_SOURCE_URL=true` 或 `ALLOW_INSECURE_WS=true`。
- **安全提醒**：登录后除 `/login` 外的页面均要求有效 JWT，并会从云端拉取账号/BIN。不要把真实游戏 Token 截图、`.env`、`.jwt_secret` 或 `xyzw.db` 提交到公开仓库。使用自动化脚本可能触及游戏服务条款，请自行评估账号风险。

## 🏗️ 项目结构

```text
├── src/                       # Vue 3 前端（视图、Pinia store、协议与游戏工具、PWA）
│   ├── views/                 # 控制台、Token 导入、云端任务、定时调度、盐场等页面
│   ├── stores/                # Pinia 状态（云端优先的 tokenStore 等）
│   ├── api/serverApi.js       # 云端 REST API 与 WebSocket 实时推送客户端
│   └── utils/                 # BON 协议、加解密、游戏命令、全量备份恢复
├── server/                    # Node.js Express + better-sqlite3 后端
│   ├── index.js               # 入口：REST API、/ws 推送、静态托管、定时调度启动
│   ├── routes/                # auth、token、task、status、scheduledTasks、settings 等路由
│   └── lib/                   # db、auth、gameManager、taskExecutor、safeHttp 等核心逻辑
├── test/                      # Node 原生测试（node --test test/*.test.js）
├── docker/                    # Dockerfile.api、Dockerfile.web、Nginx 配置
├── docker-compose.ghcr.yml    # GHCR 预构建镜像编排
├── docker-compose.yml         # 本地源码构建编排
└── deploy.ps1                 # Windows 打包 / NSSM 服务部署脚本
```

## ✅ CI 与发布

- `CI` 工作流（`.github/workflows/ci.yml`）在 `main` 推送、`v*` 标签推送和 Pull Request 上运行后端测试、前端 Vitest、生产构建以及 `deploy.ps1` PowerShell 语法解析检查。
- `Publish Docker images` 工作流必须先通过同样的测试与构建门禁，才会推送 GHCR：
  - `main` 分支：更新 `latest` 与 `sha-<commit>` 标签。
  - `v*` 标签（如 `v2.1.1`）：额外发布 `v2.1.1`、`2.1.1`、`2.1` 版本标签。
- 目前历史代码存量较多 ESLint 风格告警，因此 `lint` 暂未纳入强制 CI 门禁；欢迎增量改善，测试和构建失败会直接阻止镜像发布。

## 🤝 贡献指南

1. Fork 本仓库并克隆你的 Fork，创建功能分支（如 `feature/my-change`）。
2. 安装依赖并运行 `npm run test:node`、`npm run test:unit`、`pnpm build` 确认通过。
3. 提交信息建议遵循 Conventional Commits（例如 `fix: ...`、`feat: ...`），在 PR 中说明变更原因与验证方式。
4. 安全问题请尽量避免在公开 Issue 中附带真实 Token 或数据库文件，可先脱敏复现步骤。

## 📄 许可证与声明

本项目遵循 [CC BY-NC-SA 4.0](LICENSE)（署名—非商业性使用—相同方式共享 4.0 国际）许可证，详情见 [LICENSE](LICENSE)。

- ✅ 允许个人学习、研究、修改与分享（需保留署名并以相同协议分享）。
- ❌ **禁止任何商业用途、销售或商业化运营**。
- 📝 上游项目：[w1249178256/xyzw_web_helper](https://github.com/w1249178256/xyzw_web_helper)。本仓库已清理个人服务器地址、账号信息与运行数据库，仅保留可复用源码；使用者需自行承担部署与账号风险。
