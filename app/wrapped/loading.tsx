export default function Loading() {
  return (
    <div className="pt-2" aria-busy="true" aria-label="Loading">
      <div className="skeleton h-4 w-28 !rounded-full" />
      <div className="mt-6 flex gap-[3px]" aria-hidden>
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="h-[3px] flex-1 rounded-full bg-surface-3" />
        ))}
      </div>
      <div className="skeleton mt-40 h-28 w-40 !rounded-[10px]" />
      <div className="skeleton mt-5 h-2 w-full !rounded-full" />
      <div className="skeleton mt-5 h-6 w-48 !rounded-full" />
      <div className="skeleton mt-3 h-4 w-64 !rounded-full" />
    </div>
  );
}
