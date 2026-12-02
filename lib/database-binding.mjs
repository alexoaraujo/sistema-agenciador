// Shared, fail-closed PostgreSQL runtime connection contract.
export function runtimeDatabaseBinding(env) {
  if (!env || typeof env !== "object") return null;

  const connection = env.DATABASE_URL;
  const expectedHost = env.AGENCY_DB_HOST;
  if (
    typeof connection !== "string" ||
    !connection ||
    typeof expectedHost !== "string" ||
    !expectedHost ||
    expectedHost.trim() !== expectedHost
  ) return null;

  try {
    const url = new URL(connection);
    const query = url.searchParams;
    if (
      !["postgres:", "postgresql:"].includes(url.protocol) ||
      url.username !== "agenciador_runtime_login" ||
      !url.password ||
      url.hostname !== expectedHost ||
      !url.hostname.endsWith(".neon.tech") ||
      url.hostname.includes("-pooler.") ||
      url.port ||
      url.hash ||
      url.pathname !== "/agenciador_db" ||
      query.size !== 2 ||
      query.getAll("sslmode").length !== 1 ||
      query.get("sslmode") !== "verify-full" ||
      query.getAll("channel_binding").length !== 1 ||
      query.get("channel_binding") !== "require"
    ) return null;

    return {connection, host: url.hostname};
  } catch {
    return null;
  }
}
