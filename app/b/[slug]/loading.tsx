import { Suspense } from "react";
import { BetLoadingSwitch } from "@/components/invite/BetLoadingSwitch";
import { InviteSkeleton, LineSkeleton } from "@/components/invite/InviteSkeleton";

/**
 * /b/{slug} loading. The same URL serves the bet page and, with a share token (?s=), the invite
 * landing, so the skeleton follows the token.
 */
export default function Loading() {
  return (
    <Suspense fallback={<BetSkeleton />}>
      <BetLoadingSwitch bet={<BetSkeleton />} invite={<InviteSkeleton />} />
    </Suspense>
  );
}

/** Bet page skeleton in the final anatomy: status line, title, meta, the line, then hairline sections. */
function BetSkeleton() {
  return (
    <div className="bleed-desktop" aria-busy="true" aria-label="Loading bet">
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-10">
        <div>
          <div className="h-11" />
          <div className="skeleton mt-3 h-4 w-32" />
          <div className="skeleton mt-3 h-7 w-11/12" />
          <div className="skeleton mt-2 h-7 w-2/3" />
          <div className="skeleton mt-3 h-4 w-48" />
          <div className="skeleton mt-3 h-6 w-28 !rounded-full" />
          <LineSkeleton className="mt-8" />
          {[0, 1].map((i) => (
            <div key={i} className="mt-6 border-t border-line pt-5">
              <div className="skeleton h-4 w-28" />
              <div className="skeleton mt-3 h-5 w-full" />
              <div className="skeleton mt-2 h-5 w-3/4" />
            </div>
          ))}
        </div>
        <div className="skeleton sticky top-[72px] hidden h-72 self-start !rounded-[14px] lg:block" />
      </div>
    </div>
  );
}
