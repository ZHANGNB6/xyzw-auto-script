# 部署与运维指南

本文覆盖三种完整部署方式：**GHCR 预构建镜像（推荐）**、**Docker 源码构建**、**Windows 原生 NSSM 服务（`deploy.ps1`）**，以及 Nginx HTTPS 反向代理和备份恢复说明。

## 一、部署方式对比

| 方式 | 适用场景 | 对外默认地址 | 数据持久化位置 |
|------|---------|-------------|---------------|
| GHCR 预构建镜像 | Linux/Windows 服务器、不想本地编译 | `127.0.0.1:8080` | Docker 卷 `xyzw-data`（容器内 `/app/data`） |
| Docker 源码构建 | 改了源码、希望本机编译镜像 | `127.0.0.1:8080` | Docker 卷 `xyzw-data` |
| `deploy.ps1`（NSSM 服务） | Windows 本机/服务器、单 Node 进程托管 | `127.0.0.1:3001` | `<项目目录>\server\data\xyzw.db` |

三种方式的后端都是同一个 Express 进程（REST API + `/ws` 实时推送 + cron 定时任务）。部署完成后都通过浏览器访问 Web 页面，无需额外配置前端服务器。

---

## 二、方式 A：GHCR 预构建镜像（推荐）

镜像由 `.github/workflows/publish.yml` 在测试通过后构建并推送到公开 GHCR：

- `ghcr.io/zhangnb6/xyzw-auto-script-api`
- `ghcr.io/zhangnb6/xyzw-auto-script-web`

### 1. 准备文件

目标机只需安装 Docker 与 Compose v2，无需 Node/pnpm，也无需克隆整个仓库：

```bash
mkdir -p ~/xyzw && cd ~/xyzw
curl -LO https://raw.githubusercontent.com/ZHANGNB6/xyzw-auto-script/v2.1.1/docker-compose.ghcr.yml
curl -L -o .env https://raw.githubusercontent.com/ZHANGNB6/xyzw-auto-script/v2.1.1/.env.docker.example
```

> 预构建镜像当前仅构建 `linux/amd64` 平台。ARM64 服务器（如树莓派、Oracle ARM、Apple Silicon）请改用下方源码构建方式。

Windows PowerShell 可用 `Invoke-WebRequest` 下载这两个文件。把 `.env` 放在与编排文件同一目录（该文件名已在 `.gitignore` 中忽略）。

### 2. 配置 `.env`

| 变量 | 默认值 / 示例 | 说明 |
|------|--------------|------|
| `JWT_SECRET` | **必填**，无默认值 | 至少 32 位随机字符串。`openssl rand -hex 32` 可生成。缺失时 Compose 直接报错拒绝启动 |
| `XYZW_VERSION` | `2.1.1` | 两个镜像共同使用的版本标签，生产建议固定具体版本号而非 `latest` |
| `WEB_BIND` | `127.0.0.1` | 宿主机端口绑定地址。本机/反代场景保持默认；确需局域网直连可改 `0.0.0.0` |
| `WEB_PORT` | `8080` | 宿主机访问端口（映射到 web 容器的 80） |
| `ALLOW_REGISTER` | 留空 | `true` 始终开放注册；`false` 完全关闭（含 0 用户）；留空仅数据库为空时允许注册首个账号 |
| `ALLOW_PRIVATE_SOURCE_URL` | `false` | 设为 `true` 才允许 `sourceUrl`/`wsUrl` 指向私网 IP，仅限可信单用户环境 |
| `ALLOW_INSECURE_WS` | `false` | 设为 `true` 才允许自定义 `wsUrl` 使用明文 `ws://`（默认仅 `wss://`） |
| `TRUST_PROXY` | `1` | 信任的反向代理层数；单层容器 Nginx 保持 `1`，前面再加宿主机 Nginx/Caddy 时请改为 `2` |
| `TZ` | `Asia/Shanghai` | 容器业务时区（与定时任务、盐场和批处理活动窗保持一致） |

生成随机密钥：

```bash
# Linux / macOS / Git Bash
openssl rand -hex 32
```

```powershell
# Windows PowerShell（使用 CSPRNG 生成 64 位十六进制密钥）
$b = New-Object byte[] 32
$r = [Security.Cryptography.RandomNumberGenerator]::Create()
try { $r.GetBytes($b) } finally { $r.Dispose() }
[BitConverter]::ToString($b).Replace('-', '').ToLowerInvariant()
```

