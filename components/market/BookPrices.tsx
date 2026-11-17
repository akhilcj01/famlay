import { american, type BookPrice } from "@/lib/books/odds";

/**
 * What the sportsbooks pay on each side of the real game a bet follows, best price first. A book's
 * name is a link that opens that book (on its bet slip when the provider has one); nothing is placed
 * from here. Server rendered: plain rows and a native disclosure for the full list.
 */
export type BookPriceRow = { label: string; prices: BookPrice[] };

const line = (p: BookPrice, sign: boolean) => (p.point == null ? "" : `${sign && p.point > 0 ? "+" : ""}${String(p.point).replace("-", "−")} `);

function Book({ p }: { p: BookPrice }) {
  if (!p.link) return <span className="text-ink-2">{p.title}</span>;
  return (
    <a href={p.link} target="_blank" rel="noopener noreferrer nofollow" className="text-ink-2 underline underline-offset-2">
      {p.title}
    </a>
  );
}

export function BookPrices({ rows, asOf }: { rows: BookPriceRow[]; asOf: string }) {
  const shown = rows.filter((r) => r.prices.length > 0);
  if (!shown.length) return null;
  return (
    <section className="mt-6 border-t border-line pt-5" aria-label="Sportsbook prices">
      <h2 className="text-[13px] text-ink-3">Sportsbook prices</h2>
      <ul className="mt-1 divide-y divide-line">
        {shown.map((r) => {
          const [best, ...rest] = r.prices;
          const spread = !/^(Over|Under)\b/.test(r.label);
          return (
            <li key={r.label} className="py-3">
              <div className="flex min-h-11 items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-[15px] text-ink">{r.label}</p>
                  <p className="text-[13px] text-ink-3">
                    Best at <Book p={best} />
                  </p>
                </div>
                <p className="shrink-0 font-score text-[22px] leading-none text-ink">
                  {best.point != null && <span className="mr-1.5 text-[15px] text-ink-2">{line(best, spread).trim()}</span>}
                  {american(best.price)}
                </p>
              </div>
              {rest.length > 0 && (
                <details className="group">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center text-[13px] text-ink-3 [&::-webkit-details-marker]:hidden">
                    <span className="group-open:hidden">{rest.length} more {rest.length === 1 ? "book" : "books"}</span>
                    <span className="hidden group-open:inline">Hide</span>
                  </summary>
                  <ul className="pb-1">
                    {rest.map((p) => (
                      <li key={p.book} className="flex min-h-9 items-center justify-between gap-3 text-[13px]">
                        <Book p={p} />
                        <span className="text-ink-2">
                          {line(p, spread)}
                          {american(p.price)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[13px] leading-[1.45] text-ink-3">Prices as of {asOf}. A link opens that sportsbook; any bet there is placed by you, with them. 21+ where legal. Gambling problem? Call or text 1-800-GAMBLER.</p>
    </section>
  );
}
