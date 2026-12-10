import { authConfig } from "../../../../lib/auth0";
import { attestRuntimeRequest } from "../../../../lib/permanent-runtime-attestation.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = {"Cache-Control":"private, no-store, max-age=0","Pragma":"no-cache","X-Content-Type-Options":"nosniff"};

export async function POST(request: Request) {
  const result = await attestRuntimeRequest(process.env, authConfig(), request);
  if (!result) return Response.json({error:"not_found"},{status:404,headers});
  return Response.json(result,{status:200,headers});
}