### 3. 启动与初始化

```bash
docker compose -f docker-compose.ghcr.yml pull
docker compose -f docker-compose.ghcr.yml up -d

# 检查状态与健康接口
docker compose -f docker-compose.ghcr.yml ps
curl http://127.0.0.1:8080/api/health
```

浏览器打开 `http://127.0.0.1:8080`，进入「注册」创建首个账号（密码 12–128 位）。默认 `ALLOW_REGISTER` 留空时，首个账号创建成功后即不再允许公开注册；如需额外明确锁定，可将 `.env` 中 `# ALLOW_REGISTER=false` 取消注释后执行 `up -d` 让 api 容器重建生效。**不要在首个账号创建前设置 `ALLOW_REGISTER=false`。**

### 4. 升级与回滚

升级前务必备份数据卷（见第六节）：

```bash
# 修改 .env 中 XYZW_VERSION=新版本号后：
docker compose -f docker-compose.ghcr.yml pull
docker compose -f docker-compose.ghcr.yml up -d
```

回滚：把 `XYZW_VERSION` 改回旧版本号，再执行相同的 `pull` + `up -d`。**重要兼容提示**：`v2.1.0` 的 `kv` 联合主键本身兼容 `v2.0.x`（`b6f4882`），但**密码哈希会在新注册或成功登录时单向升级为 `pbkdf2-sha512$210000$<hex>`**，旧版 `b6f4882` 无法校验新格式哈希。因此一旦有任何用户在 `v2.1.0` 登录或注册过，直接回滚镜像会导致这些账号无法登录，必须同时恢复升级前备份的数据库。

### 5. 日志与常用命令

```bash
docker compose -f docker-compose.ghcr.yml logs -f api
docker compose -f docker-compose.ghcr.yml restart api
docker compose -f docker-compose.ghcr.yml down        # 停止容器（保留 xyzw-data 数据卷）
```

---

## 三、方式 B：Docker 源码构建

```bash
git clone https://github.com/ZHANGNB6/xyzw-auto-script.git
cd xyzw-auto-script
cp .env.docker.example .env
# 编辑 .env 填入 JWT_SECRET
docker compose up -d --build
```

源码编排 `docker-compose.yml` 与预构建编排 `docker-compose.ghcr.yml` 默认都映射到 `127.0.0.1:8080`，不要同时启动两套以免端口冲突。镜像默认名为 `xyzw-auto-script-api:local` 与 `xyzw-auto-script-web:local`。

---

## 四、公网暴露：HTTPS 反向代理

公网服务器请保持 `WEB_BIND=127.0.0.1`，只在宿主机上由 Nginx/Caddy 对外提供 80/443。不要直接用裸 HTTP 暴露登录密码或 JWT。

Nginx 示例（前置假设 web 容器映射在宿主机 `127.0.0.1:8080`；`docker/nginx.compose.conf` 已包含 API 和 `/ws` 的必要转发头，因此外置 Nginx 只需把流量转给 8080 即可）：

```nginx
server {
    listen 80;
    server_name xyzw.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name xyzw.example.com;

    ssl_certificate     /etc/ssl/xyzw/fullchain.pem;
    ssl_certificate_key /etc/ssl/xyzw/privkey.pem;

    client_max_body_size 32m;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
    }
}
```

编排文件中已默认配置 `TRUST_PROXY=1`（信任 `web` 容器 Nginx 这一层代理）。**若像上例那样在宿主机再加一层 Nginx/Caddy，总共有两层代理，请务必在 `.env` 中设置 `TRUST_PROXY=2` 并重建 `api` 容器**，否则后端登录限流会把所有用户识别为宿主机反代 IP 而共享同一限流桶。若前后端分离部署在不同域名，后端可设置 `CORS_ORIGIN=https://你的前端域名`（逗号分隔多个来源），并确保 WebSocket `/ws` 地址可达。云服务器还需在安全组放行 443，不必放行 3001 或 8080。

---

## 五、方式 C：Windows 原生服务（`deploy.ps1`）

### 1. 架构与脚本参数

单个 Node 进程（NSSM 托管，服务名 `xyzw-web-helper`）同时提供后端 API、`/ws` 推送、定时任务和 `dist/` 静态站点，默认端口 `3001`。

