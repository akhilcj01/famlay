/** Rivalry loading (§3.5): skeleton header in the scoreboard shape, then ledger rows. */
export default function Loading() {
  return (
    <div aria-busy aria-label="Loading rivalry">
      <span className="skeleton mt-3 block h-4 w-16" />
      <div className="mt-4 rounded-[14px] border border-line bg-surface-1 px-4 pb-4 pt-5">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          {[0, 1, 2].map((i) =>
            i === 1 ? (
              <span key={i} className="skeleton block h-16 w-32" />
            ) : (
              <span key={i} className="flex flex-col items-center gap-2">
                <span className="skeleton block h-10 w-10 !rounded-[10px]" />
                <span className="skeleton block h-3 w-12" />
              </span>
            ),
          )}
        </div>
        <span className="skeleton mx-auto mt-4 block h-3 w-40" />
        <span className="skeleton mt-4 block h-1 w-full" />
      </div>
      <span className="skeleton mt-4 block h-12 w-full !rounded-[10px]" />
      <span className="skeleton mt-8 block h-5 w-20" />
      <div className="mt-3 divide-y divide-line rounded-[14px] border border-line bg-surface-1">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="grid grid-cols-[48px_1fr_auto] gap-3 px-4 py-3">
            <span className="skeleton block h-3 w-10" />
            <span>
              <span className="skeleton block h-4 w-3/4" />
              <span className="skeleton mt-2 block h-3 w-1/2" />
            </span>
            <span className="skeleton block h-6 w-6" />
          </div>
        ))}
      </div>
    </div>
  );
}
