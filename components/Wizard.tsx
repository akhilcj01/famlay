"use client";

import { ArrowCounterClockwiseIcon, CaretDownIcon, CaretRightIcon, KeyboardIcon, LinkIcon, MinusIcon, PencilSimpleIcon, PlusIcon, XIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition, type InputHTMLAttributes } from "react";
import { createBetAction } from "@/app/actions";
import type { Category } from "@/lib/categories";
import { formatAmerican, priceOutcomes } from "@/lib/odds/american";
import { repriceTotal } from "@/lib/odds/models";
import { TEAMS } from "@/lib/odds/teams";
import { defaultTitle } from "@/lib/odds";
import { CRISIS_HELP, PARSE_ERROR_COPY, type ParseResult } from "@/lib/ai/behavior";
import { A_FRIEND, defaultOtherSide, renameIn } from "@/lib/catalog-bet";
import { anySuggestPoints, fmtImplied, fmtOdds, fmtSideLabel, outcomeTone, settleRuleText, slipOutcome, sourceTagLabel, stakeSummary, whySourceLabel } from "@/lib/market-view";
import { DUR, EASE_OUT } from "@/lib/motion";
import type { BetInput, Market, OddsResult, Template } from "@/lib/odds/types";
import type { Suggestion } from "@/lib/personalize";
import { IOU_DISCLAIMER, STAKES, STAKE_TYPES, countBase, defaultStake, isCountStake, isCustomStake, isStakeType, type StakeType } from "@/lib/stakes";
import { StakeLabelField, stakeLabelOk } from "./create/StakeLabelField";
import { parseResultSchema } from "@/lib/validation";
import { cn } from "@/lib/util";
import { MarketTile } from "./market/MarketTile";
import { SwitchToPointsRow } from "./market/PickSlip";
import { ListeningStrip } from "./MicButton";
import { SPEECH_ERROR_COPY, useSpeech } from "@/lib/use-speech";
import { GroupMark } from "./GroupMark";
import { CategoryPills } from "./create/CategoryPills";
import { CREATE_PILLS } from "./create/icons";
import { CreateMicButton } from "./create/MicButton";
import type { CreatePillId } from "./create/types";
import { SourceTag } from "./market/SourceTag";
import { SplitBar } from "./market/SplitBar";
import type { MarketView } from "./market/types";

type FormTemplate = Exclude<Template, "ANY">;

const TEMPLATES: { id: FormTemplate; title: string; blurb: string }[] = [
  { id: "VIDEO_GAME", title: "FC match", blurb: "Team vs team, goals, props" },
  { id: "SHOOTING", title: "Shooting", blurb: "8/20 vs 12/20, O/U makes" },
  { id: "H2H", title: "Head-to-head", blurb: "Won 7 of last 10" },
  { id: "CUSTOM", title: "Yes / no", blurb: "Gut-call slider" },
];

/** D9 category pills -> the existing templates (presentational mapping, no new logic). */
const CATEGORY_TEMPLATE: Partial<Record<CreatePillId, FormTemplate>> = { "fifa-fc": "VIDEO_GAME", "pickup-basketball": "SHOOTING", "hoops-1v1": "H2H", custom: "CUSTOM" };
/** The rest start the text box with a prompt to finish. */
const CATEGORY_STARTER: Partial<Record<CreatePillId, string>> = {
  golf: "Golf, 18 holes: ",
  poker: "Poker night, who cashes out up: ",
  eating: "Who eats it faster: ",
  trivia: "Trivia night: ",
  chores: "Chores: ",
};

/** Example prompts across categories. {me} and {f} get swapped for real names. */
export const EXAMPLES: { category: Category; text: string }[] = [
  { category: "eating", text: "{f} vs {me}, who eats a burrito faster" },
  { category: "board_games", text: "Catan game night tonight, 4 players" },
  { category: "sports", text: "{me} 8/20 vs {f} 12/20, O/U 15.5 threes out of 30" },
  { category: "video_games", text: "{me} vs {f} FC 26, Real Madrid vs Barcelona, O/U 3.5 goals" },
  { category: "chores", text: "{f} does the dishes before 9pm" },
  { category: "fitness", text: "{me} vs {f}, most pushups in 2 minutes" },
  { category: "dares", text: "Dare: {f} takes a 2 minute ice bath" },
  { category: "video_games", text: "Mario Kart Rainbow Road, {me}, {f} and 2 more, 4 players" },
  { category: "board_games", text: "{me} won 6 of the last 10 vs {f} at chess, best of 3" },
  { category: "sports", text: "Lakers vs Celtics tonight, who wins" },
  { category: "other", text: "{f} shows up on time Saturday" },
];

function defaults(t: FormTemplate, me: string, friend: string): BetInput {
  switch (t) {
    case "VIDEO_GAME":
      return { template: t, game: "FC 26", playerA: me, playerB: friend, teamA: "real-madrid", teamB: "barcelona", skill: 0, h2hWins: 0, h2hGames: 0 };
    case "SHOOTING":
      return { template: t, shotType: "threes", playerA: me, playerB: friend, aMade: 8, aAttempts: 20, bMade: 12, bAttempts: 20, shotsEach: 15 };
    case "H2H":
      return { template: t, activity: "FIFA", playerA: me, playerB: friend, wins: 7, games: 10, skill: 0, bestOf: 1 };
    case "CUSTOM":
      return { template: t, question: "", sideA: "Yes", sideB: "No", gut: 50 };
  }
}

const STEPS = ["Describe", "Lines", "Stakes"];

