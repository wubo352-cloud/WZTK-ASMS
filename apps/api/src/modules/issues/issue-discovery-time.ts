import { invalid, isoDate } from '../../common/validation/request-validation';

const timestampWithZone =
  /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:0\d|1[0-3]):[0-5]\d|[+-]14:00)$/;
const allowedClockSkewMs = 2 * 60 * 1000;

export function optionalIssueDiscoveryTime(
  value: unknown,
  now = new Date(),
): Date | undefined {
  if (value === undefined) return undefined;
  const match =
    typeof value === 'string' ? timestampWithZone.exec(value) : null;
  if (!match?.[1] || typeof value !== 'string') {
    invalid(
      'discovered_at',
      '请提供含时区的 ISO 日期时间，例如 2026-12-03T08:30:00+08:00',
    );
  }

  const localDay = isoDate(match[1], 'discovered_at');
  const instant = new Date(value);
  if (
    !Number.isFinite(instant.getTime()) ||
    localDay.getUTCFullYear() < 1000 ||
    instant.getUTCFullYear() < 1000
  ) {
    invalid('discovered_at', '发现时间无效');
  }
  if (instant.getTime() > now.getTime() + allowedClockSkewMs) {
    invalid('discovered_at', '发现时间不能晚于当前时间超过两分钟');
  }
  return instant;
}
