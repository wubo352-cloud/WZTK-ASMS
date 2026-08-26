import type { HealthResponse } from '@wztk/contracts';
import { useCallback, useEffect, useState } from 'react';

import { fetchApiHealth } from '../shared/api/health';

type HealthState =
  | { kind: 'loading' }
  | { kind: 'success'; data: HealthResponse }
  | { kind: 'failure' };

export function InitializationPage() {
  const [health, setHealth] = useState<HealthState>({ kind: 'loading' });

  const checkHealth = useCallback(async () => {
    setHealth({ kind: 'loading' });

    try {
      const data = await fetchApiHealth();
      setHealth({ kind: 'success', data });
    } catch {
      setHealth({ kind: 'failure' });
    }
  }, []);

  useEffect(() => {
    void checkHealth();
  }, [checkHealth]);

  return (
    <div className="app-shell">
      <aside className="shell-rail" aria-label="应用标识">
        <div className="brand-mark" aria-hidden="true">
          W
        </div>
        <div className="brand-copy">
          <span className="brand-name">WZTK-ASMS</span>
          <span className="brand-phase">Phase 0</span>
        </div>
        <span className="foundation-tag">响应式基础</span>
      </aside>

      <main className="shell-main">
        <header className="page-header">
          <p className="eyebrow">WZTK After Service Management System</p>
          <h1>工程基础已就绪</h1>
          <p className="intro">
            手机、平板与电脑浏览器共享同一套代码、路由与 API 契约。
          </p>
        </header>

        <section className="status-grid" aria-label="Phase 0 初始化状态">
          <article className="status-card status-card--primary">
            <div className="card-heading">
              <span className="card-label">当前阶段</span>
              <span className="phase-badge">P0</span>
            </div>
            <h2>Responsive scaffold</h2>
            <p>
              当前仅包含工程结构与连接检查，不包含登录、项目、日报、问题或
              Dashboard 等业务功能。
            </p>
          </article>

          <article className="status-card health-card">
            <div className="card-heading">
              <span className="card-label">API 健康状态</span>
              <span
                className={`health-dot health-dot--${health.kind}`}
                aria-hidden="true"
              />
            </div>

            <div className="health-result" aria-live="polite">
              {health.kind === 'loading' && (
                <>
                  <h2>正在检查连接</h2>
                  <p>正在读取非权威的本地 API 健康状态…</p>
                </>
              )}

              {health.kind === 'success' && (
                <>
                  <h2>API 连接正常</h2>
                  <p>
                    服务 <code>{health.data.service}</code> 返回{' '}
                    <code>{health.data.status}</code>。
                  </p>
                </>
              )}

              {health.kind === 'failure' && (
                <>
                  <h2>API 暂时不可用</h2>
                  <p>此状态仅用于连接检查，不代表任何业务数据或业务判断。</p>
                  <button type="button" onClick={() => void checkHealth()}>
                    重新检查
                  </button>
                </>
              )}
            </div>
          </article>
        </section>

        <footer className="shell-footer">
          <span>单一响应式 Web 应用</span>
          <span aria-hidden="true">·</span>
          <span>浏览器访问</span>
          <span aria-hidden="true">·</span>
          <span>无业务模拟数据</span>
        </footer>
      </main>
    </div>
  );
}