export function Wizard({
  me,
  friends,
  groups,
  aiEnabled,
  suggestions,
  initialPrompt,
  templateId,
  groupMates = {},
  autoParse = false,
}: {
  me: string;
  friends: string[];
  groups: { id: string; name: string; iconKey: string }[];
  aiEnabled: boolean;
  suggestions: Suggestion[];
  initialPrompt?: string;
  /** catalog template behind `initialPrompt` (cold-start tile): parsed in template mode, never a clarify */
  templateId?: string;
  /** per group id, its members other than you: the "Other side" default for template bets */
  groupMates?: Record<string, string[]>;
  /** cold-start idea tap (/new?q=…&go=1): parse right away so the editable tile is the first thing you see */
  autoParse?: boolean;
}) {
  const router = useRouter();
  const friend = friends.find((f) => f !== me) ?? "Friend";
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [text, setText] = useState(initialPrompt ?? "");
  const [template, setTemplate] = useState<FormTemplate | null>(null);
  const [input, setInput] = useState<BetInput | null>(null);
  const [odds, setOdds] = useState<(OddsResult & { category?: string }) | null>(null);
  const [markets, setMarkets] = useState<Market[]>([]);
  const [loading, setLoading] = useState(false);
  const [vig, setVig] = useState(0);
  const [useAi, setUseAi] = useState(aiEnabled);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<string>("other");
  // Bragging rights by default; IOU stakes are an explicit opt-in.
  const [stakeType, setStakeType] = useState<StakeType>(() => defaultStake().stakeType);
  const [stakeAmount, setStakeAmount] = useState<number>(() => defaultStake().stakeAmount);
  /** "Something else": what the loser owes ("Loser washes the car"). Sent only with the CUSTOM stake. */
  const [stakeLabel, setStakeLabel] = useState("");
  const stakeReady = stakeAmount > 0 && (!isCustomStake(stakeType) || stakeLabelOk(stakeLabel));
  /** A non-bet parse answer (clarify / refuse / error) shown under the box. Never has markets. */
  const [reply, setReply] = useState<{ result: Exclude<ParseResult, { behavior: "bet" }>; answer?: string } | null>(null);
  const [answerText, setAnswerText] = useState("");
  const [parsing, setParsing] = useState(false);
  const [groupId, setGroupId] = useState<string | null>(groups[0]?.id ?? null);
  /** The catalog template the box currently holds (cleared when the user edits the text). */
  const [tpl, setTpl] = useState<string | null>(templateId ?? null);
  /** Template bets: who takes the other side. One other group member -> them; else "A friend" (editable). */
  const [otherSide, setOtherSide] = useState(() => defaultOtherSide(groupMates[groups[0]?.id ?? ""]));
  const [otherSideEdited, setOtherSideEdited] = useState(false);
  /** The preview on screen came from a catalog template (shows the "Other side" chip). */
  const [tplPreview, setTplPreview] = useState(false);
  const [settleMode, setSettleMode] = useState<"CREATOR" | "VOTE">("CREATOR");
  const [lineMode, setLineMode] = useState<"OPEN" | "APPROVAL">("APPROVAL");
  const [error, setError] = useState<string | null>(null);
  const [sending, start] = useTransition();
  const reduce = useReducedMotion();
  /** The parsed bet is showing as an editable preview tile (§4.11 "Bet"). */
  const [preview, setPreview] = useState(false);
  const [moreStakes, setMoreStakes] = useState(false);
  function pickStakeType(t: StakeType) {
    setStakeType(t);
    setStakeAmount(STAKES[t].defaultAmount);
  }
  const textRef = useRef<HTMLTextAreaElement>(null);
  // Voice and typing share one field (§3.3): the transcript fills the textarea, Enter or the button submits.
  const speech = useSpeech({ onText: setText });

  const examples = useMemo(() => EXAMPLES.map((e) => ({ ...e, text: e.text.replaceAll("{me}", me).replaceAll("{f}", friend) })), [me, friend]);

  const autoParsed = useRef(false);
  useEffect(() => {
    if (!autoParse || autoParsed.current || !initialPrompt || initialPrompt.trim().length < 3) return;
    autoParsed.current = true;
    void generateFromText(undefined, initialPrompt, templateId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, []);

  const go = (n: number) => {
    setDir(n > step ? 1 : -1);
    setStep(n);
    setError(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  async function call<T>(url: string, body: unknown): Promise<T> {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = (await res.json().catch(() => ({ error: "Couldn't reach the server" }))) as T & { error?: string };
    if (!res.ok || data.error) throw new Error(data.error ?? PARSE_ERROR_COPY);
    return data;
  }

  /**
   * Text -> /api/parse. Stays on the composer until the answer is a bet: clarify, refuse and error
   * render under the box (no markets, no skeletons), and the typed text is always kept.
   * `answer` is the reply to a clarifying question; the server appends it to the original text.
   */
  async function generateFromText(answer?: string, override?: string, template: string | null = override == null ? tpl : null) {
    const prompt = override ?? text;
    if (prompt.trim().length < 3) {
      setError("Describe the bet in a few words.");
      return;
    }
    setError(null);
    setReply(null);
    setPreview(false);
    setParsing(true);
    try {
      const res = await fetch("/api/parse", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          text: prompt,
          vig,
          useAi: useAi && aiEnabled,
          ...(answer ? { answer } : {}),
          // Catalog template: the server builds it without a question and names the other side.
          ...(template && !answer ? { template, otherSide } : {}),
        }),
      });
      const body: unknown = await res.json().catch(() => null);
      const parsed = parseResultSchema.safeParse(body);
      if (!parsed.success) {
        // Validation / auth / rate-limit errors come back as { error }. Never fall back into a bet.
        const msg = body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : null;
        setReply({ result: { behavior: "error", error: msg ?? PARSE_ERROR_COPY, retryable: true }, answer });
        return;
      }
      const data = parsed.data as ParseResult;
      if (data.behavior !== "bet") {
        setReply({ result: data, answer });
        setAnswerText("");
        // Self-harm: supportive line only, and the composer goes back to idle.
        if (data.behavior === "refuse" && data.category === "self_harm") setText("");
        return;
      }
      setInput(data.input);
      setOdds(data);
      setMarkets(data.markets);
      setTitle(data.title);
      setCategory(data.category);
      setTplPreview(Boolean(template && !answer));
      setPreview(true);
    } catch {
      setReply({ result: { behavior: "error", error: PARSE_ERROR_COPY, retryable: true }, answer });
    } finally {
      setParsing(false);
    }
  }

  async function generateFromTemplate() {
    if (!input) return;
    if (input.template === "CUSTOM" && !input.question.trim()) {
      setError("Describe the bet first.");
      return;
    }
    go(1);
    setLoading(true);
    try {
      const data = await call<OddsResult>("/api/odds", { input, vig, useResearch: useAi && aiEnabled });
      setReply(null);
      setOdds(data);
      setMarkets(data.markets);
      setTitle(defaultTitle(input));
      setCategory("other");
    } catch (e) {
      setError(e instanceof Error ? e.message : PARSE_ERROR_COPY);
    } finally {
      setLoading(false);
    }
  }

  const generate = () => (template ? generateFromTemplate() : generateFromText());

  /** Rename the other side everywhere the preview shows it (title, sides, labels). */
  function renameOtherSide(next: string, edited = true) {
    const name = next.replace(/\s+/g, " ").trim().slice(0, 40) || A_FRIEND;
    if (edited) setOtherSideEdited(true);
    if (name === otherSide || name === me) return;
    const map = { [otherSide]: name };
    setMarkets((ms) => ms.map((m) => ({ ...m, label: renameIn(m.label, map), outcomes: m.outcomes.map((o) => ({ ...o, label: renameIn(o.label, map) })) })));
    setTitle((t) => renameIn(t, map));
    setInput((i) => (i && i.template === "ANY" ? { ...i, participants: [...new Set(i.participants.map((x) => renameIn(x, map)))] } : i));
    setOtherSide(name);
  }

  function pickGroup(id: string | null) {
    setGroupId(id);
    // Until the user names the other side, it follows the audience: one other member -> them.
    if (otherSideEdited) return;
    const next = defaultOtherSide(id ? groupMates[id] : null);
    if (tplPreview) renameOtherSide(next, false);
    else setOtherSide(next);
  }

  function setVigAll(v: number) {
    setVig(v);
    setMarkets((ms) => ms.map((m) => reprice(m, v)));
  }

  function applySuggestion(s: Suggestion) {
    setTemplate(null);
    setReply(null);
    setTpl(null);
    setText(s.prompt);
    // A suggestion carries a stake type only; "Something else" has no text to bring along, so it is not preselected.
    if (s.stakeType && isStakeType(s.stakeType) && !isCustomStake(s.stakeType)) {
      setStakeType(s.stakeType);
      setStakeAmount(STAKES[s.stakeType].defaultAmount);
    }
  }

  function send() {
    if (!input || !odds) return;
    start(async () => {
      const r = await createBetAction({
        title: title || defaultTitle(input),
        input,
        // `dist` only drives the composer's line stepper; the server never stores it, and a big total
        // (O/U 224.5, 11500 steps) would blow the payload limit and block Send.
        markets: markets.map((m) => ({ ...m, dist: undefined, line: m.line ?? null })),
        why: odds.why,
        research: odds.research ?? null,
        source: odds.source,
        category,
        stakeType,
        stakeAmount,
        ...(isCustomStake(stakeType) ? { stakeLabel } : {}),
        vig,
        groupId,
        settleMode,
        lineMode,
      });
      if (r.error || !r.slug) setError(r.error ?? "Couldn't create bet");
      else router.push(`/b/${r.slug}?new=1`);
    });
  }

  const aiToggle = aiEnabled && (
    <label className="mt-6 flex min-h-11 cursor-pointer items-center justify-between gap-4 border-t border-line pt-4">
      <span>
        <span className="block text-[15px] text-ink">Check real-world odds</span>
        <span className="mt-0.5 block text-[13px] leading-[1.45] text-ink-3">For pro games and named players. Takes a few seconds longer.</span>
      </span>
      <input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} className="h-5 w-5 shrink-0 accent-[var(--color-ink)]" />
    </label>
  );

  return (
    <div className="pb-6">
      <div className="flex items-center justify-between">
        <p className={lab}>By hand</p>
        <Link href="/new" className="press -mr-2 flex h-11 items-center px-3 text-[13px] text-ink-3 hover:text-ink">
          Say it instead
        </Link>
      </div>

      {/* Progress: only on the secondary "edit lines and stakes" path */}
      <div className={cn("mb-4 flex items-start gap-[3px]", step === 0 && "hidden")}>
        {STEPS.map((s, i) => (
          <button key={s} disabled={i > step || (i === 2 && !odds)} onClick={() => go(i)} className="press flex-1 pb-2 pt-3 text-left">
            <div className="h-1 overflow-hidden rounded-full bg-surface-3">
              <motion.div className="h-full rounded-full bg-ink" initial={false} animate={{ width: i <= step ? "100%" : "0%" }} transition={{ duration: reduce ? 0 : DUR[3], ease: EASE_OUT }} />
            </div>
            <span className={cn("mt-2 block text-[12px] leading-4", i === step ? "text-ink" : "text-ink-3")}>{s}</span>
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait" custom={dir} initial={false}>
        <motion.div
          key={`${step}-${template ?? "text"}`}
          custom={dir}
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: DUR[3], ease: EASE_OUT }}
        >
          {step === 0 && !template && (
            <div>
              <h1 className="mt-1 text-[28px] leading-[1.18] tracking-[-0.025em] text-ink">What&apos;s the line today?</h1>
              <p className="mt-2 max-w-[36ch] text-[15px] leading-[1.45] text-ink-3">Say it like you&apos;d text it. Sides, lines and odds come back in seconds.</p>
              <div className="relative mt-5">
                <textarea
                  id="bet-text"
                  ref={textRef}
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    setTpl(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      if (!parsing) generate();
                    }
                  }}
                  rows={3}
                  maxLength={280}
                  aria-label="What's the line today?"
                  placeholder={speech.listening ? "Listening…" : "Type the bet"}
                  className="block w-full resize-none rounded-[10px] border border-line bg-surface-2 px-3.5 pb-14 pt-3 text-[16px] leading-snug text-ink outline-none transition-colors duration-[var(--dur-1)] placeholder:text-ink-3 focus:border-line-strong focus:bg-surface-3"
                />
                {/* Bottom line of the field: the mic and the listening strip (left), the counter (right). Fixed slot, so nothing jumps. */}
                <span className="pointer-events-none absolute inset-x-1.5 bottom-1.5 flex h-11 items-center gap-2">
                  {speech.supported && (
                    <span className="pointer-events-auto flex">
                      <CreateMicButton quiet state={speech.listening ? "listening" : parsing ? "processing" : "idle"} onPress={() => speech.toggle(text)} />
                    </span>
                  )}
                  {speech.listening && <ListeningStrip className={speech.supported ? undefined : "ml-2"} />}
                  <span className="flex-1" />
                  {!speech.listening && <span className="num pr-2 text-[12px] text-ink-3">{text.length}/280</span>}
                </span>
              </div>

              <div aria-live="polite">{speech.error && !speech.listening && <p className="pt-2 text-[13px] text-ink-2">{SPEECH_ERROR_COPY[speech.error]}</p>}</div>

              {!preview && (
                <div className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 py-1 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0">
                  {examples.map((e) => (
                    <button
                      key={e.text}
                      type="button"
                      onClick={() => {
                        setText(e.text);
                        setTpl(null);
                        setReply(null);
                        textRef.current?.focus();
                      }}
                      className="chip shrink-0"
                    >
                      {e.text.length > 34 ? `${e.text.slice(0, 33)}…` : e.text}
                    </button>
                  ))}
                </div>
              )}

              {parsing && <GettingTheLine />}

              {!parsing && reply && (
                <ComposerReply
                  reply={reply.result}
                  busy={parsing}
                  answerText={answerText}
                  setAnswerText={setAnswerText}
                  onAnswer={(a) => generateFromText(a)}
                  onRetry={() => generateFromText(reply.answer)}
                  onTryInstead={(t, id) => {
                    setText(t);
                    setTpl(id ?? null);
                    generateFromText(undefined, t, id ?? null);
                  }}
                />
              )}

              {!parsing && preview && odds && (
                <BetPreview
                  caption={text}
                  title={title}
                  setTitle={setTitle}
                  markets={markets}
                  me={me}
                  vig={vig}
                  settleMode={settleMode}
                  setMarket={(key, nm) => setMarkets((ms) => ms.map((x) => (x.key === key ? withEditSource(x, nm) : x)))}
                  stakeType={stakeType}
                  stakeAmount={stakeAmount}
                  stakeLabel={stakeLabel}
                  setStakeLabel={setStakeLabel}
                  stakeReady={stakeReady}
                  moreStakes={moreStakes}
                  setMoreStakes={setMoreStakes}
                  pickStake={pickStakeType}
                  groups={groups}
                  groupId={groupId}
                  setGroupId={pickGroup}
                  otherSide={tplPreview ? otherSide : null}
                  setOtherSide={(n) => renameOtherSide(n)}
                  sending={sending}
                  error={error}
                  onEditText={() => {
                    setPreview(false);
                    textRef.current?.focus();
                  }}
                  onEditLines={() => go(1)}
                  onSend={send}
                />
              )}

              {!preview && (
                <>
                  {aiToggle}
                  {error && !reply && (
                    <p className="mt-3 text-[13px] text-no" role="alert">
                      {error}
                    </p>
                  )}
                  <button type="button" onClick={() => generateFromText()} disabled={text.trim().length < 3 || parsing} aria-busy={parsing} className={cn(primary, "mt-5 w-full")}>
                    {parsing ? "Getting the line…" : "Get the lines"}
                  </button>
                </>
              )}

              {!preview && !parsing && suggestions.length > 0 && (
                <>
                  <h2 className={cn(lab, "mb-1 mt-10")}>Suggested for you</h2>
                  <div className="divide-y divide-line">
                    {suggestions.map((sg) => (
                      <button key={sg.id} type="button" onClick={() => applySuggestion(sg)} className="press flex min-h-11 w-full flex-col py-3 text-left">
                        <span className={cn("block truncate text-[15px] leading-5", text === sg.prompt ? "text-ink" : "text-ink-2")}>{sg.title}</span>
                        <span className="mt-0.5 block truncate text-[13px] text-ink-3">{sg.reason}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}

              {!preview && !parsing && (
                <>
                  <h2 className={cn(lab, "mb-2 mt-8")}>Or pick a type</h2>
                  {/* D9: bet types as pills. Four map onto the existing templates; the rest start the text box with a prompt. */}
                  <CategoryPills
                    pills={CREATE_PILLS}
                    onSelect={(id) => {
                      const t = CATEGORY_TEMPLATE[id];
                      if (t) {
                        setTemplate(t);
                        setInput(input?.template === t ? input : defaults(t, me, friend));
                        setError(null);
                        return;
                      }
                      setText(CATEGORY_STARTER[id] ?? "");
                      setTpl(null);
                      setReply(null);
                      textRef.current?.focus();
                    }}
                  />
                </>
              )}
            </div>
          )}

          {step === 0 && template && input && input.template !== "ANY" && (
            <div>
              <h1 className="title-lg mt-1">{TEMPLATES.find((t) => t.id === input.template)?.title}</h1>
              <p className="mt-1 text-[15px] leading-[1.45] text-ink-3">{TEMPLATES.find((t) => t.id === input.template)?.blurb}</p>
              <datalist id="friends">
                {friends.map((f) => (
                  <option key={f} value={f} />
                ))}
              </datalist>
              <div className="mt-6 space-y-5">
                <DetailsForm input={input} setInput={setInput} />
              </div>
              {input.template !== "H2H" && aiToggle}
              {error && (
                <p className="mt-3 text-[13px] text-no" role="alert">
                  {error}
                </p>
              )}
              <div className="mt-8 flex gap-2">
                <button type="button" onClick={() => setTemplate(null)} className={secondary}>
                  Back
                </button>
                <button type="button" onClick={generate} className={cn(primary, "flex-1")}>
                  Get the lines
                </button>
              </div>
            </div>
          )}

          {step === 1 && (
            <div>
              <h1 className="title-lg">The lines</h1>
              <p className="mt-1 text-[15px] leading-[1.45] text-ink-3">Tweak anything before you post. Odds reprice live.</p>
              {loading ? (
                <LoadingLines ai={useAi && aiEnabled && input?.template !== "H2H"} />
              ) : error ? (
                <div className="mt-6 flex items-center justify-between gap-3 border-t border-line pt-5 text-[15px] leading-[1.45] text-ink" role="alert">
                  <span>{error}</span>
                  <button type="button" className={cn(primary, "h-11 shrink-0 text-[13px]")} onClick={generate}>
                    Retry
                  </button>
                </div>
              ) : (
                odds && (
                  <>
                    <label className="mt-6 block">
                      <span className={lab}>Title</span>
                      <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} className={field} />
                    </label>
                    <div className="mt-6">
                      <AnimatePresence initial={false}>
                        {markets.map((m, i) => (
                          <MarketEditor
                            key={m.key}
                            market={m}
                            index={i}
                            vig={vig}
                            me={me}
                            onChange={(nm) => setMarkets((ms) => ms.map((x) => (x.key === m.key ? withEditSource(x, nm) : x)))}
                            onRemove={markets.length > 1 ? () => setMarkets((ms) => ms.filter((x) => x.key !== m.key)) : undefined}
                          />
                        ))}
                      </AnimatePresence>
                    </div>
                    <div className="border-t border-line pt-4">
                      <button
                        onClick={() =>
                          setMarkets((ms) => [
                            ...ms,
                            reprice(
                              {
                                key: `custom_${Date.now()}`,
                                kind: "custom",
                                label: "Custom prop",
                                oddsSource: "user",
                                outcomes: [
                                  { key: "yes", label: "Yes", prob: 0.5, odds: 100 },
                                  { key: "no", label: "No", prob: 0.5, odds: 100 },
                                ],
                              },
                              vig,
                            ),
                          ])
                        }
                        className="chip"
                      >
                        <PlusIcon size={14} aria-hidden />
                        Add a line
                      </button>
                    </div>

                    <div className="mt-5 border-t border-line pt-5">
                      <h2 className={lab}>House vig</h2>
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        {[0, 0.045].map((v) => (
                          <button key={v} type="button" aria-pressed={vig === v} onClick={() => setVigAll(v)} className="chip num">
                            {v === 0 ? "Fair" : "4.5%"}
                          </button>
                        ))}
                      </div>
                      <p className="mt-2.5 text-[13px] leading-[1.45] text-ink-3">Off = fair odds. On = sportsbook-style margin.</p>
                    </div>

                    <WhyBox odds={odds} />

                    <div className="mt-8 flex gap-2">
                      <button type="button" onClick={() => go(0)} className={secondary}>
                        Back
                      </button>
                      <button type="button" onClick={() => go(2)} className={cn(primary, "flex-1")}>
                        Next: stakes
                        <CaretRightIcon size={16} aria-hidden />
                      </button>
                    </div>
                  </>
                )
              )}
            </div>
          )}

          {step === 2 && (
            <div>
              <h1 className="title-lg">What&apos;s on the line?</h1>

              <h2 className={cn(lab, "mt-6")}>Stake</h2>
              <div role="radiogroup" aria-label="Stake" className="mt-2.5 flex flex-wrap gap-2">
                {STAKE_TYPES.map((t) => (
                  <button key={t} type="button" role="radio" aria-checked={stakeType === t} onClick={() => pickStakeType(t)} className="chip">
                    {STAKE_NAMES[t]}
                  </button>
                ))}
              </div>
              <p className="mt-2.5 text-[13px] leading-[1.45] text-ink-3">
                {STAKES[stakeType].hint}.{STAKES[stakeType].iou && " Callit never holds or moves money."}
              </p>

              {isCustomStake(stakeType) ? (
                <StakeLabelField value={stakeLabel} onChange={setStakeLabel} className="mt-6" />
              ) : (
              <div className="mt-6">
                <label htmlFor="stake-amount" className={lab}>
                  Per pick
                </label>
                <div className="mt-2.5 flex items-center gap-3">
                  <button type="button" aria-label="Less" onClick={() => setStakeAmount((a) => Math.max(1, a - (stakeType === "MEALS" ? 1 : stakeType === "MONEY" ? 5 : 25)))} className={round}>
                    <MinusIcon size={16} />
                  </button>
                  <input
                    id="stake-amount"
                    type="number"
                    inputMode={isCountStake(stakeType) ? "numeric" : "decimal"}
                    min={1}
                    max={100000}
                    value={stakeAmount}
                    step={isCountStake(stakeType) ? 1 : "any"}
                    onChange={(e) => {
                      const v = Math.min(100000, Math.max(0, Number(e.target.value)));
                      setStakeAmount(isCountStake(stakeType) && v > 0 ? countBase(v) : v);
                    }}
                    className="num-lg h-12 w-28 min-w-0 rounded-[10px] border border-line bg-surface-2 text-center text-ink outline-none transition-colors duration-[var(--dur-1)] focus:border-line-strong focus:bg-surface-3 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  />
                  <button type="button" aria-label="More" onClick={() => setStakeAmount((a) => a + (stakeType === "MEALS" ? 1 : stakeType === "MONEY" ? 5 : 25))} className={round}>
                    <PlusIcon size={16} />
                  </button>
                </div>
              </div>
              )}
              <CountStakeSlip markets={markets} stakeType={stakeType} stakeAmount={stakeAmount} onSwitchToPoints={() => pickStakeType("POINTS")} />

              <div className="mt-6 border-t border-line pt-5">
                <h2 className={lab}>Visible to</h2>
                <Audience groups={groups} groupId={groupId} setGroupId={setGroupId} />
              </div>

              <div className="mt-5 border-t border-line pt-5">
                <h2 className="sr-only">Rules</h2>
                <div className="space-y-5">
                  <Toggle
                    label="Who settles?"
                    value={settleMode}
                    onChange={setSettleMode}
                    options={[
                      ["CREATOR", "Me"],
                      ["VOTE", "Group vote"],
                    ]}
                    hint={settleMode === "VOTE" ? "Majority of everyone with a pick confirms the result." : "You call the result; friends can flag a dispute."}
                  />
                  <Toggle
                    label="Friends' own lines"
                    value={lineMode}
                    onChange={setLineMode}
                    options={[
                      ["APPROVAL", "I approve"],
                      ["OPEN", "Open"],
                    ]}
                    hint={lineMode === "OPEN" ? "Anyone can add a line and it goes live instantly." : "Friends can propose lines; you approve them."}
                  />
                </div>
              </div>

              {error && (
                <p className="mt-4 text-[13px] text-no" role="alert">
                  {error}
                </p>
              )}
              <div className="mt-8 flex gap-2">
                <button type="button" onClick={() => go(1)} className={secondary}>
                  Back
                </button>
                <button type="button" disabled={sending || !stakeReady} onClick={send} className={cn(primary, "flex-1")}>
                  {sending ? "Posting…" : groupId || groups.length === 0 ? "Send to group" : "Post the line"}
                </button>
              </div>
              <p className="mt-4 text-[12px] leading-[1.5] text-ink-3">For fun and IOU tracking only. Not real-money gambling.</p>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/** A two-option rule: quiet label, two chips, one line saying what the choice means. */
function Toggle<T extends string>({ label, value, onChange, options, hint }: { label: string; value: T; onChange: (v: T) => void; options: [T, string][]; hint: string }) {
  return (
    <div>
      <span className={cn(lab, "block")}>{label}</span>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {options.map(([v, l]) => (
          <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className="chip">
            {l}
          </button>
        ))}
      </div>
      <p className="mt-2.5 text-[13px] leading-[1.45] text-ink-3">{hint}</p>
    </div>
  );
}

/** A hand-edited price or line becomes the creator's line ("Set by {me}"); a rename doesn't. */
function withEditSource(prev: Market, next: Market): Market {
  const priceMoved = prev.line !== next.line || prev.outcomes.length !== next.outcomes.length || prev.outcomes.some((o, i) => Math.abs(o.prob - (next.outcomes[i]?.prob ?? o.prob)) > 1e-9);
  return priceMoved ? { ...next, oddsSource: "user" } : next;
}

function reprice(m: Market, vig: number): Market {
  const priced = priceOutcomes(
    m.outcomes.map((o) => o.prob),
    vig,
  );
  return { ...m, outcomes: m.outcomes.map((o, i) => ({ ...o, prob: priced[i].prob, odds: priced[i].odds })) };
}

// ---------- Shared presentation ----------

/** Radius-10 surface-2 field (same recipe as components/AuthForm.tsx). */
const field =
  "mt-1.5 block h-12 w-full min-w-0 appearance-none rounded-[10px] border border-line bg-surface-2 px-3.5 text-[16px] text-ink outline-none transition-colors duration-[var(--dur-1)] placeholder:text-ink-3 focus:border-line-strong focus:bg-surface-3";
/** Section and field labels: 13px ink-3, sentence case. */
const lab = "text-[13px] leading-5 text-ink-3";
/** The one ink capsule per step. */
const primary = "press flex h-12 items-center justify-center gap-2 rounded-full bg-ink px-5 text-[15px] font-medium text-bg disabled:opacity-40";
const secondary = "press flex h-12 shrink-0 items-center justify-center rounded-full border border-line px-5 text-[15px] text-ink-2 hover:text-ink";
/** 44px circle for steppers. */
const round = "press grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-surface-2 text-ink hover:bg-surface-3";

/**
 * A native range input wearing "the line": the 8px track and the ink thumb are drawn here, the real
 * <input type="range"> sits invisibly on top so keyboard, touch and form behavior stay the browser's.
 * `split` fills ink up to the thumb (a two-sided probability); without it the track is neutral.
 */
function RangeTrack({ pct, split, className, ...input }: { pct: number; split?: boolean } & Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const left = Math.min(100, Math.max(0, pct));
  return (
    <div className={cn("group relative h-11 select-none rounded-full has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus", className)}>
      <span aria-hidden className="absolute inset-x-0 top-1/2 flex h-2 -translate-y-1/2 gap-[3px]">
        {split && <span className="h-full rounded-full bg-ink" style={{ width: `${left}%` }} />}
        <span className="h-full min-w-0 flex-1 rounded-full bg-surface-3" />
      </span>
      <span
        aria-hidden
        className="pointer-events-none absolute top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full border border-bg bg-ink shadow-[0_2px_10px_rgb(0_0_0/0.55)] transition-transform duration-[var(--dur-1)] ease-[var(--ease-out)] group-active:scale-[1.12]"
        style={{ left: `${left}%` }}
      />
      <input type="range" {...input} className="absolute inset-0 m-0 h-full w-full cursor-grab touch-pan-y opacity-0 active:cursor-grabbing" />
    </div>
  );
}

// ---------- Details forms ----------

function Text({ label, value, onChange, placeholder, list }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; list?: string }) {
  return (
    <label className="block min-w-0 flex-1">
      <span className={cn(lab, "block truncate")}>{label}</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} list={list} className={field} />
    </label>
  );
}

function Num({ label, value, onChange, min = 0, max = 999 }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  return (
    <label className="block min-w-0 flex-1">
      <span className={cn(lab, "block truncate")}>{label}</span>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={Number.isFinite(value) ? value : 0}
        onChange={(e) => onChange(Math.max(min, Math.min(max, Math.round(Number(e.target.value) || 0))))}
        className={cn(field, "num text-center")}
      />
    </label>
  );
}

function SkillSlider({ value, onChange, a, b }: { value: number; onChange: (v: number) => void; a: string; b: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className={lab}>How much better?</span>
        <span className="num text-[15px] text-ink">{value === 0 ? "Even" : value > 0 ? `${a} +${value}` : `${b} +${-value}`}</span>
      </div>
      <RangeTrack pct={(value + 5) * 10} min={-5} max={5} step={1} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-1" />
      <div className="flex justify-between gap-3 text-[12px] text-ink-3">
        <span className="truncate">{b || "B"} way better</span>
        <span className="truncate">{a || "A"} way better</span>
      </div>
    </div>
  );
}

function TeamSelect({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const clubs = TEAMS.filter((t) => t.kind === "club");
  const nations = TEAMS.filter((t) => t.kind === "nation");
  return (
    <label className="block min-w-0 flex-1">
      <span className={cn(lab, "block truncate")}>{label}</span>
      <span className="relative block">
        <select value={value} onChange={(e) => onChange(e.target.value)} className={cn(field, "truncate pr-9 text-[15px]")}>
          <optgroup label="Clubs">
            {clubs.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} · {t.ovr}
              </option>
            ))}
          </optgroup>
          <optgroup label="National teams">
            {nations.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} · {t.ovr}
              </option>
            ))}
          </optgroup>
        </select>
        <CaretDownIcon size={14} aria-hidden className="pointer-events-none absolute right-3.5 top-1/2 mt-[3px] -translate-y-1/2 text-ink-3" />
      </span>
    </label>
  );
}

