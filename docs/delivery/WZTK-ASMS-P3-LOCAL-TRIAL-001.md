# WZTK-ASMS P3 本地浏览器试用交付记录

## 控制信息

- 任务：`WZTK-ASMS-P3-LOCAL-TRIAL-001`
- 基线：`main@8889dca990e8c48f90c08b4e6ccbd27596390138`
- 分支：`feature/p3-local-trial-001`
- 交付方式：新建 Draft PR 至 `main`，保持 Draft、不得合并
- 数据边界：仅虚构的本地试用数据；未导入真实客户数据、未部署公网

## 本地试用范围

同一个响应式 Web 提供以下最小闭环：

`登录 -> 项目列表 -> 项目详情 -> 日报创建/列表 -> 问题创建/列表/流转 -> Dashboard`

Web 调用真实 NestJS API 契约；API 使用现有访问令牌、权限守卫、项目数据范围服务和 Prisma/MySQL 持久化实现。布局验收使用拦截的虚构 API 响应，仅证明三个视口的页面布局，不替代 MySQL 运行验收。

## 启动方式

1. 安装 Node.js 24、npm 11，并执行 `npm ci`。
2. 将 `.env.example` 复制为 `.env`，设置本地 MySQL URL、数据库密码和两个至少 32 字符的随机令牌密钥；不得提交 `.env`。
3. Docker 可用时运行 `docker compose up -d mysql`；否则使用已经安装的 MySQL 8 服务。
4. 执行 `npm run local:prepare`（Migration + 幂等试用种子）。
5. 执行 `npm run dev`。
6. 打开 <http://127.0.0.1:5173>；API 健康地址为 <http://localhost:3000/api/v1/health>。
7. 终端按 `Ctrl+C` 停止 API/Web；Compose MySQL 用 `docker compose down` 停止并保留数据卷。

本次执行机已配置自动启动的 Windows 服务 `WZTKASMSMySQL84`。重启电脑后，若数据库未运行，可在 PowerShell 执行 `Start-Service WZTKASMSMySQL84`；在仓库根目录执行 `npm run dev` 即可重新启动 API/Web。数据库已有 Migration 与种子数据，不必每次重复初始化；若需确认配置可执行 `npm run local:prepare`。数据目录不应随意删除。

本地虚构账号：`admin.local`、`supervisor.local`、`manager.local`、`engineer.local`、`executive.local`。统一初始密码为 `ChangeMeLocalOnly!2026`，绝不能用于生产或真实数据环境。

## API 与安全边界

- 项目列表/详情：服务端按主角色和有效成员关系过滤。
- 日报和问题读取：要求对应读权限及项目读取范围。
- 日报和问题写入：项目经理必须是项目负责人；工程师必须是有效项目成员；售后主管具有全局售后范围；公司高层只读。
- 问题流转：遵守单向最小状态机与乐观版本检查，并写入问题日志。
- 最终关闭：仅项目负责人角色的项目经理或售后主管可执行；工程师和系统管理员均不可绕过业务规则。
- 重开：仅售后主管可执行且必须填写原因；Web 本轮不暴露重开入口。
- 软删除项目、成员、日报和问题不会用于授予访问或返回幂等成功。

自动化证据：

- 项目经理不能写入仅以成员身份参与的项目；
- 工程师不能读取无关项目；
- 公司高层不能创建问题或管理日报；
- 项目经理、售后主管可最终关闭，工程师不可最终关闭；仅售后主管可重开。

## 响应式证据

证据目录：`docs/delivery/evidence/WZTK-ASMS-P3-LOCAL-TRIAL-001/`

| 视口     |                         文档宽度 | 横向溢出 | 被裁剪操作 | 本地试用标识 |
| -------- | -------------------------------: | -------- | ---------- | ------------ |
| 390x844  |                              390 | 否       | 无         | 可见         |
| 768x1024 |  753（浏览器滚动条占用其余宽度） | 否       | 无         | 可见         |
| 1440x900 | 1425（浏览器滚动条占用其余宽度） | 否       | 无         | 可见         |

