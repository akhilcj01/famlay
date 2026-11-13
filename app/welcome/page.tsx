import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { demoLoginAction } from "@/app/actions";
import { AuthForm } from "@/components/AuthForm";
import { Avatar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { APP } from "@/lib/config";
import { prisma } from "@/lib/db";
import { demoLoginEnabled } from "@/lib/env";
import { zNext } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Join", description: APP.description };

export default async function Welcome({ searchParams }: { searchParams: Promise<{ next?: string; mode?: string }> }) {
  const sp = await searchParams;
  const next = zNext.parse(sp.next);
  const mode = sp.mode === "signin" ? "signin" : "signup";
  if (await getCurrentUser()) redirect(next);
  const demo = demoLoginEnabled() ? await prisma.user.findMany({ where: { isDemo: true }, orderBy: { createdAt: "asc" }, take: 8 }) : [];
  return (
    <div className="pt-4">
      <div className="text-center">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-yes text-3xl font-black text-black shadow-[0_0_60px_-10px_#00f08a]">{APP.name[0]}</div>
        <h1 className="mt-5 text-4xl font-black tracking-tight">{APP.name}</h1>
        <p className="mt-2 text-sm text-mute">{APP.description}</p>
      </div>

      <div className="mt-6 grid grid-cols-3 gap-2 text-center text-[11px] text-mute">
        {[
          ["✍️", "Describe any bet"],
          ["📈", "AI sets live odds"],
          ["📒", "Ledger keeps score"],
        ].map(([i, t]) => (
          <div key={t} className="rounded-xl border border-line bg-panel px-2 py-3">
            <div className="text-lg">{i}</div>
            <div className="mt-1 font-semibold text-ink/80">{t}</div>
          </div>
        ))}
      </div>

      <div className="mt-6">
        <AuthForm mode={mode} next={next} />
      </div>

      {demo.length > 0 && (
        <div className="mt-6 rounded-2xl border border-dashed border-gold/40 p-4">
          <p className="text-center text-[11px] font-semibold uppercase tracking-[0.18em] text-gold">Dev only · continue as a demo user</p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {demo.map((u) => (
              <form key={u.id} action={demoLoginAction}>
                <input type="hidden" name="id" value={u.id} />
                <input type="hidden" name="next" value={next} />
                <button className="flex items-center gap-2 rounded-full border border-line bg-panel py-1 pl-1 pr-3 text-sm font-semibold hover:border-mute/50">
                  <Avatar emoji={u.emoji} size="sm" /> {u.username}
                </button>
              </form>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
