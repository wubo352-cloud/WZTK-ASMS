import type {
  ProjectCreateOptions,
  ProjectDetail,
  ProjectStageSummary,
  ProjectStatus,
  ProjectUserOption,
  RiskLevel,
  TaskStatus,
} from '@wztk/contracts';
import { type FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import {
  addCommissioningStages,
  addProjectMember,
  addProjectMemberByName,
  addProjectStage,
  createProject,
  createProjectCustomer,
  errorMessage,
  fetchProjectCreateOptions,
  fetchProjectMemberOptions,
  removeProjectMember,
  updateProjectStage,
  updateProjectStatus,
} from '../shared/api/client';
import './project-milestones.css';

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
  canManageProject = true,
  canManageMembers = true,
  onChanged,
}: {
  project: ProjectDetail;
  canManageProject?: boolean;
  canManageMembers?: boolean;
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
        if (event.currentTarget.open && canManageMembers && !engineers)
          void loadEngineers();
      }}
    >
      <summary>项目设置和成员</summary>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      <div className="project-management-grid">
        {canManageProject && (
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
        )}
        {canManageMembers && (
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
        )}
      </div>
    </details>
  );
}

const stageStatuses: Record<TaskStatus, string> = {
  TODO: '待开始',
  IN_PROGRESS: '进行中',
  BLOCKED: '受阻',
  DONE: '已完成',
  CANCELLED: '已取消',
};

