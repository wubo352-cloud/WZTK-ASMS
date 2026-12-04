import type { IssueAssignmentRequest, IssueSummary } from '@wztk/contracts';
import { type FormEvent, useEffect, useState } from 'react';

import {
  errorMessage,
  fetchIssueAssignmentOptions,
} from '../shared/api/client';
import { departmentLabels, positionLabels } from './personnel-labels';

type AssignmentOptions = Awaited<
  ReturnType<typeof fetchIssueAssignmentOptions>
>;
type AssignmentCandidate = AssignmentOptions['candidates'][number];

type OptionsState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; options: AssignmentOptions };

function companyGroups(candidates: readonly AssignmentCandidate[]) {
  const grouped = new Map<string, AssignmentCandidate[]>();
  for (const candidate of candidates) {
    const department = candidate.department_code
      ? departmentLabels[candidate.department_code]
      : '未设置部门';
    const group = grouped.get(department);
    if (group) group.push(candidate);
    else grouped.set(department, [candidate]);
  }
  return grouped;
}

function personOption(candidate: AssignmentCandidate) {
  return (
    <option key={candidate.id} value={candidate.id}>
      {[
        candidate.display_name,
        candidate.position_code && positionLabels[candidate.position_code],
        candidate.employee_no,
      ]
        .filter(Boolean)
        .join(' · ')}
    </option>
  );
}

export function IssueAssignmentForm({
  issue,
  projectId,
  submitting,
  onAssign,
  onCancel,
}: {
  issue: IssueSummary;
  projectId: string;
  submitting: boolean;
  onAssign: (details: Omit<IssueAssignmentRequest, 'version'>) => void;
  onCancel: () => void;
}) {
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [state, setState] = useState<OptionsState>({ kind: 'loading' });
  const [validationError, setValidationError] = useState('');

  useEffect(() => {
    const request = new AbortController();
    fetchIssueAssignmentOptions(projectId, issue.id, request.signal)
      .then((options) => {
        if (!request.signal.aborted) setState({ kind: 'ready', options });
      })
      .catch((error: unknown) => {
        if (!request.signal.aborted) {
          setState({ kind: 'error', message: errorMessage(error) });
        }
      });
    return () => request.abort();
  }, [projectId, issue.id, loadAttempt]);

  const options = state.kind === 'ready' ? state.options : undefined;
  const hasCandidates = !!options?.candidates.length;
  const companyWide = options?.scope === 'COMPANY';
  const currentOwner = options?.candidates.find(
    (candidate) => candidate.id === issue.owner_id,
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const ownerId = String(fields.get('owner_id') ?? '');
    const dueOn = String(fields.get('due_on') ?? '');
    const nextStep = String(fields.get('next_step') ?? '').trim();
    const reason = String(fields.get('reason') ?? '').trim();
    if (!dueOn || !nextStep || !reason) {
      setValidationError('请补齐计划处理日期、下一步和分派说明。');
      return;
    }
    if (!options?.candidates.some((candidate) => candidate.id === ownerId)) {
      setValidationError('请选择一位可分派的负责人。');
      return;
    }
    setValidationError('');
    onAssign({
      owner_id: ownerId,
      due_on: dueOn,
      next_step: nextStep,
      reason,
    });
  }

  return (
    <form className="stack-form compact-form" onSubmit={submit}>
      {state.kind === 'loading' && <p role="status">正在读取可分派人员…</p>}
      {state.kind === 'error' && (
        <>
          <p className="form-error" role="alert">
            读取可分派人员失败。{state.message}
          </p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              setState({ kind: 'loading' });
              setLoadAttempt((attempt) => attempt + 1);
            }}
          >
            重试读取人员
          </button>
        </>
      )}
      {options && !hasCandidates && (
        <p role="status">
          {companyWide
            ? '暂无已启用且有问题处理权限的公司人员。'
            : '当前项目暂无可分派的成员。'}
        </p>
      )}
      {options && hasCandidates && (
        <label>
          分派负责人
          <select
            name="owner_id"
            required
            defaultValue={currentOwner?.id ?? ''}
            disabled={submitting}
          >
            <option value="" disabled>
              {companyWide ? '请选择公司人员' : '请选择有效项目成员'}
            </option>
            {companyWide
              ? Array.from(
                  companyGroups(options.candidates),
                  ([name, people]) => (
                    <optgroup key={name} label={name}>
                      {people.map(personOption)}
                    </optgroup>
                  ),
                )
              : options.candidates.map(personOption)}
          </select>
        </label>
      )}
      <label>
        计划处理日期
        <input type="date" name="due_on" required defaultValue={issue.due_on} />
      </label>
      <label>
        下一步
        <textarea
          name="next_step"
          required
          maxLength={1000}
          rows={2}
          defaultValue={issue.next_step}
        />
      </label>
      <label>
        分派说明
        <textarea name="reason" required maxLength={1000} rows={2} />
      </label>
      {validationError && (
        <p className="form-error" role="alert">
          {validationError}
        </p>
      )}
      <button disabled={submitting || !hasCandidates}>确认分派</button>
      <button
        type="button"
        className="button-secondary"
        disabled={submitting}
        onClick={onCancel}
      >
        取消
      </button>
    </form>
  );
}
