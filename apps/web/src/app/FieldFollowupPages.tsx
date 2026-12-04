import type {
  AcceptanceArchiveResponse,
  IssueCategory,
  IssueLesson,
  IssueLessonsResponse,
  IssueReminder,
  IssueReminderKind,
  MilestoneAcceptance,
  RiskLevel,
} from '@wztk/contracts';
import { type FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import {
  errorMessage,
  fetchAcceptanceArchive,
  fetchIssueLessons,
  fetchIssueReminders,
  markIssueReminderRead,
} from '../shared/api/client';
import { issueCategories } from './issue-labels';
import './field-followup.css';

const reminderLabels: Record<IssueReminderKind, string> = {
  ASSIGNED: '已分派给我',
  DUE_SOON: '即将到期',
  OVERDUE: '已逾期',
  VERIFY_FAILED: '复测退回',
  WAITING_VERIFICATION: '待确认验证',
  UNASSIGNED: '待分派',
};

const riskLabels: Record<RiskLevel, string> = {
  CRITICAL: '严重风险',
  HIGH: '高风险',
  MEDIUM: '中风险',
  LOW: '低风险',
  NONE: '无风险',
};

const shanghaiDateTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

function issuePath(projectId: string, issueId: string): string {
  const encodedIssueId = encodeURIComponent(issueId);
  return `/projects/${encodeURIComponent(projectId)}?issue=${encodedIssueId}#issue-${encodedIssueId}`;
}

export function FieldFollowupPage({
  onAssignmentRead,
}: {
  onAssignmentRead?: () => void;
}) {
  const [items, setItems] = useState<readonly IssueReminder[]>();
  const [onlyUnread, setOnlyUnread] = useState(true);
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [refreshCount, setRefreshCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let request: AbortController | undefined;

    async function refresh(background = false) {
      if (request || (background && document.hidden)) return;
      const controller = new AbortController();
      request = controller;
      try {
        const reminders = await fetchIssueReminders(controller.signal);
        if (controller.signal.aborted) return;
        setItems((current) => {
          const knownReads = new Map(
            current?.map(({ id, read_at }) => [id, read_at]),
          );
          return reminders.map((item) => {
            const readAt = knownReads.get(item.id);
            // An in-flight refresh can predate a successful mark-read request.
            return readAt && !item.read_at
              ? { ...item, read_at: readAt }
              : item;
          });
        });
      } catch (caught) {
        if (!controller.signal.aborted && !background) {
          setError(errorMessage(caught));
        }
      } finally {
        if (!controller.signal.aborted && !background) setLoading(false);
        if (request === controller) request = undefined;
      }
    }

    void refresh();
    const refreshIfVisible = () => void refresh(true);
    const interval = window.setInterval(refreshIfVisible, 45_000);
    window.addEventListener('focus', refreshIfVisible);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      request?.abort();
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshIfVisible);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [refreshCount]);

  const unread = items?.filter((item) => !item.read_at) ?? [];
  const visible = onlyUnread ? unread : (items ?? []);

  async function markRead({ id, kind }: IssueReminder) {
    setPending((ids) => new Set([...ids, id]));
    setError('');
    setNotice('');
    try {
      const { read_at } = await markIssueReminderRead(id);
      setItems((current) =>
        current?.map((item) => (item.id === id ? { ...item, read_at } : item)),
      );
      setNotice('提醒已标为已读。');
      if (kind === 'ASSIGNED') onAssignmentRead?.();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setPending((ids) => {
        const next = new Set(ids);
        next.delete(id);
        return next;
      });
    }
  }

  return (
    <>
      <header className="page-title">
        <h1>现场提醒</h1>
        <p>查看分派、到期和复测待办。已读状态只对本人有效。</p>
      </header>
      <section className="panel field-followup" aria-label="问题提醒">
        <div className="field-followup-toolbar">
          <label className="check-label">
            <input
              type="checkbox"
              checked={onlyUnread}
              onChange={(event) => setOnlyUnread(event.target.checked)}
            />
            仅看未读
          </label>
          <button
            type="button"
            className="button-secondary"
            disabled={loading || pending.size > 0}
            onClick={() => {
              setError('');
              setNotice('');
              setLoading(true);
              setRefreshCount((count) => count + 1);
            }}
          >
            刷新提醒
          </button>
        </div>
        <p role="status">
          {loading
            ? '正在读取提醒…'
            : items
              ? `未读 ${unread.length} 条，共 ${items.length} 条。${notice}`
              : ''}
        </p>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {!loading && items && !visible.length && (
          <p className="empty-state">
            {onlyUnread ? '当前没有未读提醒。' : '当前没有需要跟进的提醒。'}
          </p>
        )}
        <ul className="field-followup-list">
          {visible.map((item) => (
            <li key={item.id} className="field-followup-card">
              <div>
                <p className="field-followup-tags">
                  <strong>{reminderLabels[item.kind]}</strong>
                  <span
                    className={`risk-badge risk-${item.risk_level.toLowerCase()}`}
                  >
                    {riskLabels[item.risk_level]}
                  </span>
                </p>
                <h2>
                  <Link
                    to={
                      item.personal
                        ? `/assigned-issues/${encodeURIComponent(item.project_id)}/${encodeURIComponent(item.issue_id)}`
                        : issuePath(item.project_id, item.issue_id)
                    }
                  >
                    {item.title}
                  </Link>
                </h2>
                <p className="muted">
                  {item.project_name} · {item.issue_no}
                </p>
                <p>
                  {item.owner_name ? `负责人 ${item.owner_name}` : '尚未分派'}
                  {item.due_on && ` · 计划处理 ${item.due_on}`}
                </p>
              </div>
              <div className="field-followup-actions">
                {item.read_at ? (
                  <span className="muted">已读</span>
                ) : (
                  <button
                    type="button"
                    className="button-secondary"
                    aria-label={`${reminderLabels[item.kind]} ${item.issue_no} 标为已读`}
                    disabled={loading || pending.has(item.id)}
                    onClick={() => void markRead(item)}
                  >
                    {pending.has(item.id) ? '正在保存…' : '标为已读'}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

type ArchiveView = 'lessons' | 'acceptance';
type ArchiveResults =
  | { view: 'lessons'; response: IssueLessonsResponse }
  | { view: 'acceptance'; response: AcceptanceArchiveResponse };

export function IssueLessonsPage() {
  const [view, setView] = useState<ArchiveView>('lessons');
  const [keyword, setKeyword] = useState('');
  const [category, setCategory] = useState<IssueCategory | ''>('');
  const [filters, setFilters] = useState({
    keyword: '',
    category: '' as IssueCategory | '',
    page: 1,
  });
  const [results, setResults] = useState<ArchiveResults>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const request = new AbortController();
    const common = {
      keyword: filters.keyword || undefined,
      page: filters.page,
    };
    const pending: Promise<ArchiveResults> =
      view === 'lessons'
        ? fetchIssueLessons(
            { ...common, category: filters.category || undefined },
            request.signal,
          ).then((response) => ({ view: 'lessons', response }))
        : fetchAcceptanceArchive(common, request.signal).then((response) => ({
            view: 'acceptance',
            response,
          }));
    void pending
      .then((next) => {
        if (!request.signal.aborted) setResults(next);
      })
      .catch((caught: unknown) => {
        if (!request.signal.aborted) setError(errorMessage(caught));
      })
      .finally(() => {
        if (!request.signal.aborted) setLoading(false);
      });
    return () => request.abort();
  }, [filters, view]);

  function showPage(page: number) {
    setLoading(true);
    setError('');
    setResults(undefined);
    setFilters((current) => ({ ...current, page }));
  }

  function selectView(next: ArchiveView) {
    if (next === view) return;
    showPage(1);
    setView(next);
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError('');
    setResults(undefined);
    setFilters({ keyword: keyword.trim(), category, page: 1 });
  }

  const meta = results?.response.meta;
  const pages = meta ? Math.max(1, Math.ceil(meta.total / meta.page_size)) : 1;

  return (
    <>
      <header className="page-title">
        <h1>问题经验与验收留档</h1>
        <p>按故障现象查可见项目的复测记录，也可查已完成里程碑的验收依据。</p>
      </header>
      <section className="panel field-followup" aria-label="复盘与验收记录">
        <div
          className="field-followup-toolbar"
          role="group"
          aria-label="留档类型"
        >
          <button
            type="button"
            className="button-secondary"
            aria-pressed={view === 'lessons'}
            onClick={() => selectView('lessons')}
          >
            问题经验
          </button>
          <button
            type="button"
            className="button-secondary"
            aria-pressed={view === 'acceptance'}
            onClick={() => selectView('acceptance')}
          >
            里程碑验收
          </button>
        </div>
        <form
          className="field-archive-search"
          data-view={view}
          aria-label="筛选留档"
          onSubmit={search}
        >
          <label>
            关键词
            <input
              type="search"
              maxLength={120}
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder={
                view === 'lessons'
                  ? '问题编号、设备、工位、报警码或现象'
                  : '项目、阶段或验收依据'
              }
            />
          </label>
          {view === 'lessons' && (
            <label>
              问题类别
              <select
                value={category}
                onChange={(event) =>
                  setCategory(event.target.value as IssueCategory | '')
                }
              >
                <option value="">全部类别</option>
                {Object.entries(issueCategories).map(([value, label]) => (
                  <option value={value} key={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="submit">搜索</button>
        </form>
        <p role="status">
          {loading
            ? '正在读取留档…'
            : meta
              ? `共 ${meta.total} 条${view === 'lessons' ? '问题经验' : '验收记录'}。`
              : ''}
        </p>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {results && !results.response.data.length && (
          <p className="empty-state">没有符合当前条件的记录。</p>
        )}
        <ul className="field-followup-list">
          {results?.view === 'lessons' &&
            results.response.data.map((item) => (
              <LessonCard key={item.issue_id} item={item} />
            ))}
          {results?.view === 'acceptance' &&
            results.response.data.map((item) => (
              <AcceptanceCard key={item.stage_id} item={item} />
            ))}
        </ul>
        {meta && (pages > 1 || meta.page > 1) && (
          <div
            className="field-followup-toolbar"
            role="group"
            aria-label="留档分页"
          >
            <button
              type="button"
              className="button-secondary"
              disabled={meta.page <= 1}
              onClick={() => showPage(meta.page - 1)}
            >
              上一页
            </button>
            <span>
              第 {meta.page} / {pages} 页
            </span>
            <button
              type="button"
              className="button-secondary"
              disabled={meta.page >= pages}
              onClick={() => showPage(meta.page + 1)}
            >
              下一页
            </button>
          </div>
        )}
      </section>
    </>
  );
}

function LessonCard({ item }: { item: IssueLesson }) {
  return (
    <li className="field-archive-card">
      <h2>
        <Link to={issuePath(item.project_id, item.issue_id)}>{item.title}</Link>
      </h2>
      <p className="muted">
        {item.project_name} · {item.issue_no} · {issueCategories[item.category]}
        {item.equipment && ` · 设备 ${item.equipment}`}
        {item.station && ` · 工位 ${item.station}`}
        {item.alarm_code && ` · 报警码 ${item.alarm_code}`}
      </p>
      {item.closed_at && (
        <p>
          关闭时间 <LocalDateTime value={item.closed_at} />
        </p>
      )}
      <p className="field-archive-text">{item.description}</p>
      <details>
        <summary>查看原因、措施与验证结果</summary>
        <dl className="field-archive-record">
          {item.root_cause && (
            <>
              <dt>原因分析</dt>
              <dd>{item.root_cause}</dd>
            </>
          )}
          {item.solution && (
            <>
              <dt>改善措施</dt>
              <dd>{item.solution}</dd>
            </>
          )}
          <dt>验证结果</dt>
          <dd>{item.verification_result}</dd>
        </dl>
      </details>
    </li>
  );
}

function AcceptanceCard({ item }: { item: MilestoneAcceptance }) {
  return (
    <li className="field-archive-card">
      <h2>
        <Link
          to={`/projects/${encodeURIComponent(item.project_id)}#stage-${encodeURIComponent(item.stage_id)}`}
        >
          {item.stage_name}
        </Link>
      </h2>
      <p className="muted">
        {item.project_no} · {item.project_name}
        {item.owner_name && ` · 负责人 ${item.owner_name}`}
      </p>
      {item.completed_at && (
        <p>
          完成时间 <LocalDateTime value={item.completed_at} />
        </p>
      )}
      <dl className="field-archive-record">
        <dt>验收依据</dt>
        <dd>{item.acceptance_evidence}</dd>
      </dl>
    </li>
  );
}

function LocalDateTime({ value }: { value: string }) {
  return (
    <time dateTime={value}>{shanghaiDateTime.format(new Date(value))}</time>
  );
}
