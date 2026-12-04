import type { IssueRegisterRow } from '@wztk/contracts';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { errorMessage, fetchIssueRegister } from '../shared/api/client';
import { issueCategories } from './issue-labels';
import { downloadIssueRegisterCsv } from './issue-register-export';
import {
  formatIssueDateTime as formatDateTime,
  issueRisks as risks,
  issueStatuses as statuses,
  shanghaiDate,
} from './issue-register-labels';
import { IssueWeeklyPanel } from './IssueWeeklyPanel';
import './issue-register-queue.css';

const pageSize = 25;
const emptyValue = '—';
const quickFilters = [
  { value: 'all', label: '全部' },
  { value: 'mine', label: '我的待处理' },
  { value: 'unassigned', label: '未分派' },
  { value: 'today', label: '今日到期' },
  { value: 'overdue', label: '已逾期' },
  { value: 'verifying', label: '待验证' },
  { value: 'open', label: '全部未关闭', drilldown: true },
  { value: 'overdue-high-risk', label: '高风险逾期', drilldown: true },
] as const;

type QuickFilter = (typeof quickFilters)[number]['value'];
type DateBasis = 'discovered' | 'closed';

function matchesQuickFilter(
  row: IssueRegisterRow,
  filter: QuickFilter,
  userId: string,
  today: string,
): boolean {
  if (filter === 'all') return true;
  if (row.status === 'CLOSED') return false;

  switch (filter) {
    case 'open':
      return true;
    case 'mine':
      return row.owner_id === userId;
    case 'unassigned':
      return !row.owner_id && !row.owner_name;
    case 'today':
      return row.due_on === today;
    case 'overdue':
      return row.due_on !== undefined && row.due_on < today;
    case 'overdue-high-risk':
      return (
        row.due_on !== undefined &&
        row.due_on < today &&
        (row.risk_level === 'HIGH' || row.risk_level === 'CRITICAL')
      );
    case 'verifying':
      return row.status === 'VERIFYING';
  }
}

function matchesDateRange(
  row: IssueRegisterRow,
  basis: DateBasis,
  start: string,
  end: string,
): boolean {
  if (!start && !end) return true;
  const eventDates =
    basis === 'discovered'
      ? [row.discovered_at]
      : [
          ...(row.closed_events_at ?? []),
          ...(row.closed_at ? [row.closed_at] : []),
        ];
  return eventDates.some((event) => {
    const date = shanghaiDate(event);
    return (!start || date >= start) && (!end || date <= end);
  });
}

function ownerKey(row: IssueRegisterRow): string {
  return row.owner_id ?? (row.owner_name ? `name:${row.owner_name}` : '');
}

function issuePath(row: IssueRegisterRow): string {
  const issueId = encodeURIComponent(row.id);
  return `/projects/${encodeURIComponent(row.project_id)}?issue=${issueId}#issue-${issueId}`;
}

function exportRows(rows: readonly IssueRegisterRow[]) {
  return [
    [
      '项目编号',
      '项目名称',
      '问题编号',
      '问题标题',
      '问题现象',
      '类别',
      '风险',
      '状态',
      '记录人',
      '负责人',
      '发现时间（北京时间）',
      '计划处理日期',
      '关闭时间（北京时间）',
      '最近更新（北京时间）',
      '原因分析',
      '改善措施',
      '最近验证结果',
      '告警码',
      '设备',
      '工位',
    ],
    ...rows.map((row) => [
      row.project_no,
      row.project_name,
      row.issue_no,
      row.title,
      row.description,
      issueCategories[row.category],
      risks[row.risk_level],
      statuses[row.status],
      row.reporter_name ?? '',
      row.owner_name ?? '',
      formatDateTime(row.discovered_at),
      row.due_on ?? '',
      formatDateTime(row.closed_at),
      formatDateTime(row.updated_at),
      row.root_cause ?? '',
      row.solution ?? '',
      row.verification_result ?? '',
      row.alarm_code ?? '',
      row.equipment ?? '',
      row.station ?? '',
    ]),
  ];
}

