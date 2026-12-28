import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { sendEmail, emailShell, welcomeEmail, APP_URL } from "@/lib/email";

// Sign-up in two steps, so nobody can register with an address that isn't theirs:
//   1. startSignup   creates an unconfirmed login and emails a code to it
//   2. finishSignup  runs once the code is confirmed, and creates the company and/or profile
// The details are also kept in app_metadata (only the server can write it), in case the person closes
// the page between the two.

export type SignupDetails =
  | { kind: "create"; firstName: string; lastName: string; companyName: string; currency: string; language: string; industry: string }
  | { kind: "join"; firstName: string; lastName: string; inviteCode: string };

export type Failure = { error: string; status: number };

export function adminClient(): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max + 1) : "");
const TOO_LONG: Failure = { error: "One or more fields exceed the maximum allowed length.", status: 400 };

export function readCredentials(raw: Record<string, unknown>): { email: string; password: string } | Failure {
  const email = str(raw.email, 254).toLowerCase();
  const password = typeof raw.password === "string" ? raw.password : "";
  if (!email || !password) return { error: "Missing required fields.", status: 400 };
  if (email.length > 254 || password.length > 128) return TOO_LONG;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Enter a valid email address.", status: 400 };
  if (password.length < 8) return { error: "Password must be at least 8 characters.", status: 400 };
  return { email, password };
}

export function readDetails(raw: Record<string, unknown>, kind: "create" | "join"): SignupDetails | Failure {
  const firstName = str(raw.firstName, 50), lastName = str(raw.lastName, 50);
  if (!firstName) return { error: "Missing required fields.", status: 400 };
  if (firstName.length > 50 || lastName.length > 50) return TOO_LONG;
  if (kind === "join") {
    const inviteCode = str(raw.inviteCode, 20).toUpperCase();
    if (!inviteCode) return { error: "Missing required fields.", status: 400 };
    if (inviteCode.length > 20) return TOO_LONG;
    return { kind, firstName, lastName, inviteCode };
  }
  const companyName = str(raw.companyName, 100);
  if (!companyName) return { error: "Missing required fields.", status: 400 };
  if (companyName.length > 100) return TOO_LONG;
  return {
    kind, firstName, lastName, companyName,
    currency: str(raw.currency, 3).slice(0, 3) || "USD",
    language: str(raw.language, 8).slice(0, 8) || "en",
    industry: str(raw.industry, 60).slice(0, 60) || "Construction",
  };
}

export async function findCompanyByCode(admin: SupabaseClient, inviteCode: string) {
  const { data } = await admin.from("companies").select("id, name").eq("invite_code", inviteCode).maybeSingle();
  return data as { id: string; name: string } | null;
}

/** Emails a fresh code to a login that exists but isn't confirmed. */
export async function sendSignupCode(admin: SupabaseClient, email: string, password: string): Promise<Failure | null> {
  const { data, error } = await admin.auth.admin.generateLink({ type: "signup", email, password });
  const code = data?.properties?.email_otp;
  if (error || !code) {
    console.error("[signup] couldn't make a code:", error?.message);
    return { error: "We couldn't send your code. Please try again in a minute.", status: 502 };
  }
  const { error: sendError } = await sendEmail({
    to: email,
    subject: `${code} is your Constra code`,
    html: emailShell({
      company: "Constra",
      preheader: `Your code is ${code}`,
      body: `
        <h2>Confirm your email</h2>
        <p>Enter this code in Constra to finish signing up:</p>
        <p style="font-size:32px;font-weight:800;letter-spacing:.18em;color:#111;margin:18px 0">${esc(code)}</p>
        <p>It works once and expires in <strong>1 hour</strong>. If you asked for more than one code, use the newest.</p>
        <p style="color:#aaa;font-size:12px;margin-top:20px">If you didn't sign up for Constra, ignore this email. Nobody can use your address without the code, so don't share it.</p>
      `,
    }),
  });
  if (sendError) {
    console.error("[signup] code email failed:", sendError.message);
    return { error: "We couldn't send your code. Check the email address, then try again.", status: 502 };
  }
  return null;
}

const EXISTS: Failure = { error: "An account with this email already exists. Sign in instead, or use a different email.", status: 400 };
export const alreadyExists = (e: { message?: string; code?: string } | null) =>
  !!e && (e.code === "email_exists" || e.code === "user_already_exists" || /already (been )?registered|already exists/i.test(e.message ?? ""));

/** The id of a login that was started with this address but never confirmed. Supabase refuses the call for a confirmed one. */
export async function findUnconfirmed(admin: SupabaseClient, email: string, password: string): Promise<string | null> {
  const { data, error } = await admin.auth.admin.generateLink({ type: "signup", email, password });
  return error || !data?.user || data.user.email_confirmed_at ? null : data.user.id;
}

