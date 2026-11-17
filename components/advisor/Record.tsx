import { LEAN_MIN_CALLS, recordSummary, trustLean } from "@/lib/advisor/record";
import { prisma } from "@/lib/db";

/** How the advisor's calls have turned out: every one is written down and marked once the game is played. */
export async function AdvisorRecord() {
  const record = await recordSummary(prisma);
  return (
      <section className="mt-10 border-t border-line pt-5" aria-label="The advisor's record">
        <h2 className="text-[13px] text-ink-3">How the advisor has done</h2>
        {record.settled < 20 ? (
          <p className="mt-1 max-w-[60ch] text-[15px] leading-[1.5] text-ink-2">
            {record.settled === 0 ? "No calls have been settled yet." : `${record.settled} calls settled so far.`} Every call it makes is written down and marked right or wrong once the game is played. It takes a few dozen before the numbers mean anything.
          </p>
        ) : (
          <ul className="mt-1 divide-y divide-line border-y border-line text-[15px]">
            <li className="flex justify-between gap-3 py-3">
              <span className="text-ink-2">Calls settled</span>
              <span className="text-ink">{record.settled.toLocaleString("en-US")}</span>
            </li>
            {record.goodCalls > 0 && record.goodReturn != null && (
              <li className="flex justify-between gap-3 py-3">
                <span className="text-ink-2">Marked "good price": {record.goodWon} of {record.goodCalls} won</span>
                <span className={record.goodReturn >= 0 ? "text-yes" : "text-no"}>
                  {record.goodReturn >= 0 ? "+" : "\u2212"}
                  {Math.abs(Math.round(record.goodReturn * 100))}% per bet
                </span>
              </li>
            )}
            {record.marketBrier != null && (
              <li className="flex justify-between gap-3 py-3">
                <span className="text-ink-2">Market number, error (lower is better)</span>
                <span className="text-ink">{record.marketBrier.toFixed(3)}</span>
              </li>
            )}
            {record.leanCalls > 0 && record.leanBrier != null && record.marketBrierOnLeanCalls != null && (
              <li className="flex justify-between gap-3 py-3">
                <span className="text-ink-2">Advisor's own lean, on {record.leanCalls} calls</span>
                <span className="text-ink">
                  {record.leanBrier.toFixed(3)} vs market {record.marketBrierOnLeanCalls.toFixed(3)}
                </span>
              </li>
            )}
          </ul>
        )}
        <p className="mt-2 max-w-[60ch] text-[13px] leading-[1.45] text-ink-3">
          {trustLean(record) ? "The advisor's own lean has beaten the market's number over enough calls, so it now decides the verdict." : `The advisor's own lean is shown as an opinion only. It starts deciding the verdict once it has beaten the market's number over ${LEAN_MIN_CALLS} settled calls.`} Past results do not promise future ones.
        </p>
      </section>
  );
}
