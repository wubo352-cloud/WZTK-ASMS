import type {
  DashboardAtRiskStage,
  DashboardSummary,
  DashboardWorkflowAttention,
  ProjectSummary,
} from '@wztk/contracts';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { errorMessage, fetchDashboard } from '../shared/api/client';
import './dashboard.css';

const projectStates = [
  { code: 'NORMAL', label: '正常', tone: 'green' },
  { code: 'RISK', label: '风险', tone: 'amber' },
  { code: 'ABNORMAL', label: '异常', tone: 'red' },
  { code: 'COMPLETED', label: '已完成', tone: 'blue' },
  { code: 'ARCHIVED', label: '已归档', tone: 'slate' },
] as const;

const issueStates = [
  { code: 'OPEN', label: '待分析', tone: 'red' },
  { code: 'ANALYZING', label: '分析中', tone: 'amber' },
  { code: 'RESOLVING', label: '处理中', tone: 'blue' },
  { code: 'VERIFYING', label: '待验证', tone: 'slate' },
  { code: 'CLOSED', label: '已关闭', tone: 'green' },
] as const;

const riskNames: Record<ProjectSummary['risk_level'], string> = {
  CRITICAL: '严重风险',
  HIGH: '高风险',
  MEDIUM: '中风险',
  LOW: '低风险',
  NONE: '无风险评级',
};

function projectPriority(project: ProjectSummary): number {
  if (project.risk_level === 'CRITICAL') return 0;
  if (project.status === 'ABNORMAL') return 1;
  if (project.risk_level === 'HIGH') return 2;
  return 3;
}

export function DashboardPage() {
  const [summary, setSummary] = useState<DashboardSummary>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    fetchDashboard(request.signal)
      .then((data) => {
        if (!request.signal.aborted) setSummary(data);
      })
      .catch((caught: unknown) => {
        if (!request.signal.aborted) {
          setSummary(undefined);
          setError(errorMessage(caught));
        }
      })
      .finally(() => {
        if (!request.signal.aborted) setLoading(false);
      });
    return () => request.abort();
  }, [revision]);

  function refresh() {
    setLoading(true);
    setError('');
    setRevision((value) => value + 1);
  }

  return (
    <section
      className="executive-dashboard"
      aria-labelledby="executive-dashboard-title"
    >
      <header className="executive-dashboard-heading">
        <div>
          <h1 id="executive-dashboard-title">经营看板</h1>
          {summary && (
            <p>
              业务日期{' '}
              <time dateTime={summary.business_date}>
                {summary.business_date}
              </time>{' '}
              · 北京时间
            </p>
          )}
        </div>
        <button
          type="button"
          className="button-secondary"
          onClick={refresh}
          disabled={loading}
        >
          {loading ? '正在更新…' : '刷新数据'}
        </button>
      </header>
      {error && (
        <div role="alert" className="error-banner">
          <strong>无法加载经营看板</strong>
          <span>{error}</span>
        </div>
      )}
      {loading && !summary && <p role="status">正在读取经营数据…</p>}
      {summary && <Overview summary={summary} />}
    </section>
  );
}

