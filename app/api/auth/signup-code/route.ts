export const dynamic = "force-dynamic";

import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { rateLimitResponse, rateLimitShared } from "@/lib/rate-limit";
import { clientIp } from "@/lib/security";
import { adminClient, readCredentials, sendSignupCode } from "@/lib/signup";

// POST /api/auth/signup-code
// Sends a new code to someone who signs in before confirming their email. Needs the right password,
// so it can't be used to find out which addresses have accounts or to fill someone's inbox.
export async function POST(request: NextRequest) {
  if (!(await rateLimitShared(`signup-code:ip:${clientIp(request)}`, 30, 3_600_000))) return rateLimitResponse();
  const login = readCredentials(await request.json().catch(() => ({})));
  if ("error" in login) return NextResponse.json({ error: login.error }, { status: login.status });

  const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await anon.auth.signInWithPassword(login);
  if (error?.code !== "email_not_confirmed") return NextResponse.json({ error: "Sign in again to get a new code." }, { status: 400 });
  if (!(await rateLimitShared(`signup-code:${login.email}`, 6, 3_600_000))) return rateLimitResponse();

  const failed = await sendSignupCode(adminClient(), login.email, login.password);
  if (failed) return NextResponse.json({ error: failed.error }, { status: failed.status });
  return NextResponse.json({ ok: true });
}
