export default function Loading() {
  return (
    <div className="space-y-3 pt-2" aria-busy="true" aria-label="Loading">
      <div className="h-7 w-40 animate-pulse rounded-lg bg-panel-2" />
      <div className="h-28 animate-pulse rounded-[14px] border border-line bg-panel" />
      <div className="h-20 animate-pulse rounded-[14px] border border-line bg-panel" />
      <div className="h-20 animate-pulse rounded-[14px] border border-line bg-panel" />
    </div>
  );
}
