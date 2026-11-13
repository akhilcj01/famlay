import { redirect } from "next/navigation";
import { Suspense } from "react";
import { homeRows } from "@/components/home/data";
import { LedgerRowView, LedgerStackSkeleton } from "@/components/home/LedgerStack";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Rivals" };

/** Every friend ledger (§3.2 row anatomy, friend rows only): open IOUs first, then latest activity. */
async function RivalRows({ userId }: { userId: string }) {
  const rows = (await homeRows(userId)).filter((r) => r.kind === "friend");
  if (!rows.length)
    return (
      <div className="rounded-[14px] border border-line bg-surface-1 px-4 py-5">
        <p className="text-body font-semibold">No rivalries yet</p>
        <p className="mt-1 text-label text-ink-2">Take the other side of a friend&apos;s line and your head-to-head starts here.</p>
      </div>
    );
  return (
    <ul className="raised divide-y divide-line overflow-hidden rounded-[14px] border border-line bg-surface-1" aria-label="Rivalries">
      {rows.map((r, i) => (
        <LedgerRowView key={r.id} row={r} index={i} />
      ))}
    </ul>
  );
}

export default async function Rivals() {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/rivals");
  return (
    <div>
      <h1 className="title-lg">Rivals</h1>
      <p className="mt-1 text-body text-ink-2">You vs each friend: your record when you took opposite sides, and who owes who.</p>
      <div className="mt-4">
        <Suspense fallback={<LedgerStackSkeleton />}>
          <RivalRows userId={user.id} />
        </Suspense>
      </div>
    </div>
  );
}
