import Link from "next/link";
import { redirect } from "next/navigation";
import { PushTypeToggles } from "@/components/PushTypeToggles";
import { setRegionAction, signOutAction } from "@/app/actions";
import { booksAccessOf, getCurrentUser, regionOf } from "@/lib/auth";
import { US_STATES } from "@/lib/books/odds";
import { prisma } from "@/lib/db";
import { TOGGLE_COPY, TOGGLE_TYPES, isBettingType, pushPrefs } from "@/lib/notify-prefs";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings" };

export default async function Settings() {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/settings");
  const prefs = await pushPrefs(prisma, user.id);
  const region = await regionOf(user.id);
  const books = (await booksAccessOf(user.id)) === "yes";
  const all = TOGGLE_TYPES.map((type) => ({ type, ...TOGGLE_COPY[type], push: prefs[type] }));
  const rows = all.filter((r) => !isBettingType(r.type));
  const betting = books ? all.filter((r) => isBettingType(r.type)) : [];
  return (
    <div>
      <h1 className="title-lg">Settings</h1>
      <section className="mt-8" aria-labelledby="settings-push">
        <h2 id="settings-push" className="text-[13px] text-ink-3">
          Push notifications
        </h2>
        <p className="mt-1 text-[15px] text-ink-2">Turned-off types still show up in your inbox.</p>
        <div className="mt-4">
          <PushTypeToggles rows={rows} />
        </div>
        {betting.length > 0 && (
          <>
            <h3 className="mt-8 text-[13px] text-ink-3">Betting alerts</h3>
            <div className="mt-2">
              <PushTypeToggles rows={betting} />
            </div>
          </>
        )}
        <p className="mt-3 max-w-[60ch] text-[13px] leading-[1.5] text-ink-3">
          From friends, at most two pushes a day, and none between <span className="whitespace-nowrap">22:00 and 08:00</span>.
          {betting.length > 0 && <> Betting alerts have their own six a day; live ones can come until 01:00.</>} Anything held back waits in your{" "}
          <Link href="/inbox" className="text-ink-2 underline decoration-line-strong underline-offset-2 transition-colors duration-[var(--dur-1)] hover:text-ink hover:decoration-ink-3">
            Inbox
          </Link>
          .
        </p>
      </section>
      <section className="mt-10 border-t border-line pt-6" aria-labelledby="settings-state">
        <h2 id="settings-state" className="text-[13px] text-ink-3">
          Your state
        </h2>
        <p className="mt-1 max-w-[60ch] text-[15px] text-ink-2">Some sportsbooks have a different site for each state. Tell us yours and their links open the right one. It is not shown to anyone.</p>
        <form action={setRegionAction} className="mt-4 flex items-center gap-2">
          <select name="region" defaultValue={region ?? ""} aria-label="Your state" className="h-11 rounded-[10px] border border-line bg-bg px-3 text-[15px] text-ink focus:border-line-strong focus:outline-none">
            <option value="">Not set</option>
            {US_STATES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <button className="press h-11 rounded-full bg-ink px-4 text-[15px] font-medium text-bg">Save</button>
        </form>
      </section>
      <form action={signOutAction} className="mt-10 border-t border-line pt-6">
        <button className="press h-11 rounded-full border border-line-strong px-5 text-[14px] font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">Sign out</button>
      </form>
    </div>
  );
}
