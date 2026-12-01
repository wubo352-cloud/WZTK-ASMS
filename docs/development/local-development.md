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

## Windows 本机试用

在已经配置 Windows MySQL 服务的电脑上，先在 PowerShell 查看服务。

```powershell
Get-Service WZTKASMSMySQL84
```

状态应为 `Running`。已配置自动启动的服务通常随系统启动。若服务已停止，可以在有权限的 PowerShell 运行 `Start-Service WZTKASMSMySQL84`。

首次使用或更新后，在源码根目录执行 `npm ci` 和 `npm run build`。首次初始化试用数据库时，先确认 `.env` 指向本机的 `wztk_asms`，再运行 `npm run local:prepare`。它依次执行数据库迁移和试用种子。已有试用库以后续迁移为准，使用 `npm run db:migrate` 即可。重新运行种子会更新内置试用账号和基础记录，每次启动时无需执行。

```powershell
node scripts/start-local-trial.mjs
```

浏览器打开 <http://127.0.0.1:5173/>。API 和网页由一个进程提供，均通过该回环地址访问。启动器使用编译后的产物，只接受本机 MySQL 的 `wztk_asms` 数据库。应用启动时会查询 MySQL，启动失败时先看终端中的错误。可在另一个 PowerShell 窗口验证。

```powershell
Invoke-RestMethod http://127.0.0.1:5173/api/v1/health
```

返回 `status = ok` 后，可用以下账号走一遍试用流程。

- `admin.local`（系统管理员）
- `supervisor.local`（售后主管）
- `manager.local`（项目经理）
- `engineer.local`（工程师）
- `executive.local`（公司高层）

统一初始密码：`ChangeMeLocalOnly!2026`。它是公开记录在仓库中的本地试用凭据，只能用于虚构试用数据，绝不能复用于生产或真实数据环境。

停止应用时，在其终端按 `Ctrl+C`。如果端口 `5173` 已被占用，先检查并结束自己此前启动的试用或开发进程。若通过 Compose 启动 MySQL，`docker compose down` 会停止容器并保留数据卷。

使用 `npm run dev` 时，Vite 监听 `127.0.0.1:5173`，将 `/api` 代理到 `127.0.0.1:3000`。构建版与开发版应分开启动。

### 重跑本机验收

构建完成并初始化虚构试用库后，先停止自己运行中的应用进程，空出端口 `5173`。验收脚本会启动应用，创建一组编号为 `LOCAL-SMOKE-*` 的独立虚构记录，并重启应用检查项目、日报和问题状态是否保留。

```powershell
$env:WZTK_TRIAL_SMOKE_PASSWORD = Read-Host '请输入本机试用密码' -MaskInput
try {
  node scripts/smoke-local-trial.mjs
} finally {
  Remove-Item Env:\WZTK_TRIAL_SMOKE_PASSWORD
}
```

脚本会退出自己的应用进程，数据库会保留打印出的虚构验收项目编号。可重新启动应用，按该编号核对记录。

## 可选实体手机 LAN 测试

只有需要实体手机访问开发页面时，才在两个终端中显式运行：

```bash
npm run dev:api
npm run dev:web:lan
```

`dev:web:lan` 绑定 `0.0.0.0`，向局域网开放 Vite 开发服务器和 `/api` 代理。它适用于可信局域网中的页面布局检查。手机通过局域网 IP 访问 HTTP 时，浏览器可能禁用生成提交标识所需的 Web Crypto。真机完整提交流程请在 HTTPS 试用环境验收。

## 多人内部试用环境准备

多人试用需有公司指定的主机、内部域名及受信任的 HTTPS 证书。反向代理在应用同一主机上提供 `apps/web/dist`，将 `/api` 转发到监听回环地址的 Nest API，并为前端路由提供 `index.html` 回退。使用 `npm run build` 生成发布产物，在 `apps/api` 目录运行 `npm start`。应用环境中将 `CORS_ORIGIN` 设置为内部 HTTPS 地址，将 `COOKIE_SECURE` 设为 `true`，使用专用数据库和独立密钥。由主机的服务管理器负责应用启动与日志。

内部试用数据库单独运行 `db:migrate`，由运维发放实际账号并验证停用流程。虚构账号种子保留于本机试用数据库。变更前先备份 MySQL，保存上一版本的构建与配置副本。在隔离数据库上演练恢复备份、服务启动和回滚。备份应与应用主机分开存放，记录恢复日期及验证结果。

实际主机交付后，用售后主管完成项目、日报及问题流程，用工程师和只读账号验证权限，再从手机和电脑分别登录。带真实数据的试用须使用已经完成安全检查、独立验收和恢复演练的版本。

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

认证自动化测试使用模拟仓储验证会话逻辑。本机验收脚本另用真实 MySQL 验证登录、会话刷新和退出。

## P2 Authorization and project data scope

P2-002 建立的服务端授权已用于试用版业务接口。

- `AuthorizationService` 使用稳定权限码检查五个 V1 主角色的功能权限；
- `RequirePermission` 与 `PermissionGuard` 从已认证的 `request.user` 读取主角色，未认证返回 `UNAUTHORIZED`，已认证但无权限返回 `FORBIDDEN`；
- `ProjectDataScopeService` 对单个项目执行读取或管理范围判断，并为列表生成 Prisma 查询过滤器；
- 项目软删除、成员软删除、尚未生效或已经结束的成员关系均不会授予访问权；
- 项目经理可读取其负责或参与的项目，但只有 `projects.manager_id` 指向本人时才能管理；工程师只能读取有效参与项目；公司高层只有全局读取范围。

授权单元测试使用模拟仓储。本机验收通过真实接口核对工程师项目访问范围、问题关闭权限和高层只读权限。

## 可选 MySQL 8.4

如果本机已有 Docker，请先在 `.env` 中设置本地密码，再运行：

```bash
docker compose config
docker compose up -d mysql
```

如果没有 Docker，可使用已经安装的 MySQL 8 服务并配置 `DATABASE_URL`。试用启动器要求数据库先可用，并可从已构建的 API 连接。
