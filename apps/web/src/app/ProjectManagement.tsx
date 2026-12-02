import type {
  ProjectCreateOptions,
  ProjectDetail,
  ProjectStatus,
  ProjectUserOption,
  RiskLevel,
} from '@wztk/contracts';
import { type FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import {
  addProjectMember,
  addProjectMemberByName,
  addProjectStage,
  createProject,
  createProjectCustomer,
  errorMessage,
  fetchProjectCreateOptions,
  fetchProjectMemberOptions,
  removeProjectMember,
  updateProjectStatus,
} from '../shared/api/client';

export function CreateProjectPage() {
  const navigate = useNavigate();
  const [options, setOptions] = useState<ProjectCreateOptions>();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [customerId, setCustomerId] = useState('');
  const [customerOpen, setCustomerOpen] = useState(false);

  useEffect(() => {
    fetchProjectCreateOptions()
      .then(setOptions)
      .catch((caught) => setError(errorMessage(caught)));
  }, []);

  async function addCustomer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setSaving(true);
    setError('');
    try {
      const customer = await createProjectCustomer({
        customer_code: String(fields.get('customer_code')).trim(),
        name: String(fields.get('name')).trim(),
      });
      setOptions(
        (current) =>
          current && {
            ...current,
            customers: [...current.customers, customer],
          },
      );
      setCustomerId(customer.id);
      setCustomerOpen(false);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setSaving(true);
    setError('');
    try {
      const project = await createProject({
        project_no: String(fields.get('project_no')).trim(),
        name: String(fields.get('name')).trim(),
        customer_id: String(fields.get('customer_id')),
        manager_id: String(fields.get('manager_id')),
        initial_stage_name: String(fields.get('initial_stage_name')).trim(),
        planned_end_on: String(fields.get('planned_end_on')) || undefined,
        description: String(fields.get('description')).trim() || undefined,
      });
      navigate(`/projects/${project.id}`, { replace: true });
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel project-create-panel">
      <Link className="back-link" to="/projects">
        ← 返回项目列表
      </Link>
      <h1>新建项目</h1>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {!options && !error && <p role="status">正在读取客户和负责人…</p>}
      {options && (
        <button
          type="button"
          className="button-secondary"
          disabled={saving}
          onClick={() => setCustomerOpen(!customerOpen)}
        >
          {customerOpen ? '取消新建客户' : '新建客户'}
        </button>
      )}
      {customerOpen && (
        <form
          className="stack-form compact-form"
          onSubmit={(event) => void addCustomer(event)}
        >
          <label>
            客户编号
            <input name="customer_code" maxLength={60} required />
          </label>
          <label>
            客户名称
            <input name="name" maxLength={120} required />
          </label>
          <button disabled={saving}>保存客户</button>
        </form>
      )}
      {options &&
        (options.customers.length === 0 || options.managers.length === 0) && (
          <p role="status">需要至少一个客户和一位可用的项目负责人。</p>
        )}
      {options &&
        options.customers.length > 0 &&
        options.managers.length > 0 && (
          <form className="stack-form" onSubmit={(event) => void submit(event)}>
            <label>
              项目编号
              <input name="project_no" maxLength={60} required />
            </label>
            <label>
              项目名称
              <input name="name" maxLength={160} required />
            </label>
            <label>
              客户
              <select
                name="customer_id"
                value={customerId}
                onChange={(event) => setCustomerId(event.target.value)}
                required
              >
                <option value="" disabled>
                  请选择客户
                </option>
                {options.customers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.customer_code} · {customer.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              项目负责人
              <select name="manager_id" defaultValue="" required>
                <option value="" disabled>
                  请选择负责人
                </option>
                {options.managers.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.display_name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              首个阶段
              <input name="initial_stage_name" maxLength={120} required />
            </label>
            <label>
              计划完成日期
              <input type="date" name="planned_end_on" />
            </label>
            <label>
              项目说明
              <textarea name="description" rows={3} maxLength={2000} />
            </label>
            <button disabled={saving}>
              {saving ? '正在创建…' : '创建项目'}
            </button>
          </form>
        )}
    </section>
  );
}

const projectStatuses: Readonly<Record<ProjectStatus, string>> = {
  NORMAL: '正常',
  RISK: '风险',
  ABNORMAL: '异常',
  COMPLETED: '已完成',
  ARCHIVED: '已归档',
};

const riskLevels: Readonly<Record<RiskLevel, string>> = {
  NONE: '无',
  LOW: '低',
  MEDIUM: '中',
  HIGH: '高',
  CRITICAL: '严重',
};

export function ProjectManagement({
  project,
  onChanged,
}: {
  project: ProjectDetail;
  onChanged: () => Promise<void>;
}) {
  const [engineers, setEngineers] = useState<readonly ProjectUserOption[]>();
  const [optionError, setOptionError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [memberName, setMemberName] = useState('');
  const [removeCandidate, setRemoveCandidate] =
    useState<ProjectDetail['members'][number]>();
  const typedName = memberName.trim();
  const nameQuery = typedName.toLocaleLowerCase();
  const matchingEngineers = nameQuery
    ? (engineers ?? []).filter((engineer) =>
        engineer.display_name.toLocaleLowerCase().includes(nameQuery),
      )
    : [];
  const hasSameMemberName = project.members.some(
    (member) => member.display_name.trim().toLocaleLowerCase() === nameQuery,
  );
  const hasSameAccountName = matchingEngineers.some(
    (engineer) =>
      engineer.display_name.trim().toLocaleLowerCase() === nameQuery,
  );
  const stageStatus: Readonly<Record<string, string>> = {
    TODO: '待开始',
    IN_PROGRESS: '进行中',
    DONE: '已完成',
    BLOCKED: '受阻',
    CANCELLED: '已取消',
  };

  async function loadEngineers() {
    setOptionError('');
    try {
      setEngineers(await fetchProjectMemberOptions(project.id));
    } catch (caught) {
      setOptionError(errorMessage(caught));
    }
  }

  async function addExistingEngineer(person: ProjectUserOption) {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await addProjectMember(project.id, person.id);
      setMemberName('');
      setNotice(`已将 ${person.display_name} 的账号加入项目。`);
      await onChanged();
      await loadEngineers();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  async function removeMember() {
    if (!removeCandidate) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await removeProjectMember(project.id, removeCandidate.user_id);
      setNotice(`已移除 ${removeCandidate.display_name} 的项目访问权限。`);
      setRemoveCandidate(undefined);
      await onChanged();
      await loadEngineers();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  async function save(
    event: FormEvent<HTMLFormElement>,
    action: (fields: FormData) => Promise<unknown>,
    success: string,
    reset = false,
  ) {
    event.preventDefault();
    const form = event.currentTarget;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await action(new FormData(form));
      if (reset) form.reset();
      setNotice(success);
      await onChanged();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <details
      className="panel project-management"
      onToggle={(event) => {
        if (event.currentTarget.open && !engineers) void loadEngineers();
      }}
    >
      <summary>项目设置、阶段和成员</summary>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      <div className="project-management-grid">
        <form
          key={project.version}
          className="stack-form"
          onSubmit={(event) =>
            void save(
              event,
              (fields) =>
                updateProjectStatus(project.id, {
                  version: project.version,
                  status: String(fields.get('status')) as ProjectStatus,
                  risk_level: String(fields.get('risk_level')) as RiskLevel,
                }),
              '项目状态已更新。',
            )
          }
        >
          <label>
            项目状态
            <select name="status" defaultValue={project.status}>
              {Object.entries(projectStatuses).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            项目风险
            <select name="risk_level" defaultValue={project.risk_level}>
              {Object.entries(riskLevels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <button disabled={saving}>保存项目状态</button>
        </form>
        <div>
          <p>
            <strong>阶段</strong>
          </p>
          <ul className="project-settings-list">
            {project.stages.map((stage) => (
              <li key={stage.id}>
                {stage.sequence}. {stage.name} ·{' '}
                {stageStatus[stage.status] ?? stage.status}
              </li>
            ))}
          </ul>
          <form
            className="stack-form"
            onSubmit={(event) =>
              void save(
                event,
                (fields) =>
                  addProjectStage(project.id, {
                    name: String(fields.get('name')).trim(),
                    planned_end_on:
                      String(fields.get('planned_end_on')) || undefined,
                  }),
                '阶段已添加。',
                true,
              )
            }
          >
            <label>
              阶段名称
              <input name="name" maxLength={120} required />
            </label>
            <label>
              阶段计划完成日期
              <input type="date" name="planned_end_on" />
            </label>
            <button disabled={saving}>添加阶段</button>
          </form>
        </div>
        <div>
          <p>
            <strong>成员</strong>
          </p>
          <ul className="project-settings-list">
            {project.members.map((member) => (
              <li key={member.user_id}>
                <span>{member.display_name}</span>
                {member.account_status === 'DISABLED' && (
                  <small className="project-member-status">登录未启用</small>
                )}
                {member.member_role === 'ENGINEER' && (
                  <button
                    type="button"
                    className="button-secondary button-small"
                    disabled={saving}
                    onClick={() => setRemoveCandidate(member)}
                    aria-label={`移除 ${member.display_name}`}
                  >
                    移除
                  </button>
                )}
              </li>
            ))}
          </ul>
          {removeCandidate && (
            <div role="group" aria-label="确认移除项目成员">
              <p>
                移除 {removeCandidate.display_name}{' '}
                的访问权限，保留已有业务记录。
              </p>
              <button
                type="button"
                disabled={saving}
                onClick={() => void removeMember()}
              >
                确认移除
              </button>
              <button
                type="button"
                className="button-secondary"
                disabled={saving}
                onClick={() => setRemoveCandidate(undefined)}
              >
                取消
              </button>
            </div>
          )}
          {optionError && (
            <div>
              <p className="form-error" role="alert">
                {optionError}
              </p>
              <button
                type="button"
                className="button-secondary button-small"
                onClick={() => void loadEngineers()}
                disabled={saving}
              >
                重试读取名单
              </button>
            </div>
          )}
          {!engineers && !optionError && (
            <p role="status">正在读取工程师名单…</p>
          )}
          <form
            className="stack-form"
            onSubmit={(event) => {
              if (
                !engineers ||
                !typedName ||
                hasSameMemberName ||
                hasSameAccountName ||
                saving
              ) {
                event.preventDefault();
                return;
              }
              void save(
                event,
                async () => {
                  await addProjectMemberByName(project.id, {
                    display_name: typedName,
                  });
                  setMemberName('');
                },
                `已录入 ${typedName}。该成员暂不能登录。`,
              );
            }}
          >
            <label>
              成员姓名
              <input
                type="search"
                value={memberName}
                maxLength={80}
                autoComplete="off"
                onChange={(event) => setMemberName(event.target.value)}
                placeholder="输入姓名，查找或录入成员"
                disabled={saving}
              />
            </label>
            {hasSameMemberName && <small>本项目已有同名成员。</small>}
            {matchingEngineers.length > 0 && (
              <ul
                className="project-settings-list project-member-matches"
                aria-label="匹配的工程师账号"
              >
                {matchingEngineers.slice(0, 8).map((person) => (
                  <li key={person.id}>
                    <span>
                      {person.display_name}
                      {person.employee_no && ` · ${person.employee_no}`}
                    </span>
                    <button
                      type="button"
                      className="button-secondary button-small"
                      disabled={saving}
                      onClick={() => void addExistingEngineer(person)}
                      aria-label={`添加已有账号 ${person.display_name}${person.employee_no ? ` ${person.employee_no}` : ''}`}
                    >
                      添加已有账号
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {matchingEngineers.length > 8 && (
              <small>请输入完整姓名以缩小结果范围。</small>
            )}
            {!!engineers &&
              !!typedName &&
              !hasSameMemberName &&
              !hasSameAccountName && (
                <>
                  <small>
                    直接录入姓名只添加到项目名册。需要填日报的成员请选择已有账号。
                  </small>
                  <button disabled={saving}>按姓名录入</button>
                </>
              )}
          </form>
        </div>
      </div>
    </details>
  );
}
