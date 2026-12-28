export const dynamic = "force-dynamic";

import { NextResponse, type NextRequest } from "next/server";
import { rateLimitResponse, rateLimitShared } from "@/lib/rate-limit";
import { clientIp } from "@/lib/security";
import { adminClient, findCompanyByCode, readCredentials, readDetails, startSignup } from "@/lib/signup";

// POST /api/join
// Step 1 of joining a company by invite code: an unconfirmed login, and a code sent to its email.
// The profile is created by /api/complete-signup once the code is confirmed.
export async function POST(request: NextRequest) {
  // A whole crew can sign up from one site's wifi, so this allows for more than one person
  if (!(await rateLimitShared(`join:${clientIp(request)}`, 60, 3_600_000))) return rateLimitResponse();

  const raw = await request.json().catch(() => ({}));
  const login = readCredentials(raw);
  if ("error" in login) return NextResponse.json({ error: login.error }, { status: login.status });
  const details = readDetails(raw, "join");
  if ("error" in details) return NextResponse.json({ error: details.error }, { status: details.status });
  if (details.kind !== "join" || !(await findCompanyByCode(adminClient(), details.inviteCode))) {
    return NextResponse.json({ error: "Invalid invite code." }, { status: 404 });
  }
  if (!(await rateLimitShared(`signup-code:${login.email}`, 6, 3_600_000))) return rateLimitResponse();

  const failed = await startSignup(login.email, login.password, details);
  if (failed) return NextResponse.json({ error: failed.error }, { status: failed.status });
  return NextResponse.json({ ok: true, needsCode: true });
}
