# 更新日志

本文件记录本仓库（`ZHANGNB6/xyzw-auto-script`）的重要版本变更。本项目基于 `w1249178256/xyzw_web_helper` 修改，早期上游历史记录附后以供对照。

## [2.1.0] - 2026-12-24

### 🔒 安全加固（重要升级建议）

- **多用户越权修复**：统一按 JWT 中的 `userId` 校验归属，修复跨用户连接/断开游戏连接、发送游戏指令、删除或读取 BIN、读取连接状态与角色缓存、每日任务和批量指令（`batch-send`）等接口的越权风险；资源不存在与非本人资源统一返回 `404`。
- **批量与任务二次防护**：批量发送混入任意非本人 `tokenIds` 时整批拒绝且不发送任何指令；定时任务创建/更新、手动执行、失败补跑、历史运行快照以及任务执行器均过滤非本人账号；越权修改/删除定时任务不会影响他人的调度器。
- **KV 存储隔离**：修复早期 SQLite `kv` 表以 `key` 作为全局主键导致不同用户同名设置互相覆盖的问题，启动时自动迁移为 `PRIMARY KEY (key, user_id)`。
- **盐场与强制在线隔离**：过滤启用名单与运行状态查询的用户归属，历史污染名单中的他人账号不再被连接或代发报名/在线指令；服务层同步增加归属校验。
- **认证与密码哈希升级**：密码改用 PBKDF2-SHA512（210,000 次迭代，随机盐，`password_hash` 存为带算法与迭代次数前缀的格式），旧 10,000 次迭代哈希在登录成功后自动无感升级；哈希比较改为常量时间比较，未知用户执行等价 dummy 计算以降低时序枚举风险。
- **JWT 健壮性**：校验 header `alg`/`typ`、签名常量时间比较、payload 类型与 `exp` 有效性，畸形 Token 不再触发未捕获异常；JWT 密钥持久化到 SQLite 数据目录 `.jwt_secret`（支持复用旧位置密钥），Docker 数据卷重启后不失效。
- **注册与限流**：明确 `ALLOW_REGISTER` 三态语义（`true`/`1` 开放、`false`/`0` 完全关闭、留空仅允许首用户注册）；注册流程串行化避免并发首用户竞态；新密码要求 12–128 位、用户名 2–20 字符；增加登录（默认 30 次/15 分钟，成功请求不占额度）和注册（默认 10 次/小时）内存限流并返回 `Retry-After`。
- **SSRF 与 WebSocket 地址防护**：新增 `server/lib/safeHttp.js`，限制 `sourceUrl` 为公网 HTTP(S)、`wsUrl` 默认仅允许公网 `wss://`，阻断内网/回环/链路本地/保留/IPv4-mapped/NAT64 内嵌私网地址和本地主机名，固定 DNS 解析结果防止 rebinding，手动有限重定向逐跳重新校验，并限制响应大小与超时。提供仅限可信单用户环境的显式例外开关 `ALLOW_PRIVATE_SOURCE_URL` 和 `ALLOW_INSECURE_WS`。
- **移除本地伪造认证与明文密码存储**：删除未接入服务端认证、会将明文密码写入 `localStorage` 的 `Register.vue`；移除旧 `stores/auth.js` 中无人调用但伪造成功并写明文 `registeredUsers` 的本地 `login`/`register` 方法，并在初始化时清理历史 `registeredUsers` 残留。`/register` 统一跳转 `/login?mode=register` 走服务端注册。
- **默认收紧网络暴露**：`deploy.ps1` 新装服务默认绑定 `127.0.0.1` 且不创建防火墙入站规则，只有显式传 `-OpenFirewall` 才绑定 `0.0.0.0` 并放行端口；Docker 编排默认端口映射绑定 `127.0.0.1:8080`；Nginx 转发 `Host`/`X-Real-IP`/`X-Forwarded-For`/`X-Forwarded-Proto` 头，支持配合 `TRUST_PROXY` 正确识别客户端 IP。

### ✨ 部署与发布改进

