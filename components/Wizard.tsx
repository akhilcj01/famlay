"use client";

import { ArrowCounterClockwiseIcon, CaretRightIcon, KeyboardIcon, LinkIcon, MinusIcon, PencilSimpleIcon, PlusIcon, XIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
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
import { IOU_DISCLAIMER, STAKES, STAKE_TYPES, countBase, defaultStake, isCountStake, isStakeType, type StakeType } from "@/lib/stakes";
import { parseResultSchema } from "@/lib/validation";
import { cn } from "@/lib/util";
import { MarketTile } from "./market/MarketTile";
import { SwitchToPointsRow } from "./market/PickSlip";
import { ListeningStrip, MicButton } from "./MicButton";
import { SPEECH_ERROR_COPY, useSpeech } from "@/lib/use-speech";
import { GroupMark } from "./GroupMark";
import { CategoryPills } from "./create/CategoryPills";
import { CREATE_CATEGORIES } from "./create/icons";
import { CreateMicButton } from "./create/MicButton";
import type { CreateCategoryId } from "./create/types";
import { SourceTag } from "./market/SourceTag";
import type { MarketView } from "./market/types";

type FormTemplate = Exclude<Template, "ANY">;

const TEMPLATES: { id: FormTemplate; title: string; blurb: string }[] = [
  { id: "VIDEO_GAME", title: "FC match", blurb: "Team vs team, goals, props" },
  { id: "SHOOTING", title: "Shooting", blurb: "8/20 vs 12/20, O/U makes" },
  { id: "H2H", title: "Head-to-head", blurb: "Won 7 of last 10" },
  { id: "CUSTOM", title: "Yes / no", blurb: "Gut-call slider" },
];

/** D9 category pills -> the existing templates (presentational mapping, no new logic). */
const CATEGORY_TEMPLATE: Partial<Record<CreateCategoryId, FormTemplate>> = { video_game: "VIDEO_GAME", pickup_basketball: "SHOOTING", one_v_one: "H2H", custom: "CUSTOM" };
/** The rest start the text box with a prompt to finish. */
const CATEGORY_STARTER: Partial<Record<CreateCategoryId, string>> = {
  sports_game: "Who wins tonight: ",
  golf: "Golf, 18 holes: ",
  pool: "Pool, race to 3: ",
  poker: "Poker night, who cashes out up: ",
  board_game: "Board game night: ",
  fantasy: "Fantasy this week: ",
  eating: "Who eats it faster: ",
  gym: "Gym: most pushups in 2 minutes, ",
  running: "Running: ",
  trivia: "Trivia night: ",
  chores: "Chores: ",
  life: "Life bet: ",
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
    if (s.stakeType && isStakeType(s.stakeType)) {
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
    <label className="mt-4 flex min-h-11 items-center justify-between gap-4 border-t border-line pt-3 text-label">
      <span>
        <span className="font-medium">Check real-world odds</span>
        <span className="block text-ink-3">For pro games and named players. Takes a few seconds longer.</span>
      </span>
      <input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} className="h-5 w-5 accent-[var(--color-ink)]" />
    </label>
  );

  return (
    <div>
      {/* Progress: only on the secondary "edit lines and stakes" path */}
      <div className={cn("mb-5 flex items-center gap-1.5", step === 0 && "hidden")}>
        {STEPS.map((s, i) => (
          <button key={s} disabled={i > step || (i === 2 && !odds)} onClick={() => go(i)} className="flex-1 text-left">
            <div className="h-0.5 overflow-hidden rounded-full bg-line-strong">
              <motion.div className="h-full bg-ink" initial={false} animate={{ width: i <= step ? "100%" : "0%" }} transition={{ duration: DUR[3], ease: EASE_OUT }} />
            </div>
            <span className={cn("mt-1.5 block text-micro", i === step ? "text-ink" : "text-ink-3")}>{s}</span>
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait" custom={dir} initial={false}>
        <motion.div
          key={`${step}-${template ?? "text"}`}
          custom={dir}
          initial={{ opacity: 0, x: 40 * dir }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -40 * dir }}
          transition={{ duration: 0.22, ease: "easeOut" }}
        >
          {step === 0 && !template && (
            <div>
              <div className="flex flex-col items-center pt-4 text-center">
                <h1 className="title-lg">What&apos;s the line today?</h1>
                <p className="mt-1 text-[14px] text-ink-2">Say it like you&apos;d text it. Sides, lines and odds come back in seconds.</p>
                {speech.supported && (
                  <div className="mt-6">
                    <CreateMicButton state={speech.listening ? "listening" : parsing ? "processing" : "idle"} onPress={() => speech.toggle(text)} />
                  </div>
                )}
                {speech.supported && <p className="text-[12px] text-ink-3">or type it</p>}
              </div>
              <div className="relative mt-4">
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
                  placeholder={speech.listening ? "Listening…" : "What's the line today?"}
                  className="block w-full resize-none rounded-[14px] border border-line bg-surface-1 pb-9 pl-4 pr-4 pt-3.5 text-[16px] leading-snug outline-none placeholder:text-ink-3 focus:border-line-strong"
                />
                {/* Bottom line of the field: the listening strip (left) while capturing, the counter (right) otherwise. Fixed slot, so nothing jumps. */}
                <span className="pointer-events-none absolute inset-x-4 bottom-2 flex h-5 items-center justify-between">
                  {speech.listening ? <ListeningStrip /> : <span />}
                  {!speech.listening && <span className="num-mono text-[11px] text-ink-3">{text.length}/280</span>}
                </span>
              </div>

              <div aria-live="polite">{speech.error && !speech.listening && <p className="pt-2 text-label text-ink-2">{SPEECH_ERROR_COPY[speech.error]}</p>}</div>

              {!preview && (
                <div className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0">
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
                    <p className="mt-3 text-label text-no" role="alert">
                      {error}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => generateFromText()}
                    disabled={text.trim().length < 3 || parsing}
                    aria-busy={parsing}
                    className="press mt-4 h-[52px] w-full rounded-[10px] bg-ink text-body font-medium text-bg disabled:opacity-40"
                  >
                    {parsing ? "Getting the line…" : "Get the lines"}
                  </button>
                </>
              )}

              {!preview && !parsing && suggestions.length > 0 && (
                <>
                  <h2 className="mb-2 mt-8 title-md">Suggested for you</h2>
                  <div className="divide-y divide-line rounded-[14px] border border-line bg-surface-1">
                    {suggestions.map((sg) => (
                      <button
                        key={sg.id}
                        type="button"
                        onClick={() => applySuggestion(sg)}
                        className={cn("flex min-h-11 w-full flex-col px-4 py-3 text-left hover:bg-surface-2", text === sg.prompt && "bg-surface-2")}
                      >
                        <span className="block truncate text-body font-medium">{sg.title}</span>
                        <span className="block truncate text-label text-ink-2">{sg.reason}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}

              {!preview && !parsing && (
                <>
                  <h2 className="mb-2 mt-8 text-[13px] font-medium text-ink-2">Or pick a type</h2>
                  {/* D9: bet types as pills. Four map onto the existing templates; the rest start the text box with a prompt. */}
                  <CategoryPills
                    categories={CREATE_CATEGORIES}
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
              <h1 className="title-lg">{TEMPLATES.find((t) => t.id === input.template)?.title}</h1>
              <datalist id="friends">
                {friends.map((f) => (
                  <option key={f} value={f} />
                ))}
              </datalist>
              <div className="mt-4 space-y-4">
                <DetailsForm input={input} setInput={setInput} />
              </div>
              {input.template !== "H2H" && aiToggle}
              {error && <p className="mt-3 text-sm text-no" role="alert">{error}</p>}
              <div className="mt-6 flex gap-2">
                <button type="button" onClick={() => setTemplate(null)} className="press h-[52px] rounded-[10px] border border-line-strong px-4 text-body font-medium text-ink-2">
                  Back
                </button>
                <button type="button" onClick={generate} className="press h-[52px] flex-1 rounded-[10px] bg-ink text-body font-medium text-bg">
                  Get the lines
                </button>
              </div>
            </div>
          )}

          {step === 1 && (
            <div>
              <h1 className="title-lg">The lines</h1>
              <p className="mt-1 text-body text-ink-2">Tweak anything before you post. Odds reprice live.</p>
              {loading ? (
                <LoadingLines ai={useAi && aiEnabled && input?.template !== "H2H"} />
              ) : error ? (
                <div className="mt-6 flex items-center justify-between gap-3 rounded-[14px] border border-line bg-surface-1 p-4 text-body" role="alert">
                  <span>{error}</span>
                  <button type="button" className="press h-11 shrink-0 rounded-[10px] bg-ink px-4 text-label font-medium text-bg" onClick={generate}>
                    Retry
                  </button>
                </div>
              ) : (
                odds && (
                  <>
                    <label className="mt-4 block">
                      <span className="text-label text-ink-2">Title</span>
                      <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} className="mt-1.5 h-11 w-full rounded-[6px] border border-line bg-surface-2 px-3 text-body font-medium outline-none focus:border-line-strong" />
                    </label>
                    <div className="mt-3 space-y-3">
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
                      className="press mt-3 flex h-11 w-full items-center justify-center gap-1.5 rounded-[10px] border border-dashed border-line-strong text-label font-medium text-ink-2 hover:text-ink"
                    >
                      <PlusIcon size={16} weight="bold" aria-hidden />
                      Add a line
                    </button>

                    <div className="mt-4 flex items-center justify-between gap-3 rounded-[14px] border border-line bg-surface-1 px-4 py-3 text-label">
                      <span>
                        <span className="font-medium">House vig</span>
                        <span className="block text-ink-3">Off = fair odds. On = sportsbook-style margin.</span>
                      </span>
                      <div className="flex gap-1 rounded-[10px] bg-surface-2 p-1">
                        {[0, 0.045].map((v) => (
                          <button key={v} type="button" onClick={() => setVigAll(v)} className={cn("press h-9 rounded-[6px] px-3 text-[12px] font-medium", vig === v ? "bg-ink text-bg" : "text-ink-2")}>
                            {v === 0 ? "Fair" : "4.5%"}
                          </button>
                        ))}
                      </div>
                    </div>

                    <WhyBox odds={odds} />

                    <div className="mt-6 flex gap-2">
                      <button type="button" onClick={() => go(0)} className="press h-[52px] rounded-[10px] border border-line-strong px-4 text-body font-medium text-ink-2">
                        Back
                      </button>
                      <button type="button" onClick={() => go(2)} className="press flex h-[52px] flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-ink text-body font-medium text-bg">
                        Next: stakes
                        <CaretRightIcon size={18} weight="bold" aria-hidden />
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

              <h2 className="mt-5 text-label text-ink-2">Stake</h2>
              <div role="radiogroup" aria-label="Stake" className="mt-2 grid grid-cols-2 gap-2">
                {STAKE_TYPES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={stakeType === t}
                    onClick={() => pickStakeType(t)}
                    className={cn("press rounded-[10px] p-3 text-left", stakeType === t ? "bg-surface-3 shadow-[inset_0_0_0_1.5px_var(--color-ink)]" : "bg-surface-2 hover:bg-surface-3")}
                  >
                    <span className="block text-body font-medium">{STAKE_NAMES[t]}</span>
                    <span className="block text-label text-ink-2">{STAKES[t].hint}</span>
                  </button>
                ))}
              </div>
              <label className="mt-4 block">
                <span className="text-label text-ink-2">Per pick</span>
                <div className="mt-1.5 flex items-center gap-2">
                  <button type="button" aria-label="Less" onClick={() => setStakeAmount((a) => Math.max(1, a - (stakeType === "MEALS" ? 1 : stakeType === "MONEY" ? 5 : 25)))} className="press grid h-12 w-12 place-items-center rounded-[10px] border border-line-strong">
                    <MinusIcon size={18} weight="bold" />
                  </button>
                  <input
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
                    className="num-md h-12 min-w-0 flex-1 rounded-[10px] border border-line bg-surface-2 text-center outline-none focus:border-line-strong"
                  />
                  <button type="button" aria-label="More" onClick={() => setStakeAmount((a) => a + (stakeType === "MEALS" ? 1 : stakeType === "MONEY" ? 5 : 25))} className="press grid h-12 w-12 place-items-center rounded-[10px] border border-line-strong">
                    <PlusIcon size={18} weight="bold" />
                  </button>
                </div>
                {STAKES[stakeType].iou && <span className="mt-1.5 block text-label text-ink-3">{IOU_DISCLAIMER}. Callit never holds or moves money.</span>}
              </label>
              <CountStakeSlip markets={markets} stakeType={stakeType} stakeAmount={stakeAmount} onSwitchToPoints={() => pickStakeType("POINTS")} />

              <h2 className="mt-5 text-label text-ink-2">Visible to</h2>
              <Audience groups={groups} groupId={groupId} setGroupId={setGroupId} />

              <h2 className="mt-5 text-label text-ink-2">Rules</h2>
              <div className="mt-1.5 space-y-2">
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

              {error && (
                <p className="mt-3 text-label text-no" role="alert">
                  {error}
                </p>
              )}
              <div className="mt-6 flex gap-2">
                <button type="button" onClick={() => go(1)} className="press h-[52px] rounded-[10px] border border-line-strong px-4 text-body font-medium text-ink-2">
                  Back
                </button>
                <button type="button" disabled={sending || !(stakeAmount > 0)} onClick={send} className="press h-[52px] flex-1 rounded-[10px] bg-ink text-body font-medium text-bg disabled:opacity-50">
                  {sending ? "Posting…" : groupId || groups.length === 0 ? "Send to group" : "Post the line"}
                </button>
              </div>
              <p className="mt-3 text-center text-label text-ink-3">For fun and IOU tracking only. Not real-money gambling.</p>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function Toggle<T extends string>({ label, value, onChange, options, hint }: { label: string; value: T; onChange: (v: T) => void; options: [T, string][]; hint: string }) {
  return (
    <div className="rounded-[14px] border border-line bg-surface-1 px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-body font-medium">{label}</span>
        <div className="flex gap-1 rounded-[10px] bg-surface-2 p-1">
          {options.map(([v, l]) => (
            <button key={v} type="button" onClick={() => onChange(v)} className={cn("press h-9 rounded-[6px] px-3 text-[12px] font-medium", value === v ? "bg-ink text-bg" : "text-ink-2")}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-label text-ink-3">{hint}</p>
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

// ---------- Details forms ----------

const field = "mt-1.5 w-full rounded-[6px] border border-line bg-surface-2 px-3.5 py-3 text-[15px] font-medium outline-none focus:border-line-strong";
const lab = "text-label text-ink-2";

function Text({ label, value, onChange, placeholder, list }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; list?: string }) {
  return (
    <label className="block min-w-0 flex-1">
      <span className={lab}>{label}</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} list={list} className={field} />
    </label>
  );
}

function Num({ label, value, onChange, min = 0, max = 999 }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  return (
    <label className="block min-w-0 flex-1">
      <span className={lab}>{label}</span>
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
      <div className="flex items-center justify-between">
        <span className={lab}>How much better?</span>
        <span className="num text-label font-medium">{value === 0 ? "Even" : value > 0 ? `${a} +${value}` : `${b} +${-value}`}</span>
      </div>
      <input type="range" min={-5} max={5} step={1} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-2 w-full" />
      <div className="flex justify-between text-micro text-ink-3">
        <span>{b || "B"} way better</span>
        <span>{a || "A"} way better</span>
      </div>
    </div>
  );
}

function TeamSelect({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const clubs = TEAMS.filter((t) => t.kind === "club");
  const nations = TEAMS.filter((t) => t.kind === "nation");
  return (
    <label className="block min-w-0 flex-1">
      <span className={lab}>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={cn(field, "appearance-none text-sm")}>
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
          <div className="flex gap-2">
            <Text label="Player A" value={input.playerA} onChange={(playerA) => set({ playerA })} list="friends" />
            <Text label="Player B" value={input.playerB} onChange={(playerB) => set({ playerB })} list="friends" />
          </div>
          <div className="flex gap-2">
            <TeamSelect label={`${input.playerA || "A"}'s team`} value={input.teamA} onChange={(teamA) => set({ teamA })} />
            <TeamSelect label={`${input.playerB || "B"}'s team`} value={input.teamB} onChange={(teamB) => set({ teamB })} />
          </div>
          <SkillSlider value={input.skill} onChange={(skill) => set({ skill })} a={input.playerA} b={input.playerB} />
          <div className="flex gap-2">
            <Num label={`${input.playerA || "A"} wins (optional)`} value={input.h2hWins ?? 0} onChange={(h2hWins) => set({ h2hWins })} max={input.h2hGames ?? 0} />
            <Num label="Out of last" value={input.h2hGames ?? 0} onChange={(h2hGames) => set({ h2hGames, h2hWins: Math.min(input.h2hWins ?? 0, h2hGames) })} />
          </div>
        </>
      );
    case "SHOOTING":
      return (
        <>
          <Text label="Shot" value={input.shotType} onChange={(shotType) => set({ shotType })} placeholder="threes, free throws…" />
          <div className="rounded-[14px] border border-line bg-surface-1 p-3">
            <Text label="Shooter A" value={input.playerA} onChange={(playerA) => set({ playerA })} list="friends" />
            <div className="mt-2 flex gap-2">
              <Num label="Made" value={input.aMade} onChange={(aMade) => set({ aMade: Math.min(aMade, input.aAttempts) })} />
              <Num label="Of" value={input.aAttempts} onChange={(aAttempts) => set({ aAttempts, aMade: Math.min(input.aMade, aAttempts) })} />
            </div>
          </div>
          <div className="rounded-[14px] border border-line bg-surface-1 p-3">
            <Text label="Shooter B" value={input.playerB} onChange={(playerB) => set({ playerB })} list="friends" />
            <div className="mt-2 flex gap-2">
              <Num label="Made" value={input.bMade} onChange={(bMade) => set({ bMade: Math.min(bMade, input.bAttempts) })} />
              <Num label="Of" value={input.bAttempts} onChange={(bAttempts) => set({ bAttempts, bMade: Math.min(input.bMade, bAttempts) })} />
            </div>
          </div>
          <Num label="Shots each in the challenge" value={input.shotsEach} onChange={(shotsEach) => set({ shotsEach: Math.max(1, shotsEach) })} min={1} max={100} />
          <p className="text-label text-ink-3">Combined out of {input.shotsEach * 2}. Historical makes are blended with a typical base rate so small samples don&apos;t dominate.</p>
        </>
      );
    case "H2H":
      return (
        <>
          <Text label="What are you playing?" value={input.activity} onChange={(activity) => set({ activity })} placeholder="FIFA, ping pong, chess…" />
          <div className="flex gap-2">
            <Text label="Player A" value={input.playerA} onChange={(playerA) => set({ playerA })} list="friends" />
            <Text label="Player B" value={input.playerB} onChange={(playerB) => set({ playerB })} list="friends" />
          </div>
          <div className="flex gap-2">
            <Num label={`${input.playerA || "A"} has won`} value={input.wins} onChange={(wins) => set({ wins: Math.min(wins, input.games) })} />
            <Num label="Of the last" value={input.games} onChange={(games) => set({ games, wins: Math.min(input.wins, games) })} />
          </div>
          <SkillSlider value={input.skill} onChange={(skill) => set({ skill })} a={input.playerA} b={input.playerB} />
          <div>
            <span className={lab}>Format</span>
            <div className="mt-1.5 flex gap-1.5">
              {[1, 3, 5, 7].map((n) => (
                <button key={n} type="button" onClick={() => set({ bestOf: n })} className={cn("press h-11 flex-1 rounded-[10px] text-label font-medium", input.bestOf === n ? "bg-surface-3 shadow-[inset_0_0_0_1.5px_var(--color-ink)]" : "bg-surface-2 text-ink-2")}>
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
              className={cn(field, "resize-none")}
            />
          </label>
          <div className="flex gap-2">
            <Text label="Side A" value={input.sideA} onChange={(sideA) => set({ sideA })} />
            <Text label="Side B" value={input.sideB} onChange={(sideB) => set({ sideB })} />
          </div>
          <div>
            <div className="flex items-center justify-between">
              <span className={lab}>Your gut: chance of “{input.sideA || "A"}”</span>
              <span className="num text-label font-medium">{input.gut}%</span>
            </div>
            <input type="range" min={2} max={98} value={input.gut} onChange={(e) => set({ gut: Number(e.target.value) })} className="mt-2 w-full" />
          </div>
        </>
      );
  }
}

// ---------- Lines editor ----------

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
  const twoWay = market.outcomes.length === 2 && !market.dist;
  const keys = market.outcomes.map((o) => o.key);
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0, transition: { delay: index * 0.04, duration: DUR[3], ease: EASE_OUT } }}
      exit={{ opacity: 0, height: 0, marginTop: 0 }}
      className="overflow-hidden rounded-[14px] border border-line bg-surface-1 p-3"
    >
      <div className="mb-2 flex items-center gap-2">
        <input
          value={market.label}
          onChange={(e) => onChange({ ...market, label: e.target.value })}
          aria-label="Line name"
          className="min-w-0 flex-1 rounded-[6px] bg-transparent px-1 py-1 text-body font-medium outline-none focus:bg-surface-2"
        />
        <SourceTag label={sourceTagLabel(market.oddsSource, market.oddsSource === "user" ? me : null)} className="shrink-0" />
        {market.dist && <LineStepper market={market} vig={vig} onChange={onChange} />}
        {onRemove && (
          <button type="button" onClick={onRemove} className="press grid h-9 w-9 place-items-center rounded-[6px] text-ink-3 hover:text-ink" aria-label="Remove line">
            <XIcon size={16} />
          </button>
        )}
      </div>
      <div className={market.outcomes.length > 3 ? "grid grid-cols-2 gap-2" : "flex gap-2"}>
        {market.outcomes.map((o) => {
          const tone = outcomeTone(keys, o.key);
          return (
            <div key={o.key} className="min-w-0 flex-1 rounded-[10px] bg-surface-2 p-2.5">
              <input
                value={o.label}
                onChange={(e) => onChange({ ...market, outcomes: market.outcomes.map((x) => (x.key === o.key ? { ...x, label: e.target.value } : x)) })}
                aria-label="Side name"
                className="w-full truncate rounded-[4px] bg-transparent text-label text-ink-2 outline-none focus:bg-surface-3"
              />
              <p className={cn("num-md mt-1", tone === "yes" ? "text-yes" : tone === "no" ? "text-no" : "text-ink")}>{fmtOdds(o.odds)}</p>
              <p className="num text-label text-ink-3">{fmtImplied(o.prob)}</p>
            </div>
          );
        })}
      </div>
      {twoWay && (
        <input
          type="range"
          min={2}
          max={98}
          value={Math.round(market.outcomes[0].prob * 100)}
          onChange={(e) => {
            const p = Number(e.target.value) / 100;
            onChange(reprice({ ...market, outcomes: [{ ...market.outcomes[0], prob: p }, { ...market.outcomes[1], prob: 1 - p }] }, vig));
          }}
          className="mt-2.5 w-full"
          aria-label="Adjust probability"
        />
      )}
    </motion.div>
  );
}

/** ± stepper for a total's line; reprices from the stored distribution. */
function LineStepper({ market, vig, onChange }: { market: Market; vig: number; onChange: (m: Market) => void }) {
  return (
    <div className="flex items-center gap-1">
      <button type="button" onClick={() => onChange(repriceTotal(market, Math.max(0.5, (market.line ?? 0.5) - 1), vig))} className="press grid h-9 w-9 place-items-center rounded-[6px] border border-line-strong" aria-label="Lower the line">
        <MinusIcon size={14} weight="bold" />
      </button>
      <span className="num-md w-12 text-center" aria-live="polite">
        {market.line}
      </span>
      <button type="button" onClick={() => onChange(repriceTotal(market, Math.min((market.dist?.length ?? 2) - 1.5, (market.line ?? 0.5) + 1), vig))} className="press grid h-9 w-9 place-items-center rounded-[6px] border border-line-strong" aria-label="Raise the line">
        <PlusIcon size={14} weight="bold" />
      </button>
    </div>
  );
}

/** Template path loading: skeleton tiles in the final market shape. */
function LoadingLines({ ai: _ai }: { ai: boolean }) {
  return (
    <div className="mt-6" aria-busy="true">
      <p className="text-label text-ink-2">Getting the line…</p>
      <TileSkeleton />
    </div>
  );
}

function TileSkeleton() {
  return (
    <div className="mt-3 divide-y divide-line rounded-[14px] border border-line bg-surface-1" aria-hidden>
      {[2, 2].map((rows, i) => (
        <div key={i} className="px-4 py-4">
          <div className="skeleton h-5 w-40" />
          {Array.from({ length: rows }).map((_, j) => (
            <div key={j} className="mt-4 flex items-center gap-3">
              <div className="skeleton h-5 flex-1" />
              <div className="skeleton h-7 w-12" />
              <div className="skeleton h-11 w-24 rounded-[10px]" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** §4.11 loading: one honest label plus skeletons in the final tile shape. No cycling copy, no spinner. */
function GettingTheLine() {
  return (
    <div className="mt-5" aria-live="polite" aria-busy="true">
      <p className="flex items-center gap-2 text-label text-ink-2">
        <span className="h-px w-6 bg-line-strong" aria-hidden />
        Getting the line…
      </p>
      <TileSkeleton />
    </div>
  );
}

function WhyBox({ odds }: { odds: OddsResult }) {
  if (!odds.why.length) return null;
  return (
    <section className="mt-4 rounded-[14px] border border-line bg-surface-1 p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-body font-medium">Why this line</h2>
        <SourceTag label={whySourceLabel(odds.source)} />
      </div>
      <ul className="mt-2 space-y-1.5 text-label text-ink-2">
        {odds.why.map((w, i) => (
          <li key={i}>{w}</li>
        ))}
      </ul>
      {odds.research?.sources?.length ? (
        <ul className="mt-2 space-y-1">
          {odds.research.sources.map((src) => (
            <li key={src.url}>
              <a href={src.url} target="_blank" rel="noreferrer" className="block truncate text-label text-ink-3 underline decoration-line-strong underline-offset-2 hover:text-ink">
                {src.title || src.url}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

const STAKE_NAMES: Record<StakeType, string> = { POINTS: "Bragging rights", MONEY: "Money", MEALS: "Meals", CENTS: "Cents" };

/** "Visible to" (Venmo-style audience): a group, or anyone with the link. Group marks, no emoji. */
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
    <div className="mt-3">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <span className="text-label text-ink-2">Other side</span>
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
            className="h-11 w-44 rounded-[10px] border border-line bg-surface-2 px-3 text-label font-medium outline-none focus:border-ink"
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setDraft(name);
              setEditing(true);
            }}
            aria-label={`Other side: ${name}. Rename`}
            className="press flex h-11 max-w-[60%] items-center gap-2 rounded-[10px] bg-surface-2 px-3 text-label font-medium hover:bg-surface-3"
          >
            <span className="truncate">{name}</span>
            <PencilSimpleIcon size={16} aria-hidden className="shrink-0 text-ink-2" />
          </button>
        )}
      </div>
      {name === A_FRIEND && <p className="text-label text-ink-3">Send gives you a link. Whoever opens it can take the other side.</p>}
    </div>
  );
}

function Audience({ groups, groupId, setGroupId }: { groups: { id: string; name: string; iconKey: string }[]; groupId: string | null; setGroupId: (id: string | null) => void }) {
  const chip = (on: boolean) => cn("press flex h-11 shrink-0 items-center gap-2 rounded-[10px] px-3 text-label font-medium", on ? "bg-surface-3 shadow-[inset_0_0_0_1.5px_var(--color-ink)]" : "bg-surface-2 text-ink-2 hover:text-ink");
  return (
    <div role="radiogroup" aria-label="Visible to" className="no-scrollbar -mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1">
      {groups.map((g) => (
        <button key={g.id} type="button" role="radio" aria-checked={groupId === g.id} onClick={() => setGroupId(g.id)} className={chip(groupId === g.id)}>
          <GroupMark id={g.id} iconKey={g.iconKey} size={24} />
          {g.name}
        </button>
      ))}
      <button type="button" role="radio" aria-checked={!groupId} onClick={() => setGroupId(null)} className={chip(!groupId)}>
        <LinkIcon size={18} aria-hidden />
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
 * §4.11 "Bet": the result is the product. An editable preview tile (sides, American odds,
 * implied %, source tag), bragging rights preselected, the audience, and one primary action:
 * "Send to group" creates the bet and lands on its share sheet. Math-fallback drafts show as
 * "Model line" and post only on that tap.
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
    <section className="mt-5" aria-live="polite" aria-label="Your line">
      <button type="button" onClick={onEditText} className="flex w-full items-start gap-2 text-left text-label text-ink-3 hover:text-ink-2">
        <span className="min-w-0 flex-1 truncate">&ldquo;{caption}&rdquo;</span>
        <span className="shrink-0 font-medium text-ink-2">Edit text</span>
      </button>
      <textarea
        value={title}
        onChange={(e) => setTitle(e.target.value.replace(/\n/g, " "))}
        maxLength={120}
        rows={2}
        aria-label="Bet question"
        className="mt-3 w-full resize-none rounded-[6px] bg-transparent py-1 title-md outline-none focus:bg-surface-2"
      />
      <div className="raised mt-2 divide-y divide-line rounded-[14px] border border-line bg-surface-1">
        {markets.map((m, i) => (
          <motion.div
            key={m.key}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: DUR[3], ease: EASE_OUT, delay: reduce ? 0 : i * 0.04 }}
          >
            <MarketTile market={previewView(m, me, settleMode)} open={false}>
              {m.dist && (
                <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
                  <span className="text-label text-ink-2">Line</span>
                  <LineStepper market={m} vig={vig} onChange={(nm) => setMarket(m.key, nm)} />
                </div>
              )}
            </MarketTile>
          </motion.div>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-end gap-3">
        <button type="button" onClick={onEditLines} className="flex h-11 items-center gap-1 text-label font-medium text-ink-2 hover:text-ink">
          Edit lines and stakes
          <CaretRightIcon size={14} weight="bold" aria-hidden />
        </button>
      </div>

      <div className="mt-3 border-t border-line pt-4">
        <div className="flex items-center justify-between gap-3">
          <span className="text-label">{stakeSummary(stakeType, stakeAmount)}</span>
          <button type="button" onClick={() => setMoreStakes(!moreStakes)} aria-expanded={moreStakes} className="h-11 text-label font-medium text-ink-2 hover:text-ink">
            {moreStakes ? "Done" : "More stakes"}
          </button>
        </div>
        <AnimatePresence initial={false}>
          {moreStakes && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: DUR[3], ease: EASE_OUT }} className="overflow-hidden">
              <div role="radiogroup" aria-label="Stake" className="flex flex-wrap gap-2 pt-1">
                {STAKE_TYPES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={stakeType === t}
                    onClick={() => pickStake(t)}
                    className={cn("press h-9 rounded-[6px] px-3 text-label font-medium", stakeType === t ? "bg-surface-3 shadow-[inset_0_0_0_1.5px_var(--color-ink)]" : "bg-surface-2 text-ink-2")}
                  >
                    {STAKE_NAMES[t]}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-label text-ink-3">Money, meals and cents are tracked as an {IOU_DISCLAIMER.toLowerCase()}. Callit never holds or moves money.</p>
            </motion.div>
          )}
        </AnimatePresence>
        <CountStakeSlip markets={markets} stakeType={stakeType} stakeAmount={stakeAmount} onSwitchToPoints={() => pickStake("POINTS")} />
      </div>

      {otherSide != null && <OtherSide name={otherSide} onChange={setOtherSide} />}

      <div className="mt-3">
        <span className="text-label text-ink-2">Visible to</span>
        <Audience groups={groups} groupId={groupId} setGroupId={setGroupId} />
      </div>

      {error && (
        <p className="mt-3 text-label text-no" role="alert">
          {error}
        </p>
      )}
      <button type="button" onClick={onSend} disabled={sending || !(stakeAmount > 0)} aria-busy={sending} className="press mt-4 h-[52px] w-full rounded-[10px] bg-ink text-body font-medium text-bg disabled:opacity-50">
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
  if (!isCountStake(stakeType) || !markets.length) return null;
  const main = markets[0];
  const suggest = anySuggestPoints(stakeAmount, markets.flatMap((m) => m.outcomes.map((o) => o.odds)), stakeType);
  return (
    <div className="mt-3">
      <dl className="divide-y divide-line rounded-[10px] bg-surface-2 text-label">
        {main.outcomes.map((o) => (
          <div key={o.key} className="flex items-baseline justify-between gap-3 px-3 py-2.5">
            <dt className="min-w-0 truncate text-ink-2">
              {fmtSideLabel(o.label)} <span className="num">{fmtOdds(o.odds)}</span>
            </dt>
            <dd className="num-md shrink-0 text-right">{slipOutcome(stakeAmount, o.odds, stakeType).units?.replace(/^You put up/, "Puts up")}</dd>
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
  const chip = "press flex h-11 items-center gap-1.5 rounded-[10px] bg-surface-2 px-3.5 text-label font-medium text-ink hover:bg-surface-3 disabled:opacity-50";
  const enter = { initial: reduce ? { opacity: 0 } : { opacity: 0, y: 6 }, animate: { opacity: 1, y: 0 }, transition: { duration: DUR[3], ease: EASE_OUT } };

  switch (reply.behavior) {
    case "clarify": {
      const options = reply.options.slice(0, 4);
      const showField = typing || options.length === 0;
      return (
        <motion.div {...enter} className="mt-4" aria-live="polite">
          <p className="title-md">{reply.question}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {options.map((o) => (
              <button key={o} type="button" disabled={busy} onClick={() => onAnswer(o)} className={chip}>
                {o}
              </button>
            ))}
            {!showField && (
              <button type="button" onClick={() => setTyping(true)} className={cn(chip, "text-ink-2")}>
                <KeyboardIcon size={20} aria-hidden />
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
                className="h-11 min-w-0 flex-1 rounded-[6px] border border-line bg-surface-2 px-3 text-body outline-none placeholder:text-ink-3 focus:border-line-strong"
              />
              <button type="submit" disabled={busy || !answerText.trim()} className="press h-11 rounded-[10px] bg-ink px-4 text-label font-medium text-bg disabled:opacity-40">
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
        <motion.div {...enter} className="mt-4 rounded-[14px] bg-surface-2 p-4 text-body text-ink" aria-live="polite">
          <p>{reply.reason}</p>
          {help ? (
            <p className="mt-2">
              <a href={help.url} target="_blank" rel="noreferrer" className="font-medium underline underline-offset-2">
                {help.label}
              </a>
              <span className="text-ink-2"> · {help.detail}</span>
            </p>
          ) : (
            <>
              <Link href="/terms" className="mt-2 inline-block text-label text-ink-2 underline underline-offset-2 hover:text-ink">
                See the guidelines
              </Link>
              {reply.tryInstead && (
                <div className="mt-4">
                  <span className="text-label text-ink-2">Try instead</span>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" disabled={busy} onClick={() => onTryInstead(reply.tryInstead!, reply.tryInsteadId)} className={cn(chip, "bg-surface-3 text-left")}>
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
        <motion.div {...enter} className="mt-4 flex items-center justify-between gap-3 rounded-[14px] border border-line bg-surface-1 p-4" role="alert">
          <span className="text-body">
            {PARSE_ERROR_COPY}
            {reply.error && reply.error !== PARSE_ERROR_COPY && <span className="mt-1 block text-label text-ink-2">{reply.error}</span>}
          </span>
          <button type="button" disabled={busy} onClick={onRetry} className="press flex h-11 shrink-0 items-center gap-1.5 rounded-[10px] bg-ink px-4 text-label font-medium text-bg disabled:opacity-50">
            <ArrowCounterClockwiseIcon size={16} weight="bold" aria-hidden />
            Retry
          </button>
        </motion.div>
      );
  }
}
