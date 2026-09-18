# 本地开发指南

## 前置条件

- Node.js `24.x`（仓库 `.nvmrc` 和 `engines` 已固定主版本）
- npm `11` 或更高版本
- Git
- 可选：Docker Compose（本任务不安装 Docker）

## 环境变量

将根目录 `.env.example` 复制为 `.env`，仅使用本地开发值。以下配置由 API 启动时校验：

- `PORT`：API 端口，示例为 `3000`；
- `CORS_ORIGIN`：允许的 Web 来源，示例为 `http://localhost:5173`；
- `DATABASE_URL`：MySQL 连接 URL；API 运行时必须提供该值；
- `JWT_ACCESS_SECRET`：访问令牌签名密钥，至少 32 个字符；
- `REFRESH_TOKEN_SECRET`：刷新令牌哈希密钥，至少 32 个字符，必须与访问令牌密钥不同；
- `ACCESS_TOKEN_TTL_SECONDS`：访问令牌有效期，默认 `900` 秒；
- `REFRESH_TOKEN_TTL_SECONDS`：刷新令牌有效期，默认 `604800` 秒；
- `COOKIE_SECURE`：本地 HTTP 开发为 `false`；生产 HTTPS 必须为 `true`。

`.env`、密钥、上传目录、依赖、构建产物和覆盖率输出均被 Git 忽略。

## 安装与启动

从根目录执行：

```bash
npm ci
npm run dev
```

也可以分开启动：

```bash
npm run dev:api
npm run dev:web
```

默认端口：

- Web：`5173`
- API：`3000`
- MySQL：`3306`

## P3 本地试用初始化

本地 MySQL 健康后，从根目录执行：

```bash
npm run local:prepare
npm run dev
```

`local:prepare` 先运行已提交的 Migration，再幂等 upsert 虚构的本地试用数据。浏览器打开 <http://127.0.0.1:5173>。试用账号为：

先确认本地 MySQL 已监听 `.env` 中的端口（默认 `3306`），再运行初始化命令。种子脚本只接受 `localhost`、`127.0.0.1` 或 `::1`，防止将公开的试用账号写入远程数据库。API 启动时会实际查询 MySQL；如果数据库不可用，API 启动失败，而不是让健康检查误报正常。只启动 Web 或只看到健康页面，不代表登录链路可用。

- `admin.local`（系统管理员）
- `supervisor.local`（售后主管）
- `manager.local`（项目经理）
- `engineer.local`（工程师）
- `executive.local`（公司高层）

统一初始密码：`ChangeMeLocalOnly!2026`。它是公开记录在仓库中的本地试用凭据，只能用于虚构试用数据，绝不能复用于生产或真实数据环境。

停止 API/Web 时，在对应终端按 `Ctrl+C`。若通过 Compose 启动 MySQL，执行 `docker compose down` 可停止容器且保留命名数据卷；不得使用 `-v`，除非明确决定删除本地试用数据。

正常启动时，Web 开发服务器仅绑定 `127.0.0.1:5173`，并将 `/api` 代理到 API。健康检查位于 `GET /api/v1/health`。

## 可选实体手机 LAN 测试

只有需要实体手机访问开发页面时，才在两个终端中显式运行：

```bash
npm run dev:api
npm run dev:web:lan
```

警告：`dev:web:lan` 绑定 `0.0.0.0`，会把 Vite 开发服务器和 `/api` 代理暴露给本地网络。仅在可信局域网中短时使用，并在测试后立即停止。此命令不提供 HTTPS、安全边界或生产部署能力。

## 质量命令

```bash
npm run format:check
npm run lint
npm run type-check
npm test
npm run build
npm run prisma:validate
npm run prisma:generate
git diff --check
```

Prisma 7 使用根 `prisma.config.ts` 指向 `prisma/schema.prisma`，并将 Migration 路径固定为 `prisma/migrations`。P2 开始生成 Prisma Client，输出位于 `node_modules/@prisma/client`，不提交生成产物。`prisma.config.ts` 在缺少 `.env` 时使用非秘密本地 MySQL 占位 URL，以保证 `npm ci` 后的 Prisma postinstall/generate 可运行；API 启动仍由 NestJS 配置校验强制要求真实 `DATABASE_URL`。

## P2 Auth runtime

P2 提供认证运行时基础：

- `POST /api/v1/auth/login`：请求体包含 `login_name` 和 `password`。`login_name` 字段值可以匹配员工编号或登录名，不能匹配手机号；
- `POST /api/v1/auth/refresh`：读取 HttpOnly refresh cookie，验证 `user_sessions.refresh_token_hash`，撤销旧 session 并创建新 session；
- `POST /api/v1/auth/logout`：撤销当前 refresh session 并清除 cookie；
- `GET /api/v1/users/me`：需要 Bearer access token，服务端重新加载用户、角色和状态。

本地 `COOKIE_SECURE=false` 时 refresh cookie 使用 `HttpOnly + SameSite=Lax`。生产 HTTPS 应设置 `COOKIE_SECURE=true`，此时 cookie 使用 `HttpOnly + Secure + SameSite=Strict`。

当前自动化测试通过 mocked repository 覆盖认证行为；MySQL-backed 集成测试留待后续任务授权。

## P2 Authorization and project data scope

P2-002 提供可供后续业务控制器调用的服务端授权基础：

- `AuthorizationService` 使用稳定权限码检查五个 V1 主角色的功能权限；
- `RequirePermission` 与 `PermissionGuard` 从已认证的 `request.user` 读取主角色，未认证返回 `UNAUTHORIZED`，已认证但无权限返回 `FORBIDDEN`；
- `ProjectDataScopeService` 对单个项目执行读取或管理范围判断，也能生成供未来列表接口使用的 Prisma 查询过滤器；
- 项目软删除、成员软删除、尚未生效或已经结束的成员关系均不会授予访问权；
- 项目经理可读取其负责或参与的项目，但只有 `projects.manager_id` 指向本人时才能管理；工程师只能读取有效参与项目；公司高层只有全局读取范围。

授权测试使用 mocked repository，不需要本地 MySQL。此基础层尚未应用到未实现的项目、日报、问题或 Dashboard 路由，也不包含权限管理界面、权限种子数据或业务 CRUD。

## 可选 MySQL 8.4

如果本机已有 Docker，请先在 `.env` 中设置本地密码，再运行：

```bash
docker compose config
docker compose up -d mysql
```

如果 `docker` 命令不可用，可使用机器上已经安装的 MySQL 8 服务并配置 `DATABASE_URL`。如果 Docker、`mysql` 客户端和本地 MySQL 服务均不存在，跳过持久化运行验证并在交付记录中标为 `BLOCKED_BY_LOCAL_MYSQL_UNAVAILABLE`。不要为此任务安装 Docker、MySQL 或其他系统软件。
