"use client";

import { ArrowRightIcon, ArrowUpIcon, CheckIcon, MicrophoneIcon, MinusIcon, PlusIcon, StackIcon, StopIcon, XIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { createVoiceBetAction } from "@/app/new/voice-actions";
import { GroupMark } from "@/components/GroupMark";
import { ListeningStrip } from "@/components/MicButton";
import { Monogram } from "@/components/market/Monogram";
import { DUR, EASE_OUT } from "@/lib/motion";
import { IOU_DISCLAIMER, STAKES, STAKE_TYPES, type StakeType } from "@/lib/stakes";
import { SPEECH_ERROR_COPY, useSpeech } from "@/lib/use-speech";
import { cn } from "@/lib/util";
import { parlayChance, round6 } from "@/lib/voice/odds";
import { CategoryPills } from "./CategoryPills";
import { ChanceSlider } from "./ChanceSlider";
import { CREATE_PILLS } from "./icons";
import { lineValueText } from "./LinePills";
import { ModifierPills } from "./ModifierPills";
import { RecordChip } from "./RecordChip";
import type { CreatePillId, VoiceBetParse, VoiceLine, VoiceSide } from "./types";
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
  return { ...p, chance: c, chanceOn: on, chanceSource: "user_set", lines, reasoning: "You set this line by hand." };
}