export function IssueRegister({ userId }: { userId: string }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const projectId = searchParams.get('project') ?? '';
  const quickFilter =
    quickFilters.find(({ value }) => value === searchParams.get('queue'))
      ?.value ?? 'all';
  const rawStatus = searchParams.get('status') ?? '';
  const status =
    rawStatus === 'UNCLOSED' || Object.hasOwn(statuses, rawStatus)
      ? rawStatus
      : '';
  const [rows, setRows] = useState<readonly IssueRegisterRow[]>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [keyword, setKeyword] = useState('');
  const [risk, setRisk] = useState('');
  const [category, setCategory] = useState('');
  const [owner, setOwner] = useState('');
  const [equipment, setEquipment] = useState('');
  const [station, setStation] = useState('');
  const [dateBasis, setDateBasis] = useState<DateBasis>('discovered');
  const [dateStart, setDateStart] = useState('');
  const [dateEnd, setDateEnd] = useState('');
  const [page, setPage] = useState(1);
  const [exportProjects, setExportProjects] =
    useState<ReadonlySet<string> | null>(null);
  const exportTrigger = useRef<HTMLButtonElement>(null);
  const exportTitle = useRef<HTMLHeadingElement>(null);
  const exportOpen = exportProjects !== null;

  useEffect(() => {
    const request = new AbortController();
    fetchIssueRegister(request.signal)
      .then((items) => {
        if (!request.signal.aborted) setRows(items);
      })
      .catch((caught: unknown) => {
        if (!request.signal.aborted) {
          setRows(undefined);
          setError(errorMessage(caught));
        }
      })
      .finally(() => {
        if (!request.signal.aborted) setLoading(false);
      });
    return () => request.abort();
  }, [revision]);

  useEffect(() => {
    if (exportOpen) exportTitle.current?.focus();
  }, [exportOpen]);

  const query = keyword.trim().toLocaleLowerCase();
  const today = shanghaiDate(new Date());
  const datesInvalid = !!dateStart && !!dateEnd && dateStart > dateEnd;
  const projects = new Map(
    (rows ?? []).map((row) => [
      row.project_id,
      `${row.project_no} · ${row.project_name}`,
    ]),
  );
  const projectOptions = [...projects.entries()].sort((left, right) =>
    left[1].localeCompare(right[1], 'zh-CN'),
  );
  const owners = new Map<string, string>();
  const equipmentOptions = new Set<string>();
  const stationOptions = new Set<string>();
  for (const row of rows ?? []) {
    const key = ownerKey(row);
    if (key && row.owner_name) owners.set(key, row.owner_name);
    if (row.equipment) equipmentOptions.add(row.equipment);
    if (row.station) stationOptions.add(row.station);
  }
  const sameOwnerNameCounts = new Map<string, number>();
  for (const name of owners.values())
    sameOwnerNameCounts.set(name, (sameOwnerNameCounts.get(name) ?? 0) + 1);
  const matchingRows = (rows ?? []).filter(
    (row) =>
      !datesInvalid &&
      matchesQuickFilter(row, quickFilter, userId, today) &&
      (!status ||
        (status === 'UNCLOSED'
          ? row.status !== 'CLOSED'
          : row.status === status)) &&
      (!risk || row.risk_level === risk) &&
      (!category || row.category === category) &&
      (!owner ||
        (owner === 'UNASSIGNED' ? !ownerKey(row) : ownerKey(row) === owner)) &&
      (!equipment || row.equipment === equipment) &&
      (!station || row.station === station) &&
      matchesDateRange(row, dateBasis, dateStart, dateEnd) &&
      (!query ||
        [
          row.issue_no,
          row.title,
          row.description,
          row.project_no,
          row.project_name,
          row.owner_name,
          row.equipment,
          row.station,
          row.alarm_code,
          row.root_cause,
          row.solution,
        ].some((value) => value?.toLocaleLowerCase().includes(query))),
  );
  const filtered = projectId
    ? matchingRows.filter((row) => row.project_id === projectId)
    : matchingRows;
  const exportCounts = new Map<string, number>();
  for (const row of matchingRows) {
    exportCounts.set(
      row.project_id,
      (exportCounts.get(row.project_id) ?? 0) + 1,
    );
  }
  const exportOptions = projectOptions.filter(([id]) => exportCounts.has(id));
  const selectedProjectCount = exportOptions.filter(([id]) =>
    exportProjects?.has(id),
  ).length;
  const selectedRows = exportProjects
    ? matchingRows.filter((row) => exportProjects.has(row.project_id))
    : [];
  const done = filtered.filter((row) => row.status === 'CLOSED').length;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visibleRows = filtered.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );

  function setUrlFilter(key: 'project' | 'queue' | 'status', value: string) {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next, { replace: true });
    setPage(1);
  }

  function refresh() {
    setExportProjects(null);
    setError('');
    setLoading(true);
    setRevision((value) => value + 1);
  }

  function closeExport() {
    setExportProjects(null);
    exportTrigger.current?.focus();
  }

  return (
    <>
      <header className="page-title">
        <h1>问题台账</h1>
        <p>项目中登记的问题自动汇总，已关闭的记录也会保留。</p>
      </header>
      <IssueWeeklyPanel today={today} projectId={projectId} />
      <section className="panel issue-register" aria-label="问题汇总与复盘">
        <div
          className="issue-queue-shortcuts"
          role="group"
          aria-label="问题快捷筛选"
        >
          {quickFilters
            .filter(
              (entry) => !('drilldown' in entry) || entry.value === quickFilter,
            )
            .map(({ value, label }) => (
              <button
                key={value}
                type="button"
                className={quickFilter === value ? '' : 'button-secondary'}
                aria-pressed={quickFilter === value}
                onClick={() => {
                  setUrlFilter('queue', value === 'all' ? '' : value);
                }}
              >
                {label}
              </button>
            ))}
        </div>
        <div className="issue-register-filters">
          <label>
            搜索问题
            <input
              type="search"
              value={keyword}
              onChange={(event) => {
                setKeyword(event.target.value);
                setPage(1);
              }}
              placeholder="编号、告警码、现象或负责人"
            />
          </label>
          <label>
            项目
            <select
              value={projectId}
              onChange={(event) => setUrlFilter('project', event.target.value)}
            >
              <option value="">全部项目</option>
              {projectId && !projects.has(projectId) && (
                <option value={projectId}>当前项目</option>
              )}
              {projectOptions.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            状态
            <select
              value={status}
              onChange={(event) => setUrlFilter('status', event.target.value)}
            >
              <option value="">全部状态</option>
              <option value="UNCLOSED">未关闭</option>
              {Object.entries(statuses).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            风险
            <select
              value={risk}
              onChange={(event) => {
                setRisk(event.target.value);
                setPage(1);
              }}
            >
              <option value="">全部风险</option>
              {Object.entries(risks).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            类别
            <select
              value={category}
              onChange={(event) => {
                setCategory(event.target.value);
                setPage(1);
              }}
            >
              <option value="">全部类别</option>
              {Object.entries(issueCategories).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <details className="issue-register-extra-filters">
          <summary>按负责人、设备、工位或日期筛选</summary>
          <div className="issue-register-filters">
            <label>
              负责人
              <select
                value={owner}
                onChange={(event) => {
                  setOwner(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">全部负责人</option>
                <option value="UNASSIGNED">未分派</option>
                {[...owners]
                  .sort((left, right) =>
                    left[1].localeCompare(right[1], 'zh-CN'),
                  )
                  .map(([id, name]) => (
                    <option key={id} value={id}>
                      {(sameOwnerNameCounts.get(name) ?? 0) > 1
                        ? `${name}（${id.slice(-6)}）`
                        : name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              设备
              <select
                value={equipment}
                onChange={(event) => {
                  setEquipment(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">全部设备</option>
                {[...equipmentOptions].sort().map((label) => (
                  <option key={label}>{label}</option>
                ))}
              </select>
            </label>
            <label>
              工位
              <select
                value={station}
                onChange={(event) => {
                  setStation(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">全部工位</option>
                {[...stationOptions].sort().map((label) => (
                  <option key={label}>{label}</option>
                ))}
              </select>
            </label>
            <label>
              时间口径
              <select
                value={dateBasis}
                onChange={(event) => {
                  setDateBasis(event.target.value as DateBasis);
                  setPage(1);
                }}
              >
                <option value="discovered">发现时间</option>
                <option value="closed">曾关闭时间</option>
              </select>
            </label>
            <label>
              筛选开始日期
              <input
                type="date"
                value={dateStart}
                max={dateEnd || undefined}
                onChange={(event) => {
                  setDateStart(event.target.value);
                  setPage(1);
                }}
              />
            </label>
            <label>
              筛选结束日期
              <input
                type="date"
                value={dateEnd}
                min={dateStart || undefined}
                onChange={(event) => {
                  setDateEnd(event.target.value);
                  setPage(1);
                }}
              />
            </label>
          </div>
        </details>
        {datesInvalid && (
          <p role="alert" className="form-error">
            结束日期不能早于开始日期。
          </p>
        )}
        <div className="issue-register-toolbar">
          <p role="status">
            {loading
              ? '正在读取问题…'
              : rows &&
                `共 ${filtered.length} 条 · 未关闭 ${filtered.length - done} · 已关闭 ${done}`}
          </p>
          <button
            type="button"
            className="button-secondary"
            disabled={loading}
            onClick={refresh}
          >
            刷新
          </button>
          <button
            type="button"
            ref={exportTrigger}
            aria-expanded={exportOpen}
            aria-controls={exportOpen ? 'issue-export-projects' : undefined}
            disabled={loading || (!exportOpen && matchingRows.length === 0)}
            onClick={() => {
              if (exportOpen) closeExport();
              else
                setExportProjects(
                  new Set(exportCounts.has(projectId) ? [projectId] : []),
                );
            }}
          >
            导出 CSV
          </button>
        </div>
        {exportOpen && (
          <section
            id="issue-export-projects"
            className="issue-export-panel"
            aria-labelledby="issue-export-title"
          >
            <h2 id="issue-export-title" ref={exportTitle} tabIndex={-1}>
              选择导出项目
            </h2>
            <p>
              导出保留当前快捷筛选、搜索、状态、风险、类别、负责人、设备、工位与日期条件，项目范围以勾选为准。
            </p>
            {exportOptions.length > 0 ? (
              <>
                <div className="issue-export-actions">
                  <button
                    type="button"
                    className="button-secondary button-small"
                    disabled={selectedProjectCount === exportOptions.length}
                    onClick={() =>
                      setExportProjects(
                        new Set(exportOptions.map(([id]) => id)),
                      )
                    }
                  >
                    全选
                  </button>
                  <button
                    type="button"
                    className="button-secondary button-small"
                    disabled={selectedProjectCount === 0}
                    onClick={() => setExportProjects(new Set())}
                  >
                    清空
                  </button>
                </div>
                <div
                  className="issue-export-options"
                  role="group"
                  aria-label="可导出的项目"
                  tabIndex={0}
                >
                  {exportOptions.map(([id, label]) => (
                    <label key={id}>
                      <input
                        type="checkbox"
                        checked={exportProjects.has(id)}
                        onChange={(event) => {
                          const selected = new Set(exportProjects);
                          if (event.target.checked) selected.add(id);
                          else selected.delete(id);
                          setExportProjects(selected);
                        }}
                      />
                      <span>{label}</span>
                      <small>{exportCounts.get(id)} 条</small>
                    </label>
                  ))}
                </div>
              </>
            ) : (
              <p>当前筛选条件没有可导出的问题。</p>
            )}
            <div className="issue-export-actions">
              <p role="status">
                已选 {selectedProjectCount} 个项目，共 {selectedRows.length}{' '}
                条问题
              </p>
              <button
                type="button"
                className="button-secondary"
                onClick={closeExport}
              >
                取消
              </button>
              <button
                type="button"
                disabled={loading || selectedRows.length === 0}
                onClick={() => {
                  downloadIssueRegisterCsv(
                    `问题台账-${shanghaiDate(new Date())}.csv`,
                    exportRows(selectedRows),
                  );
                  closeExport();
                }}
              >
                确认导出
              </button>
            </div>
          </section>
        )}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        {!loading && !error && !datesInvalid && filtered.length === 0 && (
          <p className="empty-state">
            {rows?.length ? '没有符合条件的问题' : '暂无可查看的问题记录'}
          </p>
        )}
        {filtered.length > 0 && (
          <>
            <ul
              className="issue-queue-cards"
              role="list"
              aria-label="问题待办列表"
            >
              {visibleRows.map((row) => (
                <RegisterCard key={row.id} row={row} today={today} />
              ))}
            </ul>
            <div
              className="issue-register-scroll"
              role="region"
              aria-label="问题台账表格，可横向滚动"
              tabIndex={0}
            >
              <table>
                <caption className="sr-only">
                  项目问题台账，时间按北京时间显示
                </caption>
                <thead>
                  <tr>
                    <th scope="col">问题</th>
                    <th scope="col">项目</th>
                    <th scope="col">类别 / 风险</th>
                    <th scope="col">状态</th>
                    <th scope="col">负责人</th>
                    <th scope="col">发现时间</th>
                    <th scope="col">计划处理</th>
                    <th scope="col">关闭时间</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row) => (
                    <RegisterRow key={row.id} row={row} />
                  ))}
                </tbody>
              </table>
            </div>
            {pageCount > 1 && (
              <div
                className="issue-register-toolbar issue-register-pagination"
                aria-label="问题台账分页"
              >
                <button
                  type="button"
                  className="button-secondary"
                  disabled={currentPage === 1}
                  onClick={() => setPage(currentPage - 1)}
                >
                  上一页
                </button>
                <span>
                  第 {currentPage} / {pageCount} 页
                </span>
                <button
                  type="button"
                  className="button-secondary"
                  disabled={currentPage === pageCount}
                  onClick={() => setPage(currentPage + 1)}
                >
                  下一页
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </>
  );
}

function RegisterRow({ row }: { row: IssueRegisterRow }) {
  return (
    <tr>
      <th scope="row">
        <div>
          <Link to={issuePath(row)}>{row.title}</Link>
        </div>
        <small>{row.issue_no}</small>
        <details className="issue-register-details">
          <summary aria-label={`复盘明细 ${row.issue_no}`}>复盘明细</summary>
          <dl>
            <dt>问题现象</dt>
            <dd>{row.description}</dd>
            <dt>记录人</dt>
            <dd>{row.reporter_name ?? emptyValue}</dd>
            {row.equipment && (
              <>
                <dt>设备</dt>
                <dd>{row.equipment}</dd>
              </>
            )}
            {row.station && (
              <>
                <dt>工位</dt>
                <dd>{row.station}</dd>
              </>
            )}
            {row.alarm_code && (
              <>
                <dt>告警码</dt>
                <dd>{row.alarm_code}</dd>
              </>
            )}
            <dt>原因分析</dt>
            <dd>{row.root_cause || emptyValue}</dd>
            <dt>改善措施</dt>
            <dd>{row.solution || emptyValue}</dd>
            <dt>最近验证结果</dt>
            <dd>{row.verification_result || emptyValue}</dd>
          </dl>
        </details>
      </th>
      <td>
        <Link to={`/projects/${row.project_id}`}>{row.project_name}</Link>
        <small>{row.project_no}</small>
      </td>
      <td>
        {issueCategories[row.category]}
        <div>
          <span className={`risk-badge risk-${row.risk_level.toLowerCase()}`}>
            风险 {risks[row.risk_level]}
          </span>
        </div>
      </td>
      <td>
        <span className={`status-badge status-${row.status.toLowerCase()}`}>
          {statuses[row.status]}
        </span>
      </td>
      <td>{row.owner_name || '未指定'}</td>
      <td className="issue-register-date">
        {formatDateTime(row.discovered_at)}
      </td>
      <td className="issue-register-date">{row.due_on || emptyValue}</td>
      <td className="issue-register-date">
        {formatDateTime(row.closed_at) || emptyValue}
      </td>
    </tr>
  );
}

function RegisterCard({
  row,
  today,
}: {
  row: IssueRegisterRow;
  today: string;
}) {
  const overdue = matchesQuickFilter(row, 'overdue', '', today);
  return (
    <li className="issue-queue-card">
      <div className="issue-queue-card-heading">
        <div>
          <p>
            {row.issue_no} · {row.project_no}
          </p>
          <h2>
            <Link to={issuePath(row)}>{row.title}</Link>
          </h2>
        </div>
        <span className={`status-badge status-${row.status.toLowerCase()}`}>
          {statuses[row.status]}
        </span>
      </div>
      <p className="issue-queue-card-project">{row.project_name}</p>
      {(row.equipment || row.station) && (
        <p className="issue-queue-card-project">
          {[row.equipment, row.station].filter(Boolean).join(' · ')}
        </p>
      )}
      {row.alarm_code && (
        <p className="issue-queue-card-project">告警码 {row.alarm_code}</p>
      )}
      <dl className="issue-queue-card-meta">
        <div>
          <dt>负责人</dt>
          <dd>{row.owner_name || '未分派'}</dd>
        </div>
        <div>
          <dt>计划处理日期</dt>
          <dd className={overdue ? 'issue-queue-overdue' : undefined}>
            {row.due_on ?? '未设置'}
            {overdue && ' · 已逾期'}
          </dd>
        </div>
      </dl>
    </li>
  );
}