export async function startSignup(email: string, password: string, details: SignupDetails): Promise<Failure | null> {
  const admin = adminClient();
  const app_metadata = { pending_signup: details };
  const { error } = await admin.auth.admin.createUser({ email, password, email_confirm: false, app_metadata });
  if (error) {
    if (!alreadyExists(error)) return { error: error.message || "Sign-up failed.", status: 400 };
    // Someone may have started signing up with this address and never confirmed it. That must not lock
    // out its real owner.
    const pendingId = await findUnconfirmed(admin, email, password);
    if (!pendingId) return EXISTS;
    const { error: updateError } = await admin.auth.admin.updateUserById(pendingId, { password, app_metadata });
    if (updateError) return { error: updateError.message || "Sign-up failed.", status: 400 };
  }
  return sendSignupCode(admin, email, password);
}

function generateInviteCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // omits confusable chars
  // 32-char alphabet, so byte % 32 is unbiased
  const c = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => chars[b % 32]).join("");
  return `CN-${c.slice(0, 4)}-${c.slice(4)}`;
}

/** Creates the company and/or profile for a confirmed login. Safe to call twice. */
export async function finishSignup(user: User, given: SignupDetails | null): Promise<Failure | null> {
  if (!user.email || !user.email_confirmed_at) return { error: "Confirm your email first.", status: 403 };
  const admin = adminClient();
  const { data: existing, error: lookupError } = await admin.from("profiles").select("id").eq("id", user.id).maybeSingle();
  if (lookupError) return { error: "Something went wrong. Please try again.", status: 500 };
  if (existing) return null;

  const details = given ?? ((user.app_metadata?.pending_signup as SignupDetails | undefined) ?? null);
  if (!details) return { error: "Your sign-up details are missing. Please sign up again.", status: 400 };

  const email = user.email.toLowerCase();
  const isOwner = details.kind === "create";
  let company: { id: string; name: string } | null;
  let inviteCode = "";
  if (details.kind === "create") {
    inviteCode = generateInviteCode();
    const { data } = await admin.from("companies").insert({
      name: details.companyName,
      invite_code: inviteCode,
      plan: "free",
      currency: details.currency,
      language: details.language,
      industry: details.industry,
      trial_ends_at: new Date(Date.now() + 14 * 86_400_000).toISOString(),
    }).select("id, name").single();
    company = data as { id: string; name: string } | null;
    if (!company) return { error: "Failed to create company.", status: 500 };
  } else {
    company = await findCompanyByCode(admin, details.inviteCode);
    if (!company) return { error: "Invalid invite code.", status: 404 };
  }

  const { error: profileError } = await admin.from("profiles").insert({
    id: user.id,
    company_id: company.id,
    name: [details.firstName, details.lastName].filter(Boolean).join(" "),
    initials: [details.firstName[0], details.lastName?.[0]].filter(Boolean).join("").toUpperCase(),
    role: isOwner ? "Admin" : "Worker",
    custom_role: isOwner ? "Admin / Owner" : "",
    email,
    phone: "",
    color: isOwner ? "#F5C400" : "#3b82f6",
    clocked_in: false,
    hourly_rate: 0,
  });
  if (profileError) {
    if (isOwner) await admin.from("companies").delete().eq("id", company.id);
    // Two taps at once: the other request already finished
    if (profileError.code === "23505") return null;
    return { error: "Failed to create profile.", status: 500 };
  }
  await admin.auth.admin.updateUserById(user.id, { app_metadata: { pending_signup: null } }).catch(() => {});

  if (process.env.RESEND_API_KEY) {
    // Best effort: the account is ready whether or not this email goes out
    await sendEmail(isOwner ? {
      to: email,
      subject: `Welcome to Constra — ${company.name} is ready`,
      html: welcomeEmail({ firstName: details.firstName, companyName: company.name, inviteCode }),
    } : {
      to: email,
      subject: `You've joined ${company.name} on Constra`,
      html: emailShell({
        company: company.name,
        preheader: `You've been added to ${company.name} on Constra`,
        body: `
          <h2>Welcome to the team, ${esc(details.firstName)}! 🎉</h2>
          <p>You've successfully joined <strong>${esc(company.name)}</strong> on Constra.</p>
          <p>You can now clock in, view your tasks, and stay connected with your crew — all from your phone or desktop.</p>
          <a class="cta" href="${APP_URL}/dashboard">Go to your dashboard →</a>
          <p style="color:#aaa;font-size:12px;margin-top:24px">Questions? Contact your company admin, or email <a href="mailto:support@getconstra.com">support@getconstra.com</a>.</p>
        `,
      }),
    }).then((r) => { if (r.error) console.error("[signup] welcome email failed:", r.error.message); })
      .catch((e) => console.error("[signup] welcome email failed:", e));
  }
  return null;
}
