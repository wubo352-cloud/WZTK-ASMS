import type {
  CreatePersonnelRequest,
  PermissionCode,
  PersonnelDepartmentCode,
  PersonnelOptionsResponse,
  PersonnelPositionCode,
  PersonnelProjectScope,
  PersonnelRecord,
  PersonnelReportScope,
  UserStatus,
} from '@wztk/contracts';
import { type FormEvent, useEffect, useRef, useState } from 'react';

import { errorMessage } from '../shared/api/client';
import {
  createPersonnel,
  fetchPersonnel,
  fetchPersonnelOptions,
  updatePersonnel,
} from '../shared/api/people-api';
import { departmentLabels, positionLabels } from './personnel-labels';
import './people-management.css';

type RolePermissions = PersonnelOptionsResponse['data']['role_permissions'];
type ManagedRole = keyof RolePermissions;
type Editor = { kind: 'new' } | { kind: 'edit'; record: PersonnelRecord };

const presetLabels = {
  ENGINEER: '工程师',
  PROJECT_MANAGER: '项目负责人',
  AFTER_SALES_SUPERVISOR: '售后管理',
  EXECUTIVE_VIEWER: '经营只读',
  SYSTEM_ADMIN: '系统管理员',
} as const;
const projectScopeLabels: Record<PersonnelProjectScope, string> = {
  ASSIGNED: '只允许负责或参与的项目',
  ROLE_DEFAULT: '沿用操作角色的项目范围',
};
const reportScopeLabels: Record<PersonnelReportScope, string> = {
  SELF: '仅本人',
  PROJECTS: '有权限的项目',
  DEPARTMENT: '本部门',
  COMPANY: '全公司',
};
const statusLabels: Record<UserStatus, string> = {
  ACTIVE: '启用',
  DISABLED: '停用',
  LOCKED: '锁定',
};
const roleProjectAccess: Record<ManagedRole, string> = {
  ENGINEER: '工程师可查看有有效成员关系的项目。',
  PROJECT_MANAGER: '项目负责人可查看负责或参与的项目，可管理自己负责的项目。',
  AFTER_SALES_SUPERVISOR: '售后管理可查看和管理全公司的项目。',
  EXECUTIVE_VIEWER: '经营只读可查看全公司的项目。',
};
const permissionLabels: Partial<Record<PermissionCode, string>> = {
  'project.read': '查看项目',
  'project.manage': '管理项目',
  'project-member.read': '查看项目成员',
  'project-member.manage': '管理项目成员',
  'daily-report.read': '查看日报',
  'daily-report.create': '提交日报',
  'daily-report.export': '导出日报与 KPI',
  'daily-report.manage': '管理日报',
  'issue.read': '查看问题',
  'issue.create': '录入问题',
  'issue.transition': '处理问题',
  'issue.assign.company': '跨部门分派问题',
  'issue.close': '关闭问题',
  'issue.reopen': '重开问题',
  'dashboard.read': '查看经营看板',
};

const positionDefaults: Record<
  PersonnelPositionCode,
  {
    department: PersonnelDepartmentCode;
    role: ManagedRole;
    projectScope: PersonnelProjectScope;
    reportScope: PersonnelReportScope;
  }
> = {
  GENERAL_MANAGER: {
    department: 'EXECUTIVE',
    role: 'EXECUTIVE_VIEWER',
    projectScope: 'ROLE_DEFAULT',
    reportScope: 'COMPANY',
  },
  PROJECT_DIRECTOR: {
    department: 'PROJECT',
    role: 'PROJECT_MANAGER',
    projectScope: 'ASSIGNED',
    reportScope: 'PROJECTS',
  },
  R_AND_D_DIRECTOR: {
    department: 'R_AND_D',
    role: 'EXECUTIVE_VIEWER',
    projectScope: 'ASSIGNED',
    reportScope: 'DEPARTMENT',
  },
  AFTER_SALES_DIRECTOR: {
    department: 'AFTER_SALES',
    role: 'AFTER_SALES_SUPERVISOR',
    projectScope: 'ASSIGNED',
    reportScope: 'DEPARTMENT',
  },
  PLC_SUPERVISOR: {
    department: 'PLC',
    role: 'PROJECT_MANAGER',
    projectScope: 'ASSIGNED',
    reportScope: 'DEPARTMENT',
  },
  PC_SUPERVISOR: {
    department: 'PC',
    role: 'PROJECT_MANAGER',
    projectScope: 'ASSIGNED',
    reportScope: 'DEPARTMENT',
  },
  AFTER_SALES_SUPERVISOR: {
    department: 'AFTER_SALES',
    role: 'AFTER_SALES_SUPERVISOR',
    projectScope: 'ASSIGNED',
    reportScope: 'DEPARTMENT',
  },
  PC_ENGINEER: {
    department: 'PC',
    role: 'ENGINEER',
    projectScope: 'ASSIGNED',
    reportScope: 'SELF',
  },
  PLC_ENGINEER: {
    department: 'PLC',
    role: 'ENGINEER',
    projectScope: 'ASSIGNED',
    reportScope: 'SELF',
  },
  AFTER_SALES_ENGINEER: {
    department: 'AFTER_SALES',
    role: 'ENGINEER',
    projectScope: 'ASSIGNED',
    reportScope: 'SELF',
  },
};

