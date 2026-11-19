"use client";

import { wholePcts } from "@/lib/odds/american";
import { ArrowRightIcon, ArrowUpIcon, CheckIcon, MicrophoneIcon, MinusIcon, PlusIcon, SpeakerHighIcon, SpeakerSlashIcon, StackIcon, StopIcon, XIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import { createVoiceBetAction } from "@/app/new/voice-actions";
import { trackClient } from "@/components/Analytics";
import { GroupMark } from "@/components/GroupMark";
import { ListeningStrip } from "@/components/MicButton";
import { Monogram } from "@/components/market/Monogram";
import { fmtOdds, slipOutcome } from "@/lib/market-view";
import { DUR, EASE_OUT } from "@/lib/motion";
import { probToAmerican } from "@/lib/odds/american";
import { IOU_DISCLAIMER, STAKES, STAKE_TYPES, isCustomStake, type StakeType } from "@/lib/stakes";
import { StakeLabelField, stakeLabelOk } from "./StakeLabelField";
import { SPEECH_ERROR_COPY, useSpeech } from "@/lib/use-speech";
import { cn } from "@/lib/util";
import { namedActivity } from "@/lib/voice/bet";
import { parseVoiceBet } from "@/lib/voice/fallback";
import { parlayChance, round6 } from "@/lib/voice/odds";
import { withSuggestions } from "@/lib/voice/suggest";
import { CategoryPills } from "./CategoryPills";
import { ChanceSlider } from "./ChanceSlider";
import { CREATE_PILLS } from "./icons";
import { lineValueText } from "./LinePills";
import { ModifierPills } from "./ModifierPills";
import { RecordChip } from "./RecordChip";
import type { CreatePillId, VoiceBetParse, VoiceLine, VoiceSide, VoiceTurn } from "./types";
import { useSpeak } from "./use-speak";
import { useRecorder } from "./use-recorder";

type Group = { id: string; name: string; iconKey: string };

/** A sentence to finish for each bet type. Names come from the people you already bet with. */
function starter(id: CreatePillId, me: string, friend: string): string {
  switch (id) {
    case "pickup-basketball":
      return `${me} vs ${friend}, pickup to 11, `;
    case "hoops-1v1":
      return `${me} vs ${friend} 1v1 basketball, ${me} won 5 of the last 10, `;
    case "fifa-fc":
      return `${me} vs ${friend} in FC 26, `;
    case "golf":
      return `${me} vs ${friend}, 18 holes, `;
    case "poker":
      return `Poker night, who finishes up: ${me}, ${friend}, `;
    case "chores":
      return `${friend} does the dishes before 9pm`;
    case "eating":
      return `${me} vs ${friend}, who finishes a burrito faster`;
    case "trivia":
      return `Trivia night, ${me} vs ${friend}, `;
    default:
      return "";
  }
}

const EXAMPLES = ["AJ vs TJ 1v1, AJ beat TJ 8 of 10, now he's on one foot", "I won 3 of 10 vs Rohan, I'm Barcelona, he's Ivory Coast", "Rishi finishes the half marathon under two hours"];

const sameSide = (s: VoiceSide, who: string | null | undefined) => !!who && (s.label === who || !!s.members?.includes(who));

/** The winner line a two-way chance belongs to: the first moneyline whose sides are the bet's sides. */
function mainLineIndex(p: VoiceBetParse): number {
  const labels = new Set(p.sides.map((s) => s.label));
  return p.lines.findIndex((l) => (l.market_type === "moneyline" || l.market_type === "multi_way") && l.sides.every((s) => labels.has(s.label)));
}

/** Move the headline chance and keep the winner line's two prices in step with it. */
function withChance(p: VoiceBetParse, chance: number): VoiceBetParse {
  const c = round6(Math.min(0.98, Math.max(0.02, chance)));
  const on = p.chanceOn ?? p.sides[0]?.label ?? null;
  const main = mainLineIndex(p);
  const lines = p.lines.map((l, i) => {
    if (i !== main || l.sides.length !== 2) return l;
    return { ...l, sides: l.sides.map((s) => ({ ...s, chance: s.label === on || p.sides.find((x) => x.label === s.label)?.members?.includes(on ?? "") ? c : round6(1 - c) })) };
  });
  // The suggested lines (total, handicap ...) hang off the main line, so they move with it.
  return withSuggestions({ ...p, chance: c, chanceOn: on, chanceSource: "user_set", lines, reasoning: "You set this line by hand." });
}

/** A team's given name ("Team RN") as opposed to its roster spelled out ("Rohan + Nihal"). */
/** "Pickup basketball · 1v1": the game as a person would write it, or null. */
function gameMeta(activity: string | null | undefined, game: string | null | undefined, sides: string[] = []): string | null {
  const named = namedActivity(activity, sides.map((label) => ({ label })));
  const g = game?.trim() || null;
  const parts = [named || null, g && !(named && named.toLowerCase().includes(g.toLowerCase())) ? g : null].filter(Boolean) as string[];
  if (!parts.length) return null;
  const text = parts.join(" · ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
/** True when the read-back only repeats the sides and the game ("Chocolate vs Vanilla 1v1"), so it adds nothing. */
function onlyRestates(understanding: string, sides: string[], activity: string | null | undefined, game: string | null | undefined): boolean {
  let t = ` ${understanding.toLowerCase()} `;
  for (const w of [...sides, activity ?? "", game ?? ""].filter(Boolean).sort((a, b) => b.length - a.length)) t = t.split(w.toLowerCase()).join(" ");
  t = t.replace(/\b(?:vs|versus|v|and|against|a|an|the|in|on|at|of|bet|game|match|matchup|who|wins?|between|head to head|1v1|one on one)\b/g, " ").replace(/[^a-z0-9]+/g, " ");
  return t.trim().length === 0;
}

const isNamedTeam = (s: VoiceSide) => !!s.members?.length && s.label !== s.members.join(" + ") && !/ \+ \d+ more$/.test(s.label);

/** A line side as the row prints it: "Over" and "Under" drop the number the row already shows. */
const sideText = (l: VoiceLine, label: string) => (l.line != null && (l.market_type === "over_under" || l.market_type === "prop") ? label.replace(/^(Over|Under)\s+[\d.]+$/i, "$1") : label);

type ParseBody = { text: string; answer?: string; prior?: VoiceBetParse; /** The questions asked so far and their replies (null: skipped). */ exchange?: VoiceTurn[]; /** Not the real game it was matched to. */ noGame?: boolean };

async function fetchParse(body: ParseBody): Promise<VoiceBetParse> {
  const r = await fetch("/api/voice-bet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.error ?? (r.status === 429 ? "Slow down a second, then try again." : "Couldn't read that. Try again."));
  return j as VoiceBetParse;
}

/**
 * Voice to bet (PRD 6.1). One sentence in, one ticket out: who is on each side, the line, the odds.
 * Everything on the ticket stays editable; the slider overrides the math. Typing is the same speed as talking.
 */
export function VoiceCreate({ me, friends, groups, initialText, autoParse, transcribe = false, lines = false }: { /** Sportsbook prices are switched on: link to the lines board. */ lines?: boolean; me: string; friends: string[]; groups: Group[]; initialText?: string; autoParse?: boolean; /** The server can transcribe audio (an OpenAI key is set). */ transcribe?: boolean }) {
  const reduce = useReducedMotion();
  const router = useRouter();
  const [text, setText] = useState(initialText ?? "");
  const [parse, setParse] = useState<VoiceBetParse | null>(null);
  const [parsedText, setParsedText] = useState("");
  /** The words the full (server) pass last priced. The live local read does not count. */
  const [readText, setReadText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [off, setOff] = useState<number[]>([]); // line indices the user switched off
  const [parlay, setParlay] = useState(false);
  /** Which side of each leg the parlay backs: line index -> side index (first side by default). */
  const [picks, setPicks] = useState<Record<number, number>>({});
  /** The parlay's legs (line indices). Null: the default, the main line plus the next line that is on. */
  const [legs, setLegs] = useState<number[] | null>(null);
  /** The back-and-forth so far: each question the app asked and the reply (null: skipped). */
  const [exchange, setExchange] = useState<VoiceTurn[]>([]);
  const exchangeRef = useRef<VoiceTurn[]>([]);
  exchangeRef.current = exchange;
  /** The user began by talking, so questions are read aloud and the reply is listened for. */
  const byVoice = useRef(false);
  /** The mic is capturing a reply to the question on screen, not the bet's description. */
  const answering = useRef(false);
  const speak = useSpeak();
  const [stakeType, setStakeType] = useState<StakeType>("POINTS");
  const [stakeAmount, setStakeAmount] = useState<number>(STAKES.POINTS.defaultAmount);
  /** "Something else": what the loser owes, typed or heard ("Loser washes my car"). */
  const [stakeLabel, setStakeLabel] = useState("");
  const [groupId, setGroupId] = useState<string | null>(groups[0]?.id ?? null);
  const [settleMode, setSettleMode] = useState<"CREATOR" | "VOTE">("CREATOR");
  const [answer, setAnswer] = useState("");
  const [example, setExample] = useState(0);
  const [sending, startSend] = useTransition();
  const [serverStt, setServerStt] = useState(transcribe);
  const field = useRef<HTMLTextAreaElement>(null);
  const parseRef = useRef<VoiceBetParse | null>(null);
  parseRef.current = parse;
  const busyRef = useRef(false);
  busyRef.current = busy;
  const seq = useRef(0);

  const run = useCallback(async (body: ParseBody) => {
    const t = body.text.trim();
    if (!t) return;
    // A new description starts a new conversation; a reply continues the one on screen.
    setExchange(body.exchange ?? []);
    const id = ++seq.current;
    setBusy(true);
    setError(null);
    try {
      const t0 = Date.now();
      const p = await fetchParse({ ...body, text: t });
      trackClient("voice_parsed", { behavior: p.behavior, chance_source: p.chanceSource, sides: p.sides.length, lines: p.lines.length, words: t.split(/\s+/).length, had_followup: Boolean(p.followUp), ms: Date.now() - t0 });
      if (id !== seq.current) return;
      setParse(p);
      setParsedText(t);
      setReadText(t);
      setOff([]);
      setPicks({});
      setLegs(null);
      askAloud.current(p);
      setParlay(p.chanceOn === "parlay");
      if (p.stake && p.stake.type !== "BRAGGING" && p.stake.type !== "POINTS") {
        setStakeType(p.stake.type);
        setStakeAmount(p.stake.amount ?? STAKES[p.stake.type].defaultAmount);
        // A stake that is not points, meals or cents preselects "Something else" with what was said.
        if (p.stake.type === "CUSTOM" && p.stake.label) setStakeLabel(p.stake.label);
      }
    } catch (e) {
      if (id === seq.current) setError(e instanceof Error ? e.message : "Couldn't read that. Try again.");
    } finally {
      if (id === seq.current) setBusy(false);
    }
  }, []);

  // Browser speech-to-text fills the field live; when it ends with words, price it straight away.
  const speech = useSpeech({ onText: (t) => (answering.current ? setAnswer(t) : setText(t)) });
  const recorder = useRecorder({
    onText: (t) => {
      if (answering.current) return replyRef.current(t);
      setText(t);
      void run({ text: t });
    },
    onError: (message, code) => {
      // Server transcription is off or over its cap: use the browser's own recognition from now on.
      if (code === "no_key" || code === "daily_cap" || code === "ai_daily_limit" || code === "503") {
        setServerStt(false);
        if (speechRef.current.supported) return speechRef.current.start("");
      }
      setError(message);
    },
  });
  const speechRef = useRef(speech);
  speechRef.current = speech;
  // Browser recognition failed outright (no network service, common on iOS and some desktops): switch to recording.
  const [useRecording, setUseRecording] = useState(false);
  useEffect(() => {
    if (speech.error === "failed" && recorder.supported && transcribe) setUseRecording(true);
  }, [speech.error, recorder.supported, transcribe]);

  // Live line: read the words locally the moment they change (spoken or typed), no round trip.
  // The server pass (with the model, when it has something to add) runs when the user stops or presses Enter.
  useEffect(() => {
    const t = text.trim();
    if (t.length < 8) return;
    const id = setTimeout(
      () => {
        // Same words as the ticket on screen: nothing to re-read. Without this, the mic turning on
        // for a spoken reply re-ran the local read and wiped the question that was just asked.
        if (latest.current.trim() !== t || busyRef.current || t === parsedTextRef.current) return;
        const local = parseVoiceBet(t, { me, friends });
        if (local.behavior === "refuse" || (local.behavior === "clarify" && !speech.listening && !parseRef.current)) return;
        // The extra lines (total goals, a handicap ...) are priced locally too, so they show while talking.
        setParse(withSuggestions(local));
        setParsedText(t);
        // The words changed, so earlier questions and replies no longer describe this bet.
        if (exchangeRef.current.length) setExchange([]);
      },
      speech.listening ? 180 : 450,
    );
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, speech.listening]);
  const listening = speech.listening || recorder.recording;
  const wasListening = useRef(false);
  const latest = useRef(text);
  latest.current = text;
  // While dictating a long description, keep the newest words in view.
  useEffect(() => {
    const el = field.current;
    if (el && speech.listening) el.scrollTop = el.scrollHeight;
  }, [text, speech.listening]);
  const latestAnswer = useRef("");
  latestAnswer.current = answer;
  // Before paint, so the button below never shows its idle label for a frame when the mic stops.
  useLayoutEffect(() => {
    if (wasListening.current && !speech.listening) {
      // The mic stopped: a spoken reply goes to the question, a spoken description gets its line.
      if (answering.current) {
        if (latestAnswer.current.trim()) replyRef.current(latestAnswer.current);
        else answering.current = false;
      } else if (latest.current.trim()) void run({ text: latest.current });
    }
    wasListening.current = speech.listening;
  }, [speech.listening, run]);

  /** Send a reply (or a skip, with null) to the question on screen. */
  const reply = (said: string | null) => {
    const p = parseRef.current;
    if (!p?.followUp) return;
    answering.current = false;
    speak.stop();
    const turn: VoiceTurn = { question: p.followUp.question, answer: said?.trim() || null };
    const next = [...exchangeRef.current, turn];
    setAnswer("");
    if (!turn.answer) {
      // Skipped: the question goes away and the line stays as it is. Nothing is re-read.
      setExchange(next);
      setParse({ ...p, followUp: null, behavior: p.behavior === "clarify" && p.followUp.slot !== "sides" ? "create" : p.behavior });
      return;
    }
    void run({ text: parsedTextRef.current, answer: turn.answer, prior: p, exchange: next });
  };
  const replyRef = useRef(reply);
  replyRef.current = reply;
  const parsedTextRef = useRef(parsedText);
  parsedTextRef.current = parsedText;

  /**
   * The app talks back: when the user started by voice and a question came with the line, read it
   * aloud and, once the voice has finished (so it is never heard as the answer), listen for the reply.
   */
  const askAloud = useRef((p: VoiceBetParse) => {
    void p;
  });
  askAloud.current = (p: VoiceBetParse) => {
    if (!p.followUp || p.behavior === "refuse" || !byVoice.current || !speak.on) return;
    const question = p.followUp.question;
    speak.say(question, () => {
      // A beat after the voice ends, so its tail is not heard as the reply and the ticket has settled.
      setTimeout(() => {
        // Still the same question, nothing typed meanwhile, and the browser can listen on its own.
        if (parseRef.current?.followUp?.question !== question || latestAnswer.current.trim() || !speechRef.current.supported || speechRef.current.listening || busyRef.current) return;
        answering.current = true;
        speechRef.current.start("");
      }, 250);
    });
  };

  useEffect(() => {
    if (autoParse && initialText?.trim()) void run({ text: initialText });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Rotate the example under an empty field. Stops the moment there is text.
  useEffect(() => {
    if (text || parse || reduce) return;
    const t = setInterval(() => setExample((i) => (i + 1) % EXAMPLES.length), 3600);
    return () => clearInterval(t);
  }, [text, parse, reduce]);

  const onMic = () => {
    setError(null);
    speech.clearError();
    if (listening) return speech.listening ? speech.stop() : recorder.stop();
    // A fresh take on the bet itself (the reply mic is the one next to the question).
    answering.current = false;
    byVoice.current = true;
    speak.stop();
    speak.prime();
    // The browser's recognizer gives words as they are spoken, so the line can move live. Where it is
    // missing or has failed, record and transcribe on the server instead.
    const browser = (speech.supported && !useRecording) || (speech.supported && !(recorder.supported && serverStt));
    trackClient("voice_started", { method: browser ? "browser" : recorder.supported ? "recording" : "typed" });
    if (speech.supported && !useRecording) speech.start(text);
    else if (recorder.supported && serverStt) void recorder.start();
    else if (speech.supported) speech.start(text);
    else if (recorder.supported) void recorder.start();
    else field.current?.focus();
  };

  const friend = friends.find((f) => f !== me) ?? "a friend";
  const stale = !!parse && text.trim() !== parsedText;
  // One steady button while the words differ from what was last priced in full. It does not come and
  // go with the live read between keystrokes.
  const needsRead = !!text.trim() && text.trim() !== readText;
  const twoWay = parse?.sides.length === 2;
  const on = useMemo(() => (parse ? parse.lines.map((_, i) => i).filter((i) => !off.includes(i)) : []), [parse, off]);
  // The parlay starts as the main line plus one more; the creator adds or drops legs from there.
  const legsOn = useMemo(() => (legs ? legs.filter((i) => on.includes(i)) : on.slice(0, 2)), [legs, on]);
  const combined = useMemo(() => (parse && legsOn.length >= 2 ? parlayChance(legsOn.map((i) => (parse.lines[i].sides[picks[i] ?? 0] ?? parse.lines[i].sides[0])?.chance ?? 0.5)) : null), [parse, legsOn, picks]);
  const custom = isCustomStake(stakeType);
  const parlayOdds = combined != null ? probToAmerican(combined) : null;
  // A question on screen never holds the bet back: two sides (or a yes/no claim) with a line is enough.
  const canSend = !!parse && parse.behavior !== "refuse" && on.some((i) => parse.lines[i].sides.length >= 2) && !busy && (!custom || stakeLabelOk(stakeLabel));
  const iou = STAKES[stakeType].iou;

  const send = () => {
    // Mid-keystroke the ticket is a beat behind the words: wait for it rather than send the old one.
    if (!parse || !canSend || stale) return;
    setError(null);
    startSend(async () => {
      const r = await createVoiceBetAction({ parse, selectedLines: on, parlay: parlay && legsOn.length >= 2, ...(parlay && legsOn.length >= 2 ? { parlayLegs: legsOn, parlayPicks: Object.fromEntries(legsOn.map((i) => [String(i), picks[i] ?? 0])) } : {}), ...(exchange.length ? { exchange } : {}), stakeType, stakeAmount, ...(custom ? { stakeLabel } : {}), groupId, settleMode, text: parsedText });
      if (r.error || !r.slug) setError(r.error ?? "Couldn't send that. Try again.");
      else router.push(`/b/${r.slug}?new=1`);
    });
  };

  const reset = () => {
    seq.current++;
    setParse(null);
    setText("");
    setParsedText("");
    setExchange([]);
    setAnswer("");
    answering.current = false;
    speak.stop();
    setError(null);
    setBusy(false);
    field.current?.focus();
  };

  const rise = reduce ? {} : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 }, transition: { duration: DUR[3], ease: EASE_OUT } };

  return (
    <div className="pb-28 lg:pb-0">
      <div className="flex items-center justify-between">
        <h1 className="text-[13px] text-ink-3">New bet</h1>
        {parse ? (
          <button type="button" onClick={reset} className="press -mr-2 flex h-11 items-center gap-1.5 rounded-full px-3 text-[13px] text-ink-2 hover:text-ink">
            <XIcon size={14} aria-hidden />
            Start over
          </button>
        ) : (
          <span className="-mr-2 flex items-center">
            {lines && (
              <Link href="/lines" className="flex h-11 items-center px-3 text-[13px] text-ink-3 hover:text-ink">
                Sportsbook lines
              </Link>
            )}
            <Link href="/new?mode=form" className="flex h-11 items-center px-3 text-[13px] text-ink-3 hover:text-ink">
              Build it by hand
            </Link>
          </span>
        )}
      </div>

      {/* The sentence. Big when it is the whole screen, quiet once the ticket is up. */}
      <form
        className="relative mt-1"
        onSubmit={(e) => {
          e.preventDefault();
          void run({ text });
        }}
      >
        <label htmlFor="voice-line" className="sr-only">
          Your bet, in your words
        </label>
        <textarea
          id="voice-line"
          ref={field}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void run({ text });
            }
          }}
          // Grows with what was said, then scrolls: there is no limit on how much can be typed or dictated.
          rows={parse ? Math.min(8, Math.max(2, Math.ceil(text.length / 44))) : Math.min(10, Math.max(4, Math.ceil(text.length / 24)))}
          style={{ outline: "none" }}
          placeholder="Type the bet here…"
          className={cn(
            "block w-full resize-none overflow-y-auto bg-transparent text-ink outline-none focus-visible:outline-none transition-[font-size] duration-[var(--dur-3)] ease-[var(--ease-out)]",
            // Before anything is read it is plainly a box to type in: a lighter prompt and an underline that firms up on focus.
            parse ? "text-[15px] leading-[1.45] text-ink-2 placeholder:text-ink-3" : cn("rounded-none border-b border-line pb-2 placeholder:text-ink-3 focus:border-ink", text.length > 220 ? "text-[17px] leading-[1.4]" : "text-[28px] leading-[1.18] tracking-[-0.025em]"),
          )}
        />
        {!text && !parse && (
          <p aria-hidden className="pointer-events-none absolute left-0 top-[42px] max-w-[30ch] text-[15px] leading-[1.45] text-ink-3">
            <AnimatePresence mode="wait" initial={false}>
              <motion.span key={example} className="block" initial={reduce ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={reduce ? undefined : { opacity: 0 }} transition={{ duration: DUR[3], ease: EASE_OUT }}>
                Say it like you would to a friend. &ldquo;{EXAMPLES[example]}&rdquo;
              </motion.span>
            </AnimatePresence>
          </p>
        )}
        {!listening && needsRead && (
          <button type="submit" disabled={busy} aria-busy={busy || undefined} className="press mt-2 inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-medium text-bg disabled:opacity-40">
            {busy ? "Getting the line" : readText ? "Update the line" : "Get the line"}
            {!busy && <ArrowRightIcon size={14} aria-hidden />}
          </button>
        )}
      </form>

      <div aria-live="polite" className="min-h-5">
        {listening && <ListeningStrip className="mt-2" />}
        {busy && !listening && !needsRead && <p className="mt-2 text-[13px] text-ink-3">Getting the line</p>}
        {(error || speech.error) && !busy && (
          <p role="alert" className="mt-2 text-[13px] text-no">
            {error ?? (speech.error ? SPEECH_ERROR_COPY[speech.error] : "")}
          </p>
        )}
      </div>

      {!parse && !busy && (
        <div className="mt-8">
          <h2 className="mb-2 text-[13px] text-ink-3">Or start from a type</h2>
          <CategoryPills
            pills={CREATE_PILLS}
            onSelect={(id) => {
              setText(starter(id, me, friend));
              requestAnimationFrame(() => {
                const el = field.current;
                if (!el) return;
                el.focus();
                el.setSelectionRange(el.value.length, el.value.length);
              });
            }}
          />
        </div>
      )}

      {busy && !parse && (
        <div aria-hidden className="mt-8 space-y-3">
          <div className="skeleton h-5 w-40 !rounded-full" />
          <div className="skeleton h-16 w-full !rounded-[14px]" />
          <div className="skeleton h-2 w-full !rounded-full" />
        </div>
      )}

      {parse?.behavior === "refuse" && (
        <motion.div {...rise} className="mt-6 border-t border-line pt-5">
          <p className="text-[15px] leading-[1.5] text-ink">{parse.reasoning || "Famlay can't take that one."}</p>
          <p className="mt-2 text-[13px] leading-[1.5] text-ink-3">Famlay is for bets between friends. No sportsbook lines, nothing that could hurt someone.</p>
        </motion.div>
      )}

      {parse && parse.behavior !== "refuse" && (
        <motion.div {...rise} className={cn("mt-5 transition-opacity duration-[var(--dur-2)]", busy && "opacity-50")}>
          {/* Who */}
          <section aria-label="Who" className="border-t border-line py-5">
            {parse.sides.length ? (
              // The matchup reads as one line of big type. Only people get a face: "Chocolate" is not a person.
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[24px] leading-[1.2] tracking-[-0.02em] text-ink">
                {parse.sides.map((s, i) => {
                  const team = parse.teams?.find((t) => sameSide(s, t.side))?.label;
                  const people = s.members?.length ? s.members : [s.label];
                  const shown = people.length > 5 ? people.slice(0, 4) : people;
                  const known = new Set([me, ...friends].map((n) => n.trim().toLowerCase()));
                  const faces = people.every((n) => known.has(n.trim().toLowerCase()) || /^(?:me|you|i)$/i.test(n.trim()));
                  return (
                    // "vs" travels with the side it introduces, so a wrapped row never ends on it.
                    <div key={s.label} className="inline-flex min-w-0 items-center gap-3">
                      {i > 0 && <span className="text-[15px] text-ink-3">vs</span>}
                      <span className="inline-flex min-w-0 items-center gap-2">
                        {faces && (
                          <span className="flex shrink-0 items-center -space-x-2">
                            {shown.map((n) => (
                              <Monogram key={n} id={n} name={n} size={32} ring={shown.length > 1} />
                            ))}
                            {people.length > shown.length && <span className="num pl-3 text-[12px] text-ink-3">+{people.length - shown.length}</span>}
                          </span>
                        )}
                        <span className="min-w-0">
                          <span className="block">
                            {s.label}
                            {team && <span className="ml-1.5 text-[15px] text-ink-3">{team}</span>}
                          </span>
                          {/* A named team lists who is on it; a roster label already does. */}
                          {(isNamedTeam(s) || people.length > shown.length) && <span className="block text-[12px] leading-[1.4] tracking-normal text-ink-3">{people.join(", ")}</span>}
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-[15px] text-ink-3">No sides yet</p>
            )}
            {gameMeta(parse.activity, parse.game, parse.sides.map((x) => x.label)) && <p className="mt-2 text-[13px] text-ink-3">{gameMeta(parse.activity, parse.game, parse.sides.map((x) => x.label))}</p>}
            {/* How the game was understood, so a wrong read is visible at a glance; not when it only repeats the matchup. */}
            {parse.understanding && !onlyRestates(parse.understanding, parse.sides.map((x) => x.label), parse.activity, parse.game) && <p className="mt-1 max-w-[60ch] text-[13px] leading-[1.45] text-ink-2">{parse.understanding}</p>}
            {parse.event && (
              <p className="mt-1 text-[13px] leading-[1.45] text-ink-3">
                {parse.event.books ? `Priced from ${parse.event.books === 1 ? "1 exchange" : `${parse.event.books} sportsbooks`}${parse.event.live ? ", live" : ""}. ` : parse.event.live ? "Priced from the live score. " : "Priced from the posted line. "}It keeps following the game.{" "}
                <button type="button" disabled={busy} onClick={() => void run({ text: parsedText, noGame: true })} className="text-ink-2 underline underline-offset-2 disabled:opacity-40">
                  Not this game
                </button>
              </p>
            )}
            {(parse.record || parse.modifiers.length > 0) && (
              <div className="mt-3 flex flex-wrap gap-2">
                {parse.record && <RecordChip record={parse.record} />}
                <ModifierPills modifiers={parse.modifiers} />
              </div>
            )}
          </section>

          {/* The conversation: what was asked and answered, and the next question when there is one. */}
          {(parse.followUp || exchange.some((t) => t.answer)) && (
            <section aria-label="Questions" className="border-t border-line py-5">
              {exchange
                .filter((t) => t.answer)
                .map((t, i) => (
                  <p key={`${t.question}-${i}`} className="mb-3 max-w-[60ch] text-[13px] leading-[1.45] text-ink-3">
                    {t.question} <span className="text-ink-2">{t.answer}</span>
                  </p>
                ))}
              {parse.followUp && (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-[17px] leading-[1.35] tracking-[-0.01em] text-ink">{parse.followUp.question}</p>
                    {speak.supported && (
                      <button type="button" aria-pressed={speak.on} aria-label={speak.on ? "Turn the voice off" : "Turn the voice on"} onClick={() => speak.setOn(!speak.on)} className="press -mr-2 -mt-2 grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink-3 hover:text-ink">
                        {speak.on ? <SpeakerHighIcon size={18} aria-hidden /> : <SpeakerSlashIcon size={18} aria-hidden />}
                      </button>
                    )}
                  </div>
                  {parse.followUp.slot === "sides" && !/^What (?:are the options|else could it be)/.test(parse.followUp.question) && friends.filter((f) => f !== me).length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {friends
                        .filter((f) => f !== me && !parse.sides.some((s) => sameSide(s, f)))
                        .slice(0, 6)
                        .map((f) => (
                          <button key={f} type="button" className="chip pl-1.5" disabled={busy} onClick={() => reply(f)}>
                            <Monogram id={f} name={f} size={24} />
                            {f}
                          </button>
                        ))}
                    </div>
                  )}
                  <form
                    className="mt-3 flex items-center gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!answer.trim()) return;
                      if (speech.listening) speech.stop();
                      reply(answer);
                    }}
                  >
                    <input value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder={speech.listening && answering.current ? "Listening" : "Say or type the answer"} aria-label={parse.followUp.question} className="h-11 min-w-0 flex-1 rounded-full border border-line bg-surface-2 px-4 text-[15px] outline-none placeholder:text-ink-3 focus:border-line-strong" />
                    {speech.supported && (
                      <button
                        type="button"
                        aria-label={speech.listening && answering.current ? "Stop listening" : "Answer by voice"}
                        aria-pressed={speech.listening && answering.current}
                        disabled={busy}
                        onClick={() => {
                          speak.stop();
                          if (speech.listening) return speech.stop();
                          answering.current = true;
                          byVoice.current = true;
                          speak.prime();
                          speech.start(answer);
                        }}
                        className={cn("press grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-surface-2 text-ink disabled:opacity-30", speech.listening && answering.current && "shadow-[inset_0_0_0_1.5px_var(--color-no)]")}
                      >
                        {speech.listening && answering.current ? <StopIcon size={16} weight="fill" aria-hidden /> : <MicrophoneIcon size={18} aria-hidden />}
                      </button>
                    )}
                    <button type="submit" aria-label="Send answer" disabled={busy || !answer.trim()} className="press grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ink text-bg disabled:opacity-30">
                      <ArrowUpIcon size={18} />
                    </button>
                  </form>
                  <div className="mt-1 flex items-center justify-between gap-3">
                    <p className="text-[12px] leading-[1.45] text-ink-3">{parse.followUp.slot === "sides" ? "Needed before this can be sent." : "Optional. It sharpens the line; you can send without it."}</p>
                    {parse.followUp.slot !== "sides" && (
                      <button type="button" onClick={() => reply(null)} disabled={busy} className="press -mr-2 flex h-11 shrink-0 items-center px-3 text-[13px] text-ink-2 hover:text-ink disabled:opacity-30">
                        Skip
                      </button>
                    )}
                  </div>
                </>
              )}
            </section>
          )}

          {/* The line: the hero of the ticket. */}
          {parse.chance != null && parse.sides.length >= 2 && (
            <section aria-label="Chances" className="border-t border-line py-5">
              <ChanceSlider
                sides={parse.sides}
                chance={parse.chanceOn === "parlay" ? (parse.lines[mainLineIndex(parse)]?.sides[0]?.chance ?? 0.5) : parse.chance}
                chanceOn={parse.chanceOn === "parlay" ? (parse.sides[0]?.label ?? null) : parse.chanceOn}
                chanceSource={parse.chanceSource}
                reasoning={parse.reasoning}
                onChange={twoWay ? (c) => setParse((p) => (p ? withChance(p, c) : p)) : undefined}
                shares={parse.sides.length >= 3 ? parse.sides.map((sd) => parse.lines[mainLineIndex(parse)]?.sides.find((x) => x.label === sd.label)?.chance ?? NaN) : undefined}
              />
            </section>
          )}

          {/* One person, one claim: the line is Yes against No. */}
          {parse.sides.length < 2 && parse.lines[0]?.sides.length === 2 && (
            <section aria-label="Chances" className="border-t border-line py-5">
              <p className="mb-4 text-[17px] leading-[1.35] tracking-[-0.01em] text-ink">{parse.lines[0].label}</p>
              <ChanceSlider
                sides={parse.lines[0].sides.map((x) => ({ label: x.label }))}
                chance={parse.lines[0].sides[0].chance}
                chanceOn={parse.lines[0].sides[0].label}
                chanceSource={parse.chanceSource}
                reasoning={parse.chanceSource === "user_set" ? "You set this line by hand." : (parse.chanceSource === "ai" || parse.chanceSource === "live") && parse.reasoning && !/starts even/i.test(parse.reasoning) ? parse.reasoning : "No record to go on, so it starts even. Drag to set it."}
                onChange={(c) =>
                  setParse((p) => {
                    if (!p) return p;
                    const v = round6(Math.min(0.98, Math.max(0.02, c)));
                    const lines = p.lines.map((l, i) => (i === 0 ? { ...l, sides: [{ ...l.sides[0], chance: v }, { ...l.sides[1], chance: round6(1 - v) }] } : l));
                    return { ...p, lines, chance: v, chanceOn: lines[0].sides[0].label, chanceSource: "user_set" };
                  })
                }
              />
            </section>
          )}

          {/* Lines */}
          {parse.lines.length > 1 && (
            <section aria-label="Lines" className="border-t border-line py-5">
              <h2 className="mb-3 text-[13px] text-ink-3">Lines on this bet</h2>
              <ul className="-my-1">
                {parse.lines.map((l, i) => (
                  <LineRow key={`${l.label}-${i}`} line={l} on={!off.includes(i)} first={!!l.suggested && !parse.lines[i - 1]?.suggested} onToggle={() => setOff((o) => (o.includes(i) ? o.filter((x) => x !== i) : [...o, i]))} />
                ))}
              </ul>
              {on.length >= 2 && combined != null && parlayOdds != null && (
                <>
                  <button type="button" aria-pressed={parlay} onClick={() => setParlay((v) => !v)} className="chip mt-3">
                    <StackIcon size={14} aria-hidden />
                    Add a {legsOn.length}-leg parlay
                    <span className="num opacity-60">{fmtOdds(parlayOdds)}</span>
                  </button>
                  <p className="mt-2 text-[13px] leading-[1.45] text-ink-3">
                    <span className="num">{(combined * 100).toFixed(1)}%</span> to hit {legsOn.length === 2 ? "both" : `all ${legsOn.length}`}
                    {!custom && (
                      <>
                        {" · pays "}
                        <span className="num text-ink-2">{slipOutcome(stakeAmount, parlayOdds, stakeType).win}</span>
                      </>
                    )}
                  </p>
                  {parlay && (
                    <div className="mt-3 space-y-3">
                      {on.map((i) => {
                        const l = parse.lines[i];
                        const v = lineValueText(l);
                        const inLeg = legsOn.includes(i);
                        const toggle = () => setLegs(inLeg ? (legsOn.length > 2 ? legsOn.filter((x) => x !== i) : legsOn) : [...legsOn, i].sort((x, y) => x - y));
                        return (
                          <div key={`${l.label}-${i}`} className={cn("transition-opacity duration-[var(--dur-1)]", !inLeg && "opacity-50")}>
                            <button type="button" role="switch" aria-checked={inLeg} aria-label={`${l.label} in the parlay`} onClick={toggle} className="press flex min-h-9 w-full items-center gap-2 text-left text-[13px] text-ink-3">
                              <span className={cn("grid h-4 w-4 shrink-0 place-items-center rounded-full border", inLeg ? "border-ink bg-ink text-bg" : "border-line-strong")}>{inLeg && <CheckIcon size={9} weight="bold" aria-hidden />}</span>
                              <span className="min-w-0 truncate">
                                {l.label}
                                {v && <span className="num ml-1.5">{v}</span>}
                              </span>
                            </button>
                            {inLeg && (
                              <div role="radiogroup" aria-label={`Parlay side for ${l.label}`} className="mt-1.5 flex flex-wrap gap-2">
                                {l.sides.slice(0, 6).map((sd, k) => (
                                  <button key={sd.label} type="button" role="radio" aria-checked={(picks[i] ?? 0) === k} className="chip" onClick={() => setPicks((p) => ({ ...p, [i]: k }))}>
                                    {sideText(l, sd.label)}
                                    <span className="num opacity-60">{Math.round(sd.chance * 100)}%</span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                      <p className="max-w-[60ch] text-[12px] leading-[1.5] text-ink-3">The parlay price multiplies its legs. Legs from the same game move together, so treat it as a rough number.</p>
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {/* Stake */}
          <section aria-label="Stake" className="border-t border-line py-5">
            <h2 className="mb-3 text-[13px] text-ink-3">Playing for</h2>
            <div role="radiogroup" aria-label="Stake" className="flex flex-wrap gap-2">
              {STAKE_TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={stakeType === t}
                  className="chip"
                  onClick={() => {
                    setStakeType(t);
                    setStakeAmount(STAKES[t].defaultAmount);
                  }}
                >
                  {STAKES[t].label}
                </button>
              ))}
            </div>
            {iou && (
              <motion.div {...rise}>
                {custom ? (
                  <StakeLabelField value={stakeLabel} onChange={setStakeLabel} className="mt-4" />
                ) : (
                <div className="mt-4 flex items-center gap-3">
                  <button type="button" aria-label="Less" onClick={() => setStakeAmount((a) => Math.max(1, a - (stakeType === "MONEY" ? 5 : stakeType === "CENTS" ? 5 : 1)))} className="press grid h-11 w-11 place-items-center rounded-full border border-line bg-surface-2 text-ink hover:bg-surface-3">
                    <MinusIcon size={16} />
                  </button>
                  <span className="num-lg min-w-[72px] text-center text-ink">{stakeType === "MONEY" ? `$${stakeAmount}` : stakeType === "CENTS" ? `${stakeAmount}¢` : stakeAmount}</span>
                  <button type="button" aria-label="More" onClick={() => setStakeAmount((a) => Math.min(stakeType === "MEALS" ? 10 : 500, a + (stakeType === "MONEY" ? 5 : stakeType === "CENTS" ? 5 : 1)))} className="press grid h-11 w-11 place-items-center rounded-full border border-line bg-surface-2 text-ink hover:bg-surface-3">
                    <PlusIcon size={16} />
                  </button>
                  <span className="text-[13px] text-ink-3">{stakeType === "MEALS" ? (stakeAmount === 1 ? "meal" : "meals") : IOU_DISCLAIMER}</span>
                </div>
                )}
                <p className="mt-3 max-w-[60ch] text-[12px] leading-[1.5] text-ink-3">
                  This only tracks an IOU. It is not real-money gambling. Famlay does not collect, hold, send, or guarantee payment. You and your friends settle up outside the app. Bragging rights is the default. Unlicensed real-money wagering may be illegal where you live.
                </p>
              </motion.div>
            )}
          </section>

          {/* Where it goes and who settles */}
          <section aria-label="Send to" className="border-t border-line py-5">
            <h2 className="mb-3 text-[13px] text-ink-3">Send to</h2>
            <div role="radiogroup" aria-label="Send to" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:flex-wrap lg:px-0">
              {groups.map((g) => (
                <button key={g.id} type="button" role="radio" aria-checked={groupId === g.id} className="chip shrink-0 pl-1.5" onClick={() => setGroupId(g.id)}>
                  <GroupMark id={g.id} iconKey={g.iconKey} size={24} />
                  {g.name}
                </button>
              ))}
              <button type="button" role="radio" aria-checked={groupId === null} className="chip shrink-0" onClick={() => setGroupId(null)}>
                Anyone with the link
              </button>
            </div>
            <h2 className="mb-3 mt-5 text-[13px] text-ink-3">Who settles it</h2>
            <div role="radiogroup" aria-label="Who settles it" className="flex flex-wrap gap-2">
              <button type="button" role="radio" aria-checked={settleMode === "CREATOR"} className="chip" onClick={() => setSettleMode("CREATOR")}>
                I do
              </button>
              <button type="button" role="radio" aria-checked={settleMode === "VOTE"} className="chip" onClick={() => setSettleMode("VOTE")}>
                Group vote
              </button>
            </div>
          </section>
        </motion.div>
      )}

      {/* Thumb zone: the mic before there is a ticket, Send once there is. Glass, like the pick slip. */}
      {/* On a phone the page fades out behind the bar, so what scrolls under it never shows through the button. */}
      <div data-slip="" className="pointer-events-none fixed inset-x-0 bottom-[calc(84px+env(safe-area-inset-bottom))] z-30 px-4 before:absolute before:inset-x-0 before:-top-8 before:-bottom-24 before:-z-10 before:bg-gradient-to-t before:from-bg before:from-70% before:to-transparent lg:static lg:mt-6 lg:px-0 lg:before:hidden">
        <div className="pointer-events-auto mx-auto flex max-w-md items-center gap-3 lg:max-w-none">
          <button
            type="button"
            onClick={onMic}
            aria-label={listening ? "Stop listening" : "Speak your bet"}
            aria-pressed={listening}
            className={cn(
              "press relative grid shrink-0 place-items-center rounded-full transition-[background-color,box-shadow,width,height] duration-[var(--dur-2)] ease-[var(--ease-out)]",
              parse ? "h-12 w-12" : "h-16 w-16",
              listening ? "glass-bar text-ink shadow-[inset_0_0_0_1.5px_var(--color-no)]" : parse ? "glass-bar text-ink" : "bg-ink text-bg shadow-[0_10px_30px_-10px_rgb(0_0_0/0.8)]",
            )}
          >
            {listening ? <StopIcon size={20} weight="fill" aria-hidden /> : <MicrophoneIcon size={parse ? 20 : 26} aria-hidden />}
          </button>
          {parse && parse.behavior !== "refuse" && (parse.behavior === "create" || canSend) ? (
            <button type="button" onClick={send} disabled={!canSend || sending} aria-busy={sending || undefined} className="press flex h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-full bg-ink px-5 text-[15px] font-medium text-bg shadow-[0_10px_30px_-10px_rgb(0_0_0/0.8)] disabled:opacity-40">
              {sending ? "Sending" : "Send it"}
              {!sending && <ArrowRightIcon size={16} aria-hidden />}
            </button>
          ) : (
            !parse && <p className="text-[13px] leading-[1.4] text-ink-3">{listening ? "Listening. Tap to stop." : "Tap and say the bet, or type it in the box above."}</p>
          )}
        </div>
      </div>

    </div>
  );
}

/** One line on the ticket: a check circle, the label, the number it hangs on, and each side's price. */
function LineRow({ line, on, first, onToggle }: { line: VoiceLine; on: boolean; /** The first suggested line: it carries the "Suggested" label. */ first?: boolean; onToggle: () => void }) {
  const v = lineValueText(line);
  // Whole percentages that add to 100, so an even line never reads "51% and 50%".
  const whole = wholePcts(line.sides.map((s) => s.chance));
  const prices = line.sides
    .slice(0, 6)
    .map((s, k) => `${sideText(line, s.label)} ${whole[k]}%`)
    .join("  ·  ");
  // Team labels make the prices long: they drop under the label instead of squeezing it or its number.
  const stacked = prices.length > 26 || line.label.length + (v?.length ?? 0) + prices.length > 38;
  return (
    <li>
      {first && <p className="pb-1 pt-3 text-[12px] text-ink-3">Suggested</p>}
      <button type="button" role="switch" aria-checked={on} onClick={onToggle} className={cn("press flex min-h-11 w-full items-center gap-3 py-1.5 text-left transition-opacity duration-[var(--dur-1)]", !on && "opacity-40")}>
        <span className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-full border transition-colors duration-[var(--dur-1)]", on ? "border-ink bg-ink text-bg" : "border-line-strong")}>{on && <CheckIcon size={11} weight="bold" aria-hidden />}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] text-ink">
            {line.label}
            {v && <span className="num ml-2 text-ink-2">{v}</span>}
          </span>
          {stacked && <span className="num mt-0.5 block truncate text-[13px] text-ink-2">{prices}</span>}
        </span>
        {!stacked && <span className="num shrink-0 text-right text-[13px] text-ink-2">{prices}</span>}
      </button>
    </li>
  );
}
