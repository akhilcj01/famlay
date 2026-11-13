"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import { createBetAction } from "@/app/actions";
import { CATEGORIES, type Category } from "@/lib/categories";
import { formatAmerican, priceOutcomes } from "@/lib/odds/american";
import { repriceTotal } from "@/lib/odds/models";
import { TEAMS } from "@/lib/odds/teams";
import { defaultTitle } from "@/lib/odds";
import type { ParseResult } from "@/lib/ai/behavior";
import { oddsSourceLabel } from "@/lib/odds/source";
import type { BetInput, Market, OddsResult, Template } from "@/lib/odds/types";
import type { Suggestion } from "@/lib/personalize";
import { IOU_DISCLAIMER, STAKES, STAKE_TYPES, defaultStake, isStakeType, type StakeType } from "@/lib/stakes";
import { parseResultSchema } from "@/lib/validation";
import { cn } from "@/lib/util";
import { toneFor } from "./OddsTile";

type FormTemplate = Exclude<Template, "ANY">;

const TEMPLATES: { id: FormTemplate; icon: string; title: string; blurb: string }[] = [
  { id: "VIDEO_GAME", icon: "🎮", title: "FC match", blurb: "Team vs team, goals, props" },
  { id: "SHOOTING", icon: "🏀", title: "Shooting", blurb: "8/20 vs 12/20, O/U makes" },
  { id: "H2H", icon: "🥊", title: "Head-to-head", blurb: "Won 7 of last 10" },
  { id: "CUSTOM", icon: "✨", title: "Yes / no", blurb: "Gut-call slider" },
];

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

const SOURCE_LABEL: Record<string, string> = {
  math: "🧮 Math model",
  "research+math": "🔎 AI research + math",
  ai: "✨ AI lines",
  "ai+web": "🔎 AI + web reference odds",
};

