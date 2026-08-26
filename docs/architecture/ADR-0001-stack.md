# ADR-0001: Phase 0 技术栈与响应式边界

- 状态：Accepted
- 日期：2026-08-25
- 任务：WZTK-ASMS-P0-001-R1

## 决策

采用 Node.js 24 LTS 和 npm workspaces 组织模块化单体仓库：

- `apps/web`：React 19、TypeScript、Vite、React Router、Axios；
- `apps/api`：NestJS、TypeScript，REST API 全局前缀 `/api/v1`；
- `packages/contracts`：仅保存前后端共同使用的稳定健康响应契约；
- `packages/config`：复用 TypeScript 严格模式配置；
- Prisma 7.10.0 通过根 `prisma.config.ts` 读取 `DATABASE_URL` 并连接 MySQL 8.4；本阶段不定义 generator、业务模型或 Migration；
- API 使用 Jest/Supertest，Web 使用 Vitest/React Testing Library；
- ESLint、Prettier、严格 TypeScript 和 GitHub Actions 作为质量门禁。

## 响应式要求

手机、平板和电脑浏览器使用同一应用、同一路由、同一校验规则和同一 API：

- 小于 `768px`：移动端单列结构，为后续底部导航保留布局能力；
- `768px–1199px`：弹性紧凑结构；
- 不小于 `1200px`：带左侧区域的桌面工作区结构。

桌面端是浏览器访问，以及未来在 HTTPS 部署后由浏览器提供的可选 PWA 安装入口；不是 Electron、Windows `.exe` 或第二套前端。

正常 Web 开发服务器仅绑定 `127.0.0.1`。实体手机局域网测试必须使用明确的 opt-in 命令，且只在可信局域网短时运行，因为该模式会暴露 Vite 开发代理。

## 当前边界

Phase 0 只交付工程骨架、确定性健康接口和非权威健康状态显示。明确排除：认证、授权、用户、客户、项目、日报、问题、Dashboard 指标、附件、通知、AI、离线同步、PWA Service Worker、原生打包、部署自动化和云资源。

## 后果

后续模块可在一致的前后端结构、共享契约、质量门禁和三档响应式布局上小步增加。任何业务规则、数据模型或部署能力仍需独立 `READY` 任务授权。
