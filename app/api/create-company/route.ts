export const dynamic = "force-dynamic";

import { NextResponse, type NextRequest } from "next/server";
import { rateLimitResponse, rateLimitShared } from "@/lib/rate-limit";
import { clientIp } from "@/lib/security";
import { readCredentials, readDetails, startSignup } from "@/lib/signup";

// POST /api/create-company
// Step 1 of a new company: an unconfirmed login, and a code sent to its email. The company itself is
// created by /api/complete-signup once the code is confirmed.
export async function POST(request: NextRequest) {
  // Counts "send it again" too
  if (!(await rateLimitShared(`create-company:${clientIp(request)}`, 15, 3_600_000))) return rateLimitResponse();

  const raw = await request.json().catch(() => ({}));
  const login = readCredentials(raw);
  if ("error" in login) return NextResponse.json({ error: login.error }, { status: login.status });
  const details = readDetails(raw, "create");
  if ("error" in details) return NextResponse.json({ error: details.error }, { status: details.status });
  if (!(await rateLimitShared(`signup-code:${login.email}`, 6, 3_600_000))) return rateLimitResponse();

  const failed = await startSignup(login.email, login.password, details);
  if (failed) return NextResponse.json({ error: failed.error }, { status: failed.status });
  return NextResponse.json({ ok: true, needsCode: true });
}