async function fetchParse(body: { text: string; answer?: string; prior?: VoiceBetParse }): Promise<VoiceBetParse> {
  const r = await fetch("/api/voice-bet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.error ?? (r.status === 429 ? "Slow down a second, then try again." : "Couldn't read that. Try again."));
  return j as VoiceBetParse;
}

/**
 * Voice to bet (PRD 6.1). One sentence in, one ticket out: who is on each side, the line, the odds.
 * Everything on the ticket stays editable; the slider overrides the math. Typing is the same speed as talking.
 */
export function VoiceCreate({ me, friends, groups, initialText, autoParse }: { me: string; friends: string[]; groups: Group[]; initialText?: string; autoParse?: boolean }) {
  const reduce = useReducedMotion();
  const router = useRouter();
  const [text, setText] = useState(initialText ?? "");
  const [parse, setParse] = useState<VoiceBetParse | null>(null);
  const [parsedText, setParsedText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [off, setOff] = useState<number[]>([]); // line indices the user switched off
  const [parlay, setParlay] = useState(false);
  const [stakeType, setStakeType] = useState<StakeType>("POINTS");
  const [stakeAmount, setStakeAmount] = useState<number>(STAKES.POINTS.defaultAmount);
  const [groupId, setGroupId] = useState<string | null>(groups[0]?.id ?? null);
  const [settleMode, setSettleMode] = useState<"CREATOR" | "VOTE">("CREATOR");
  const [answer, setAnswer] = useState("");
  const [example, setExample] = useState(0);
  const [sending, startSend] = useTransition();
  const field = useRef<HTMLTextAreaElement>(null);
  const seq = useRef(0);

  const run = useCallback(async (body: { text: string; answer?: string; prior?: VoiceBetParse }) => {
    const t = body.text.trim();
    if (!t) return;
    const id = ++seq.current;
    setBusy(true);
    setError(null);
    try {
      const p = await fetchParse({ ...body, text: t });
      if (id !== seq.current) return;
      setParse(p);
      setParsedText(t);
      setOff([]);
      setParlay(p.chanceOn === "parlay");
      if (p.stake && p.stake.type !== "BRAGGING" && p.stake.type !== "POINTS") {
        setStakeType(p.stake.type);
        setStakeAmount(p.stake.amount ?? STAKES[p.stake.type].defaultAmount);
      }
    } catch (e) {
      if (id === seq.current) setError(e instanceof Error ? e.message : "Couldn't read that. Try again.");
    } finally {
      if (id === seq.current) setBusy(false);
    }
  }, []);

  // Browser speech-to-text fills the field live; when it ends with words, price it straight away.
  const speech = useSpeech({ onText: setText });
  const recorder = useRecorder({
    onText: (t) => {
      setText(t);
      void run({ text: t });
    },
    onError: setError,
  });
  const listening = speech.listening || recorder.recording;
  const wasListening = useRef(false);
  const latest = useRef(text);
  latest.current = text;
  useEffect(() => {
    if (wasListening.current && !speech.listening && latest.current.trim()) void run({ text: latest.current });
    wasListening.current = speech.listening;
  }, [speech.listening, run]);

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
    if (speech.supported) speech.start("");
    else if (recorder.supported) void recorder.start();
    else field.current?.focus();
  };

  const friend = friends.find((f) => f !== me) ?? "a friend";
  const stale = !!parse && text.trim() !== parsedText;
  const twoWay = parse?.sides.length === 2;
  const on = useMemo(() => (parse ? parse.lines.map((_, i) => i).filter((i) => !off.includes(i)) : []), [parse, off]);
  const combined = useMemo(() => (parse && on.length >= 2 ? parlayChance(on.map((i) => parse.lines[i].sides[0]?.chance ?? 0.5)) : null), [parse, on]);
  const canSend = !!parse && parse.behavior === "create" && parse.sides.length >= 1 && on.length >= 1 && !stale && !busy;
  const iou = STAKES[stakeType].iou;

  const send = () => {
    if (!parse || !canSend) return;
    setError(null);
    startSend(async () => {
      const r = await createVoiceBetAction({ parse, selectedLines: on, parlay: parlay && on.length >= 2, stakeType, stakeAmount, groupId, settleMode, text: parsedText });
      if (r.error || !r.slug) setError(r.error ?? "Couldn't send that. Try again.");
      else router.push(`/b/${r.slug}?new=1`);
    });
  };

  const reset = () => {
    seq.current++;
    setParse(null);
    setText("");
    setParsedText("");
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
          <Link href="/new?mode=form" className="-mr-2 flex h-11 items-center px-3 text-[13px] text-ink-3 hover:text-ink">
            Build it by hand
          </Link>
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
          onChange={(e) => setText(e.target.value.slice(0, 280))}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void run({ text });
            }
          }}
          rows={parse ? 2 : 4}
          style={{ outline: "none" }}
          placeholder="What's the line?"
          className={cn(
            "block w-full resize-none bg-transparent text-ink outline-none focus-visible:outline-none placeholder:text-ink transition-[font-size] duration-[var(--dur-3)] ease-[var(--ease-out)]",
            parse ? "text-[15px] leading-[1.45] text-ink-2 placeholder:text-ink-3" : "text-[28px] leading-[1.18] tracking-[-0.025em]",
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
        {(stale || (!parse && text.trim() && !listening)) && (
          <button type="submit" disabled={busy} className="press mt-2 inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-medium text-bg disabled:opacity-40">
            {stale ? "Update the line" : "Get the line"}
            <ArrowRightIcon size={14} aria-hidden />
          </button>
        )}
      </form>

      <div aria-live="polite" className="min-h-5">
        {listening && <ListeningStrip className="mt-2" />}
        {busy && !listening && <p className="mt-2 text-[13px] text-ink-3">Getting the line</p>}
        {(error || speech.error) && !busy && (
          <p role="alert" className="mt-2 text-[13px] text-no">
            {error ?? (speech.error ? SPEECH_ERROR_COPY[speech.error] : "")}
          </p>
        )}
      </div>

      {!parse && !busy && (
        <motion.div {...rise} className="mt-8">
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
        </motion.div>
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
          <p className="text-[15px] leading-[1.5] text-ink">{parse.reasoning || "Callit can't take that one."}</p>
          <p className="mt-2 text-[13px] leading-[1.5] text-ink-3">Callit is for bets between friends. No sportsbook lines, nothing that could hurt someone.</p>
        </motion.div>
      )}

      {parse && parse.behavior !== "refuse" && (
        <motion.div {...rise} className={cn("mt-5 transition-opacity duration-[var(--dur-2)]", (stale || busy) && "opacity-50")}>
          {/* Who */}
          <section aria-label="Who" className="border-t border-line py-5">
            {parse.sides.length ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                {parse.sides.map((s, i) => {
                  const team = parse.teams?.find((t) => sameSide(s, t.side))?.label;
                  const people = s.members?.length ? s.members : [s.label];
                  return (
                    <div key={s.label} className="contents">
                      {i > 0 && <span className="text-[12px] text-ink-3">vs</span>}
                      <span className="inline-flex items-center gap-2">
                        <span className="flex -space-x-2">
                          {people.slice(0, 3).map((n) => (
                            <Monogram key={n} id={n} name={n} size={32} ring />
                          ))}
                        </span>
                        <span className="text-[15px] text-ink">
                          {s.label}
                          {team && <span className="ml-1.5 text-ink-3">{team}</span>}
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-[15px] text-ink-3">No sides yet</p>
            )}
            {(parse.activity || parse.game) && <p className="mt-2.5 text-[13px] text-ink-3">{[parse.activity, parse.game].filter(Boolean).join(" · ")}</p>}
            {(parse.record || parse.modifiers.length > 0) && (
              <div className="mt-3 flex flex-wrap gap-2">
                {parse.record && <RecordChip record={parse.record} />}
                <ModifierPills modifiers={parse.modifiers} />
              </div>
            )}
          </section>

          {/* The one follow-up, when the parser needs it. */}
          {parse.followUp && (
            <section aria-label="One question" className="border-t border-line py-5">
              <p className="text-[17px] leading-[1.35] tracking-[-0.01em] text-ink">{parse.followUp.question}</p>
              {parse.followUp.slot === "sides" && friends.filter((f) => f !== me).length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {friends
                    .filter((f) => f !== me && !parse.sides.some((s) => sameSide(s, f)))
                    .slice(0, 6)
                    .map((f) => (
                      <button key={f} type="button" className="chip pl-1.5" disabled={busy} onClick={() => void run({ text: parsedText, answer: f, prior: parse })}>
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
                  void run({ text: parsedText, answer: answer.trim(), prior: parse });
                  setAnswer("");
                }}
              >
                <input value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Type the answer" aria-label={parse.followUp.question} className="h-11 min-w-0 flex-1 rounded-full border border-line bg-surface-2 px-4 text-[15px] outline-none placeholder:text-ink-3 focus:border-line-strong" />
                <button type="submit" aria-label="Send answer" disabled={busy || !answer.trim()} className="press grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ink text-bg disabled:opacity-30">
                  <ArrowUpIcon size={18} />
                </button>
              </form>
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
                reasoning={parse.chanceSource === "user_set" ? "You set this line by hand." : "No record to go on, so it starts even. Drag to set it."}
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
                  <LineRow key={`${l.label}-${i}`} line={l} on={!off.includes(i)} onToggle={() => setOff((o) => (o.includes(i) ? o.filter((x) => x !== i) : [...o, i]))} />
                ))}
              </ul>
              {on.length >= 2 && combined != null && (
                <button type="button" aria-pressed={parlay} onClick={() => setParlay((v) => !v)} className="chip mt-3">
                  <StackIcon size={14} aria-hidden />
                  Add a {on.length}-leg parlay
                  <span className="num opacity-60">{(combined * 100).toFixed(1)}%</span>
                </button>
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
                <p className="mt-3 max-w-[60ch] text-[12px] leading-[1.5] text-ink-3">
                  This only tracks an IOU. It is not real-money gambling. Callit does not collect, hold, send, or guarantee payment. You and your friends settle up outside the app. Bragging rights is the default. Unlicensed real-money wagering may be illegal where you live.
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
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(84px+env(safe-area-inset-bottom))] z-30 px-4 lg:static lg:mt-6 lg:px-0">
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
          {parse && parse.behavior === "create" ? (
            <button type="button" onClick={send} disabled={!canSend || sending} aria-busy={sending || undefined} className="press flex h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-full bg-ink px-5 text-[15px] font-medium text-bg shadow-[0_10px_30px_-10px_rgb(0_0_0/0.8)] disabled:opacity-40">
              {sending ? "Sending" : "Send it"}
              {!sending && <ArrowRightIcon size={16} aria-hidden />}
            </button>
          ) : (
            !parse && <p className="text-[13px] leading-[1.4] text-ink-3">{listening ? "Listening. Tap to stop." : "Tap and say the bet, or type it above."}</p>
          )}
        </div>
      </div>

    </div>
  );
}

/** One line on the ticket: a check circle, the label, the number it hangs on, and each side's price. */
function LineRow({ line, on, onToggle }: { line: VoiceLine; on: boolean; onToggle: () => void }) {
  const v = lineValueText(line);
  return (
    <li>
      <button type="button" role="switch" aria-checked={on} onClick={onToggle} className={cn("press flex min-h-11 w-full items-center gap-3 py-1.5 text-left transition-opacity duration-[var(--dur-1)]", !on && "opacity-40")}>
        <span className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-full border transition-colors duration-[var(--dur-1)]", on ? "border-ink bg-ink text-bg" : "border-line-strong")}>{on && <CheckIcon size={11} weight="bold" aria-hidden />}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] text-ink">
            {line.label}
            {v && <span className="num ml-2 text-ink-2">{v}</span>}
          </span>
        </span>
        <span className="num shrink-0 text-right text-[13px] text-ink-2">
          {line.sides
            .slice(0, 2)
            .map((s) => `${s.label} ${Math.round(s.chance * 100)}%`)
            .join("  ·  ")}
        </span>
      </button>
    </li>
  );
}
