import type {
  CreateDailyReportRequest,
  DailyReportSummary,
  IssueSummary,
  ProjectDetail,
  ReportWorkType,
} from '@wztk/contracts';
import { isAxiosError } from 'axios';
import { type FormEvent, useId, useRef, useState } from 'react';

import { createReport, errorMessage } from '../shared/api/client';
import { createRequestId } from './request-id';

const workLabels: Record<ReportWorkType, string> = {
  ONSITE: '现场',
  REMOTE: '远程',
  TRAVEL: '出差',
  SUPPORT: '支持',
  OTHER: '其他',
};
const shanghaiDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

type SubmitIntent = 'report' | 'issue';

interface DraftFields {
  stageId: string;
  date: string;
  workType: ReportWorkType;
  progress: string;
  content: string;
  tomorrowPlan: string;
  customerFeedback: string;
  problemFlag: boolean;
  issueIds: readonly string[];
}

interface Draft {
  id: string;
  fields: DraftFields;
  pending?: SubmitIntent;
}

interface DailyReportFormProps {
  project: ProjectDetail;
  userId: string;
  issues: readonly IssueSummary[];
  lastReport?: DailyReportSummary;
  onCreated: (report: DailyReportSummary) => void;
  onStartIssue?: (report: DailyReportSummary) => void;
}