function DetailsForm({ input, setInput }: { input: Exclude<BetInput, { template: "ANY" }>; setInput: (i: BetInput) => void }) {
  const set = <T extends BetInput>(patch: Partial<T>) => setInput({ ...(input as T), ...patch });
  switch (input.template) {
    case "VIDEO_GAME":
      return (
        <>
          <Text label="Game" value={input.game} onChange={(game) => set({ game })} />
          <div className="flex gap-3">
            <Text label="Player A" value={input.playerA} onChange={(playerA) => set({ playerA })} list="friends" />
            <Text label="Player B" value={input.playerB} onChange={(playerB) => set({ playerB })} list="friends" />
          </div>
          <div className="flex gap-3">
            <TeamSelect label={`${input.playerA || "A"}'s team`} value={input.teamA} onChange={(teamA) => set({ teamA })} />
            <TeamSelect label={`${input.playerB || "B"}'s team`} value={input.teamB} onChange={(teamB) => set({ teamB })} />
          </div>
          <div className="border-t border-line pt-5">
            <SkillSlider value={input.skill} onChange={(skill) => set({ skill })} a={input.playerA} b={input.playerB} />
          </div>
          <div className="flex gap-3 border-t border-line pt-5">
            <Num label={`${input.playerA || "A"} wins (optional)`} value={input.h2hWins ?? 0} onChange={(h2hWins) => set({ h2hWins })} max={input.h2hGames ?? 0} />
            <Num label="Out of last" value={input.h2hGames ?? 0} onChange={(h2hGames) => set({ h2hGames, h2hWins: Math.min(input.h2hWins ?? 0, h2hGames) })} />
          </div>
        </>
      );
    case "SHOOTING":
      return (
        <>
          <Text label="Shot" value={input.shotType} onChange={(shotType) => set({ shotType })} placeholder="threes, free throws…" />
          <div className="border-t border-line pt-5">
            <Text label="Shooter A" value={input.playerA} onChange={(playerA) => set({ playerA })} list="friends" />
            <div className="mt-3 flex gap-3">
              <Num label="Made" value={input.aMade} onChange={(aMade) => set({ aMade: Math.min(aMade, input.aAttempts) })} />
              <Num label="Of" value={input.aAttempts} onChange={(aAttempts) => set({ aAttempts, aMade: Math.min(input.aMade, aAttempts) })} />
            </div>
          </div>
          <div className="border-t border-line pt-5">
            <Text label="Shooter B" value={input.playerB} onChange={(playerB) => set({ playerB })} list="friends" />
            <div className="mt-3 flex gap-3">
              <Num label="Made" value={input.bMade} onChange={(bMade) => set({ bMade: Math.min(bMade, input.bAttempts) })} />
              <Num label="Of" value={input.bAttempts} onChange={(bAttempts) => set({ bAttempts, bMade: Math.min(input.bMade, bAttempts) })} />
            </div>
          </div>
          <div className="border-t border-line pt-5">
            <Num label="Shots each in the challenge" value={input.shotsEach} onChange={(shotsEach) => set({ shotsEach: Math.max(1, shotsEach) })} min={1} max={100} />
            <p className="mt-2.5 text-[13px] leading-[1.45] text-ink-3">Combined out of {input.shotsEach * 2}. Historical makes are blended with a typical base rate so small samples don&apos;t dominate.</p>
          </div>
        </>
      );
    case "H2H":
      return (
        <>
          <Text label="What are you playing?" value={input.activity} onChange={(activity) => set({ activity })} placeholder="FIFA, ping pong, chess…" />
          <div className="flex gap-3">
            <Text label="Player A" value={input.playerA} onChange={(playerA) => set({ playerA })} list="friends" />
            <Text label="Player B" value={input.playerB} onChange={(playerB) => set({ playerB })} list="friends" />
          </div>
          <div className="flex gap-3">
            <Num label={`${input.playerA || "A"} has won`} value={input.wins} onChange={(wins) => set({ wins: Math.min(wins, input.games) })} />
            <Num label="Of the last" value={input.games} onChange={(games) => set({ games, wins: Math.min(input.wins, games) })} />
          </div>
          <div className="border-t border-line pt-5">
            <SkillSlider value={input.skill} onChange={(skill) => set({ skill })} a={input.playerA} b={input.playerB} />
          </div>
          <div className="border-t border-line pt-5">
            <span className={lab}>Format</span>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {[1, 3, 5, 7].map((n) => (
                <button key={n} type="button" aria-pressed={input.bestOf === n} onClick={() => set({ bestOf: n })} className="chip">
                  {n === 1 ? "1 game" : `Bo${n}`}
                </button>
              ))}
            </div>
          </div>
        </>
      );
    case "CUSTOM":
      return (
        <>
          <label className="block">
            <span className={lab}>The bet</span>
            <textarea
              value={input.question}
              onChange={(e) => set({ question: e.target.value })}
              rows={3}
              maxLength={140}
              placeholder="e.g. TJ shows up on time Saturday"
              className={cn(field, "h-auto resize-none py-3 leading-snug")}
            />
          </label>
          <div className="flex gap-3">
            <Text label="Side A" value={input.sideA} onChange={(sideA) => set({ sideA })} />
            <Text label="Side B" value={input.sideB} onChange={(sideB) => set({ sideB })} />
          </div>
          <div className="border-t border-line pt-5">
            <span className={lab}>Your gut: chance of “{input.sideA || "A"}”</span>
            <div className="mt-3 flex items-end justify-between gap-4">
              {[
                { label: input.sideA || "A", pct: input.gut },
                { label: input.sideB || "B", pct: 100 - input.gut },
              ].map((s, i) => (
                <div key={i} className={cn("min-w-0", i === 1 && "text-right")}>
                  <span className="block truncate text-[13px] text-ink-2">{s.label}</span>
                  <span className="num-hero mt-1 block text-ink">
                    {s.pct}
                    <span className="ml-0.5 align-top text-[24px] leading-[1.3] text-ink-3">%</span>
                  </span>
                </div>
              ))}
            </div>
            <RangeTrack split pct={input.gut} min={2} max={98} value={input.gut} onChange={(e) => set({ gut: Number(e.target.value) })} className="mt-2" />
          </div>
        </>
      );
  }
}

