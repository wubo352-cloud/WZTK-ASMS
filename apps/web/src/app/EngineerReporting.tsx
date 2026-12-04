import type {
  EngineerReportingData,
  EngineerReportingResponse,
  PersonnelDepartmentCode,
} from '@wztk/contracts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { api, errorMessage } from '../shared/api/client';
import {
  buildKpiSheets,
  buildReportDetailSheet,
  departmentName,
} from './engineer-reporting-xlsx';
import {
  type IssueWeeklyDownload,
  prepareIssueWeeklyDownload,
} from './issue-weekly-xlsx';
import './engineer-reporting.css';

const businessDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

type DepartmentFilter = PersonnelDepartmentCode | 'UNCLASSIFIED' | '';

function departmentFilter(
  code: PersonnelDepartmentCode | null,
): DepartmentFilter {
  return code ?? 'UNCLASSIFIED';
}

function monthEnd(month: string, today: string) {
  if (!/^[0-9]{4}-[0-9]{2}$/.test(month)) return '';
  const date = new Date(`${month}-01T00:00:00Z`);
  if (!Number.isFinite(date.getTime())) return '';
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  return month === today.slice(0, 7) ? today : date.toISOString().slice(0, 10);
}

async function fetchReporting(
  params: {
    start_date: string;
    end_date: string;
    directory_only?: boolean;
    employee_id?: string;
    department_code?: DepartmentFilter;
  },
  signal: AbortSignal,
) {
  const { data } = await api.get<EngineerReportingResponse>(
    '/daily-reports/engineer-export',
    { params, signal, timeout: 30000 },
  );
  return data.data;
}

