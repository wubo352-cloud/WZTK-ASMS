# WZTK-ASMS-P0-001-R1 交付记录

## 范围

从固定基线 `f94e880fd2b63a83e5bea503a62e69f9dca7d22f` 创建 Phase 0 响应式 monorepo 骨架。交付根 npm workspace、NestJS 健康接口、React 初始化页、共享健康契约、复用配置、Prisma 7.10.0/MySQL 根配置、Compose 描述、CI 和开发文档。

本任务未实现认证、授权、用户、项目、日报、问题、Dashboard、附件或任何其他业务功能，也未创建业务模型、Migration、模拟业务数据、PWA Service Worker、部署自动化或云资源。

## 变更文件

最终变更清单以 `git diff --name-status main...HEAD` 和 Draft PR 为准，按以下区域组织：

- 根工作区与质量：根配置、锁文件、Compose、CI、README；
- API：NestJS 启动、环境校验、健康模块及集成测试；
- Web：单一响应式初始化页、Axios 健康检查、组件测试及样式；
- 共享包与数据工具：健康契约、共享 TypeScript 配置、Prisma 7.10.0 根配置和空 schema；
- 文档与证据：ADR、本地开发指南、本记录和三档截图。

## 命令与结果

R2 在干净安装后完成全套复验，结果如下。

| 命令                           | 结果                                              |
| ------------------------------ | ------------------------------------------------- |
| `npm ci`                       | PASS；安装 1040 个包，审计 0 个漏洞               |
| `npm run format:check`         | PASS                                              |
| `npm run lint`                 | PASS                                              |
| `npm run type-check`           | PASS；contracts、api、web                         |
| `npm test`                     | PASS；API 1 项、Web 2 项                          |
| `npm run build`                | PASS                                              |
| `npm run prisma:validate`      | PASS；Prisma CLI 7.10.0，空 MySQL schema 有效     |
| `npm audit --audit-level=high` | PASS；0 个漏洞                                    |
| `git diff --check`             | PASS                                              |
| `docker compose config`        | NOT RUN；执行机器无 `docker` 命令，未安装系统软件 |

## 响应式证据

- 手机 `390x844`：`docs/delivery/evidence/WZTK-ASMS-P0-001-R1/phone-390x844.png`
- 平板 `768x1024`：`docs/delivery/evidence/WZTK-ASMS-P0-001-R1/tablet-768x1024.png`
- 电脑 `1440x900`：`docs/delivery/evidence/WZTK-ASMS-P0-001-R1/desktop-1440x900.png`

真实浏览器结果：

| 视口       | `clientWidth` / `scrollWidth` | 卡片重叠 | API 状态 | 布局结果                    |
| ---------- | ----------------------------- | -------- | -------- | --------------------------- |
| `390x844`  | `390 / 390`                   | 无       | 正常     | 单列移动布局                |
| `768x1024` | `768 / 768`                   | 无       | 正常     | 弹性紧凑双卡布局            |
| `1440x900` | `1440 / 1440`                 | 无       | 正常     | `280px` 左侧区 + 桌面工作区 |

R2 将页脚颜色从 `#738198` 调整为 `#59677a`；相对 `#eef3f8` 的 WCAG 对比度由约 `3.53:1` 提升至约 `5.16:1`。三档截图均已刷新，像素尺寸与文件名一致。

三档均显示 API 成功状态，无横向溢出、重叠或控件裁切，并共用同一代码与路由。失败态重试按钮在 `390x844` 下为约 `100.8x44px`，键盘聚焦后匹配 `:focus-visible`，显示约 `2.67px` 橙色实线轮廓与约 `2.67px` 偏移。页面不包含虚构业务数据。

## R2 修订验证

- Prisma 与 `dotenv` 均固定为稳定精确版本；`prisma --version` 解析为 `7.10.0`，根 `prisma.config.ts` 负责读取 `DATABASE_URL`，schema 仍无 generator、业务模型或 Migration。
- 根 `npm run dev` 启动 Web 时执行 `vite --host 127.0.0.1`；系统监听检查显示 `5173` 端口只绑定 `127.0.0.1`。
- `npm run dev:web:lan` 是显式局域网入口，文档要求仅在可信网络使用并配置防火墙与 CORS。

## Git

- 分支：`feature/p0-responsive-scaffold`
- 最终提交：在 Draft PR 正文中记录精确 head SHA，避免交付文件产生自引用提交值。

## 已知限制

- Phase 0 的健康显示为非权威连接状态，不包含数据库就绪检查或业务状态。
- Docker 若在执行机器上不可用，Compose 仅做静态描述，不安装 Docker。
- PWA 安装能力只作为未来 HTTPS 部署后的浏览器能力说明；本任务没有 Service Worker 或原生包装。
- 当前 Jest 工具链仍可能在 `npm ci` 中报告传递依赖 `inflight` 和 `glob` 的弃用警告；`npm audit --audit-level=high` 是共享安全门禁，R2 不更换测试框架。

## 下一建议任务

由项目经理审查 Draft PR 和交付证据后，再通过新的固定基线 `READY` 任务授权下一小步。执行窗口不自行标记 Ready 或合并。
