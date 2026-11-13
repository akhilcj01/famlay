import { ArrowRightIcon } from "@phosphor-icons/react/ssr";
import { APP } from "@/lib/config";
import type { RivalryShareView, ShareSide } from "@/lib/rivalry-share";
import { cn } from "@/lib/util";
import { ShareRivalryButton } from "./ShareRivalryButton";

import type { RivalryLink } from "./useRivalryShare";

export type PublicViewer = { kind: "guest" } | { kind: "member" } | { kind: "participant"; rivalryHref: string; link: RivalryLink };

function Mono({ s }: { s: ShareSide }) {
  return (
    <span aria-hidden className="grid h-10 w-10 place-items-center rounded-full text-[15px] font-medium leading-none text-ink" style={{ backgroundColor: s.tint, boxShadow: `inset 0 0 0 1px ${s.edge}` }}>
      {s.initial}
    </span>
  );
}

/**
 * Public rivalry page body (/r/[token], DIRECTION §4.15). Record only: scoreboard, headline,
 * streak, settled count, the last five results by winner. No stakes, nets, IOUs or amounts exist
 * in the view-model, so none can render. Plain anchors (no client router needed) so it renders
 * to static markup in tests.
 */
export function PublicRivalry({ v, viewer }: { v: RivalryShareView; viewer: PublicViewer }) {
  const decided = v.wins + v.losses;
  const pct = decided ? Math.round((v.wins / decided) * 100) : null;
  const meta = [v.settled ? `${v.settled} settled` : "No results yet", v.pushes ? `${v.pushes} push${v.pushes === 1 ? "" : "es"}` : null].filter(Boolean).join(" · ");
  return (
    <div className="mx-auto max-w-[560px]" data-public-rivalry>
      <p className="text-[13px] text-ink-3">Head to head</p>
      <h1 className="title-lg mt-1 text-balance">{v.headline}</h1>
      {v.streak && (
        <p className="mt-2 flex items-baseline gap-2 text-[13px]">
          <span className="num text-gold">{v.streak.text}</span>
          <span className="text-ink-2">
            {v.streak.name} won the last {v.streak.text.slice(2)}
          </span>
        </p>
      )}

      {/* Matchup: a person at each end, the record between them, the line under it. */}
      <section className="mt-8" aria-label={`${v.a.name} ${v.wins}, ${v.b.name} ${v.losses}. ${meta}.`}>
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-3" aria-hidden>
          <div className="min-w-0">
            <Mono s={v.a} />
            <p className="mt-2.5 max-w-full truncate text-[15px] font-medium text-ink">{v.a.name}</p>
          </div>
          <div className="flex flex-col items-center">
            <p className="num-hero flex items-baseline gap-2">
              <span className={v.leader === "b" ? "text-ink-3" : "text-ink"}>{v.wins}</span>
              <span className="text-ink-3">–</span>
              <span className={v.leader === "a" ? "text-ink-3" : "text-ink"}>{v.losses}</span>
            </p>
            <p className="mt-2 text-[13px] text-ink-3">{meta}</p>
          </div>
          <div className="flex min-w-0 flex-col items-end text-right">
            <Mono s={v.b} />
            <p className="mt-2.5 max-w-full truncate text-[15px] font-medium text-ink-2">{v.b.name}</p>
          </div>
        </div>
        <span className="mt-5 flex h-2 gap-[3px]" aria-hidden>
          {pct != null ? (
            <>
              <span className="bar-in h-full rounded-full bg-ink" style={{ width: `${Math.min(97, Math.max(3, pct))}%` }} />
              <span className="h-full flex-1 rounded-full bg-surface-3" />
            </>
          ) : (
            <span className="h-full flex-1 rounded-full bg-surface-3" />
          )}
        </span>
        <div className="num mt-2 flex justify-between text-[13px] text-ink-2" aria-hidden>
          <span>{pct != null ? `${pct}%` : "–"}</span>
          <span>{pct != null ? `${100 - pct}%` : "–"}</span>
        </div>
      </section>

      {viewer.kind === "participant" && (
        <div className="mt-6 grid grid-cols-[1fr_auto] items-center gap-2">
          <a href={viewer.rivalryHref} className="press flex h-12 items-center justify-center gap-2 rounded-full bg-ink text-[15px] font-medium text-bg">
            Open your full rivalry
            <ArrowRightIcon size={18} aria-hidden />
          </a>
          <ShareRivalryButton link={viewer.link} title={`${v.a.name} vs ${v.b.name} on ${APP.name}`} text={`${v.headline}. ${v.cta}.`} label="Share" className="px-2" />
        </div>
      )}

      {v.recent.length > 0 && (
        <section className="mt-10" aria-labelledby="recent-h">
          <h2 id="recent-h" className="text-[13px] text-ink-3">
            Latest results
          </h2>
          <ul className="mt-3 border-t border-line">
            {v.recent.map((g) => {
              const w = g.winner === "a" ? v.a : g.winner === "b" ? v.b : null;
              return (
                <li key={g.key} className="grid min-h-12 grid-cols-[48px_minmax(0,1fr)_auto] items-center gap-3 border-b border-line py-3">
                  <span className="num text-[12px] text-ink-3">{g.date}</span>
                  <span className={cn("line-clamp-2 text-[15px] leading-[1.35]", g.title.startsWith("A ") && g.title.endsWith(" bet") ? "text-ink-2" : "text-ink")}>{g.title}</span>
                  <span className={cn("text-[13px]", w ? "text-ink" : "text-flat")}>{w ? `${w.name} won` : "Push"}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {viewer.kind !== "participant" && (
        <section className="mt-10 border-t border-line pt-6">
          <h2 className="title-md">Start your own rivalry on {APP.name}</h2>
          <p className="mt-1 text-[13px] leading-[1.45] text-ink-2">Bet a friend on anything. AI sets the line, and the ledger keeps the head-to-head.</p>
          <a href={viewer.kind === "guest" ? "/welcome" : "/new"} className="press mt-5 flex h-12 items-center justify-center rounded-full bg-ink text-[15px] font-medium text-bg">
            {viewer.kind === "guest" ? `Join ${APP.name}` : "Call a bet"}
          </a>
        </section>
      )}

      <p className="mt-6 text-[12px] leading-[1.45] text-ink-3">Records only. Stakes stay private to the two players. For fun and IOU tracking only. No real-money gambling.</p>
    </div>
  );
}