- 新增 `docker-compose.ghcr.yml`，直接使用 GHCR 预构建镜像，无需本地编译；强制要求设置 `JWT_SECRET`，支持通过 `XYZW_VERSION` 固定镜像版本。
- GHCR 镜像发布增加测试与构建门禁：只有后端 Node 测试、前端 Vitest 和生产构建全部通过才推送镜像；支持 `v*` 标签触发并发布 `2.1.0`、`2.1`、`v2.1.0` 等版本化标签。
- 新增独立的 `CI` GitHub Actions 工作流（PR、`main` 与 `v*` 标签触发），并加入 `deploy.ps1` PowerShell 语法解析检查。
- 根目录与 `server` 包版本统一为 `2.1.0`，补齐 `test:node`、`test:unit`、`test` 脚本。

### 🐛 测试与前端修复

- 修复 `usePWA` 未导出 `checkInstalled`/`stopUpdateCheck`、非挂载环境未同步初始离线状态的问题；测试 setup 中所有 `defineProperty` mock 改为 `configurable: true`，Vitest 全部通过（21/21）。
- 修复「云端任务」登录框对老用户短密码（8–11 位）也强制拦截无法登录的问题，现仅注册时校验 12–128 位。
- 定时任务更新改为白名单字段与 `settings` 部分合并；兼容旧任务快照补跑时的账号归属过滤。
- 修复 Apex 赛程规则与面板时间显示依赖宿主机本地时区的问题：日期零点、时钟校准、周一零点及界面时间统一按北京时间（UTC+8，无夏令时）计算，消除 UTC 容器/服务器或海外时区下助威与竞猜窗口偏移 8 小时的错误。

### 📚 文档修正

- 重写 README、DEPLOY、USAGE 与本更新日志：修正克隆地址、Node/pnpm 版本、JWT 存储时长与关闭浏览器行为、`password_hash` 列名、PBKDF2 算法、KV 联合主键、全局登录门禁、`ALLOW_REGISTER` 初始化顺序与 SSRF 例外说明，移除不存在的桌面文档链接和矛盾的版本号记录。

### ⬆️ 从旧版本升级注意事项

1. **先备份再升级**：停止服务后备份 `server/data/`（或 Docker 卷 `xyzw-data`，含 `xyzw.db`、`xyzw.db-wal`、`xyzw.db-shm` 和 `.jwt_secret`）。首次启动会自动迁移 `kv` 表主键结构。
2. **容器镜像版本对齐**：将 Compose 同目录 `.env`（由 `.env.docker.example` 复制）中的 `XYZW_VERSION` 改为 `2.1.0` 后执行 `docker compose -f docker-compose.ghcr.yml pull && docker compose -f docker-compose.ghcr.yml up -d`。请确保 `JWT_SECRET` 已显式配置且不要频繁变动。
3. **旧 Windows 服务收紧监听地址**：历史版本 `deploy.ps1` 注册的服务可能绑定在 `0.0.0.0` 且带旧防火墙规则。升级后可执行 `.\deploy.ps1 -Install` 重新注册（会生成新的 `JWT_SECRET`，所有网页端用户需重新登录），或手动通过 `nssm edit xyzw-web-helper` 将 `HOST` 改为 `127.0.0.1`；不再需要的防火墙规则请自行在防火墙设置中删除。
4. **重新登录与密码**：升级后建议所有用户重新登录一次（旧密码哈希会在成功登录时自动升级，原密码可继续使用）。

---

## 历史记录说明

> 以下 `2.0.0` 与 `1.x` 条目沿用自上游早期纯前端分支的历史记录，其中“完全移除用户认证”“纯本地无需后端”描述的是当时的上游纯前端形态，**不适用于当前包含 `server/` 后端与 JWT 登录的版本**。

## [2.0.0] - 2024-01-20（上游历史记录）

- 重构 Token 管理系统，支持 Base64 Token 导入与可视化多角色管理。
- 当时上游移除了后端用户认证流程，改为本地存储与基于游戏 Token 的使用方式。
- WebSocket 连接管理与批量操作、响应式 Token 界面。

## [1.x.x]（上游历史记录）

- 基于用户认证的传统系统与 API 接口依赖的数据管理、游戏角色 CRUD 与日常任务功能。
