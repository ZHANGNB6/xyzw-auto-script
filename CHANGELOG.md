# 更新日志

本文件记录本仓库（`ZHANGNB6/xyzw-auto-script`）的重要版本变更。本项目基于 `w1249178256/xyzw_web_helper` 修改，早期上游历史记录附后以供对照。

## [2.1.1] - 2026-12-24

### 🔒 安全与可靠性补强（基于 v2.1.0 深度代码审查）

- **SSRF IPv6 与超时补全**：`server/lib/safeHttp.js` 补齐 `::/96`（IPv4-compatible）、`::ffff:0:0:0/96`、`0000::/8`、`64:ff9b:1::/48`、`2002::/16`、`fec0::/10`、`2001:2::/48`、`2001:10::/28`、`2001:20::/28` 拦截；`fetchJsonSafe` 统一向 `allowPrivate` 回调传入 `URL` 实例（每跳仅校验一次），并增加总墙钟超时防止慢速滴流拖死连接。
- **服务端 UTC+8 时区修复**：修复 `server/lib/legionWar/saltFieldService.js` 的 `inSaltWindow` 与 `server/lib/batch/connectionManager.js` 的活动窗口/当日零点/月度进度在 UTC 容器中偏移 8 小时导致盐场自动创地静默跳过的问题；`Dockerfile.api` 与 Compose 同步设置 `TZ=Asia/Shanghai`。
- **内部 KV 键与后台服务防护**：`server/routes/settings.js`（含批量读写接口）禁止直接读写删 `force-online-tokens`、`saltfield-enabled-tokens`、`push_level_state_v1` 与 `cloud-run:`/`cloud-runs:` 前缀并补全 `req.body` 校验；`ForceOnlineService.startPatrol()` 和 `PushLevelService.restoreFromDb()` 启动时二次校验 `db.getToken(id, userId)` 归属；`server/routes/pushLevel.js` 校验 `req.body` 与 `tokenId` 类型避免 SQLite 绑定 500。
- **实时推送恢复**：`PushService` 支持按 `targetUserId` 定向投递并校验 `userExists`，修复系统日志、盐场日志、强制在线日志、每日进度与任务完成通知在 `v2.1.0` 中被 `ownsAccount` 静默丢弃的问题。
- **代理头、默认抓包与并发竞态修复**：新增 `parseTrustProxy` 正确处理 `false`/`0`/`true`/整数跳数/CIDR，Compose 改用 `${TRUST_PROXY:-1}` 并在 `nginx.compose.conf` 透传已有 `X-Forwarded-Proto`；`rateLimit.js` 满键淘汰改用 `Map` 插入顺序 FIFO；`gameManager.js` 默认关闭 `PROTO_CAPTURE_CMDS`、增加 `connect()` 并发去重与删号钩子；`token.js` 在导入冲突、删号清理及 BIN 落盘前补全保护。
- **认证、SQLite 与前端 XSS 修复**：新增 `createAuthMiddleware(db)` 实时拒绝已删除用户的未过期 JWT，短 `JWT_SECRET` 与 `.jwt_secret` 读写失败增加日志告警；`passwords.js` 迭代次数收紧为 `/^\d+$/`；`db.js` 启用 `busy_timeout = 5000` 并修复 `DEFAULT ''` 与唯一临时迁移表名；`EnhancedSearch.vue` 移除未转义 `v-html` 改为纯文本分段渲染；`main.js` 启动时直接清理旧版 `registeredUsers` 残留。
- **部署与文档修正**：`deploy.ps1` 及文档中的 PowerShell 密钥生成改为 CSPRNG（`RandomNumberGenerator`），修正 Docker 示例文件为 `.env.docker.example`、修正 `VITE_API_BASE` 示例变量名、标注镜像当前仅含 `linux/amd64`、补充外置反代 `TRUST_PROXY=2` 与 `v2.1.x` 密码哈希升级后的回滚限制。

### ⬆️ 从 v2.1.0 升级到 v2.1.1

- 数据库结构与 `v2.1.0` 完全兼容，升级/在 `v2.1.0` 与 `v2.1.1` 之间回退无需迁移；若需回退至 `v2.0.x`（`b6f4882`），仍受 `password_hash` 单向升级限制，必须配合升级前备份恢复。
- 若服务器此前已生成 `/app/data/proto-capture.log`，升级后可手动删除释放空间。
- 若在 Compose `web` 容器前还叠加了宿主机 Nginx/Caddy，请在 `.env` 中设置 `TRUST_PROXY=2` 并重建 `api` 容器。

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
2. **容器镜像版本对齐**：将 Compose 同目录 `.env`（由 `.env.docker.example` 复制）中的 `XYZW_VERSION` 改为 `2.1.0` 后执行 `docker compose -f docker-compose.ghcr.yml pull && docker compose -f docker-compose.ghcr.yml up -d`。请确保 `JWT_SECRET` 已显式配置且不要频繁变动；若在容器前叠加宿主机反向代理，请将 `.env` 中的 `TRUST_PROXY` 设为 `2`。
3. **旧 Windows 服务收紧监听地址**：历史版本 `deploy.ps1` 注册的服务可能绑定在 `0.0.0.0` 且带旧防火墙规则。升级后可执行 `.\deploy.ps1 -Install` 重新注册（会生成新的 `JWT_SECRET`，所有网页端用户需重新登录），或手动通过 `nssm edit xyzw-web-helper` 将 `HOST` 改为 `127.0.0.1`；不再需要的防火墙规则请自行在防火墙设置中删除。
4. **重新登录、密码与回滚限制**：升级后建议所有用户重新登录一次（旧密码哈希会在成功登录时自动升级，原密码可继续使用）。注意：虽然 `kv` 联合主键迁移本身兼容 `v2.0.x`（`b6f4882`），但密码哈希升级为 `pbkdf2-sha512$210000$<hex>` 后不可逆——任何已在 `v2.1.0` 登录或注册过的账号无法在 `v2.0.x` 登录，回滚必须连同升级前数据库备份一起恢复。

---

## 历史记录说明

> 以下 `2.0.0` 与 `1.x` 条目沿用自上游早期纯前端分支的历史记录，其中“完全移除用户认证”“纯本地无需后端”描述的是当时的上游纯前端形态，**不适用于当前包含 `server/` 后端与 JWT 登录的版本**。

## [2.0.0] - 2024-01-20（上游历史记录）

- 重构 Token 管理系统，支持 Base64 Token 导入与可视化多角色管理。
- 当时上游移除了后端用户认证流程，改为本地存储与基于游戏 Token 的使用方式。
- WebSocket 连接管理与批量操作、响应式 Token 界面。

## [1.x.x]（上游历史记录）

- 基于用户认证的传统系统与 API 接口依赖的数据管理、游戏角色 CRUD 与日常任务功能。
