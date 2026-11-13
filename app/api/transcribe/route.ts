import { NextResponse } from "next/server";
import { transcribeAudio } from "@/lib/ai/openai";
import { withSafeRoute } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { aiEnabled } from "@/lib/env";
import { RateLimitError, enforce } from "@/lib/ratelimit";
import { checkSameOrigin } from "@/lib/security";

export const runtime = "nodejs";
export const maxDuration = 60;

/** ~60s of compressed speech fits well under this. */
const MAX_AUDIO_BYTES = 5 * 1024 * 1024;

/**
 * POST multipart { audio: Blob } -> { text }
 *
 * Voice-to-bet fallback for browsers without SpeechRecognition (iOS in-app browsers, Firefox): the
 * client records with MediaRecorder (stops itself at 60s) and uploads the clip here. Signed in,
 * same-origin, rate limited like /api/parse, plus the per-user daily AI cap. The audio is passed to
 * OpenAI (gpt-4o-mini-transcribe) and never stored or logged.
 */
export const POST = withSafeRoute("POST /api/transcribe", async function post(req: Request) {
  if (!checkSameOrigin(req.headers)) return NextResponse.json({ error: "Cross-site request blocked" }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  try {
    await enforce("lines", user.id);
  } catch (e) {
    if (e instanceof RateLimitError) return NextResponse.json({ error: e.message }, { status: 429 });
    throw e;
  }
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_AUDIO_BYTES + 64 * 1024) return NextResponse.json({ error: "That clip is too long. Keep it under a minute." }, { status: 413 });
  if (!aiEnabled()) return NextResponse.json({ error: "Voice upload isn't available right now. Type it instead." }, { status: 503 });

  let file: File | null = null;
  try {
    const fd = await req.formData();
    const f = fd.get("audio");
    file = f instanceof File ? f : null;
  } catch {
    return NextResponse.json({ error: "Bad upload" }, { status: 400 });
  }
  if (!file || file.size === 0) return NextResponse.json({ error: "No audio in the upload" }, { status: 400 });
  if (file.size > MAX_AUDIO_BYTES) return NextResponse.json({ error: "That clip is too long. Keep it under a minute." }, { status: 413 });
  if (file.type && !/^(audio|video)\/(webm|ogg|mp4|mpeg|mp3|m4a|x-m4a|wav|x-wav|aac)\b/i.test(file.type))
    return NextResponse.json({ error: "Unsupported audio format" }, { status: 415 });

  const r = await transcribeAudio(file, { userId: user.id });
  if (!r.ok) {
    if (r.reason === "rate_limited") return NextResponse.json({ error: "Voice is out for today. Type it instead." }, { status: 429 });
    return NextResponse.json({ error: "Couldn't hear that. Type it instead." }, { status: r.reason === "disabled" ? 503 : 502 });
  }
  return NextResponse.json({ text: r.text.slice(0, 1200) }, { status: 200, headers: { "cache-control": "no-store" } });
});
