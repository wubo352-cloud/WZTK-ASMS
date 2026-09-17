import { BadRequestException } from '@nestjs/common';

export function requiredText(
  value: unknown,
  field: string,
  maxLength: number,
): string {
  if (
    typeof value !== 'string' ||
    value.trim().length === 0 ||
    value.trim().length > maxLength
  ) {
    invalid(field, `必须为 1-${maxLength} 个字符`);
  }

  return value.trim();
}

export function optionalText(
  value: unknown,
  field: string,
  maxLength: number,
): string | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  return requiredText(value, field, maxLength);
}

export function isoDate(value: unknown, field: string): Date {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    invalid(field, '必须使用 YYYY-MM-DD 格式');
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) {
    invalid(field, '日期无效');
  }

  if (parsed.toISOString().slice(0, 10) !== value) {
    invalid(field, '日期无效');
  }

  return parsed;
}

export function enumValue<T extends string>(
  value: unknown,
  field: string,
  allowed: readonly T[],
): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    invalid(field, `必须为 ${allowed.join('、')} 之一`);
  }

  return value as T;
}

export function invalid(field: string, message: string): never {
  throw new BadRequestException({
    code: 'VALIDATION_ERROR',
    message: '请求参数不正确',
    fields: [{ field, message }],
  });
}
