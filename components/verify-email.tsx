"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Loader2, Mail } from "lucide-react";
import { getClient } from "@/lib/supabase/client";

/**
 * The "enter the code we emailed you" step, shared by sign-up, joining and signing in before
 * confirming. `details` is what the person typed when signing up; without it the server uses what it
 * saved in step 1.
 */
export function VerifyEmail({ email, password, details, initialError = "", resend, onBack }: {
  email: string;
  password: string;
  details?: Record<string, string>;
  initialError?: string;
  /** Sends another code. Resolves to an error message, or null when it was sent. */
  resend: () => Promise<string | null>;
  onBack: () => void;
}) {
  const [code, setCode] = useState("");
  const [error, setError] = useState(initialError);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [wait, setWait] = useState(30);
  // The code works once. If the next step fails, retrying must not ask for the code again.
  const confirmed = useRef(false);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function submit() {
    if (loading) return;
    if (!confirmed.current && code.length < 6) { setError("Enter the code from the email."); return; }
    setError(""); setNote(""); setLoading(true);
    try {
      const supabase = getClient();
      if (!confirmed.current) {
        const { error: err } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code, type: "signup" });
        if (err) {
          setLoading(false);
          setError(err.status === 429
            ? "Too many tries. Wait a few minutes, then try again."
            : /fetch|network/i.test(err.message) ? "Network error — check your connection and try again."
            : "That code isn't right or has expired. Check the newest email, or send another code.");
          return;
        }
        confirmed.current = true;
      }
      // Whoever confirmed the address chooses the password, even if someone else started a sign-up
      // with it. Supabase answers "same password" when nothing needs changing.
      const { error: pwErr } = await supabase.auth.updateUser({ password });
      if (pwErr && pwErr.code !== "same_password") { setLoading(false); setError(pwErr.message); return; }

      const res = await fetch("/api/complete-signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(details ?? {}),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setLoading(false);
        setError(data.error ?? "Something went wrong. Please try again.");
        return;
      }
      window.location.href = "/dashboard";
    } catch {
      setLoading(false);
      setError("Network error — check your connection and try again.");
    }
  }

  async function sendAgain() {
    setError(""); setNote(""); setWait(30);
    const problem = await resend().catch(() => "Network error — check your connection and try again.");
    if (problem) setError(problem);
    else { setCode(""); setNote("New code sent. Use the newest email."); }
  }

  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className="text-center">
        <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center">
          <Mail size={26} className="text-amber-400" />
        </div>
        <h2 className="text-[20px] font-bold text-white mb-1">Check your email</h2>
        <p className="text-[13px] text-white/60">We sent a code to</p>
        <p className="text-[14px] font-bold text-amber-400 break-all">{email.trim().toLowerCase()}</p>
      </div>

      {error && <p role="alert" className="px-3 py-2.5 rounded-lg bg-red-500/10 border border-red-500/20 text-[13px] text-red-400">{error}</p>}
      {note && <p role="status" className="px-3 py-2.5 rounded-lg bg-green-500/10 border border-green-500/20 text-[13px] text-green-400">{note}</p>}

      <div>
        <label htmlFor="verify-code" className="text-[11px] font-bold text-white/60 uppercase tracking-wide block mb-1.5">Code</label>
        <input
          id="verify-code"
          className="w-full bg-white/[0.04] border border-white/[0.12] focus:border-amber-500/60 rounded-xl px-3 py-3.5 text-[26px] font-bold tracking-[0.3em] text-center text-white outline-none transition-colors"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          maxLength={10}
          value={code}
          onChange={(e) => { setCode(e.target.value.replace(/\D/g, "")); setError(""); }}
        />
      </div>

      <button
        type="submit"
        disabled={loading}
        className="w-full min-h-[48px] bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-black font-bold text-[14px] rounded-xl transition-colors flex items-center justify-center gap-2"
      >
        {loading ? <Loader2 size={16} className="animate-spin" /> : <ArrowRight size={16} />}
        {loading ? "Checking…" : "Confirm"}
      </button>

      <p className="text-center text-[12px] text-white/60">Nothing there? Check your spam folder.</p>
      <div className="flex items-center justify-between">
        <button type="button" onClick={onBack} disabled={loading} className="min-h-[44px] flex items-center gap-1.5 text-[13px] font-semibold text-white/60 hover:text-white">
          <ArrowLeft size={14} /> Back
        </button>
        <button type="button" onClick={sendAgain} disabled={wait > 0 || loading} className="min-h-[44px] text-[13px] font-semibold text-amber-400 disabled:text-white/60">
          {wait > 0 ? `Send again in ${wait}s` : "Send another code"}
        </button>
      </div>
    </form>
  );
}
