import { ArrowRightIcon } from "@phosphor-icons/react/ssr";
import { APP } from "@/lib/config";
import type { RivalryShareView, ShareSide } from "@/lib/rivalry-share";
import { cn } from "@/lib/util";
import { ShareRivalryButton } from "./ShareRivalryButton";

export type PublicViewer = { kind: "guest" } | { kind: "member" } | { kind: "participant"; rivalryHref: string; shareUrl: string };

function Mono({ s }: { s: ShareSide }) {
  return (
    <span aria-hidden className="grid h-10 w-10 place-items-center rounded-[10px] text-[15px] font-semibold leading-none text-ink" style={{ backgroundColor: s.tint, boxShadow: `inset 0 0 0 1px ${s.edge}` }}>
      {s.initial}
    </span>
  );
}

/**
 * Public rivalry page body (/vs/[a]/[b], DIRECTION §4.15). Record only: scoreboard, headline,
 * streak, settled count, the last five results by winner. No stakes, nets, IOUs or amounts exist
 * in the view-model, so none can render. Plain anchors (no client router needed) so it renders
 * to static markup in tests.
 */
export function PublicRivalry({ v, viewer }: { v: RivalryShareView; viewer: PublicViewer }) {
  const decided = v.wins + v.losses;
  const pct = decided ? Math.round((v.wins / decided) * 100) : null;
  const meta = [v.settled ? `${v.settled} settled` : "No results yet", v.pushes ? `${v.pushes} push${v.pushes === 1 ? "" : "es"}` : null].filter(Boolean).join(" · ");
  const colorB = v.b.color === v.a.color ? "var(--color-ink-3)" : v.b.color;
  return (
    <div className="mx-auto max-w-[560px]" data-public-rivalry>
      <p className="text-micro text-ink-2">Head to head</p>
      <h1 className="title-lg mt-1 text-balance">{v.headline}</h1>
      {v.streak && (
        <p className="mt-2 flex items-baseline gap-2 text-label">
          <span className="num-sm text-gold">{v.streak.text}</span>
          <span className="text-ink-2">
            {v.streak.name} won the last {v.streak.text.slice(2)}
          </span>
        </p>
      )}

      <section className="raised mt-5 overflow-hidden rounded-[14px] border border-line bg-surface-1" aria-label={`${v.a.name} ${v.wins}, ${v.b.name} ${v.losses}. ${meta}.`}>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 pb-4 pt-5" aria-hidden>
          <div className="flex min-w-0 flex-col items-center text-center">
            <Mono s={v.a} />
            <p className="mt-2 max-w-full truncate text-label font-semibold">{v.a.name}</p>
          </div>
          <div className="flex flex-col items-center">
            <p className="num-hero flex items-baseline gap-2">
              <span className={v.leader === "b" ? "text-ink-3" : "text-ink"}>{v.wins}</span>
              <span className="text-ink-3">–</span>
              <span className={v.leader === "a" ? "text-ink-3" : "text-ink"}>{v.losses}</span>
            </p>
            <p className="mt-2 text-micro text-ink-2">{meta}</p>
          </div>
          <div className="flex min-w-0 flex-col items-center text-center">
            <Mono s={v.b} />
            <p className="mt-2 max-w-full truncate text-label font-semibold">{v.b.name}</p>
          </div>
        </div>
        <div className="flex items-center gap-3 px-4 pb-4" aria-hidden>
          <span className="num-sm w-9 text-ink-2">{pct != null ? `${pct}%` : "–"}</span>
          <span className="flex h-1 flex-1 overflow-hidden rounded-full bg-surface-3">
            {pct != null && (
              <>
                <span className="bar-in block h-full" style={{ width: `${pct}%`, backgroundColor: v.a.color }} />
                <span className="block h-full flex-1" style={{ backgroundColor: colorB, opacity: 0.55 }} />
              </>
            )}
          </span>
          <span className="num-sm w-9 text-right text-ink-2">{pct != null ? `${100 - pct}%` : "–"}</span>
        </div>
      </section>

      {viewer.kind === "participant" && (
        <div className="mt-4 grid grid-cols-[1fr_auto] items-center gap-2">
          <a href={viewer.rivalryHref} className="press flex h-12 items-center justify-center gap-2 rounded-[10px] bg-ink text-body font-semibold text-bg">
            Open your full rivalry
            <ArrowRightIcon size={18} weight="bold" aria-hidden />
          </a>
          <ShareRivalryButton url={viewer.shareUrl} title={`${v.a.name} vs ${v.b.name} on ${APP.name}`} text={`${v.headline}. ${v.cta}.`} imageUrl={`${v.path}/card?size=square&v=${v.wins}-${v.losses}-${v.pushes}`} label="Share" className="px-2" />
        </div>
      )}

      {v.recent.length > 0 && (
        <section className="mt-8" aria-labelledby="recent-h">
          <h2 id="recent-h" className="title-md mb-3">
            Latest results
          </h2>
          <ul className="raised divide-y divide-line overflow-hidden rounded-[14px] border border-line bg-surface-1">
            {v.recent.map((g) => {
              const w = g.winner === "a" ? v.a : g.winner === "b" ? v.b : null;
              return (
                <li key={g.key} className="grid min-h-12 grid-cols-[52px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
                  <span className="num-sm text-ink-3">{g.date}</span>
                  <span className={cn("line-clamp-2 text-body", g.title.startsWith("A ") && g.title.endsWith(" bet") ? "text-ink-2" : "text-ink")}>{g.title}</span>
                  <span className={cn("text-label font-semibold", w ? "text-ink" : "text-flat")}>{w ? `${w.name} won` : "Push"}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {viewer.kind !== "participant" && (
        <section className="mt-8 rounded-[14px] border border-line bg-surface-1 px-4 py-5">
          <h2 className="title-md">Start your own rivalry on {APP.name}</h2>
          <p className="mt-1 text-label text-ink-2">Bet a friend on anything. AI sets the line, and the ledger keeps the head-to-head.</p>
          <a href={viewer.kind === "guest" ? "/welcome" : "/new"} className="press mt-4 flex h-12 items-center justify-center rounded-[10px] bg-ink text-body font-semibold text-bg">
            {viewer.kind === "guest" ? `Join ${APP.name}` : "Call a bet"}
          </a>
        </section>
      )}

      <p className="mt-6 text-micro text-ink-3">Records only. Stakes stay private to the two players. For fun and IOU tracking only. No real-money gambling.</p>
    </div>
  );
}