const templateStages = ['单机调试', '联机试运行', '验收', '移交'];
const shanghaiDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function ProjectMilestones({
  project,
  canManage,
  onChanged,
}: {
  project: ProjectDetail;
  canManage: boolean;
  onChanged: () => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const currentStage =
    project.stages.find(
      ({ status }) => status === 'IN_PROGRESS' || status === 'BLOCKED',
    ) ?? project.stages.find(({ status }) => status === 'TODO');
  const today = shanghaiDate.format(new Date());
  const owners = new Map<string, string>([
    [project.manager.id, project.manager.display_name],
  ]);
  for (const member of project.members) {
    if (
      (!member.account_status || member.account_status === 'ACTIVE') &&
      member.joined_on <= today &&
      (!member.left_on || member.left_on >= today)
    ) {
      owners.set(member.user_id, member.display_name);
    }
  }
  const hasMissingTemplateStages = templateStages.some(
    (name) => !project.stages.some((stage) => stage.name === name),
  );

  async function addStages(
    action: () => Promise<unknown>,
    ok: string,
    form?: HTMLFormElement,
  ) {
    setSaving(true);
    setMessage('');
    setError('');
    try {
      await action();
      form?.reset();
      await onChanged();
      setMessage(ok);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  async function addCustomStage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    await addStages(
      () =>
        addProjectStage(project.id, {
          name: String(fields.get('name')).trim(),
          planned_end_on: String(fields.get('planned_end_on')) || undefined,
        }),
      '阶段已添加。',
      form,
    );
  }

  return (
    <section
      className="panel project-milestones"
      aria-labelledby="project-milestone-title"
    >
      <header className="project-milestones-heading">
        <div>
          <h2 id="project-milestone-title">项目里程碑</h2>
          <p className="muted">
            {currentStage ? (
              <>
                当前阶段 <strong>{currentStage.name}</strong>
              </>
            ) : project.stages.length > 0 ? (
              '当前无待办阶段。'
            ) : (
              '尚未设置项目阶段。'
            )}
          </p>
        </div>
        {canManage && hasMissingTemplateStages && (
          <button
            className="button-secondary"
            type="button"
            disabled={saving}
            onClick={() =>
              void addStages(
                () => addCommissioningStages(project.id),
                '已添加标准调试阶段。',
              )
            }
          >
            添加标准调试阶段
          </button>
        )}
      </header>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {project.stages.length > 0 && (
        <ol className="milestone-list">
          {project.stages.map((stage) => (
            <li key={stage.id}>
              <MilestoneCard
                stage={stage}
                projectId={project.id}
                owners={owners}
                canManage={canManage}
                current={stage.id === currentStage?.id}
                today={today}
                onChanged={onChanged}
              />
            </li>
          ))}
        </ol>
      )}
      {canManage && (
        <details className="milestone-edit">
          <summary>添加自定义阶段</summary>
          <form
            className="stack-form compact-form"
            onSubmit={(event) => void addCustomStage(event)}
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
        </details>
      )}
    </section>
  );
}

function MilestoneCard({
  stage,
  projectId,
  owners,
  canManage,
  current,
  today,
  onChanged,
}: {
  stage: ProjectStageSummary;
  projectId: string;
  owners: ReadonlyMap<string, string>;
  canManage: boolean;
  current: boolean;
  today: string;
  onChanged: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const inProgress = stage.status !== 'DONE' && stage.status !== 'CANCELLED';
  const overdue =
    inProgress && stage.planned_end_on && stage.planned_end_on < today;
  const slipped =
    inProgress &&
    stage.planned_end_on &&
    stage.expected_end_on &&
    stage.expected_end_on > stage.planned_end_on;
  return (
    <article
      className="milestone-card workflow-target"
      id={'stage-' + stage.id}
      tabIndex={-1}
    >
      <header className="project-milestones-heading">
        <h3>{stage.name}</h3>
        <span
          className={
            overdue || slipped || stage.status === 'BLOCKED'
              ? 'milestone-status milestone-risk'
              : 'milestone-status'
          }
        >
          {stageStatuses[stage.status]}
          {overdue ? ' · 已超计划' : slipped ? ' · 预计延期' : ''}
        </span>
      </header>
      <dl className="milestone-dates">
        <div>
          <dt>原计划</dt>
          <dd>{stage.planned_end_on ?? '未设定'}</dd>
        </div>
        <div>
          <dt>预计完成</dt>
          <dd>{stage.expected_end_on ?? '未设定'}</dd>
        </div>
        <div>
          <dt>实际完成</dt>
          <dd>
            {stage.completed_at
              ? shanghaiDate.format(new Date(stage.completed_at))
              : '未记录'}
          </dd>
        </div>
        <div>
          <dt>负责人</dt>
          <dd>{stage.owner?.display_name ?? '未指定'}</dd>
        </div>
      </dl>
      {(current ||
        stage.blocker ||
        stage.next_action ||
        stage.acceptance_evidence) && (
        <dl className="milestone-notes">
          {(current || stage.blocker) && (
            <div>
              <dt>阻塞</dt>
              <dd>{stage.blocker ?? '未记录'}</dd>
            </div>
          )}
          {(current || stage.next_action) && (
            <div>
              <dt>下一步</dt>
              <dd>{stage.next_action ?? '未记录'}</dd>
            </div>
          )}
          {stage.acceptance_evidence && (
            <div>
              <dt>验收依据</dt>
              <dd>{stage.acceptance_evidence}</dd>
            </div>
          )}
        </dl>
      )}
      {canManage && stage.version !== undefined && (
        <>
          <button
            className="button-secondary"
            type="button"
            aria-expanded={editing}
            onClick={() => setEditing(!editing)}
          >
            {editing ? '收起阶段编辑' : '编辑阶段'}
          </button>
          {editing && (
            <MilestoneForm
              key={stage.version}
              projectId={projectId}
              stage={stage}
              version={stage.version}
              owners={owners}
              onSaved={async () => {
                await onChanged();
                setEditing(false);
              }}
            />
          )}
        </>
      )}
    </article>
  );
}

function MilestoneForm({
  projectId,
  stage,
  version,
  owners,
  onSaved,
}: {
  projectId: string;
  stage: ProjectStageSummary;
  version: number;
  owners: ReadonlyMap<string, string>;
  onSaved: () => Promise<void>;
}) {
  const [status, setStatus] = useState(stage.status);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const read = (name: string) =>
      String(fields.get(name) ?? '').trim() || null;
    setSaving(true);
    setError('');
    try {
      await updateProjectStage(projectId, stage.id, {
        version,
        status,
        owner_id: read('owner_id'),
        planned_end_on: read('planned_end_on'),
        expected_end_on: read('expected_end_on'),
        blocker: read('blocker'),
        next_action: read('next_action'),
        acceptance_evidence: read('acceptance_evidence'),
      });
      await onSaved();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="stack-form compact-form milestone-form"
      onSubmit={(event) => void submit(event)}
    >
      <label>
        阶段状态
        <select
          name="status"
          value={status}
          onChange={(event) => setStatus(event.target.value as TaskStatus)}
        >
          {Object.entries(stageStatuses).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        阶段负责人
        <select name="owner_id" defaultValue={stage.owner?.id ?? ''}>
          <option value="">未指定</option>
          {stage.owner && !owners.has(stage.owner.id) && (
            <option value={stage.owner.id}>
              {stage.owner.display_name}（原负责人）
            </option>
          )}
          {[...owners].map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label>
        原计划完成日
        <input
          type="date"
          name="planned_end_on"
          defaultValue={stage.planned_end_on}
        />
      </label>
      <label>
        预计完成日
        <input
          type="date"
          name="expected_end_on"
          defaultValue={stage.expected_end_on}
        />
      </label>
      <label>
        阻塞原因
        <textarea
          name="blocker"
          maxLength={2000}
          rows={2}
          defaultValue={stage.blocker}
        />
      </label>
      <label>
        下一步
        <textarea
          name="next_action"
          maxLength={2000}
          rows={2}
          defaultValue={stage.next_action}
        />
      </label>
      <label>
        验收依据
        <textarea
          name="acceptance_evidence"
          maxLength={2000}
          rows={2}
          required={
            status === 'DONE' &&
            (stage.status !== 'DONE' || Boolean(stage.acceptance_evidence))
          }
          defaultValue={stage.acceptance_evidence}
          placeholder="例如验收记录编号和通过的检查项"
        />
      </label>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      <button disabled={saving}>{saving ? '保存中…' : '保存阶段'}</button>
    </form>
  );
}
