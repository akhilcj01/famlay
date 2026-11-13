import type { Metadata } from "next";
import { ChartLineUpIcon, PencilLineIcon, ReceiptIcon } from "@phosphor-icons/react/ssr";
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
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-[14px] bg-ink text-3xl font-black text-bg">{APP.name[0]}</div>
        <h1 className="mt-5 text-4xl font-black tracking-tight">{APP.name}</h1>
        <p className="mt-2 text-sm text-mute">{APP.description}</p>
      </div>

      <div className="mt-6 grid grid-cols-3 gap-2 text-center text-[11px] text-mute">
        {(
          [
            [PencilLineIcon, "Describe any bet"],
            [ChartLineUpIcon, "AI sets live odds"],
            [ReceiptIcon, "Ledger keeps score"],
          ] as const
        ).map(([Glyph, t]) => (
          <div key={t} className="flex flex-col items-center rounded-[10px] border border-line bg-surface-1 px-2 py-3">
            <Glyph size={20} className="text-ink-2" aria-hidden />
            <div className="mt-2 font-semibold text-ink/80">{t}</div>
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
                  <Avatar id={u.id} name={u.username} size={24} /> {u.username}
                </button>
              </form>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
