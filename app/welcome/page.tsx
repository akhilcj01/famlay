import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { demoLoginAction } from "@/app/actions";
import { AuthForm } from "@/components/AuthForm";
import { Avatar } from "@/components/ui";
import { KNOWN_DEVICE_COOKIE, getCurrentUser } from "@/lib/auth";
import { APP } from "@/lib/config";
import { prisma } from "@/lib/db";
import { demoLoginEnabled } from "@/lib/env";
import { zNext } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Join", description: APP.description };

export default async function Welcome({ searchParams }: { searchParams: Promise<{ next?: string; mode?: string }> }) {
  const sp = await searchParams;
  const next = zNext.parse(sp.next);
  // A phone that has signed in before opens on Sign in, not Create account.
  const known = (await cookies()).has(KNOWN_DEVICE_COOKIE);
  const mode = sp.mode === "signin" || (sp.mode !== "signup" && known) ? "signin" : "signup";
  if (await getCurrentUser()) redirect(next);
  const demo = demoLoginEnabled() ? await prisma.user.findMany({ where: { isDemo: true }, orderBy: { createdAt: "asc" }, take: 8 }) : [];
  return (
    <div className="bleed-desktop pb-6 pt-6 lg:grid lg:grid-cols-[1fr_400px] lg:items-start lg:gap-24 lg:pt-14">
      <div>
        {/* The product in one picture: a sentence in, a line out. */}
        <p className="max-w-[26ch] text-[15px] leading-[1.45] text-ink-3">&ldquo;AJ vs TJ, one on one. AJ won 8 of the last 10, but tonight he&rsquo;s on one foot.&rdquo;</p>
        <div className="mt-5 flex items-end justify-between" aria-hidden>
          <div>
            <span className="block text-[13px] text-ink-2">AJ</span>
            <span className="num-hero mt-1 block text-[72px]">
              65<span className="ml-0.5 align-top text-[26px] leading-[1.3] text-ink-3">%</span>
            </span>
          </div>
          <div className="text-right">
            <span className="block text-[13px] text-ink-2">TJ</span>
            <span className="num-hero mt-1 block text-[72px] text-ink-2">
              35<span className="ml-0.5 align-top text-[26px] leading-[1.3] text-ink-3">%</span>
            </span>
          </div>
        </div>
        <div className="mt-3 flex h-2 gap-[3px]" aria-hidden>
          <span className="bar-in h-full w-[65%] rounded-full bg-ink" />
          <span className="h-full flex-1 rounded-full bg-surface-3" />
        </div>
        <h1 className="mt-10 max-w-[14ch] text-[34px] font-medium leading-[1.05] tracking-[-0.035em] lg:text-[44px]">Bet your friends on anything.</h1>
        <p className="mt-3 max-w-[38ch] text-[15px] leading-[1.5] text-ink-2">Say the bet out loud. {APP.name} sets the line, your friends pick a side, and the record of who is up never goes away. Bragging rights only: no real money.</p>
      </div>

      <div className="mt-10 lg:mt-0">
        <AuthForm mode={mode} next={next} />

        {demo.length > 0 && (
          <div className="mt-8 border-t border-line pt-5">
            <p className="text-[13px] text-ink-3">Dev only · continue as a demo user</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {demo.map((u) => (
                <form key={u.id} action={demoLoginAction}>
                  <input type="hidden" name="id" value={u.id} />
                  <input type="hidden" name="next" value={next} />
                  <button className="chip pl-1.5">
                    <Avatar id={u.id} name={u.username} size={24} /> {u.username}
                  </button>
                </form>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