function Overview({ summary }: { summary: DashboardSummary }) {
  const attention = summary.risk_projects
    .filter(
      (project) =>
        project.status !== 'COMPLETED' && project.status !== 'ARCHIVED',
    )
    .sort(
      (a, b) =>
        projectPriority(a) - projectPriority(b) ||
        (a.planned_end_on ?? '9999').localeCompare(b.planned_end_on ?? '9999'),
    );
  const closedCount = summary.issue_status_counts.CLOSED;
  const issueCount = closedCount + summary.open_issue_total;
  const completion =
    issueCount === 0 ? undefined : Math.round((closedCount * 100) / issueCount);

  return (
    <>
      <dl className="executive-metrics" aria-label="经营指标">
        <OverviewMetric label="可见项目" count={summary.project_total} />
        <OverviewMetric
          label="需关注项目"
          count={attention.length}
          emphasis={attention.length > 0}
        />
        <OverviewMetric
          label="未关闭问题"
          count={summary.open_issue_total}
          emphasis={summary.open_issue_total > 0}
        />
        <OverviewMetric
          label="逾期任务"
          count={summary.overdue_task_total}
          emphasis={summary.overdue_task_total > 0}
        />
        <OverviewMetric label="今日日报" count={summary.today_report_total} />
      </dl>
      {summary.workflow_attention && (
        <ManagementAttention
          attention={summary.workflow_attention}
          openIssueTotal={summary.open_issue_total}
        />
      )}
      <div className="executive-grid">
        <section
          className="panel executive-card"
          aria-labelledby="executive-project-states"
        >
          <h2 id="executive-project-states">项目状态分布</h2>
          <Distribution
            rows={projectStates.map(({ code, label, tone }) => ({
              label,
              tone,
              count: summary.project_status_counts[code],
            }))}
            total={summary.project_total}
          />
        </section>
        <section
          className="panel executive-card"
          aria-labelledby="executive-issue-states"
        >
          <div className="executive-card-heading">
            <h2 id="executive-issue-states">问题处理进度</h2>
            {completion !== undefined && (
              <span className="executive-close-rate">关闭率 {completion}%</span>
            )}
          </div>
          <Distribution
            rows={issueStates.map(({ code, label, tone }) => ({
              label,
              tone,
              count: summary.issue_status_counts[code],
            }))}
            total={issueCount}
          />
          <Link to="/issues" className="executive-card-link">
            查看问题台账 →
          </Link>
        </section>
        <section
          className="panel executive-card"
          aria-labelledby="executive-attention"
        >
          <div className="executive-card-heading">
            <h2 id="executive-attention">重点关注项目</h2>
            {attention.length > 5 && <Link to="/projects">查看全部项目</Link>}
          </div>
          {attention.length === 0 ? (
            <p className="muted">暂无需要重点关注的在办项目。</p>
          ) : (
            <ul className="executive-attention-list">
              {attention.slice(0, 5).map((project) => (
                <li key={project.id}>
                  <Link to={`/projects/${project.id}`}>
                    <div>
                      <strong>{project.name}</strong>
                      <span>
                        {project.project_no}
                        {project.planned_end_on &&
                          ` · 计划完成 ${project.planned_end_on}`}
                      </span>
                    </div>
                    <span
                      className={`executive-attention-status ${project.status === 'ABNORMAL' || project.risk_level === 'CRITICAL' ? 'executive-attention-urgent' : ''}`}
                    >
                      {project.status === 'ABNORMAL'
                        ? '项目异常'
                        : project.status === 'RISK' &&
                            project.risk_level === 'NONE'
                          ? '项目有风险'
                          : riskNames[project.risk_level]}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section
          className="panel executive-card"
          aria-labelledby="executive-report-activity"
        >
          <div className="executive-card-heading">
            <h2 id="executive-report-activity">近7天日报</h2>
            <span className="muted">
              累计{' '}
              {summary.report_activity.reduce(
                (sum, day) => sum + day.report_total,
                0,
              )}{' '}
              份
            </span>
          </div>
          <ReportActivity days={summary.report_activity} />
        </section>
      </div>
    </>
  );
}

const stageRiskLabel: Record<DashboardAtRiskStage['reason'], string> = {
  BLOCKED: '受阻',
  OVERDUE: '已超计划',
  FORECAST_SLIP: '预计延期',
};

function ManagementAttention({
  attention,
  openIssueTotal,
}: {
  attention: DashboardWorkflowAttention;
  openIssueTotal: number;
}) {
  const queues = [
    { label: '未关闭问题', count: openIssueTotal, to: '/issues?queue=open' },
    {
      label: '逾期高风险问题',
      count: attention.overdue_high_risk_issue_total,
      to: '/issues?queue=overdue-high-risk',
    },
    {
      label: '待验证问题',
      count: attention.awaiting_verification_total,
      to: '/issues?status=VERIFYING',
    },
  ];
  return (
    <section
      className="panel executive-card executive-followup"
      aria-labelledby="executive-followup-title"
    >
      <h2 id="executive-followup-title">管理待办</h2>
      <ul className="executive-queue-links">
        {queues.map(({ label, count, to }) => (
          <li key={to}>
            <Link to={to}>
              <span>{label}</span>
              <strong>{count}</strong>
            </Link>
          </li>
        ))}
      </ul>
      <details className="executive-stage-risks">
        <summary>有风险的项目阶段（{attention.at_risk_stage_total}）</summary>
        {attention.at_risk_stages.length === 0 ? (
          <p className="muted">暂无受阻、逾期或预计延期的阶段。</p>
        ) : (
          <ul className="executive-attention-list">
            {attention.at_risk_stages.map((stage) => (
              <li key={stage.id}>
                <Link
                  to={
                    '/projects/' +
                    encodeURIComponent(stage.project_id) +
                    '#stage-' +
                    encodeURIComponent(stage.id)
                  }
                >
                  <div>
                    <strong>
                      {stage.project_name} · {stage.name}
                    </strong>
                    <span>
                      {[
                        stage.project_no,
                        stage.owner_display_name,
                        stage.planned_end_on &&
                          '原计划 ' + stage.planned_end_on,
                        stage.expected_end_on &&
                          '预计 ' + stage.expected_end_on,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                    {stage.blocker && (
                      <span className="executive-stage-blocker">
                        {stage.blocker}
                      </span>
                    )}
                  </div>
                  <span
                    className={
                      'executive-attention-status' +
                      (stage.reason === 'BLOCKED'
                        ? ' executive-attention-urgent'
                        : '')
                    }
                  >
                    {stageRiskLabel[stage.reason]}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </details>
    </section>
  );
}

function OverviewMetric({
  label,
  count,
  emphasis = false,
}: {
  label: string;
  count: number;
  emphasis?: boolean;
}) {
  return (
    <div
      className={
        emphasis
          ? 'executive-metric executive-metric-attention'
          : 'executive-metric'
      }
    >
      <dt>{label}</dt>
      <dd>{count}</dd>
    </div>
  );
}

function Distribution({
  rows,
  total,
}: {
  rows: readonly { label: string; tone: string; count: number }[];
  total: number;
}) {
  return (
    <dl className="executive-distribution">
      {rows.map(({ label, count, tone }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            <span className="executive-bar-track" aria-hidden="true">
              <span
                className={`executive-bar-${tone}`}
                style={{ width: `${total === 0 ? 0 : (count * 100) / total}%` }}
              />
            </span>
            <strong>{count}</strong>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function ReportActivity({
  days,
}: {
  days: DashboardSummary['report_activity'];
}) {
  const max = Math.max(1, ...days.map(({ report_total }) => report_total));
  return (
    <ul className="executive-report-chart" aria-label="最近七天每日报告数量">
      {days.map(({ business_date, report_total }, index) => (
        <li
          key={business_date}
          className={
            index === days.length - 1 ? 'executive-report-today' : undefined
          }
          aria-label={`${business_date}，${report_total} 份`}
        >
          <div className="executive-report-column" aria-hidden="true">
            <strong>{report_total}</strong>
            <span style={{ height: `${(report_total * 100) / max}%` }} />
          </div>
          <time dateTime={business_date}>{business_date.slice(5)}</time>
        </li>
      ))}
    </ul>
  );
}
