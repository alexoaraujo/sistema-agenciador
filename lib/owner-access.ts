// Pure authorization decision; only use with an SDK-validated session.
export function ownerAccess(session: {user?: {sub?: string; iss?: unknown}} | null, expected: {subject: string; issuer: string}): 200 | 401 | 403 {
  if (!session?.user?.sub) return 401;
  if (session.user.sub !== expected.subject || (session.user.iss !== undefined && session.user.iss !== expected.issuer)) return 403;
  // Auth0 SDK validates OIDC issuer against its fixed configured tenant.
  return 200;
}
