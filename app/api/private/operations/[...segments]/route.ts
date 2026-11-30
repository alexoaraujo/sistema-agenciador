import { authClient, authConfig } from "../../../../../lib/auth0";
import { ownerAccess } from "../../../../../lib/owner-access";
import { executeOperational, operationalEnabled } from "../../../../../lib/operational-db";
import { handleOperational } from "../../../../../lib/operational-http.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = {params: Promise<{segments: string[]}>};

async function dispatch(request: Request, context: Context) {
  const {segments} = await context.params;
  return handleOperational(request, segments, {
    authorize: async () => {
      const config = authConfig();
      if (!config) return {status:503, issuer:"",subject:"",origin:""};
      const session = await authClient(config).getSession();
      return {status:ownerAccess(session,config),issuer:config.issuer,subject:config.subject,origin:config.appBaseUrl};
    },
    enabled: operationalEnabled,
    execute: executeOperational
  });
}
export const GET = dispatch;
export const POST = dispatch;
export const PUT = dispatch;
export const DELETE = dispatch;