function selectOptions(labels: Readonly<Record<string, string>>) {
  return Object.entries(labels).map(([value, label]) => (
    <option key={value} value={value}>
      {label}
    </option>
  ));
}

export function PeopleManagement() {
  const [records, setRecords] = useState<PersonnelRecord[]>([]);
  const [rolePermissions, setRolePermissions] = useState<RolePermissions>();
  const [editor, setEditor] = useState<Editor>();
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const addButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  useEffect(() => {
    if (!editor && returnFocus.current) {
      returnFocus.current = false;
      addButton.current?.focus();
    }
  }, [editor]);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      fetchPersonnel(controller.signal),
      fetchPersonnelOptions(controller.signal),
    ])
      .then(([people, options]) => {
        if (controller.signal.aborted) return;
        setRecords([...people]);
        setRolePermissions(options.role_permissions);
      })
      .catch((caught) => {
        if (!controller.signal.aborted) setError(errorMessage(caught));
      });
    return () => controller.abort();
  }, [loadAttempt]);

  const needle = search.trim().toLocaleLowerCase();
  const matches = records.filter(
    (person) =>
      (!department || department === person.department_code) &&
      [person.display_name, person.employee_no, person.login_name].some(
        (value) => value.toLocaleLowerCase().includes(needle),
      ),
  );

  function closeEditor() {
    returnFocus.current = true;
    setEditor(undefined);
  }

  function saved(record: PersonnelRecord) {
    setRecords((current) =>
      current.some((person) => person.id === record.id)
        ? current.map((person) => (person.id === record.id ? record : person))
        : [record, ...current],
    );
    setStatus(`已保存 ${record.display_name} 的人员资料和权限。`);
    closeEditor();
  }

  return (
    <section className="panel" aria-labelledby="people-heading">
      <header className="people-heading">
        <h1 id="people-heading">人员与权限</h1>
        <button
          ref={addButton}
          type="button"
          disabled={!rolePermissions || Boolean(editor)}
          onClick={() => {
            setStatus('');
            setEditor({ kind: 'new' });
          }}
        >
          添加人员
        </button>
      </header>
      {error && (
        <div className="people-tools">
          <p className="form-error" role="alert">
            {error}
          </p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              setError('');
              setLoadAttempt((attempt) => attempt + 1);
            }}
          >
            重新加载
          </button>
        </div>
      )}
      {status && <p role="status">{status}</p>}
      {!rolePermissions && !error && <p role="status">正在读取公司人员…</p>}
      {editor && rolePermissions && (
        <PersonnelEditor
          key={editor.kind === 'edit' ? editor.record.id : 'new'}
          editor={editor}
          rolePermissions={rolePermissions}
          onSaved={saved}
          onCancel={closeEditor}
        />
      )}
      {rolePermissions && (
        <>
          <div className="people-tools">
            <label>
              搜索人员
              <input
                type="search"
                value={search}
                placeholder="姓名、工号或登录名"
                onChange={(event) => setSearch(event.currentTarget.value)}
              />
            </label>
            <label>
              部门筛选
              <select
                value={department}
                onChange={(event) => setDepartment(event.currentTarget.value)}
              >
                <option value="">全部部门</option>
                {selectOptions(departmentLabels)}
              </select>
            </label>
          </div>
          {matches.length === 0 && (
            <p className="muted">没有符合条件的人员。</p>
          )}
          <ul className="people-list" aria-label="公司人员">
            {matches.map((person) => (
              <li className="people-card" key={person.id}>
                <header>
                  <h3>{person.display_name}</h3>
                  <span className="people-status" data-status={person.status}>
                    {statusLabels[person.status]}
                  </span>
                </header>
                <dl>
                  <dt>工号</dt>
                  <dd>{person.employee_no}</dd>
                  <dt>登录名</dt>
                  <dd>{person.login_name}</dd>
                  <dt>职位</dt>
                  <dd>
                    {person.position_code
                      ? positionLabels[person.position_code]
                      : '待设置'}
                  </dd>
                  <dt>部门</dt>
                  <dd>
                    {person.department_code
                      ? departmentLabels[person.department_code]
                      : '待设置'}
                  </dd>
                  <dt>操作角色</dt>
                  <dd>{presetLabels[person.role_code]}</dd>
                  <dt>项目范围</dt>
                  <dd>
                    {person.project_scope
                      ? projectScopeLabels[person.project_scope]
                      : '原有角色范围'}
                  </dd>
                  <dt>日报导出范围</dt>
                  <dd>
                    {person.report_scope
                      ? reportScopeLabels[person.report_scope]
                      : '原有角色范围'}
                  </dd>
                  <dt>功能权限</dt>
                  <dd>
                    {person.permission_codes === null
                      ? '角色预设'
                      : `自定义 (${person.permission_codes.length} 项)`}
                  </dd>
                </dl>
                {person.role_code !== 'SYSTEM_ADMIN' && (
                  <button
                    type="button"
                    className="button-secondary"
                    aria-label={`编辑 ${person.display_name}`}
                    disabled={Boolean(editor)}
                    onClick={() => {
                      setStatus('');
                      setEditor({ kind: 'edit', record: person });
                    }}
                  >
                    编辑权限及资料
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function PersonnelEditor({
  editor,
  rolePermissions,
  onSaved,
  onCancel,
}: {
  editor: Editor;
  rolePermissions: RolePermissions;
  onSaved: (record: PersonnelRecord) => void;
  onCancel: () => void;
}) {
  const record = editor.kind === 'edit' ? editor.record : undefined;
  const [position, setPosition] = useState<PersonnelPositionCode | ''>(
    record?.position_code ?? '',
  );
  const [department, setDepartment] = useState<PersonnelDepartmentCode | ''>(
    record?.department_code ?? '',
  );
  const [role, setRole] = useState<ManagedRole>(
    record && record.role_code !== 'SYSTEM_ADMIN'
      ? record.role_code
      : 'ENGINEER',
  );
  const [projectScope, setProjectScope] = useState<PersonnelProjectScope>(
    record?.project_scope ?? 'ASSIGNED',
  );
  const [reportScope, setReportScope] = useState<PersonnelReportScope>(
    record?.report_scope ?? 'SELF',
  );
  const [customPermissions, setCustomPermissions] = useState<
    readonly PermissionCode[] | null
  >(record?.permission_codes ?? null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => title.current?.focus(), []);

  function changeRole(next: ManagedRole) {
    setRole(next);
    setCustomPermissions(
      (current) =>
        current &&
        current.filter((code) => rolePermissions[next].includes(code)),
    );
  }

  function changePosition(next: PersonnelPositionCode | '') {
    setPosition(next);
    if (!record && next) {
      const defaults = positionDefaults[next];
      setDepartment(defaults.department);
      changeRole(defaults.role);
      setProjectScope(defaults.projectScope);
      setReportScope(defaults.reportScope);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!position || !department || saving) return;
    const fields = new FormData(event.currentTarget);
    const status = fields.get('status') === 'DISABLED' ? 'DISABLED' : 'ACTIVE';
    const body = {
      display_name: String(fields.get('display_name')).trim(),
      employee_no: String(fields.get('employee_no')).trim(),
      login_name: String(fields.get('login_name')).trim(),
      position_code: position,
      department_code: department,
      role_code: role,
      project_scope: projectScope,
      report_scope: reportScope,
      permission_codes: customPermissions,
      status,
    } satisfies Omit<CreatePersonnelRequest, 'password'>;
    const password = String(fields.get('password'));
    setSaving(true);
    setError('');
    try {
      onSaved(
        record
          ? await updatePersonnel(record.id, {
              ...body,
              version: record.version,
              ...(password ? { password } : {}),
            })
          : await createPersonnel({ ...body, password }),
      );
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className="panel people-editor"
      aria-labelledby="people-editor-title"
    >
      <h2 id="people-editor-title" ref={title} tabIndex={-1}>
        {record ? `编辑 ${record.display_name}` : '添加公司人员'}
      </h2>
      <form className="stack-form" onSubmit={(event) => void save(event)}>
        <fieldset disabled={saving}>
          <legend>人员资料与账号</legend>
          <div className="people-editor-grid">
            <label>
              姓名
              <input
                name="display_name"
                defaultValue={record?.display_name}
                maxLength={80}
                required
              />
            </label>
            <label>
              工号
              <input
                name="employee_no"
                defaultValue={record?.employee_no}
                maxLength={40}
                required
              />
            </label>
            <label>
              登录名
              <input
                name="login_name"
                defaultValue={record?.login_name}
                autoComplete="off"
                maxLength={80}
                required
              />
            </label>
            <label>
              {record ? '重设密码（选填）' : '初始密码'}
              <input
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                required={!record}
              />
            </label>
            <label>
              职位
              <select
                value={position}
                onChange={(event) =>
                  changePosition(
                    event.currentTarget.value as PersonnelPositionCode | '',
                  )
                }
                required
              >
                <option value="" disabled>
                  请选择职位
                </option>
                {selectOptions(positionLabels)}
              </select>
            </label>
            <label>
              部门
              <select
                value={department}
                onChange={(event) =>
                  setDepartment(
                    event.currentTarget.value as PersonnelDepartmentCode | '',
                  )
                }
                required
              >
                <option value="" disabled>
                  请选择部门
                </option>
                {selectOptions(departmentLabels)}
              </select>
            </label>
            <label>
              账号状态
              <select
                name="status"
                defaultValue={
                  record?.status === 'LOCKED'
                    ? ''
                    : (record?.status ?? 'ACTIVE')
                }
                required
              >
                {record?.status === 'LOCKED' && (
                  <option value="" disabled>
                    账号已锁定，请选择状态
                  </option>
                )}
                <option value="ACTIVE">启用</option>
                <option value="DISABLED">停用</option>
              </select>
            </label>
          </div>
        </fieldset>
        <fieldset disabled={saving}>
          <legend>操作和数据权限</legend>
          <div className="people-editor-grid">
            <label>
              操作角色
              <select
                value={role}
                onChange={(event) =>
                  changeRole(event.currentTarget.value as ManagedRole)
                }
              >
                {(Object.keys(rolePermissions) as ManagedRole[]).map(
                  (value) => (
                    <option key={value} value={value}>
                      {presetLabels[value]}
                    </option>
                  ),
                )}
              </select>
            </label>
            <label>
              项目范围
              <select
                value={projectScope}
                aria-describedby={
                  projectScope === 'ROLE_DEFAULT'
                    ? 'project-scope-summary'
                    : undefined
                }
                onChange={(event) =>
                  setProjectScope(
                    event.currentTarget.value as PersonnelProjectScope,
                  )
                }
              >
                {selectOptions(projectScopeLabels)}
              </select>
              {projectScope === 'ROLE_DEFAULT' && (
                <small id="project-scope-summary" className="muted">
                  {roleProjectAccess[role]}
                </small>
              )}
            </label>
            <label>
              日报和 KPI 导出范围
              <select
                value={reportScope}
                onChange={(event) =>
                  setReportScope(
                    event.currentTarget.value as PersonnelReportScope,
                  )
                }
              >
                {selectOptions(reportScopeLabels)}
              </select>
            </label>
          </div>
          <label className="people-checkbox">
            <input
              type="checkbox"
              checked={customPermissions !== null}
              onChange={(event) =>
                setCustomPermissions(
                  event.currentTarget.checked ? rolePermissions[role] : null,
                )
              }
            />
            自定义角色内的功能权限
          </label>
          <div className="people-permissions">
            {rolePermissions[role].map((code) => (
              <label className="people-checkbox" key={code}>
                <input
                  type="checkbox"
                  disabled={customPermissions === null}
                  checked={customPermissions?.includes(code) ?? true}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    setCustomPermissions(
                      (current) =>
                        current &&
                        (checked
                          ? [...current, code]
                          : current.filter((value) => value !== code)),
                    );
                  }}
                />
                {permissionLabels[code] ?? code}
              </label>
            ))}
          </div>
        </fieldset>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="people-editor-actions">
          <button disabled={saving}>
            {saving ? '正在保存…' : '保存人员及权限'}
          </button>
          <button
            type="button"
            className="button-secondary"
            onClick={onCancel}
            disabled={saving}
          >
            取消
          </button>
        </div>
      </form>
    </section>
  );
}