export function EngineerReporting({ canSubmit }: { canSubmit: boolean }) {
  const today = businessDate.format(new Date());
  const [mode, setMode] = useState<'month' | 'range'>('month');
  const [month, setMonth] = useState(today.slice(0, 7));
  const [rangeStart, setRangeStart] = useState(`${today.slice(0, 7)}-01`);
  const [rangeEnd, setRangeEnd] = useState(today);
  const [department, setDepartment] = useState<DepartmentFilter>('');
  const [employee, setEmployee] = useState('');
  const [directory, setDirectory] = useState<EngineerReportingData>();
  const [result, setResult] = useState<EngineerReportingData>();
  const [directoryError, setDirectoryError] = useState('');
  const [queryError, setQueryError] = useState('');
  const [directoryRetry, setDirectoryRetry] = useState(0);
  const [searching, setSearching] = useState(false);
  const request = useRef<AbortController>(null);
  const startDate =
    mode === 'month' ? (month ? `${month}-01` : '') : rangeStart;
  const endDate = mode === 'month' ? monthEnd(month, today) : rangeEnd;
  const validDates = Boolean(
    startDate && endDate && startDate <= endDate && endDate <= today,
  );
  const filters =
    directory?.start_date === startDate && directory.end_date === endDate
      ? directory
      : undefined;

  useEffect(() => () => request.current?.abort(), []);

  useEffect(() => {
    if (!validDates) return;
    const controller = new AbortController();
    void fetchReporting(
      { start_date: startDate, end_date: endDate, directory_only: true },
      controller.signal,
    )
      .then((data) => {
        if (!controller.signal.aborted) {
          setDirectory(data);
          setDirectoryError('');
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setDirectoryError(errorMessage(error));
      });
    return () => controller.abort();
  }, [startDate, endDate, validDates, directoryRetry]);

  function invalidateResults() {
    request.current?.abort();
    setSearching(false);
    setResult(undefined);
    setQueryError('');
  }

  function changeDates() {
    invalidateResults();
    setDirectoryError('');
    setEmployee('');
    setDepartment('');
  }

  async function preview() {
    invalidateResults();
    const controller = new AbortController();
    request.current = controller;
    setSearching(true);
    try {
      const data = await fetchReporting(
        {
          start_date: startDate,
          end_date: endDate,
          employee_id: employee || undefined,
          department_code: department || undefined,
        },
        controller.signal,
      );
      if (!controller.signal.aborted) setResult(data);
    } catch (error) {
      if (!controller.signal.aborted) setQueryError(errorMessage(error));
    } finally {
      if (!controller.signal.aborted) setSearching(false);
    }
  }

  return (
    <>
      <header className="page-title">
        <h1>工程师日报与 KPI</h1>
        <p>
          按人员、部门或期间查询已提交日报。开始日和结束日均计入统计，时间以北京时间为准。
        </p>
        {canSubmit && <Link to="/projects">进入项目填写日报</Link>}
      </header>
      <section
        className="panel engineer-reporting"
        aria-label="日报与 KPI 筛选"
      >
        <form
          className="engineer-reporting__filters"
          onSubmit={(event) => {
            event.preventDefault();
            if (validDates && filters && !searching) void preview();
          }}
        >
          <label>
            统计周期
            <select
              value={mode}
              onChange={(event) => {
                setMode(event.target.value === 'range' ? 'range' : 'month');
                changeDates();
              }}
            >
              <option value="month">按月</option>
              <option value="range">自选日期</option>
            </select>
          </label>
          {mode === 'month' ? (
            <label>
              统计月份
              <input
                type="month"
                value={month}
                max={today.slice(0, 7)}
                required
                onChange={(event) => {
                  setMonth(event.target.value);
                  changeDates();
                }}
              />
            </label>
          ) : (
            <>
              <label>
                开始日期
                <input
                  type="date"
                  required
                  value={rangeStart}
                  max={rangeEnd || today}
                  onChange={(event) => {
                    setRangeStart(event.target.value);
                    changeDates();
                  }}
                />
              </label>
              <label>
                结束日期
                <input
                  type="date"
                  required
                  value={rangeEnd}
                  min={rangeStart}
                  max={today}
                  onChange={(event) => {
                    setRangeEnd(event.target.value);
                    changeDates();
                  }}
                />
              </label>
            </>
          )}
          <label>
            部门
            <select
              value={department}
              disabled={!filters}
              onChange={(event) => {
                setDepartment(event.target.value as DepartmentFilter);
                setEmployee('');
                invalidateResults();
              }}
            >
              <option value="">全部可查看部门</option>
              {filters?.department_options.map((code) => (
                <option
                  key={departmentFilter(code)}
                  value={departmentFilter(code)}
                >
                  {departmentName(code)}
                </option>
              ))}
            </select>
          </label>
          <label>
            工程师
            <select
              value={employee}
              disabled={!filters}
              onChange={(event) => {
                setEmployee(event.target.value);
                invalidateResults();
              }}
            >
              <option value="">全部可查看工程师</option>
              {filters?.employee_options
                .filter(
                  (person) =>
                    !department ||
                    department === departmentFilter(person.department_code),
                )
                .map((person) => (
                  <option key={person.employee_id} value={person.employee_id}>
                    {person.employee_name} · {person.employee_no}
                  </option>
                ))}
            </select>
          </label>
          <button type="submit" disabled={!validDates || !filters || searching}>
            {searching ? '正在统计…' : '生成预览'}
          </button>
        </form>
        {validDates && !filters && !directoryError && (
          <p role="status">正在读取可查看的工程师…</p>
        )}
        {directoryError && (
          <div className="engineer-reporting__actions">
            <p className="form-error" role="alert">
              {directoryError}
            </p>
            <button
              type="button"
              className="button-secondary"
              onClick={() => {
                setDirectoryError('');
                setDirectoryRetry((value) => value + 1);
              }}
            >
              重试读取人员
            </button>
          </div>
        )}
        {queryError && (
          <p className="form-error" role="alert">
            {queryError}
          </p>
        )}
      </section>
      {result && <ReportingResults data={result} />}
    </>
  );
}

function ReportingResults({ data }: { data: EngineerReportingData }) {
  const [files, setFiles] = useState<{
    detail: IssueWeeklyDownload;
    kpi: IssueWeeklyDownload;
  }>();
  const scope = `${data.start_date}_${data.end_date}`;
  const sheets = useMemo(
    () => ({
      detail: [buildReportDetailSheet(data)],
      kpi: buildKpiSheets(data),
    }),
    [data],
  );

  useEffect(() => {
    const detail = prepareIssueWeeklyDownload(
      `工程师日报_${scope}.xlsx`,
      sheets.detail,
    );
    const kpi = prepareIssueWeeklyDownload(
      `工程师KPI_${scope}.xlsx`,
      sheets.kpi,
    );
    setFiles({ detail, kpi });
    return () => {
      detail.release();
      kpi.release();
    };
  }, [scope, sheets]);

  return (
    <section className="panel engineer-reporting" aria-label="日报与 KPI 结果">
      <div className="panel-heading">
        <h2>统计结果</h2>
        <p>
          {data.start_date} 至 {data.end_date} · {data.employees.length}{' '}
          名工程师 · {data.reports.length} 份日报
        </p>
      </div>
      {files && (
        <div className="engineer-reporting__actions">
          <a
            className="project-create-link"
            href={files.detail.url}
            download={files.detail.filename}
            onClick={files.detail.retain}
            onAuxClick={files.detail.retain}
          >
            下载日报明细 XLSX
          </a>
          <a
            className="project-create-link"
            href={files.kpi.url}
            download={files.kpi.filename}
            onClick={files.kpi.retain}
            onAuxClick={files.kpi.retain}
          >
            下载 KPI XLSX
          </a>
        </div>
      )}
      {data.employees.length === 0 ? (
        <p>该条件下没有可查看的工程师。</p>
      ) : (
        <>
          <div
            className="engineer-reporting__table"
            role="region"
            aria-label="工程师填报汇总"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">工程师</th>
                  <th scope="col">部门</th>
                  <th scope="col">日报份数</th>
                  <th scope="col">填报天数</th>
                  <th scope="col">涉及项目</th>
                  <th scope="col">关联问题</th>
                </tr>
              </thead>
              <tbody>
                {data.employees.map((person) => (
                  <tr key={person.employee_id}>
                    <th scope="row">
                      {person.employee_name} · {person.employee_no}
                    </th>
                    <td>{departmentName(person.department_code)}</td>
                    <td>{person.report_count}</td>
                    <td>{person.reported_days}</td>
                    <td>{person.project_count}</td>
                    <td>{person.linked_issue_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            同一工程师当天填多份日报，填报天数只计一天。部门汇总中的填报人天为部门内各工程师填报天数之和。
          </p>
        </>
      )}
    </section>
  );
}