export function DailyReportForm({
  project,
  userId,
  issues,
  lastReport,
  onCreated,
  onStartIssue,
}: DailyReportFormProps) {
  const key = ['wztk-asms', 'daily-report', 'v1', userId, project.id]
    .map(encodeURIComponent)
    .join(':');
  const [initial] = useState(() => loadDraft(key));
  const [draft, setDraft] = useState(initial.draft);
  const [canPersist, setCanPersist] = useState(initial.available);
  const [open, setOpen] = useState(Boolean(initial.draft?.pending));
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);
  const formId = useId();
  const statusId = useId();

  const fields = draft?.fields ?? initialFields(project);
  const pending = draft?.pending;
  const unavailableStage =
    fields.stageId &&
    !project.stages.some((stage) => stage.id === fields.stageId);
  const selectableIssues = issues.filter(
    (issue) => issue.project_id === project.id,
  );
  const unavailableIssues = fields.issueIds.filter(
    (id) => !selectableIssues.some((issue) => issue.id === id),
  );
  const showIssues = fields.problemFlag || fields.issueIds.length > 0;

  function save(next: Draft) {
    setDraft(next);
    setCanPersist(storeDraft(key, next));
  }

  function changeField<K extends keyof DraftFields>(
    name: K,
    value: DraftFields[K],
  ) {
    save({
      id: draft?.id ?? createRequestId(),
      fields: { ...fields, [name]: value },
    });
    setError('');
  }

  function toggleIssue(id: string, checked: boolean) {
    changeField(
      'issueIds',
      checked
        ? [...fields.issueIds, id]
        : fields.issueIds.filter((value) => value !== id),
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const selected = (event.nativeEvent as SubmitEvent).submitter?.getAttribute(
      'value',
    );
    const intent = pending ?? (selected === 'issue' ? 'issue' : 'report');
    if (!pending && (unavailableStage || unavailableIssues.length > 0)) {
      setError('请更新已失效的项目阶段或问题后再提交。');
      return;
    }

    const next = {
      id: draft?.id ?? createRequestId(),
      fields,
      pending: intent,
    };
    const payload: CreateDailyReportRequest = {
      project_id: project.id,
      stage_id: fields.stageId,
      report_date: fields.date,
      work_type: fields.workType,
      content: fields.content.trim(),
      ...(fields.progress !== ''
        ? { progress_percent: Number(fields.progress) }
        : {}),
      problem_flag:
        fields.problemFlag || intent === 'issue' || fields.issueIds.length > 0,
      ...(fields.customerFeedback.trim()
        ? { customer_feedback: fields.customerFeedback.trim() }
        : {}),
      tomorrow_plan: fields.tomorrowPlan.trim(),
      ...(fields.issueIds.length > 0 ? { issue_ids: fields.issueIds } : {}),
      client_request_id: next.id,
    };
    inFlight.current = true;
    setSubmitting(true);
    setError('');
    save(next);

    let report: DailyReportSummary;
    try {
      report = await createReport(project.id, payload);
    } catch (caught) {
      const status = isAxiosError(caught) ? caught.response?.status : undefined;
      if (status === 400 || status === 409 || status === 422) {
        save({ id: createRequestId(), fields });
      }
      setError(errorMessage(caught));
      return;
    } finally {
      setSubmitting(false);
      inFlight.current = false;
    }

    setCanPersist(clearDraft(key, next.id));
    setDraft(undefined);
    setOpen(false);
    onCreated(report);
    if (intent === 'issue') onStartIssue?.(report);
  }

  return (
    <div className="inline-create">
      <button
        aria-controls={formId}
        aria-expanded={open}
        className="button-secondary"
        disabled={submitting}
        type="button"
        onClick={() => setOpen(!open)}
      >
        {open ? '收起日报' : draft ? '继续填写日报' : '+ 新建日报'}
      </button>
      {(open || draft) && (
        <p className="muted" id={statusId} role="status">
          {submitting
            ? '正在提交日报…'
            : pending
              ? '上次提交结果待确认。请重试同一份日报。'
              : draft && canPersist
                ? '草稿已保存在此设备。'
                : !canPersist
                  ? '浏览器无法保存草稿。请在离开页面前提交。'
                  : null}
        </p>
      )}
      {open && (
        <form
          aria-describedby={statusId}
          className="stack-form compact-form"
          id={formId}
          onSubmit={(event) => void submit(event)}
        >
          <label>
            项目阶段
            <select
              name="stage_id"
              required
              disabled={Boolean(pending)}
              value={fields.stageId}
              onChange={(event) => changeField('stageId', event.target.value)}
            >
              <option value="">请选择阶段</option>
              {unavailableStage && (
                <option value={fields.stageId}>已失效的阶段</option>
              )}
              {project.stages.map((stage) => (
                <option value={stage.id} key={stage.id}>
                  {stage.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            日期
            <input
              type="date"
              name="report_date"
              required
              disabled={Boolean(pending)}
              value={fields.date}
              onChange={(event) => changeField('date', event.target.value)}
            />
          </label>
          <label>
            工作类型
            <select
              name="work_type"
              disabled={Boolean(pending)}
              value={fields.workType}
              onChange={(event) =>
                changeField('workType', event.target.value as ReportWorkType)
              }
            >
              {Object.entries(workLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            完成进度
            <input
              type="number"
              name="progress_percent"
              min="0"
              max="100"
              inputMode="numeric"
              placeholder="选填，0–100"
              disabled={Boolean(pending)}
              value={fields.progress}
              onChange={(event) => changeField('progress', event.target.value)}
            />
          </label>
          <label>
            今日工作
            <textarea
              name="content"
              rows={3}
              maxLength={10000}
              required
              disabled={Boolean(pending)}
              value={fields.content}
              onChange={(event) => changeField('content', event.target.value)}
            />
          </label>
          {!pending && !fields.content && lastReport?.tomorrow_plan && (
            <button
              className="button-secondary"
              type="button"
              onClick={() => changeField('content', lastReport.tomorrow_plan)}
            >
              将上一份的明日计划带入今日工作
            </button>
          )}
          <label>
            明日计划
            <textarea
              name="tomorrow_plan"
              rows={2}
              maxLength={10000}
              required
              disabled={Boolean(pending)}
              value={fields.tomorrowPlan}
              onChange={(event) =>
                changeField('tomorrowPlan', event.target.value)
              }
            />
          </label>
          <label>
            客户反馈
            <textarea
              name="customer_feedback"
              rows={2}
              maxLength={10000}
              placeholder="选填"
              disabled={Boolean(pending)}
              value={fields.customerFeedback}
              onChange={(event) =>
                changeField('customerFeedback', event.target.value)
              }
            />
          </label>
          <label className="check-label">
            <input
              type="checkbox"
              name="problem_flag"
              disabled={Boolean(pending) || fields.issueIds.length > 0}
              checked={fields.problemFlag || fields.issueIds.length > 0}
              onChange={(event) =>
                changeField('problemFlag', event.target.checked)
              }
            />
            存在问题
          </label>
          {showIssues && (
            <details open={unavailableIssues.length > 0 || undefined}>
              <summary>
                关联本项目已有问题（已选 {fields.issueIds.length} 项）
              </summary>
              {selectableIssues.length === 0 &&
                unavailableIssues.length === 0 && (
                  <p className="muted">本项目暂无可关联的问题。</p>
                )}
              {unavailableIssues.map((id) => (
                <label className="check-label" key={id}>
                  <input
                    type="checkbox"
                    checked
                    disabled={Boolean(pending)}
                    onChange={(event) => toggleIssue(id, event.target.checked)}
                  />
                  已失效的问题，请取消关联
                </label>
              ))}
              {selectableIssues.map((issue) => {
                const checked = fields.issueIds.includes(issue.id);
                return (
                  <label className="check-label" key={issue.id}>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={
                        Boolean(pending) ||
                        (!checked && fields.issueIds.length >= 50)
                      }
                      onChange={(event) =>
                        toggleIssue(issue.id, event.target.checked)
                      }
                    />
                    <span>
                      {issue.issue_no} · {issue.title}
                    </span>
                  </label>
                );
              })}
            </details>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {pending !== 'issue' && (
            <button disabled={submitting} type="submit" value="report">
              提交日报
            </button>
          )}
          {onStartIssue &&
            (pending === 'issue' || (!pending && showIssues)) && (
              <button
                className="button-secondary"
                disabled={submitting}
                type="submit"
                value="issue"
              >
                提交日报并继续录入问题
              </button>
            )}
        </form>
      )}
    </div>
  );
}

function initialFields(project: ProjectDetail): DraftFields {
  const stage =
    project.stages.find(({ status }) => status === 'IN_PROGRESS') ??
    project.stages.find(({ status }) => status === 'BLOCKED') ??
    project.stages.find(({ status }) => status === 'TODO');
  return {
    stageId: stage?.id ?? project.stages[0]?.id ?? '',
    date: shanghaiDate.format(new Date()),
    workType: 'ONSITE',
    progress: '',
    content: '',
    tomorrowPlan: '',
    customerFeedback: '',
    problemFlag: false,
    issueIds: [],
  };
}

function loadDraft(key: string): { draft?: Draft; available: boolean } {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { available: true };
    const draft: unknown = JSON.parse(raw);
    return { draft: isDraft(draft) ? draft : undefined, available: true };
  } catch {
    return { available: false };
  }
}

function isDraft(value: unknown): value is Draft {
  if (!value || typeof value !== 'object') return false;
  const { id, fields, pending } = value as Partial<Draft>;
  return (
    typeof id === 'string' &&
    id.length > 0 &&
    id.length <= 80 &&
    Boolean(fields) &&
    (pending === undefined || pending === 'report' || pending === 'issue') &&
    typeof fields?.stageId === 'string' &&
    typeof fields.date === 'string' &&
    Object.hasOwn(workLabels, fields.workType) &&
    typeof fields.progress === 'string' &&
    typeof fields.content === 'string' &&
    typeof fields.tomorrowPlan === 'string' &&
    typeof fields.customerFeedback === 'string' &&
    typeof fields.problemFlag === 'boolean' &&
    Array.isArray(fields.issueIds) &&
    fields.issueIds.every((issueId) => typeof issueId === 'string')
  );
}

function storeDraft(key: string, draft: Draft): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

function clearDraft(key: string, id: string): boolean {
  try {
    const saved = loadDraft(key);
    if (saved.draft?.id === id) localStorage.removeItem(key);
    return saved.available;
  } catch {
    return false;
  }
}