// ---------- Lines editor ----------

/** One line in the editor: a hairline section on the canvas. Two-way lines are edited on the split bar. */
function MarketEditor({
  market,
  index,
  vig,
  me,
  onChange,
  onRemove,
}: {
  market: Market;
  index: number;
  vig: number;
  me: string;
  onChange: (m: Market) => void;
  onRemove?: () => void;
}) {
  const reduce = useReducedMotion();
  const twoWay = market.outcomes.length === 2 && !market.dist;
  const twoSided = market.outcomes.length === 2;
  const keys = market.outcomes.map((o) => o.key);
  const toneText = (key: string) => {
    const tone = outcomeTone(keys, key);
    return tone === "yes" ? "text-yes" : tone === "no" ? "text-no" : "text-ink-2";
  };
  const rename = (key: string, label: string) => onChange({ ...market, outcomes: market.outcomes.map((x) => (x.key === key ? { ...x, label } : x)) });
  const nameInput = "min-w-0 rounded-[6px] bg-transparent text-[15px] leading-5 outline-none transition-colors duration-[var(--dur-1)] focus:bg-surface-2";
  return (
    <motion.div
      layout={!reduce}
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0, transition: { delay: reduce ? 0 : index * 0.04, duration: DUR[3], ease: EASE_OUT } }}
      exit={{ opacity: 0, height: 0 }}
      className="-mx-4 overflow-hidden px-4"
    >
      <div className="border-t border-line pb-5 pt-3">
        <div className="flex items-center gap-2">
          <input value={market.label} onChange={(e) => onChange({ ...market, label: e.target.value })} aria-label="Line name" className={cn(nameInput, "-ml-2 h-11 flex-1 px-2 text-ink")} />
          <SourceTag label={sourceTagLabel(market.oddsSource, market.oddsSource === "user" ? me : null)} className="shrink-0" />
          {onRemove && (
            <button type="button" onClick={onRemove} className="press -mr-3 grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink-3 hover:text-ink" aria-label="Remove line">
              <XIcon size={16} />
            </button>
          )}
        </div>
        {market.dist && (
          <div className="mt-1 flex items-center justify-between gap-3">
            <span className={lab}>Line</span>
            <LineStepper market={market} vig={vig} onChange={onChange} />
          </div>
        )}
        {twoSided ? (
          <div className="mt-2 grid grid-cols-2 gap-4">
            {market.outcomes.map((o, i) => (
              <div key={o.key} className={cn("min-w-0", i === 1 && "text-right")}>
                <input value={o.label} onChange={(e) => rename(o.key, e.target.value)} aria-label="Side name" className={cn(nameInput, "h-8 w-full truncate text-ink-2", i === 1 && "text-right")} />
                <p className="num-xl mt-1 text-ink">{fmtImplied(o.prob)}</p>
                <p className={cn("num mt-1.5 text-[13px]", toneText(o.key))}>{fmtOdds(o.odds)}</p>
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-1">
            {market.outcomes.map((o) => (
              <div key={o.key} className="flex min-h-11 items-center gap-3">
                <input value={o.label} onChange={(e) => rename(o.key, e.target.value)} aria-label="Side name" className={cn(nameInput, "-ml-2 h-9 flex-1 truncate px-2 text-ink")} />
                <span className="num-lg w-[56px] shrink-0 text-right text-ink">{fmtImplied(o.prob)}</span>
                <span className={cn("num w-14 shrink-0 text-right text-[13px]", toneText(o.key))}>{fmtOdds(o.odds)}</span>
              </div>
            ))}
          </div>
        )}
        {twoWay ? (
          <RangeTrack
            split
            pct={market.outcomes[0].prob * 100}
            min={2}
            max={98}
            value={Math.round(market.outcomes[0].prob * 100)}
            onChange={(e) => {
              const p = Number(e.target.value) / 100;
              onChange(reprice({ ...market, outcomes: [{ ...market.outcomes[0], prob: p }, { ...market.outcomes[1], prob: 1 - p }] }, vig));
            }}
            className="mt-2"
            aria-label="Adjust probability"
          />
        ) : (
          twoSided && <SplitBar left={market.outcomes[0].prob / (market.outcomes[0].prob + market.outcomes[1].prob || 1)} className="mt-4" />
        )}
      </div>
    </motion.div>
  );
}

/** ± stepper for a total's line; reprices from the stored distribution. */
function LineStepper({ market, vig, onChange }: { market: Market; vig: number; onChange: (m: Market) => void }) {
  return (
    <div className="flex items-center gap-2">
      <button type="button" onClick={() => onChange(repriceTotal(market, Math.max(0.5, (market.line ?? 0.5) - 1), vig))} className={round} aria-label="Lower the line">
        <MinusIcon size={16} />
      </button>
      <span className="num-lg w-14 text-center text-ink" aria-live="polite">
        {market.line}
      </span>
      <button type="button" onClick={() => onChange(repriceTotal(market, Math.min((market.dist?.length ?? 2) - 1.5, (market.line ?? 0.5) + 1), vig))} className={round} aria-label="Raise the line">
        <PlusIcon size={16} />
      </button>
    </div>
  );
}

/** Template path loading: skeleton lines in the final market shape. */
function LoadingLines({ ai: _ai }: { ai: boolean }) {
  return (
    <div className="mt-6" aria-busy="true">
      <p className="text-[13px] text-ink-3">Getting the line…</p>
      <TileSkeleton />
    </div>
  );
}

/** The line, not yet priced: label, two hero-height blocks, the bar. Straight on the canvas. */
function TileSkeleton() {
  return (
    <div className="mt-4 border-t border-line pt-5" aria-hidden>
      <div className="skeleton h-4 w-40 !rounded-full" />
      <div className="mt-4 flex items-end justify-between">
        <div className="skeleton h-14 w-24 !rounded-[10px]" />
        <div className="skeleton h-14 w-24 !rounded-[10px]" />
      </div>
      <div className="skeleton mt-4 h-2 w-full !rounded-full" />
      <div className="skeleton mt-5 h-4 w-56 !rounded-full" />
    </div>
  );
}

/** §4.11 loading: one honest label plus skeletons in the final tile shape. No cycling copy, no spinner. */
function GettingTheLine() {
  return (
    <div className="mt-6" aria-live="polite" aria-busy="true">
      <p className="text-[13px] text-ink-3">Getting the line…</p>
      <TileSkeleton />
    </div>
  );
}

function WhyBox({ odds }: { odds: OddsResult }) {
  if (!odds.why.length) return null;
  return (
    <section className="mt-5 border-t border-line pt-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className={lab}>Why this line</h2>
        <SourceTag label={whySourceLabel(odds.source)} />
      </div>
      <ul className="mt-2.5 max-w-[60ch] space-y-1.5 text-[15px] leading-[1.45] text-ink-2">
        {odds.why.map((w, i) => (
          <li key={i}>{w}</li>
        ))}
      </ul>
      {odds.research?.sources?.length ? (
        <ul className="mt-2.5 space-y-1">
          {odds.research.sources.map((src) => (
            <li key={src.url}>
              <a href={src.url} target="_blank" rel="noreferrer" className="block truncate text-[13px] text-ink-3 underline decoration-line-strong underline-offset-2 hover:text-ink">
                {src.title || src.url}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

const STAKE_NAMES: Record<StakeType, string> = { POINTS: "Bragging rights", MONEY: "Money", MEALS: "Meals", CENTS: "Cents", CUSTOM: "Something else" };

/**
 * "Other side" on a template bet (§4.12 B): one other member in the group -> their name; otherwise
 * "A friend", and Send's share link is the invite. A chip you can tap to rename; never a question.
 */
function OtherSide({ name, onChange }: { name: string; onChange: (name: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const commit = () => {
    setEditing(false);
    onChange(draft);
  };
  return (
    <div className="mt-5 border-t border-line pt-5">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <span className={lab}>Other side</span>
        {editing ? (
          <input
            autoFocus
            value={draft}
            maxLength={40}
            aria-label="Other side"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commit();
              } else if (e.key === "Escape") {
                setDraft(name);
                setEditing(false);
              }
            }}
            className="h-11 w-44 rounded-full border border-line-strong bg-surface-2 px-4 text-[16px] text-ink outline-none"
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setDraft(name);
              setEditing(true);
            }}
            aria-label={`Other side: ${name}. Rename`}
            className="chip max-w-[60%] text-ink"
          >
            <span className="truncate">{name}</span>
            <PencilSimpleIcon size={14} aria-hidden className="shrink-0 text-ink-3" />
          </button>
        )}
      </div>
      {name === A_FRIEND && <p className="mt-1 text-[13px] leading-[1.45] text-ink-3">Send gives you a link. Whoever opens it can take the other side.</p>}
    </div>
  );
}

/** "Visible to" (Venmo-style audience): a group, or anyone with the link. Group marks, no emoji. */
function Audience({ groups, groupId, setGroupId }: { groups: { id: string; name: string; iconKey: string }[]; groupId: string | null; setGroupId: (id: string | null) => void }) {
  return (
    <div role="radiogroup" aria-label="Visible to" className="no-scrollbar -mx-4 mt-2.5 flex gap-2 overflow-x-auto px-4 py-1 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0">
      {groups.map((g) => (
        <button key={g.id} type="button" role="radio" aria-checked={groupId === g.id} onClick={() => setGroupId(g.id)} className="chip shrink-0 pl-1.5">
          <GroupMark id={g.id} iconKey={g.iconKey} size={24} />
          {g.name}
        </button>
      ))}
      <button type="button" role="radio" aria-checked={!groupId} onClick={() => setGroupId(null)} className="chip shrink-0">
        <LinkIcon size={16} aria-hidden />
        Anyone with the link
      </button>
    </div>
  );
}

/** A parsed draft market as a preview MarketTile. Nothing is priced from history: it's not posted yet. */
function previewView(m: Market, me: string, settleMode: string): MarketView {
  return {
    id: m.key,
    label: m.label,
    kind: m.kind,
    line: m.line ?? null,
    result: null,
    sourceTag: sourceTagLabel(m.oddsSource ?? "math", m.oddsSource === "user" ? me : null),
    offeredBy: null,
    rule: settleRuleText({ kind: m.kind, line: m.line, unit: m.unit, outcomes: m.outcomes }, settleMode, null),
    outcomes: m.outcomes.map((o) => ({ id: `${m.key}:${o.key}`, key: o.key, label: o.label, prob: o.prob, odds: o.odds, history: [], pickers: [] })),
    myOutcomeId: null,
    myOdds: null,
    picks: [],
  };
}

/**
 * §4.11 "Bet": the result is the product. The lines sit straight on the canvas as preview tiles
 * (the lead one as "the line": hero percents and the split bar), bragging rights preselected, the
 * audience, and one primary action: "Send to group" creates the bet and lands on its share sheet.
 * Math-fallback drafts show as "Model line" and post only on that tap.
 */
function BetPreview({
  caption,
  title,
  setTitle,
  markets,
  me,
  vig,
  settleMode,
  setMarket,
  stakeType,
  stakeAmount,
  stakeLabel,
  setStakeLabel,
  stakeReady,
  moreStakes,
  setMoreStakes,
  pickStake,
  groups,
  groupId,
  setGroupId,
  otherSide,
  setOtherSide,
  sending,
  error,
  onEditText,
  onEditLines,
  onSend,
}: {
  caption: string;
  title: string;
  setTitle: (t: string) => void;
  markets: Market[];
  me: string;
  vig: number;
  settleMode: string;
  setMarket: (key: string, m: Market) => void;
  stakeType: StakeType;
  stakeAmount: number;
  stakeLabel: string;
  setStakeLabel: (s: string) => void;
  stakeReady: boolean;
  moreStakes: boolean;
  setMoreStakes: (b: boolean) => void;
  pickStake: (t: StakeType) => void;
  groups: { id: string; name: string; iconKey: string }[];
  groupId: string | null;
  setGroupId: (id: string | null) => void;
  /** template bets only: who takes the other side (an editable chip), else null */
  otherSide: string | null;
  setOtherSide: (name: string) => void;
  sending: boolean;
  error: string | null;
  onEditText: () => void;
  onEditLines: () => void;
  onSend: () => void;
}) {
  const reduce = useReducedMotion();
  return (
    <section className="mt-6" aria-live="polite" aria-label="Your line">
      <button type="button" onClick={onEditText} className="press flex min-h-11 w-full items-center gap-3 border-t border-line text-left text-[13px] text-ink-3 hover:text-ink-2">
        <span className="min-w-0 flex-1 truncate">&ldquo;{caption}&rdquo;</span>
        <span className="shrink-0 text-ink-2">Edit text</span>
      </button>
      <textarea
        value={title}
        onChange={(e) => setTitle(e.target.value.replace(/\n/g, " "))}
        maxLength={120}
        rows={2}
        aria-label="Bet question"
        className="-mx-2 mt-2 block w-[calc(100%+16px)] resize-none rounded-[10px] bg-transparent px-2 py-1 text-[22px] leading-[1.2] tracking-[-0.02em] text-ink outline-none transition-colors duration-[var(--dur-1)] focus:bg-surface-2"
      />
      <div className="mt-2">
        {markets.map((m, i) => (
          <motion.div
            key={m.key}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: DUR[3], ease: EASE_OUT, delay: reduce ? 0 : i * 0.04 }}
            className={cn("py-5", i > 0 && "border-t border-line")}
          >
            <MarketTile market={previewView(m, me, settleMode)} open={false} hero={i === 0} flush>
              {m.dist && (
                <div className="mt-3 flex items-center justify-between gap-3">
                  <span className={lab}>Line</span>
                  <LineStepper market={m} vig={vig} onChange={(nm) => setMarket(m.key, nm)} />
                </div>
              )}
            </MarketTile>
          </motion.div>
        ))}
      </div>
      <div className="flex items-center justify-end">
        <button type="button" onClick={onEditLines} className="press -mr-2 flex h-11 items-center gap-1 px-2 text-[13px] text-ink-2 hover:text-ink">
          Edit lines and stakes
          <CaretRightIcon size={14} aria-hidden />
        </button>
      </div>

      <div className="mt-2 border-t border-line pt-3">
        <div className="flex items-center justify-between gap-3">
          <span className="min-w-0 break-words text-[15px] text-ink">{stakeSummary(stakeType, stakeAmount, true, undefined, isCustomStake(stakeType) ? stakeLabel : null)}</span>
          <button type="button" onClick={() => setMoreStakes(!moreStakes)} aria-expanded={moreStakes} className="press -mr-2 h-11 px-2 text-[13px] text-ink-2 hover:text-ink">
            {moreStakes ? "Done" : "More stakes"}
          </button>
        </div>
        <AnimatePresence initial={false}>
          {moreStakes && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: reduce ? 0 : DUR[3], ease: EASE_OUT }} className="-mx-4 overflow-hidden px-4">
              <div role="radiogroup" aria-label="Stake" className="flex flex-wrap gap-2 py-1">
                {STAKE_TYPES.map((t) => (
                  <button key={t} type="button" role="radio" aria-checked={stakeType === t} onClick={() => pickStake(t)} className="chip">
                    {STAKE_NAMES[t]}
                  </button>
                ))}
              </div>
              <p className="mt-2 max-w-[60ch] pb-1 text-[12px] leading-[1.5] text-ink-3">Money, meals, cents and anything else are tracked as an {IOU_DISCLAIMER}. Callit never holds or moves money.</p>
            </motion.div>
          )}
        </AnimatePresence>
        {/* Outside the collapsing panel: closing "More stakes" must not hide a field Send is waiting on. */}
        {isCustomStake(stakeType) && <StakeLabelField id="stake-label-preview" value={stakeLabel} onChange={setStakeLabel} className="mt-2" />}
        <CountStakeSlip markets={markets} stakeType={stakeType} stakeAmount={stakeAmount} onSwitchToPoints={() => pickStake("POINTS")} />
      </div>

      {otherSide != null && <OtherSide name={otherSide} onChange={setOtherSide} />}

      <div className="mt-5 border-t border-line pt-5">
        <span className={cn(lab, "block")}>Visible to</span>
        <Audience groups={groups} groupId={groupId} setGroupId={setGroupId} />
      </div>

      {error && (
        <p className="mt-4 text-[13px] text-no" role="alert">
          {error}
        </p>
      )}
      <button type="button" onClick={onSend} disabled={sending || !stakeReady} aria-busy={sending} className={cn(primary, "mt-6 w-full")}>
        {sending ? "Posting…" : groupId || groups.length === 0 ? "Send to group" : "Post the line"}
      </button>
    </section>
  );
}