export function Wizard({
  me,
  friends,
  groups,
  aiEnabled,
  suggestions,
  initialPrompt,
}: {
  me: string;
  friends: string[];
  groups: { id: string; name: string; emoji: string }[];
  aiEnabled: boolean;
  suggestions: Suggestion[];
  initialPrompt?: string;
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
  const [settleMode, setSettleMode] = useState<"CREATOR" | "VOTE">("CREATOR");
  const [lineMode, setLineMode] = useState<"OPEN" | "APPROVAL">("APPROVAL");
  const [error, setError] = useState<string | null>(null);
  const [sending, start] = useTransition();

  const examples = useMemo(() => EXAMPLES.map((e) => ({ ...e, text: e.text.replaceAll("{me}", me).replaceAll("{f}", friend) })), [me, friend]);
  const [placeholder, setPlaceholder] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setPlaceholder((i) => (i + 1) % examples.length), 3200);
    return () => clearInterval(id);
  }, [examples.length]);

  const go = (n: number) => {
    setDir(n > step ? 1 : -1);
    setStep(n);
    setError(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  async function call<T>(url: string, body: unknown): Promise<T> {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = (await res.json().catch(() => ({ error: "Couldn't reach the server" }))) as T & { error?: string };
    if (!res.ok || data.error) throw new Error(data.error ?? "Couldn't generate lines");
    return data;
  }

  /**
   * Text -> /api/parse. Stays on the composer until the answer is a bet: clarify, refuse and error
   * render under the box (no markets, no skeletons), and the typed text is always kept.
   * `answer` is the reply to a clarifying question; the server appends it to the original text.
   */
  async function generateFromText(answer?: string) {
    if (text.trim().length < 3) {
      setError("Describe the bet in a few words.");
      return;
    }
    setError(null);
    setReply(null);
    setParsing(true);
    try {
      const res = await fetch("/api/parse", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, vig, useAi: useAi && aiEnabled, ...(answer ? { answer } : {}) }),
      });
      const body: unknown = await res.json().catch(() => null);
      const parsed = parseResultSchema.safeParse(body);
      if (!parsed.success) {
        // Validation / auth / rate-limit errors come back as { error }.
        const msg = body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : null;
        setReply({ result: { behavior: "error", error: msg ?? "Couldn't price this. Retry, pick a template, or rephrase.", retryable: true }, answer });
        return;
      }
      const data = parsed.data as ParseResult;
      if (data.behavior !== "bet") {
        setReply({ result: data, answer });
        setAnswerText("");
        return;
      }
      setInput(data.input);
      setOdds(data);
      setMarkets(data.markets);
      setTitle(data.title);
      setCategory(data.category);
      go(1);
    } catch {
      setReply({ result: { behavior: "error", error: "Couldn't reach the server. Retry, pick a template, or rephrase.", retryable: true }, answer });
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
      setError(e instanceof Error ? e.message : "Couldn't generate lines");
    } finally {
      setLoading(false);
    }
  }

  const generate = () => (template ? generateFromTemplate() : generateFromText());

  function setVigAll(v: number) {
    setVig(v);
    setMarkets((ms) => ms.map((m) => reprice(m, v)));
  }

  function applySuggestion(s: Suggestion) {
    setTemplate(null);
    setReply(null);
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
        markets: markets.map((m) => ({ ...m, line: m.line ?? null })),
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
    <label className="mt-4 flex items-center justify-between rounded-xl border border-line bg-panel px-4 py-3 text-sm">
      <span>
        <span className="font-semibold">✨ AI odds</span>
        <span className="block text-xs text-mute">Reads your bet, checks real-world odds when teams or players are involved</span>
      </span>
      <input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} className="h-5 w-5 accent-[#00f08a]" />
    </label>
  );

  return (
    <div>
      {/* Progress */}
      <div className="mb-5 flex items-center gap-1.5">
        {STEPS.map((s, i) => (
          <button key={s} disabled={i > step || (i === 2 && !odds)} onClick={() => go(i)} className="flex-1 text-left">
            <div className="h-1 overflow-hidden rounded-full bg-line">
              <motion.div className="h-full bg-yes" initial={false} animate={{ width: i <= step ? "100%" : "0%" }} transition={{ duration: 0.35 }} />
            </div>
            <span className={cn("mt-1 block text-[10px] font-semibold uppercase tracking-widest", i === step ? "text-ink" : "text-mute")}>{s}</span>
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
              <h1 className="text-2xl font-black tracking-tight">Bet on anything</h1>
              <p className="mt-1 text-sm text-mute">Say it like you&apos;d text it. We&apos;ll find the sides, set the lines and price the odds.</p>
              <div className="relative mt-4">
                <textarea
                  id="bet-text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) generate();
                  }}
                  rows={3}
                  maxLength={280}
                  aria-label="Describe your bet"
                  placeholder={examples[placeholder]?.text}
                  className="w-full resize-none rounded-2xl border border-line bg-black/40 px-4 py-3.5 text-[17px] font-semibold leading-snug outline-none placeholder:text-mute/60 focus:border-yes"
                />
                <span className="num pointer-events-none absolute bottom-2.5 right-3 text-[10px] text-mute">{text.length}/280</span>
              </div>

              <div className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1">
                {examples.map((e) => (
                  <button
                    key={e.text}
                    onClick={() => {
                      setText(e.text);
                      setReply(null);
                    }}
                    className="shrink-0 rounded-full border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-ink/80 hover:border-yes/50"
                  >
                    {CATEGORIES[e.category].icon} {e.text.length > 34 ? `${e.text.slice(0, 33)}…` : e.text}
                  </button>
                ))}
              </div>

              {reply && (
                <ComposerReply
                  reply={reply.result}
                  busy={parsing}
                  answerText={answerText}
                  setAnswerText={setAnswerText}
                  onAnswer={(a) => generateFromText(a)}
                  onRetry={() => generateFromText(reply.answer)}
                  onTryInstead={(t) => {
                    setText(t);
                    setReply(null);
                  }}
                />
              )}

              {aiToggle}
              {error && <p className="mt-3 text-sm text-no" role="alert">{error}</p>}
              <motion.button
                whileTap={{ scale: 0.98 }}
                onClick={() => (template ? generateFromTemplate() : generateFromText())}
                disabled={text.trim().length < 3 || parsing}
                aria-busy={parsing}
                className="mt-4 w-full rounded-xl bg-yes py-3.5 text-sm font-black uppercase tracking-wider text-black disabled:opacity-40"
              >
                {parsing ? "Setting the lines…" : "Set the lines"}
              </motion.button>

              {suggestions.length > 0 && (
                <>
                  <p className="mb-2 mt-7 text-[11px] font-semibold uppercase tracking-[0.18em] text-mute">Suggested for you</p>
                  <div className="space-y-2">
                    {suggestions.map((s) => (
                      <button
                        key={s.id}
                        onClick={() => applySuggestion(s)}
                        className={cn("flex w-full items-center gap-3 rounded-xl border bg-panel px-3.5 py-3 text-left", text === s.prompt ? "border-yes" : "border-line hover:border-mute/40")}
                      >
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-panel-2 text-lg">{CATEGORIES[s.category].icon}</span>
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold">{s.title}</span>
                          <span className="block truncate text-[11px] text-mute">{s.reason}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}

              <p className="mb-2 mt-7 text-[11px] font-semibold uppercase tracking-[0.18em] text-mute">Or start from a template</p>
              <div className="grid grid-cols-2 gap-2">
                {TEMPLATES.map((t) => (
                  <motion.button
                    key={t.id}
                    whileTap={{ scale: 0.97 }}
                    onClick={() => {
                      setTemplate(t.id);
                      setInput(input?.template === t.id ? input : defaults(t.id, me, friend));
                      setError(null);
                    }}
                    className="flex items-center gap-2.5 rounded-xl border border-line bg-panel p-3 text-left hover:border-yes/50"
                  >
                    <span className="text-xl">{t.icon}</span>
                    <span className="min-w-0">
                      <span className="block text-sm font-bold">{t.title}</span>
                      <span className="block truncate text-[11px] text-mute">{t.blurb}</span>
                    </span>
                  </motion.button>
                ))}
              </div>
            </div>
          )}

          {step === 0 && template && input && input.template !== "ANY" && (
            <div>
              <h1 className="text-2xl font-black tracking-tight">{TEMPLATES.find((t) => t.id === input.template)?.title}</h1>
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
                <button onClick={() => setTemplate(null)} className="rounded-xl border border-line px-4 py-3.5 text-sm font-semibold text-mute">
                  Back
                </button>
                <motion.button whileTap={{ scale: 0.98 }} onClick={generate} className="flex-1 rounded-xl bg-yes py-3.5 text-sm font-black uppercase tracking-wider text-black">
                  ⚡ Generate lines
                </motion.button>
              </div>
            </div>
          )}

          {step === 1 && (
            <div>
              <h1 className="text-2xl font-black tracking-tight">The lines</h1>
              <p className="mt-1 text-sm text-mute">Tweak anything before you send it. Odds reprice live.</p>
              {loading ? (
                <LoadingLines ai={useAi && aiEnabled && input?.template !== "H2H"} />
              ) : error ? (
                <div className="mt-6 rounded-xl border border-no/40 bg-no-dim p-4 text-sm text-no">
                  {error}{" "}
                  <button className="underline" onClick={generate}>
                    Retry
                  </button>
                </div>
              ) : (
                odds && (
                  <>
                    <label className="mt-4 block">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-mute">Title</span>
                      <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} className="mt-1.5 w-full rounded-xl border border-line bg-black/40 px-4 py-3 font-semibold outline-none focus:border-yes" />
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
                      className="mt-3 w-full rounded-xl border border-dashed border-line py-3 text-sm font-semibold text-mute hover:text-ink"
                    >
                      + Add a prop
                    </button>

                    <div className="mt-4 flex items-center justify-between rounded-xl border border-line bg-panel px-4 py-3 text-sm">
                      <span>
                        <span className="font-semibold">House vig</span>
                        <span className="block text-xs text-mute">Off = fair odds. On = sportsbook-style juice.</span>
                      </span>
                      <div className="flex gap-1 rounded-lg bg-black/40 p-1">
                        {[0, 0.045].map((v) => (
                          <button key={v} onClick={() => setVigAll(v)} className={cn("rounded-md px-3 py-1.5 text-xs font-bold", vig === v ? "bg-ink text-black" : "text-mute")}>
                            {v === 0 ? "Fair" : "4.5%"}
                          </button>
                        ))}
                      </div>
                    </div>

                    <WhyBox odds={odds} />

                    <div className="mt-6 flex gap-2">
                      <button onClick={() => go(0)} className="rounded-xl border border-line px-4 py-3.5 text-sm font-semibold text-mute">
                        Back
                      </button>
                      <motion.button whileTap={{ scale: 0.98 }} onClick={() => go(2)} className="flex-1 rounded-xl bg-yes py-3.5 text-sm font-black uppercase tracking-wider text-black">
                        Looks good →
                      </motion.button>
                    </div>
                  </>
                )
              )}
            </div>
          )}

          {step === 2 && (
            <div>
              <h1 className="text-2xl font-black tracking-tight">What&apos;s on the line?</h1>

              <p className="mt-4 text-[11px] font-semibold uppercase tracking-[0.18em] text-mute">Stakes</p>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                {STAKE_TYPES.map((t) => (
                  <motion.button
                    key={t}
                    whileTap={{ scale: 0.97 }}
                    onClick={() => {
                      setStakeType(t);
                      setStakeAmount(STAKES[t].defaultAmount);
                    }}
                    className={cn("rounded-xl border p-3 text-left", stakeType === t ? "border-yes bg-yes-dim" : "border-line bg-panel")}
                  >
                    <span className="text-xl">{STAKES[t].emoji}</span>
                    <span className="mt-1 block text-sm font-bold">{STAKES[t].label}</span>
                    <span className="block text-[11px] text-mute">{STAKES[t].hint}</span>
                  </motion.button>
                ))}
              </div>
              <label className="mt-4 block">
                <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-mute">Per pick</span>
                <div className="mt-1.5 flex items-center gap-2">
                  <button aria-label="Less" onClick={() => setStakeAmount((a) => Math.max(1, a - (stakeType === "MEALS" ? 1 : stakeType === "MONEY" ? 5 : 25)))} className="h-12 w-12 rounded-xl border border-line text-xl">
                    −
                  </button>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={1}
                    max={100000}
                    value={stakeAmount}
                    onChange={(e) => setStakeAmount(Math.min(100000, Math.max(0, Number(e.target.value))))}
                    className="num h-12 flex-1 rounded-xl border border-line bg-black/40 text-center text-xl font-bold outline-none focus:border-yes"
                  />
                  <button aria-label="More" onClick={() => setStakeAmount((a) => a + (stakeType === "MEALS" ? 1 : stakeType === "MONEY" ? 5 : 25))} className="h-12 w-12 rounded-xl border border-line text-xl">
                    +
                  </button>
                </div>
                {STAKES[stakeType].iou && <span className="mt-1 block text-[11px] text-mute">{IOU_DISCLAIMER}. Callit never holds or moves money.</span>}
              </label>

              <p className="mt-5 text-[11px] font-semibold uppercase tracking-[0.18em] text-mute">Send to</p>
              <div className="no-scrollbar mt-1.5 flex gap-2 overflow-x-auto pb-1">
                <button onClick={() => setGroupId(null)} className={cn("shrink-0 rounded-full border px-3.5 py-2 text-sm font-semibold", !groupId ? "border-yes bg-yes-dim text-yes" : "border-line")}>
                  🔗 Link only
                </button>
                {groups.map((g) => (
                  <button key={g.id} onClick={() => setGroupId(g.id)} className={cn("shrink-0 rounded-full border px-3.5 py-2 text-sm font-semibold", groupId === g.id ? "border-yes bg-yes-dim text-yes" : "border-line")}>
                    {g.emoji} {g.name}
                  </button>
                ))}
              </div>

              <p className="mt-5 text-[11px] font-semibold uppercase tracking-[0.18em] text-mute">Rules</p>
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

              {error && <p className="mt-3 text-sm text-no" role="alert">{error}</p>}
              <div className="mt-6 flex gap-2">
                <button onClick={() => go(1)} className="rounded-xl border border-line px-4 py-3.5 text-sm font-semibold text-mute">
                  Back
                </button>
                <motion.button
                  whileTap={{ scale: 0.98 }}
                  disabled={sending || !(stakeAmount > 0)}
                  onClick={send}
                  className="flex-1 rounded-xl bg-yes py-3.5 text-sm font-black uppercase tracking-wider text-black disabled:opacity-50"
                >
                  {sending ? "Sending…" : "📣 Send it"}
                </motion.button>
              </div>
              <p className="mt-3 text-center text-[11px] text-mute">For fun and IOU tracking only. Not real-money gambling.</p>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function Toggle<T extends string>({ label, value, onChange, options, hint }: { label: string; value: T; onChange: (v: T) => void; options: [T, string][]; hint: string }) {
  return (
    <div className="rounded-xl border border-line bg-panel px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-semibold">{label}</span>
        <div className="flex gap-1 rounded-lg bg-black/40 p-1">
          {options.map(([v, l]) => (
            <button key={v} onClick={() => onChange(v)} className={cn("rounded-md px-3 py-1.5 text-xs font-bold", value === v ? "bg-ink text-black" : "text-mute")}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-[11px] text-mute">{hint}</p>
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

const field = "mt-1.5 w-full rounded-xl border border-line bg-black/40 px-3.5 py-3 text-[15px] font-semibold outline-none focus:border-yes";
const lab = "text-[11px] font-semibold uppercase tracking-[0.18em] text-mute";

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
        <span className="num text-xs font-bold text-yes">{value === 0 ? "Even" : value > 0 ? `${a} +${value}` : `${b} +${-value}`}</span>
      </div>
      <input type="range" min={-5} max={5} step={1} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-2 w-full" />
      <div className="flex justify-between text-[10px] text-mute">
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
          <div className="rounded-xl border border-line bg-panel p-3">
            <Text label="Shooter A" value={input.playerA} onChange={(playerA) => set({ playerA })} list="friends" />
            <div className="mt-2 flex gap-2">
              <Num label="Made" value={input.aMade} onChange={(aMade) => set({ aMade: Math.min(aMade, input.aAttempts) })} />
              <Num label="Of" value={input.aAttempts} onChange={(aAttempts) => set({ aAttempts, aMade: Math.min(input.aMade, aAttempts) })} />
            </div>
          </div>
          <div className="rounded-xl border border-line bg-panel p-3">
            <Text label="Shooter B" value={input.playerB} onChange={(playerB) => set({ playerB })} list="friends" />
            <div className="mt-2 flex gap-2">
              <Num label="Made" value={input.bMade} onChange={(bMade) => set({ bMade: Math.min(bMade, input.bAttempts) })} />
              <Num label="Of" value={input.bAttempts} onChange={(bAttempts) => set({ bAttempts, bMade: Math.min(input.bMade, bAttempts) })} />
            </div>
          </div>
          <Num label="Shots each in the challenge" value={input.shotsEach} onChange={(shotsEach) => set({ shotsEach: Math.max(1, shotsEach) })} min={1} max={100} />
          <p className="text-xs text-mute">Combined out of {input.shotsEach * 2}. Historical makes are blended with a typical base rate so small samples don&apos;t dominate.</p>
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
                <button key={n} type="button" onClick={() => set({ bestOf: n })} className={cn("flex-1 rounded-lg border py-2.5 text-sm font-bold", input.bestOf === n ? "border-yes bg-yes-dim text-yes" : "border-line")}>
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
              <span className="num text-sm font-bold text-yes">{input.gut}%</span>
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
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0, transition: { delay: index * 0.05 } }}
      exit={{ opacity: 0, height: 0, marginTop: 0 }}
      className="overflow-hidden rounded-2xl border border-line bg-panel p-3"
    >
      <div className="mb-2 flex items-center gap-2">
        <input
          value={market.label}
          onChange={(e) => onChange({ ...market, label: e.target.value })}
          className="min-w-0 flex-1 rounded-md bg-transparent px-1 py-0.5 text-[13px] font-semibold outline-none focus:bg-black/40"
        />
        <span className="shrink-0 text-[10px] text-mute">{oddsSourceLabel(market.oddsSource, market.oddsSource === "user" ? me : null)}</span>
        {market.dist && (
          <div className="flex items-center gap-1">
            <button onClick={() => onChange(repriceTotal(market, Math.max(0.5, (market.line ?? 0.5) - 1), vig))} className="h-7 w-7 rounded-md border border-line text-sm">
              −
            </button>
            <span className="num w-10 text-center text-sm font-bold">{market.line}</span>
            <button onClick={() => onChange(repriceTotal(market, Math.min((market.dist?.length ?? 2) - 1.5, (market.line ?? 0.5) + 1), vig))} className="h-7 w-7 rounded-md border border-line text-sm">
              +
            </button>
          </div>
        )}
        {onRemove && (
          <button onClick={onRemove} className="grid h-7 w-7 place-items-center rounded-md text-mute hover:bg-no-dim hover:text-no" aria-label="Remove market">
            ✕
          </button>
        )}
      </div>
      <div className={market.outcomes.length > 3 ? "grid grid-cols-2 gap-2" : "flex gap-2"}>
        {market.outcomes.map((o, i) => {
          const tone = toneFor(i, market.outcomes.length, o.key);
          return (
            <div key={o.key} className="min-w-0 flex-1 rounded-xl bg-panel-2 p-2.5">
              <input
                value={o.label}
                onChange={(e) => onChange({ ...market, outcomes: market.outcomes.map((x) => (x.key === o.key ? { ...x, label: e.target.value } : x)) })}
                className="w-full truncate rounded bg-transparent text-[12px] font-medium text-ink/85 outline-none focus:bg-black/40"
              />
              <motion.p
                key={o.odds}
                initial={{ y: -6, opacity: 0.3 }}
                animate={{ y: 0, opacity: 1 }}
                className={cn("num mt-1 text-xl font-bold", tone === "yes" ? "text-yes" : tone === "no" ? "text-no" : "text-draw")}
              >
                {formatAmerican(o.odds)}
              </motion.p>
              <p className="num text-[11px] text-mute">{Math.round(o.prob * 100)}%</p>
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

function LoadingLines({ ai }: { ai: boolean }) {
  const msgs = useMemo(
    () => (ai ? ["Reading your bet…", "Finding the sides…", "Checking reference odds…", "Setting the lines…"] : ["Finding the sides…", "Running the model…", "Setting the lines…"]),
    [ai],
  );
  return (
    <div className="mt-6 space-y-3">
      {[0, 1, 2].map((i) => (
        <motion.div
          key={i}
          className="h-24 rounded-2xl border border-line bg-panel"
          animate={{ opacity: [0.4, 0.9, 0.4] }}
          transition={{ duration: 1.4, repeat: Infinity, delay: i * 0.15 }}
        />
      ))}
      <CyclingText msgs={msgs} />
    </div>
  );
}

function CyclingText({ msgs }: { msgs: string[] }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setI((x) => Math.min(x + 1, msgs.length - 1)), 2200);
    return () => clearInterval(id);
  }, [msgs]);
  return (
    <AnimatePresence mode="wait">
      <motion.p key={i} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} className="text-center text-sm text-mute">
        {msgs[i]}
      </motion.p>
    </AnimatePresence>
  );
}

function WhyBox({ odds }: { odds: OddsResult }) {
  return (
    <div className="mt-4 rounded-2xl border border-line bg-panel p-4">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-mute">Why these odds</span>
        <span className={cn("text-[11px] font-semibold", odds.source === "math" ? "text-mute" : "text-yes")}>{SOURCE_LABEL[odds.source] ?? "🧮 Math model"}</span>
      </div>
      <ul className="mt-2 space-y-1.5 text-[13px] leading-relaxed text-ink/85">
        {odds.why.map((w, i) => (
          <li key={i} className="flex gap-2">
            <span className="text-yes">›</span>
            {w}
          </li>
        ))}
      </ul>
      {odds.research?.sources?.length ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {odds.research.sources.map((s) => (
            <a key={s.url} href={s.url} target="_blank" rel="noreferrer" className="max-w-full truncate rounded-md bg-panel-2 px-2 py-1 text-[11px] text-mute">
              ↗ {s.title || s.url}
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * What the composer shows when the parse is not a bet (DIRECTION.md 4.11). Minimal markup; Design
 * restyles later. No markets, odds or skeletons are ever rendered here.
 *  - clarify: one question, 2-4 answer chips, plus a typed answer. Either re-parses original + answer.
 *  - refuse: one calm line and "See the guidelines". Self-harm: a supportive line and the 988
 *    Lifeline, never a "Try instead". Other categories: a "Try instead" chip that fills the box.
 *  - error: the text stays in the box; Retry repeats the same request.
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
  onTryInstead: (text: string) => void;
}) {
  const chip = "rounded-full border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-ink/90 hover:border-ink/40 disabled:opacity-50";
  switch (reply.behavior) {
    case "clarify":
      return (
        <div className="mt-3 rounded-2xl border border-line bg-panel p-4" aria-live="polite">
          <p className="text-[15px] font-semibold">{reply.question}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {reply.options.map((o) => (
              <button key={o} type="button" disabled={busy} onClick={() => onAnswer(o)} className={chip}>
                {o}
              </button>
            ))}
          </div>
          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (answerText.trim()) onAnswer(answerText.trim());
            }}
          >
            <input
              value={answerText}
              onChange={(e) => setAnswerText(e.target.value)}
              maxLength={120}
              placeholder="Type it"
              aria-label="Answer the question"
              className="min-w-0 flex-1 rounded-xl border border-line bg-black/40 px-3 py-2 text-sm outline-none focus:border-yes"
            />
            <button type="submit" disabled={busy || !answerText.trim()} className="rounded-xl border border-line px-3 py-2 text-sm font-semibold disabled:opacity-50">
              Answer
            </button>
          </form>
        </div>
      );
    case "refuse":
      return (
        <div className="mt-3 rounded-2xl bg-panel-2 p-4 text-sm text-ink" aria-live="polite">
          <p>{reply.reason}</p>
          {reply.category === "self_harm" ? (
            <p className="mt-2">
              <a href="https://988lifeline.org" target="_blank" rel="noreferrer" className="font-semibold underline">
                988 Suicide &amp; Crisis Lifeline
              </a>
              <span className="text-mute"> · Call or text 988 (US)</span>
            </p>
          ) : (
            <>
              <a href="/terms" className="mt-1 inline-block text-xs text-mute underline">
                See the guidelines
              </a>
              {reply.tryInstead && (
                <div className="mt-3">
                  <span className="text-[11px] font-semibold text-mute">Try instead</span>
                  <div className="mt-1.5">
                    <button type="button" onClick={() => onTryInstead(reply.tryInstead!)} className={cn(chip, "text-left")}>
                      {reply.tryInstead}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      );
    case "error":
      return (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-line bg-panel p-4 text-sm" role="alert">
          <span>{reply.error}</span>
          <button type="button" disabled={busy} onClick={onRetry} className="shrink-0 rounded-xl bg-ink px-3.5 py-2 text-xs font-bold text-black disabled:opacity-50">
            Retry
          </button>
        </div>
      );
  }
}
