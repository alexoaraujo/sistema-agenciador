import { authClient, authConfig } from "../../../../../lib/auth0";
import { ownerAccess } from "../../../../../lib/owner-access";
import { executeOperational, operationalEnabled } from "../../../../../lib/operational-db";
import { handleOperational } from "../../../../../lib/operational-http.mjs";
import { bindingHeader, verifyRequestBinding } from "../../../../../lib/postmerge-runtime-binding.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = {params: Promise<{segments: string[]}>};

async function dispatch(request: Request, context: Context) {
  const {segments} = await context.params;
  let proof: string | null = null;
  const response = await handleOperational(request, segments, {
    authorize: async () => {
      const config = authConfig();
      if (!config) return {status:503, issuer:"",subject:"",origin:""};
      const session = await authClient(config).getSession();
      const status=ownerAccess(session,config);
      if(status!==200)return {status,issuer:config.issuer,subject:config.subject,origin:config.appBaseUrl};
      const binding=verifyRequestBinding(process.env,request.headers.get(bindingHeader));
      if(binding.required&&!binding.digest)return {status:503,issuer:"",subject:"",origin:""};
      proof=binding.digest;
      return {status,issuer:config.issuer,subject:config.subject,origin:config.appBaseUrl};
    },
    enabled: operationalEnabled,
    execute: executeOperational
  });
  if(proof)response.headers.set(bindingHeader,proof);
  return response;
}
export const GET = dispatch;
export const POST = dispatch;
export const PUT = dispatch;
export const DELETE = dispatch;