| 参数 | 作用 |
|------|------|
| `-Pack` | 在开发机打包 ZIP（无需管理员），输出到项目上一级目录 `xyzw-web-helper-src.zip` |
| `-Setup` | 仅准备环境（Node 22、NSSM；只有带 `-OpenFirewall` 才加防火墙规则），不发布应用 |
| `-Install` | 发布并强制重新注册服务（改端口、改监听地址或改环境变量时使用；会生成新的 `JWT_SECRET`） |
| `-Port 3001` | 自定义监听端口（服务环境、健康检查随之变化） |
| `-OpenFirewall` | **显式开启局域网/外网监听**：新装/重装服务时 `HOST=0.0.0.0`，并创建名为 `xyzw-web-helper` 的防火墙入站规则 |
| `-ProjectDir <路径>` | 指定项目目录（默认脚本所在目录） |
| 无参数 | 智能发布：首次完整安装；已存在服务则更新构建与依赖后重启 |

### 2. 首次部署

开发机打包（可选，也可以直接在目标机 `git clone`）：

```powershell
.\deploy.ps1 -Pack
# 将上一级目录的 xyzw-web-helper-src.zip 拷到目标机并解压
```

目标机管理员 PowerShell（放在解压目录或克隆目录内）：

```powershell
Set-ExecutionPolicy -Scope Process Bypass -Force
.\deploy.ps1
```

脚本自动完成：

1. 检查 Node.js（需 `>= 22`，未安装时自动下载 `v22.23.2` x64 MSI 静默安装）和 NSSM（下载到 `C:\Tools\nssm`）。
2. `pnpm install --frozen-lockfile`（无 pnpm 时通过 `npx pnpm@10.19.0`）与前端构建 `dist/`。
3. 在临时目录用 `npm ci --ignore-scripts` 安装后端依赖，并从 npmmirror / GitHub Releases 下载匹配当前 Node ABI 的 `better-sqlite3` 预编译二进制，先验证能打开内存数据库，再短暂停服务原子替换 `node_modules`（失败自动回滚）。
4. 注册 NSSM 服务（开机自启、崩溃 5 秒后重启、日志按 10MB 轮转），自动生成 48 位随机 `JWT_SECRET`，默认写入 `HOST=127.0.0.1`。
5. 健康检查 `http://localhost:<Port>/api/health`（要求 `status=ok` 且 `ready=true`）。

> **老服务升级特别注意**：无 `-Install` 的日常更新只重启已有服务，不会重写服务环境变量。如果旧版本服务曾监听 `0.0.0.0` 或仍暴露防火墙端口，可运行 `.\deploy.ps1 -Install` 重新注册（会生成新的 `JWT_SECRET`，并会覆盖此前用 `nssm edit` 手动添加的 `ALLOW_REGISTER` 等额外环境变量，请提前记录），并用管理员 PowerShell 删除旧防火墙规则 `Remove-NetFirewallRule -DisplayName xyzw-web-helper`（确认不再需要后执行）。

浏览器访问 `http://localhost:3001`，注册首个账号（12–128 位密码）即可使用。

### 3. 修改 NSSM 环境变量（例如 `ALLOW_REGISTER`）

不要用只含单个变量的 `nssm set ... AppEnvironmentExtra`，那会覆盖原有 `JWT_SECRET` 等全部环境变量。推荐图形界面编辑：

```powershell
nssm edit xyzw-web-helper
# 在 Environment 标签页追加一行：ALLOW_REGISTER=false，保留原有 NODE_ENV / PORT / HOST / JWT_SECRET
nssm restart xyzw-web-helper
```

NSSM 服务没有设置 `ALLOW_REGISTER` 时，默认仅在数据库为空时允许注册首用户；创建首用户后已自动关闭公开注册。

### 4. 本地电脑自托管注意

- 锁屏/关显示器不影响服务运行；**Windows 睡眠/休眠会冻结进程并错过定时任务**（当前设计不做错过补跑），关机/重启后由 NSSM 自动拉起但错过的任务同样不补跑。建议将电源计划睡眠设为「从不」。
- 同一游戏账号不要同时在本机和云端服务器两边挂机，也不要一边在服务端跑云端任务、一边在浏览器本地跑批量任务，否则可能互相顶号。

