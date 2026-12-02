import { authClient, authConfig } from "../../../../lib/auth0";
import { ownerAccess } from "../../../../lib/owner-access";
import { verifyDatabaseOwner } from "../../../../lib/owner-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function response(status: number) {
  return Response.json({authorized: status === 200}, {status, headers: {"Cache-Control":"no-store"}});
}
export async function GET() {
  try {
    const config = authConfig();
    if (!config) return response(503);
    const session = await authClient(config).getSession();
    const decision = ownerAccess(session, config);
    if (decision !== 200) return response(decision);
    return response(await verifyDatabaseOwner(config.issuer, config.subject) ? 200 : 403);
  } catch {
    return response(503);
  }
}
