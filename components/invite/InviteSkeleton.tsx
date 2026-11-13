/**
 * Invite landing loading state (DIRECTION §4.12 A, "Loading and error"): the exact shape of the
 * landing (inviter row, then a D2 MarketTile on surface-1) so nothing shifts when the bet paints.
 * Shimmer is opacity only (.skeleton) and stops under prefers-reduced-motion.
 * `data-invite-landing` keeps the bottom nav hidden while loading, same as the landing.
 */
export function InviteSkeleton() {
  return (
    <div data-invite-landing className="lg:-mx-14 lg:w-[560px]" aria-busy="true" aria-label="Loading invite">
      {/* Inviter row: 32px monogram tile (Monogram size 32) plus "{name} invited you". */}
      <div className="flex h-8 items-center gap-2.5">
        <span className="skeleton h-8 w-8 shrink-0 rounded-[9px]" />
        <span className="skeleton h-4 w-36" />
      </div>

      <div className="raised mt-4 rounded-[14px] border border-line bg-surface-1">
        <div className="px-4 pt-4">
          <div className="skeleton h-7 w-11/12" />
          <div className="skeleton mt-2 h-7 w-2/3" />
          <div className="mt-3 flex items-center gap-2">
            <span className="skeleton h-6 w-32" />
            <span className="skeleton h-3 w-28" />
          </div>
        </div>
        {/* MarketTile (pt-3): title row, two OutcomeRows with hairlines, settle rule. */}
        <div className="px-4 pb-4 pt-3">
          <div className="skeleton h-6 w-44" />
          <div className="mt-1 divide-y divide-line">
            {[0, 1].map((i) => (
              <div key={i} className="py-3">
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="skeleton h-5 w-24" />
                    <div className="skeleton mt-1 h-3 w-16" />
                  </div>
                  <div className="skeleton h-7 w-12" />
                  <div className="skeleton h-11 w-24 rounded-[10px]" />
                </div>
                <div className="mt-2.5 h-0.5 w-full rounded-full bg-line-strong" />
              </div>
            ))}
          </div>
          <div className="skeleton mt-2 h-4 w-60" />
        </div>
      </div>

      <div className="mt-4 min-h-[64px]">
        <div className="skeleton h-5 w-44" />
      </div>
    </div>
  );
}
