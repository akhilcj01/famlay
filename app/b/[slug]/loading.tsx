import { Suspense } from "react";
import { BetLoadingSwitch } from "@/components/invite/BetLoadingSwitch";
import { InviteSkeleton } from "@/components/invite/InviteSkeleton";

/**
 * /b/{slug} loading. The same URL serves the D2 bet page and, with a share token (?s=), the
 * invite landing (§4.12 A), so the skeleton follows the token: inviter row plus a MarketTile for
 * invites, the D2 anatomy otherwise.
 */
export default function Loading() {
  return (
    <Suspense fallback={<BetSkeleton />}>
      <BetLoadingSwitch bet={<BetSkeleton />} invite={<InviteSkeleton />} />
    </Suspense>
  );
}

/** Bet page skeleton in the final anatomy (§4.8): header, question, lead market + sparkline, two market tiles. */
function BetSkeleton() {
  return (
    <div className="bleed-desktop" aria-busy="true" aria-label="Loading bet">
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-10">
        <div>
          <div className="flex items-center gap-2">
            <span className="skeleton h-6 w-16" />
            <span className="skeleton h-6 w-14" />
          </div>
          <div className="skeleton mt-4 h-7 w-11/12" />
          <div className="skeleton mt-2 h-7 w-2/3" />
          <div className="skeleton mt-3 h-4 w-48" />
          <div className="skeleton mt-8 h-10 w-24" />
          <div className="mt-4 h-px w-full bg-line-strong" />
          <div className="mt-6 divide-y divide-line rounded-[14px] border border-line bg-surface-1">
            {[3, 2].map((rows, i) => (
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
        </div>
        <div className="sticky top-[72px] hidden h-64 self-start rounded-[14px] border border-line bg-surface-1 lg:block" />
      </div>
    </div>
  );
}
