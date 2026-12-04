import { NextRequest, NextResponse } from "next/server";
import { authConfig, authClient } from "./lib/auth0";

export async function proxy(request: NextRequest) {
  const config = authConfig();
  if (!config) return NextResponse.json({error: "unavailable"}, {status: 503, headers: {"Cache-Control":"no-store"}});
  // SDK mounts authentication routes and manages the encrypted session.
  return authClient(config).middleware(request);
}
export const config = { matcher: ["/auth/:path*", "/api/private/:path*"] };
