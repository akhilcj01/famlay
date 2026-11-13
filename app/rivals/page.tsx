import Link from "next/link";
import { redirect } from "next/navigation";
import { StakeNumber } from "@/components/StakeNumber";
import { Avatar, Empty, ResultDots } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { STAKES, type StakeType } from "@/lib/stakes";
import { rivalsFor } from "@/lib/stats";

export const dynamic = "force-dynamic";
export const metadata = { title: "Rivals" };

export default async function Rivals() {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/rivals");
  const rows = await rivalsFor(prisma, user.id);
  return (
    <div>
      <h1 className="text-2xl font-black tracking-tight">Rivalries</h1>
      <p className="mt-1 text-sm text-mute">You vs. each friend: record when you took opposite sides, and who owes who.</p>
      <div className="mt-4 space-y-2.5">
        {rows.length ? (
          rows.map(({ user: u, r }) => {
            const lead = r.wins - r.losses;
            return (
              <Link key={u.id} href={`/rivals/${u.id}`} className="block rounded-2xl border border-line bg-panel p-4 hover:border-mute/40">
                <div className="flex items-center gap-3">
                  <Avatar emoji={u.emoji} size="lg" />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">vs {u.username}</p>
                    <p className="text-xs text-mute">{lead > 0 ? "You lead" : lead < 0 ? "They lead" : "Dead even"}{r.open ? ` · ${r.open} open` : ""}</p>
                  </div>
                  <p className="num text-2xl font-black">
                    <span className="text-yes">{r.wins}</span>
                    <span className="text-mute">-</span>
                    <span className="text-no">{r.losses}</span>
                  </p>
                </div>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <ResultDots results={r.last10.slice(0, 7).map((g) => g.result)} />
                  <div className="flex flex-wrap justify-end gap-x-3 text-sm">
                    {Object.entries(r.net).map(([t, v]) => (
                      <span key={t} className="flex items-center gap-1">
                        <span className="text-xs">{STAKES[t as StakeType]?.emoji}</span>
                        <StakeNumber amount={v ?? 0} type={t} className="font-bold" />
                      </span>
                    ))}
                  </div>
                </div>
              </Link>
            );
          })
        ) : (
          <Empty>No rivalries yet. Take the other side of a friend&apos;s bet.</Empty>
        )}
      </div>
    </div>
  );
}
