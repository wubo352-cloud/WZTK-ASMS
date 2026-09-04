export interface RefreshCookieOptions {
  readonly httpOnly: boolean;
  readonly secure: boolean;
  readonly sameSite: 'Strict' | 'Lax';
  readonly path: string;
  readonly maxAge: number;
  readonly expires?: Date;
}

export function parseCookieHeader(
  cookieHeader: string | undefined,
): Record<string, string> {
  if (!cookieHeader) {
    return {};
  }

  return cookieHeader
    .split(';')
    .reduce<Record<string, string>>((cookies, part) => {
      const [rawName, ...rawValue] = part.trim().split('=');

      if (!rawName || rawValue.length === 0) {
        return cookies;
      }

      cookies[rawName] = decodeURIComponent(rawValue.join('='));
      return cookies;
    }, {});
}

export function serializeRefreshCookie(
  name: string,
  value: string,
  options: RefreshCookieOptions,
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Max-Age=${options.maxAge}`,
    `Path=${options.path}`,
    `SameSite=${options.sameSite}`,
  ];

  if (options.expires) {
    parts.push(`Expires=${options.expires.toUTCString()}`);
  }

  if (options.httpOnly) {
    parts.push('HttpOnly');
  }

  if (options.secure) {
    parts.push('Secure');
  }

  return parts.join('; ');
}
