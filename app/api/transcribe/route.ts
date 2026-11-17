import { NextResponse } from "next/server";
import { transcribeAudio } from "@/lib/ai/openai";
import { withSafeRoute } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { aiEnabled } from "@/lib/env";
import { checkSameOrigin } from "@/lib/security";
import { VOICE_USER_LIMIT_COPY, voiceGate } from "@/lib/voice/limits";
import { VOICE_TEXT_MAX } from "@/lib/voice/types";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * The upload bound. The client records speech at a low bitrate (components/create/use-recorder.ts),
 * so this holds well over ten minutes of talking; hosts cap request bodies near this size anyway.
 */
const MAX_AUDIO_BYTES = 5 * 1024 * 1024;

const noStore = { "cache-control": "no-store" };
/** The client reads `fallback: "browser"` and switches to the browser's own speech recognition (or typing). */
const unavailable = (code: "no_key" | "daily_cap" | "ai_daily_limit", status: 503 | 429 = 503) =>
  NextResponse.json({ error: "Voice upload isn't available right now. Use the browser mic or type it.", code, fallback: "browser" }, { status, headers: noStore });

/**
 * POST multipart/form-data { audio: Blob } -> 200 { text }
 *
 * Speech to text for browsers without SpeechRecognition: the client records with MediaRecorder
 * (several minutes of speech, 5MB) and uploads the clip. The audio goes to OpenAI through lib/ai/openai.ts and is
 * never stored or logged; the key never leaves the server.
 *
 * Errors are `{ error, code?, fallback? }`:
 *   401 not signed in            403 cross-site
 *   503 code "no_key"            no OPENAI_API_KEY: fall back to browser speech recognition
 *   503 code "daily_cap"         the global daily cap is spent: same fallback
 *   429                          over 20 uploads per hour, or (code "ai_daily_limit") the user's daily AI cap
 *   400 / 413 / 415              bad upload, too long, unsupported format
 *   502                          the transcription call failed
 */
export const POST = withSafeRoute("POST /api/transcribe", async function post(req: Request) {
  if (!checkSameOrigin(req.headers)) return NextResponse.json({ error: "Cross-site request blocked" }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  if (!aiEnabled()) return unavailable("no_key");
  const gate = await voiceGate("transcribe", user.id);
  if (gate === "user_limit") return NextResponse.json({ error: VOICE_USER_LIMIT_COPY }, { status: 429, headers: noStore });
  if (gate === "global_cap") return unavailable("daily_cap");

  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_AUDIO_BYTES + 64 * 1024) return NextResponse.json({ error: "That recording is too big to send. Stop a little sooner and add the rest in a second take." }, { status: 413 });

  let file: File | null = null;
  try {
    const fd = await req.formData();
    const f = fd.get("audio");
    file = f instanceof File ? f : null;
  } catch {
    return NextResponse.json({ error: "Bad upload" }, { status: 400 });
  }
  if (!file || file.size === 0) return NextResponse.json({ error: "No audio in the upload" }, { status: 400 });
  if (file.size > MAX_AUDIO_BYTES) return NextResponse.json({ error: "That recording is too big to send. Stop a little sooner and add the rest in a second take." }, { status: 413 });
  if (file.type && !/^(audio|video)\/(webm|ogg|mp4|mpeg|mp3|m4a|x-m4a|wav|x-wav|aac)\b/i.test(file.type))
    return NextResponse.json({ error: "Unsupported audio format" }, { status: 415 });

  // A long description takes longer to transcribe; the route allows 60 seconds.
  const r = await transcribeAudio(file, { userId: user.id, timeoutMs: 50_000 });
  if (!r.ok) {
    if (r.reason === "disabled") return unavailable("no_key");
    if (r.reason === "rate_limited") return unavailable("ai_daily_limit", 429);
    return NextResponse.json({ error: "Couldn't hear that. Try again or type it." }, { status: 502, headers: noStore });
  }
  return NextResponse.json({ text: r.text.slice(0, VOICE_TEXT_MAX) }, { status: 200, headers: noStore });
});