/**
 * Create-flow slip for count stakes (§4.3): whole units each side of the main line puts up, from the
 * same stake math settlement uses, plus the quiet "Switch to points" row (which switches the stake here)
 * when rounding can't match any line's odds within 25%.
 */
function CountStakeSlip({ markets, stakeType, stakeAmount, onSwitchToPoints }: { markets: Market[]; stakeType: StakeType; stakeAmount: number; onSwitchToPoints: () => void }) {
  // Custom stakes never scale with the odds: there are no units to lay out.
  if (!isCountStake(stakeType) || isCustomStake(stakeType) || !markets.length) return null;
  const main = markets[0];
  const suggest = anySuggestPoints(stakeAmount, markets.flatMap((m) => m.outcomes.map((o) => o.odds)), stakeType);
  return (
    <div className="mt-4">
      <dl className="divide-y divide-line border-t border-line">
        {main.outcomes.map((o) => (
          <div key={o.key} className="flex items-baseline justify-between gap-3 py-3">
            <dt className="min-w-0 truncate text-[13px] text-ink-2">
              {fmtSideLabel(o.label)} <span className="num text-ink-3">{fmtOdds(o.odds)}</span>
            </dt>
            <dd className="num shrink-0 text-right text-[15px] text-ink">{slipOutcome(stakeAmount, o.odds, stakeType).units?.replace(/^You put up/, "Puts up")}</dd>
          </div>
        ))}
      </dl>
      {suggest && <SwitchToPointsRow stakeType={stakeType} onSwitch={onSwitchToPoints} />}
    </div>
  );
}

