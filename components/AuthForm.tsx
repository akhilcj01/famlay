"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { signInAction, signUpAction, type ActionResult } from "@/app/actions";
import { AGE_ACK_TEXT, AGE_GATE_LABEL } from "@/lib/age";

const field = "mt-1.5 block h-12 w-full min-w-0 appearance-none rounded-[10px] border border-line bg-surface-2 px-3.5 text-[16px] text-ink outline-none transition-colors duration-[var(--dur-1)] placeholder:text-ink-3 focus:border-line-strong focus:bg-surface-3";
const lab = "text-[13px] text-ink-2";

/**
 * 18+ gate for any signup form that posts to signUpAction (legal-notes D.2 / D.4): a required date
 * of birth and a required acknowledgement that starts unchecked. The server re-checks both; there
 * is no skip. Controlled so a failed attempt keeps what the user entered.
 */
export function AgeGateFields() {
  const [dob, setDob] = useState("");
  const [ack, setAck] = useState(false);
  return (
    <>
      <label className="block">
        <span className={lab}>{AGE_GATE_LABEL}</span>
        <input
          name="dateOfBirth"
          type="date"
          value={dob}
          onChange={(e) => setDob(e.target.value)}
          required
          min="1900-01-01"
          max={new Date().toISOString().slice(0, 10)}
          autoComplete="bday"
          className={field}
        />
      </label>
      <label className="flex cursor-pointer items-start gap-3 text-[13px] leading-[1.5] text-ink-2">
        <input name="ageConfirmed" type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} required className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--color-ink)]" />
        <span>{AGE_ACK_TEXT}</span>
      </label>
    </>
  );
}

export function AuthForm({ mode, next }: { mode: "signin" | "signup"; next: string }) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(mode === "signup" ? signUpAction : signInAction, undefined);
  const [show, setShow] = useState(false);
  // Controlled so a failed attempt doesn't wipe what the user typed (React resets form actions).
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  // Kept in state so a failed attempt (under 18, wrong password) does not clear it and leave an empty required field.
  const [password, setPassword] = useState("");
  const q = next !== "/" ? `&next=${encodeURIComponent(next)}` : "";
  return (
    <form action={action} className="space-y-5" noValidate={false}>
      <input type="hidden" name="next" value={next} />
      <div className="inline-flex h-10 items-center gap-0.5 rounded-full border border-line p-1 text-[13px] font-medium">
        <Link href={`/welcome?mode=signup${q}`} className={`press flex h-8 items-center rounded-full px-4 ${mode === "signup" ? "bg-ink text-bg" : "text-ink-2 hover:text-ink"}`} replace>
          Create account
        </Link>
        <Link href={`/welcome?mode=signin${q}`} className={`press flex h-8 items-center rounded-full px-4 ${mode === "signin" ? "bg-ink text-bg" : "text-ink-2 hover:text-ink"}`} replace>
          Sign in
        </Link>
      </div>
      {mode === "signup" && (
        <label className="block">
          <span className={lab}>Username</span>
          <input
            name="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
            minLength={2}
            maxLength={20}
            autoComplete="username"
            placeholder="Username"
            className={field}
          />
        </label>
      )}
      <label className="block">
        <span className={lab}>{mode === "signup" ? "Email" : "Username"}</span>
        {mode === "signup" ? (
          <input name="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" inputMode="email" placeholder="you@example.com" className={field} />
        ) : (
          // The password manager fills this and the password together, so a saved login is one tap.
          <input name="email" type="text" value={email} onChange={(e) => setEmail(e.target.value)} required minLength={2} maxLength={200} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="Username or email" className={field} />
        )}
      </label>
      <label className="block">
        <span className={lab}>Password</span>
        <span className="relative block">
          <input
            name="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            type={show ? "text" : "password"}
            required
            minLength={mode === "signup" ? 8 : 1}
            maxLength={128}
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            placeholder={mode === "signup" ? "8+ characters" : ""}
            className={`${field} pr-16`}
          />
          <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-1 top-1/2 mt-[3px] flex h-11 -translate-y-1/2 items-center px-3 text-[13px] text-ink-2 hover:text-ink">
            {show ? "Hide" : "Show"}
          </button>
        </span>
      </label>
      {mode === "signup" && <AgeGateFields />}
      {state?.error && (
        <p className="text-[13px] leading-[1.45] text-no" role="alert">
          {state.error}
        </p>
      )}
      <button disabled={pending} className="press h-12 w-full rounded-full bg-ink text-[15px] font-medium text-bg disabled:opacity-50">
        {pending ? "One sec…" : mode === "signup" ? "Create account" : "Sign in"}
      </button>
      {mode === "signup" && (
        <p className="text-[12px] leading-[1.5] text-ink-3">
          By joining you agree to the{" "}
          <Link href="/terms" className="underline">
            Terms
          </Link>{" "}
          and{" "}
          <Link href="/privacy" className="underline">
            Privacy Policy
          </Link>
          . For fun and IOU tracking only. No real-money gambling.
        </p>
      )}
    </form>
  );
}
