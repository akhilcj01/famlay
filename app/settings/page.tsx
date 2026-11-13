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
      <section className="mt-6">
        <h2 className="title-md">Push notifications</h2>
        <p className="mt-1 text-body text-ink-2">Turned-off types still show up in your inbox.</p>
        <div className="mt-3">
          <PushTypeToggles rows={rows} />
        </div>
        <p className="mt-3 text-label text-ink-3">
          At most two pushes a day, none between 22:00 and 08:00. <Link href="/inbox">Inbox</Link>
        </p>
      </section>
    </div>
  );
}