/**
 * What the composer shows when the parse is not a bet (DIRECTION.md §4.11). No markets, odds or
 * skeletons are ever rendered here.
 *  - clarify: exactly one question, the backend's 2-4 answer chips, plus "Type it". A chip is a full answer.
 *  - refuse: one plain line (no warning styling) and "See the guidelines". Self-harm: the supportive
 *    line and the 988 Lifeline, never "Try instead". Otherwise "Try instead" only when the backend sends one.
 *  - error: the text stays in the box; Retry repeats the same request. Never a bet.
 */
function ComposerReply({
  reply,
  busy,
  answerText,
  setAnswerText,
  onAnswer,
  onRetry,
  onTryInstead,
}: {
  reply: Exclude<ParseResult, { behavior: "bet" }>;
  busy: boolean;
  answerText: string;
  setAnswerText: (s: string) => void;
  onAnswer: (answer: string) => void;
  onRetry: () => void;
  onTryInstead: (text: string, templateId?: string) => void;
}) {
  const [typing, setTyping] = useState(false);
  const answerRef = useRef<HTMLInputElement>(null);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (typing) answerRef.current?.focus();
  }, [typing]);
  /** Answer chips can run to a short sentence, so they may wrap. */
  const chip = "chip h-auto min-h-9 max-w-full whitespace-normal rounded-[18px] py-2 text-left leading-[1.35] text-ink disabled:opacity-50";
  const quiet = "press flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface-2 px-4 text-[13px] font-medium text-ink hover:bg-surface-3 disabled:opacity-40";
  const enter = { initial: reduce ? { opacity: 0 } : { opacity: 0, y: 6 }, animate: { opacity: 1, y: 0 }, transition: { duration: DUR[3], ease: EASE_OUT } };

  switch (reply.behavior) {
    case "clarify": {
      const options = reply.options.slice(0, 4);
      const showField = typing || options.length === 0;
      return (
        <motion.div {...enter} className="mt-6 border-t border-line pt-5" aria-live="polite">
          <p className="text-[17px] leading-[1.35] tracking-[-0.01em] text-ink">{reply.question}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {options.map((o) => (
              <button key={o} type="button" disabled={busy} onClick={() => onAnswer(o)} className={chip}>
                {o}
              </button>
            ))}
            {!showField && (
              <button type="button" onClick={() => setTyping(true)} className="chip">
                <KeyboardIcon size={16} aria-hidden />
                Type it
              </button>
            )}
          </div>
          {showField && (
            <form
              className="mt-3 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (answerText.trim()) onAnswer(answerText.trim());
              }}
            >
              <input
                ref={answerRef}
                autoFocus={options.length === 0}
                value={answerText}
                onChange={(e) => setAnswerText(e.target.value)}
                maxLength={120}
                placeholder="Type your answer"
                aria-label={reply.question}
                className="h-11 min-w-0 flex-1 rounded-full border border-line bg-surface-2 px-4 text-[16px] text-ink outline-none transition-colors duration-[var(--dur-1)] placeholder:text-ink-3 focus:border-line-strong focus:bg-surface-3"
              />
              <button type="submit" disabled={busy || !answerText.trim()} className={quiet}>
                Answer
              </button>
            </form>
          )}
        </motion.div>
      );
    }
    case "refuse": {
      const help = reply.category === "self_harm" ? (reply.help ?? CRISIS_HELP) : null;
      return (
        <motion.div {...enter} className="mt-6 border-t border-line pt-5 text-[15px] leading-[1.5] text-ink" aria-live="polite">
          <p className="max-w-[60ch]">{reply.reason}</p>
          {help ? (
            <p className="mt-2">
              <a href={help.url} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-4">
                {help.label}
              </a>
              <span className="text-ink-2"> · {help.detail}</span>
            </p>
          ) : (
            <>
              <Link href="/terms" className="mt-2 inline-flex min-h-11 items-center text-[13px] text-ink-3 underline decoration-line-strong underline-offset-4 hover:text-ink">
                See the guidelines
              </Link>
              {reply.tryInstead && (
                <div className="mt-3">
                  <span className={cn(lab, "block")}>Try instead</span>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <button type="button" disabled={busy} onClick={() => onTryInstead(reply.tryInstead!, reply.tryInsteadId)} className={chip}>
                      {reply.tryInstead}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </motion.div>
      );
    }
    case "error":
      return (
        <motion.div {...enter} className="mt-6 flex items-center justify-between gap-3 border-t border-line pt-5" role="alert">
          <span className="text-[15px] leading-[1.45] text-ink">
            {PARSE_ERROR_COPY}
            {reply.error && reply.error !== PARSE_ERROR_COPY && <span className="mt-1 block text-[13px] text-ink-3">{reply.error}</span>}
          </span>
          <button type="button" disabled={busy} onClick={onRetry} className={quiet}>
            <ArrowCounterClockwiseIcon size={16} aria-hidden />
            Retry
          </button>
        </motion.div>
      );
  }
}
