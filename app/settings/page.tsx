import Link from "next/link";
import { redirect } from "next/navigation";
import { PushTypeToggles } from "@/components/PushTypeToggles";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { TOGGLE_COPY, TOGGLE_TYPES, pushPrefs } from "@/lib/notify-prefs";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings" };

export default async function Settings() {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/settings");
  const prefs = await pushPrefs(prisma, user.id);
  const rows = TOGGLE_TYPES.map((type) => ({ type, ...TOGGLE_COPY[type], push: prefs[type] }));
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
        <p className="mt-3 text-[13px] leading-[1.5] text-ink-3">
          At most two pushes a day, and none between <span className="whitespace-nowrap">22:00 and 08:00</span>. Anything held back waits in your{" "}
          <Link href="/inbox" className="text-ink-2 underline decoration-line-strong underline-offset-2 transition-colors duration-[var(--dur-1)] hover:text-ink hover:decoration-ink-3">
            Inbox
          </Link>
          .
        </p>
      </section>
    </div>
  );
}
