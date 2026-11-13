"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { signInAction, signUpAction, type ActionResult } from "@/app/actions";
import { EmojiPicker } from "./EmojiPicker";

const field = "mt-1.5 w-full rounded-xl border border-line bg-black/40 px-4 py-3 text-base font-semibold outline-none focus:border-yes";
const lab = "text-[11px] font-semibold uppercase tracking-[0.18em] text-mute";

export function AuthForm({ mode, next }: { mode: "signin" | "signup"; next: string }) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(mode === "signup" ? signUpAction : signInAction, undefined);
  const [show, setShow] = useState(false);
  // Controlled so a failed attempt doesn't wipe what the user typed (React resets form actions).
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const q = next !== "/" ? `&next=${encodeURIComponent(next)}` : "";
  return (
    <form action={action} className="space-y-4 rounded-2xl border border-line bg-panel p-4" noValidate={false}>
      <input type="hidden" name="next" value={next} />
      <div className="flex gap-1 rounded-xl bg-black/40 p-1 text-sm font-bold">
        <Link href={`/welcome?mode=signup${q}`} className={`flex-1 rounded-lg py-2 text-center ${mode === "signup" ? "bg-ink text-black" : "text-mute"}`} replace>
          Create account
        </Link>
        <Link href={`/welcome?mode=signin${q}`} className={`flex-1 rounded-lg py-2 text-center ${mode === "signin" ? "bg-ink text-black" : "text-mute"}`} replace>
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
            placeholder="e.g. Rishi"
            className={field}
          />
        </label>
      )}
      <label className="block">
        <span className={lab}>Email</span>
        <input
          name="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoComplete="email"
          inputMode="email"
          placeholder="you@example.com"
          className={field}
        />
      </label>
      <label className="block">
        <span className={lab}>Password</span>
        <span className="relative block">
          <input
            name="password"
            type={show ? "text" : "password"}
            required
            minLength={mode === "signup" ? 8 : 1}
            maxLength={128}
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            placeholder={mode === "signup" ? "8+ characters" : ""}
            className={`${field} pr-16`}
          />
          <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-3 top-1/2 mt-0.5 -translate-y-1/2 text-xs font-semibold text-mute">
            {show ? "Hide" : "Show"}
          </button>
        </span>
      </label>
      {mode === "signup" && (
        <div>
          <span className={lab}>Pick your avatar</span>
          <EmojiPicker name="emoji" />
        </div>
      )}
      {state?.error && (
        <p className="rounded-lg bg-no-dim px-3 py-2 text-sm text-no" role="alert">
          {state.error}
        </p>
      )}
      <button disabled={pending} className="w-full rounded-xl bg-yes py-3.5 text-sm font-black uppercase tracking-wider text-black disabled:opacity-60">
        {pending ? "One sec…" : mode === "signup" ? "Create account" : "Sign in"}
      </button>
      {mode === "signup" && (
        <p className="text-center text-[11px] leading-relaxed text-mute">
          By joining you agree to the{" "}
          <Link href="/terms" className="underline">
            Terms
          </Link>{" "}
          and{" "}
          <Link href="/privacy" className="underline">
            Privacy Policy
          </Link>
          . For fun and IOU tracking only — no real-money gambling.
        </p>
      )}
    </form>
  );
}