### 5. 直接手动运行 Node（不用 NSSM）

```bash
cd server
npm ci
cd ..
npm run build

# Windows PowerShell（后端默认 HOST 是 0.0.0.0，本机自托管建议显式指定 127.0.0.1）
$env:HOST="127.0.0.1"; $env:PORT="3001"; $env:JWT_SECRET="替换为至少32位随机字符串"; node server/index.js
```

后端不会自动读取 `.env`；如需 `.env.server`，请使用 Node 22+ 的 `node --env-file=.env.server server/index.js`。

### 6. Windows 常见问题

| 现象 | 原因与处理 |
|------|-----------|
| `ERR_DLOPEN_FAILED ... NODE_MODULE_VERSION` | `better-sqlite3` 与 Node ABI 不匹配（Node 22=v127，Node 24=v137）。确认 `node -v` 为 22+，删除 `server\node_modules` 后重新运行 `.\deploy.ps1` |
| 服务状态 `Paused` / 启动即退出 | 查看 `server\logs\service-err.log` 尾部日志后执行 `nssm restart xyzw-web-helper`；常见原因是端口被占用或杀毒软件拦截 |
| 提示 `Cannot find package 'express'` | 上次依赖安装中断。删除 `server\node_modules` 后重新执行 `.\deploy.ps1`（脚本会在临时目录装齐再切换） |
| 外网访问不到 | 确认是否用了 `-OpenFirewall`（默认只听 `127.0.0.1`）；云服务器还需放行安全组入站端口。公网优先按第四节加 HTTPS 反代 |
| 定时任务到点没执行 | 检查服务是否在运行、机器是否睡眠过、任务是否启用及 cron 是否正确（调度固定 `Asia/Shanghai`） |

---

## 六、数据备份、恢复与路径

### 关键文件

| 路径 | 内容 |
|------|------|
| `server\data\xyzw.db`（Docker 中为 `/app/data/xyzw.db`） | 用户、密码哈希、Token、BIN、分组、KV 设置、定时任务与执行结果 |
| `server\data\.jwt_secret`（Docker 中为 `/app/data/.jwt_secret`） | 未显式设置 `JWT_SECRET` 时自动生成的 JWT 密钥；丢失会导致旧 JWT 失效（用户重登即可） |
| `server\logs\service-out.log` / `service-err.log` | NSSM 标准输出与错误日志 |

数据库启用了 SQLite WAL 模式，运行期间可能同时存在 `xyzw.db-wal` 和 `xyzw.db-shm`。为得到一致快照，**推荐先停止服务再复制整个 `data` 目录**：

```powershell
# Windows NSSM（推荐同时备份整个 data 目录，含 .jwt_secret）
nssm stop xyzw-web-helper
Copy-Item -Recurse -Force server\data "D:\backup\xyzw-data-$(Get-Date -Format yyyyMMdd-HHmmss)"
nssm start xyzw-web-helper
```

Docker 可用临时容器打包卷（先 `stop api` 再备份、备份后 `start api`）：

```bash
docker compose -f docker-compose.ghcr.yml stop api
docker run --rm -v xyzw_auto_script_xyzw-data:/data:ro -v "$PWD/backup":/backup alpine \
  tar czf /backup/xyzw-data-$(date +%Y%m%d-%H%M%S).tar.gz -C /data .
docker compose -f docker-compose.ghcr.yml start api
```

> 卷名前缀取决于项目目录名（Compose 默认用目录名作 project name），可用 `docker volume ls` 确认实际卷名。

### 直接查看数据库

用 DB Browser for SQLite / DBeaver 打开数据库副本即可。主要表：`users`（`password_hash` 为 PBKDF2 哈希）、`tokens`、`token_groups`、`bin_data`（BIN BLOB）、`scheduled_tasks`、`kv`（联合主键 `key + user_id`）。**不要手动修改表结构或直接改 `password_hash`**；删除用户也没有数据库外键级联，只删 `users` 行会留下孤儿 Token/任务记录，日常管理请通过页面删除对应账号与任务。

## 七、服务管理速查

```powershell
nssm status xyzw-web-helper
nssm restart xyzw-web-helper
nssm stop xyzw-web-helper
nssm start xyzw-web-helper
Invoke-RestMethod http://localhost:3001/api/health
```
