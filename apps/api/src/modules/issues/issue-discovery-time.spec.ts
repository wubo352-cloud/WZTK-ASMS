import { optionalIssueDiscoveryTime } from './issue-discovery-time';

describe('Issue discovery time validation', () => {
  const now = new Date('2026-12-03T04:00:00.000Z');

  it('preserves the server default when absent and converts explicit offsets to UTC', () => {
    expect(optionalIssueDiscoveryTime(undefined, now)).toBeUndefined();
    expect(
      optionalIssueDiscoveryTime(
        '2026-12-02T21:31:15.015+08:00',
        now,
      )?.toISOString(),
    ).toBe('2026-12-02T13:31:15.015Z');
    expect(
      optionalIssueDiscoveryTime('2026-12-03T04:02Z', now)?.toISOString(),
    ).toBe('2026-12-03T04:02:00.000Z');
  });

  it.each([
    '2026-12-03',
    '2026-12-03T11:45',
    '2026-02-29T08:00:00Z',
    '2026-11-31T08:00:00Z',
    '2026-12-02T24:00:00Z',
    '2026-12-02T08:00:00+14:30',
    '0999-01-01T08:00:00Z',
    '2026-12-03T04:02:00.001Z',
    null,
  ])('rejects malformed or future discovery time %s', (value) => {
    expect(() => optionalIssueDiscoveryTime(value, now)).toThrow(
      expect.objectContaining({
        status: 400,
        response: expect.objectContaining({
          fields: [expect.objectContaining({ field: 'discovered_at' })],
        }),
      }),
    );
  });
});
