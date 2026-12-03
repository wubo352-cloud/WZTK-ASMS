import type { IssueStatus, IssueWeeklyReport } from '@wztk/contracts';
import { useEffect, useId, useRef, useState } from 'react';

import { errorMessage, fetchIssueWeeklyReport } from '../shared/api/client';
import { issueStatuses } from './issue-register-labels';
import {
  buildIssueWeeklySheets,
  selectedWeeklyRows,
  weeklyCounts,
} from './issue-weekly-data';
import {
  type IssueWeeklyDownload,
  prepareIssueWeeklyDownload,
} from './issue-weekly-xlsx';

function sixDaysBefore(today: string): string {
  const date = new Date(`${today}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 6);
  return date.toISOString().slice(0, 10);
}

export function IssueWeeklyPanel({
  today,
  projectId,
}: {
  today: string;
  projectId: string;
}) {
  const [start, setStart] = useState(() => sixDaysBefore(today));
  const [end, setEnd] = useState(today);
  const [report, setReport] = useState<IssueWeeklyReport>();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [closingStatus, setClosingStatus] = useState<IssueStatus | ''>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController>(null);
  useEffect(() => () => request.current?.abort(), []);
  const displayedReport =
    report?.start === start && report.end === end ? report : undefined;
  const rows = displayedReport
    ? selectedWeeklyRows(displayedReport, selected, closingStatus)
    : [];
  const totals = weeklyCounts(rows);

  async function load() {
    const controller = new AbortController();
    request.current?.abort();
    request.current = controller;
    setReport(undefined);
    setError('');
    setLoading(true);
    try {
      const next = await fetchIssueWeeklyReport(start, end, controller.signal);
      if (controller.signal.aborted) return;
      setSelected(
        new Set(
          next.projects.some((project) => project.id === projectId)
            ? [projectId]
            : [],
        ),
      );
      setClosingStatus('');
      setReport(next);
    } catch (caught) {
      if (!controller.signal.aborted) setError(errorMessage(caught));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  return (
    <details className="issue-export-panel issue-weekly-panel">
      <summary>问题周报与 Excel 导出</summary>
      <form
        className="issue-weekly-controls"
        onSubmit={(event) => {
          event.preventDefault();
          void load();
        }}
      >
        <label>
          周报开始日期
          <input
            type="date"
            required
            value={start}
            max={end || today}
            disabled={loading}
            onChange={(event) => {
              setStart(event.target.value);
              setError('');
            }}
          />
        </label>
        <label>
          周报结束日期
          <input
            type="date"
            required
            value={end}
            min={start}
            max={today}
            disabled={loading}
            onChange={(event) => {
              setEnd(event.target.value);
              setError('');
            }}
          />
        </label>
        <button type="submit" disabled={loading}>
          {loading ? '正在计算…' : '生成周报预览'}
        </button>
      </form>
      <p>
        按北京时间统计，含开始日和结束日。关闭和重开按实际动作次数计，期末状态按结束日的记录计算。周报使用这里的项目与期末状态选择。
      </p>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {displayedReport && (
        <>
          {displayedReport.projects.length > 0 ? (
            <>
              <div className="issue-export-actions">
                <button
                  type="button"
                  className="button-secondary button-small"
                  onClick={() =>
                    setSelected(
                      new Set(displayedReport.projects.map(({ id }) => id)),
                    )
                  }
                >
                  勾选全部周报项目
                </button>
                <button
                  type="button"
                  className="button-secondary button-small"
                  onClick={() => setSelected(new Set())}
                  disabled={!selected.size}
                >
                  清空周报项目
                </button>
              </div>
              <div
                role="group"
                aria-label="周报项目"
                className="issue-export-options"
              >
                {displayedReport.projects.map((project) => (
                  <label key={project.id}>
                    <input
                      type="checkbox"
                      checked={selected.has(project.id)}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        setSelected((previous) => {
                          const next = new Set(previous);
                          if (checked) next.add(project.id);
                          else next.delete(project.id);
                          return next;
                        });
                      }}
                    />
                    <span>
                      {project.project_no} · {project.name}
                    </span>
                  </label>
                ))}
              </div>
            </>
          ) : (
            <p>暂无可查看的项目。</p>
          )}
          <label className="issue-weekly-status">
            期末状态
            <select
              value={closingStatus}
              onChange={(event) =>
                setClosingStatus(event.target.value as IssueStatus | '')
              }
            >
              <option value="">全部期末状态</option>
              {Object.entries(issueStatuses).map(([value, label]) => (
                <option value={value} key={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {selected.size > 0 && (
            <>
              <p role="status">
                期初未关闭 {totals.opening} · 新提报 {totals.created} · 重开{' '}
                {totals.reopened} 次 · 关闭 {totals.closed} 次 · 期末未关闭{' '}
                {totals.closing}
              </p>
              {rows.length > 0 && (
                <div className="issue-weekly-preview">
                  <table>
                    <caption>部分明细预览（共 {rows.length} 条）</caption>
                    <thead>
                      <tr>
                        <th scope="col">问题</th>
                        <th scope="col">初报状态</th>
                        <th scope="col">期末状态</th>
                        <th scope="col">当前状态</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.slice(0, 10).map((row) => (
                        <tr key={row.id}>
                          <th scope="row">
                            {row.issue_no} · {row.title}
                          </th>
                          <td>{issueStatuses[row.initial_status]}</td>
                          <td>{issueStatuses[row.closing_status]}</td>
                          <td>{issueStatuses[row.status]}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {rows.some((row) => row.legacy_history) && (
                <p>部分旧记录缺少完整流转历史，相关行按可用记录推算。</p>
              )}
            </>
          )}
          {selected.size > 0 ? (
            <WeeklyDownload
              report={displayedReport}
              projectIds={selected}
              closingStatus={closingStatus}
            />
          ) : (
            <p>勾选周报项目后即可下载。</p>
          )}
        </>
      )}
    </details>
  );
}

interface DownloadOptions {
  readonly report: IssueWeeklyReport;
  readonly projectIds: ReadonlySet<string>;
  readonly closingStatus: IssueStatus | '';
}

function WeeklyDownload({
  report,
  projectIds,
  closingStatus,
}: DownloadOptions) {
  const [prepared, setPrepared] = useState<
    DownloadOptions & { file?: IssueWeeklyDownload }
  >();
  const instructionId = useId();

  useEffect(() => {
    let file: IssueWeeklyDownload | undefined;
    try {
      file = prepareIssueWeeklyDownload(
        `问题周报-${report.start}-${report.end}.xlsx`,
        buildIssueWeeklySheets(report, projectIds, closingStatus),
      );
    } catch {
      // Keep the preview available if this browser cannot prepare a file.
    }
    setPrepared({ report, projectIds, closingStatus, file });
    return () => file?.release();
  }, [report, projectIds, closingStatus]);

  if (
    prepared?.report !== report ||
    prepared.projectIds !== projectIds ||
    prepared.closingStatus !== closingStatus
  ) {
    return <p role="status">正在准备周报文件…</p>;
  }

  const file = prepared.file;
  if (!file) {
    return (
      <p role="alert" className="form-error">
        当前浏览器无法准备 Excel 文件，请用系统浏览器打开此页面后重试。
      </p>
    );
  }

  return (
    <>
      <div className="issue-export-actions">
        <a
          className="project-create-link"
          href={file.url}
          download={file.filename}
          aria-describedby={instructionId}
          onClick={file.retain}
          onAuxClick={file.retain}
        >
          下载周报 XLSX
        </a>
        <a
          href={file.url}
          target="_blank"
          rel="noopener"
          aria-describedby={instructionId}
          onClick={file.retain}
          onAuxClick={file.retain}
        >
          打开文件或另存为
        </a>
      </div>
      <p id={instructionId}>
        若手机打开了预览，请使用浏览器的分享或另存为功能保存。应用内浏览器无法保存时，可在系统浏览器中打开本页重试。
      </p>
    </>
  );
}
