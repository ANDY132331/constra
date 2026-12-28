export const dynamic = "force-dynamic";

import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { rateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { finishSignup, readDetails } from "@/lib/signup";

// POST /api/complete-signup
// Step 2 of signing up: the caller has confirmed their email and has a session. Creates their company
// and/or profile, from the details sent here or, if the page was closed, those saved in step 1.
export async function POST(request: NextRequest) {
  const authClient = await createClient();
  const { data: { user } } = await authClient.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!rateLimit(`complete-signup:${user.id}`, 20, 3_600_000)) return rateLimitResponse();

  const raw = await request.json().catch(() => ({}));
  const details = raw?.kind === "create" || raw?.kind === "join" ? readDetails(raw, raw.kind) : null;
  if (details && "error" in details) return NextResponse.json({ error: details.error }, { status: details.status });

  const failed = await finishSignup(user, details);
  if (failed) return NextResponse.json({ error: failed.error }, { status: failed.status });
  return NextResponse.json({ ok: true });
}
