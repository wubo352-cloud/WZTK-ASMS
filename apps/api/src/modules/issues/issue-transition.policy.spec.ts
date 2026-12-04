import { IssueTransitionPolicy } from './issue-transition.policy';

describe('IssueTransitionPolicy', () => {
  const policy = new IssueTransitionPolicy();

  it.each(['PROJECT_MANAGER', 'AFTER_SALES_SUPERVISOR'] as const)(
    'allows %s to close an issue after verification',
    (role) => {
      expect(() =>
        policy.assertAllowed(role, 'VERIFYING', 'CLOSED'),
      ).not.toThrow();
    },
  );

  it('prevents an engineer from final close', () => {
    expect(() =>
      policy.assertAllowed('ENGINEER', 'VERIFYING', 'CLOSED'),
    ).toThrow(expect.objectContaining({ status: 403 }));
  });

  it('prevents an executive viewer from changing issue state', () => {
    expect(() =>
      policy.assertAllowed('EXECUTIVE_VIEWER', 'OPEN', 'ANALYZING'),
    ).toThrow(expect.objectContaining({ status: 403 }));
  });

  it('allows only supervisors to reopen', () => {
    expect(() =>
      policy.assertAllowed('AFTER_SALES_SUPERVISOR', 'CLOSED', 'OPEN'),
    ).not.toThrow();
    expect(() =>
      policy.assertAllowed('PROJECT_MANAGER', 'CLOSED', 'OPEN'),
    ).toThrow(expect.objectContaining({ status: 403 }));
    expect(() =>
      policy.assertAllowed('SYSTEM_ADMIN', 'CLOSED', 'OPEN'),
    ).toThrow(expect.objectContaining({ status: 403 }));
  });

  it('does not allow a system administrator to bypass the closure business rule', () => {
    expect(() =>
      policy.assertAllowed('SYSTEM_ADMIN', 'VERIFYING', 'CLOSED'),
    ).toThrow(expect.objectContaining({ status: 403 }));
  });
});