截图覆盖项目详情、日报入口、问题入口和流转操作。颜色使用深色正文、白色卡片和高对比状态色；人工查看未发现重叠或不可读文字。`responsive-metrics.json` 明确将证据模式标记为 `mock-assisted-layout-only`。

## 运行环境与验证

执行机结果：

- `docker --version`：`NOT AVAILABLE`
- 2026-09-18 首次交付时，MySQL 客户端和服务均不可用，持久化验收曾标记为 `BLOCKED_BY_LOCAL_MYSQL_UNAVAILABLE`。
- 业主随后明确授权直接处理数据库运行环境。本机通过官方 Winget 包安装 MySQL 8.4.9，新增自动启动的 `WZTKASMSMySQL84` 服务，数据库仅监听 `127.0.0.1:3306`，数据目录为 `D:\WZTK-ASMS-local-runtime\mysql84\data`。API 的 `3000` 端口另设入站阻断规则，实测本机回环健康检查仍可用。
- `npm run db:migrate` 成功应用 `20260827000000_p1_contract_baseline`；`npm run db:seed` 连续两次成功。只使用虚构的本地试用数据，没有导入真实客户资料。
- 真实浏览器以 `manager.local` 登录后，已看到两个项目、项目详情、日报创建及列表、问题创建和 `OPEN → ANALYZING → RESOLVING → VERIFYING → CLOSED` 流转、Dashboard 实际汇总。项目经理参与但不负责的项目写入、工程师读取无关项目、公司高层创建问题、工程师最终关闭问题均由真实 API 返回 `403`。
- 本次发现并修复项目经理 Dashboard 权限与种子数据不一致，以及日报/问题表单成功写入后误报失败的问题。工程师无 Dashboard 权限，Web 不再展示该入口；服务端拒绝仍是最终控制。

静态、单元和构建验证在提交前全部执行；最终命令和结果记录在 Draft PR 正文。浏览器布局证据由 `node scripts/capture-responsive-evidence.mjs` 可重复生成。

### 2026-09-18 试用登录故障修复

- 用户在试用登录时收到“请求失败，请检查本地 API 与数据库是否已启动”。复查发现原依赖安装未生成 Prisma Client 时 API 无法启动；生成后，Prisma 7 的 MySQL 运行时仍缺少必需的 driver adapter。现为 API 和种子脚本配置 `@prisma/adapter-mariadb`，并让 `db:seed` 自行生成 Client。
- `localhost` 数据库地址在本机曾解析为 `::1`；驱动配置现归一到 `127.0.0.1`，与现有本机试用数据库端口映射一致。API 启动时执行只读查询，避免数据库未连接却返回健康检查 200。种子脚本拒绝非本机地址，以免公开试用凭据写入远程库。
- 该修复提交最初完成时仍无本地数据库，API 缺库启动失败已实测。之后业主另行明确授权安装 MySQL；实际迁移、种子与浏览器验收结果记录在下方“运行环境与验证”中。

## 首个可用内部发布门禁评估

状态：**待独立验收，未宣称达到**。

持久化 MySQL 支持的代表性流程已在本机通过，但这不是项目经理对精确提交与安全边界的独立验收。本交付仍保持 Draft PR，不使用 `First usable internal release candidate reached` 标题或表述。

最近下一步：项目经理复核本次真实运行证据、精确提交的自动化与 CI 结果及本地启动/恢复方式，再决定是否发出首个可用内部版本门禁通知。

## 已知限制

- 本次完成了项目经理代表性浏览器流程和四类真实权限拒绝；尚需项目经理独立验收，不将本地试用视为生产上线。
- 本轮不包含附件、通知、AI、外部集成、原生应用、Electron、高级报表或生产部署。
- 访问令牌仅保存在浏览器内存中；刷新令牌继续使用 HttpOnly Cookie。
- 本地试用种子凭据公开且仅用于虚构数据，生产环境必须使用独立初始化与密钥管理流程。
