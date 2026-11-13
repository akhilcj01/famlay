/**
 * Invite landing loading state: the exact shape of the landing (inviter row, title, the two-sided
 * line with its split bar) on the bare canvas, so nothing shifts when the bet paints.
 * Shimmer is opacity only (.skeleton) and stops under prefers-reduced-motion.
 * `data-invite-landing` keeps the bottom nav hidden while loading, same as the landing.
 */
export function InviteSkeleton() {
  return (
    <div data-invite-landing className="lg:mx-auto lg:w-[560px]" aria-busy="true" aria-label="Loading invite">
      <div className="flex h-7 items-center gap-2 pt-2">
        <span className="skeleton h-6 w-6 shrink-0 !rounded-full" />
        <span className="skeleton h-4 w-36" />
      </div>
      <div className="skeleton mt-4 h-7 w-11/12" />
      <div className="skeleton mt-2 h-7 w-2/3" />
      <div className="skeleton mt-3 h-6 w-32 !rounded-full" />
      <LineSkeleton className="mt-8" />
      <div className="skeleton mt-6 h-[120px] w-full !rounded-[14px]" />
    </div>
  );
}

/** The two-sided line: a name, a hero numeral and a price capsule on each end, the split bar between. */
export function LineSkeleton({ className }: { className?: string }) {
  return (
    <div className={className} aria-hidden>
      <div className="skeleton h-4 w-40" />
      <div className="mt-4 flex items-end justify-between">
        {[0, 1].map((i) => (
          <div key={i} className={i ? "flex flex-col items-end" : ""}>
            <div className="skeleton h-5 w-20" />
            <div className="skeleton mt-2 h-[58px] w-24" />
            <div className="skeleton mt-3 h-9 w-[76px] !rounded-full" />
          </div>
        ))}
      </div>
      <div className="skeleton mt-4 h-2 w-full !rounded-full" />
    </div>
  );
}
