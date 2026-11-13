import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";
import { BadgeToast } from "@/components/BadgeToast";
import { BottomNav } from "@/components/BottomNav";
import { ServiceWorker } from "@/components/ServiceWorker";
import { Avatar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { BADGE_BY_ID } from "@/lib/badges";
import { APP } from "@/lib/config";
import { prisma } from "@/lib/db";
import { appUrl } from "@/lib/url";

export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: new URL(await appUrl()),
    title: { default: `${APP.name} · ${APP.tagline}`, template: `%s · ${APP.name}` },
    description: APP.description,
    applicationName: APP.name,
    keywords: ["friendly bets", "bet with friends", "IOU tracker", "rivalry ledger", "group leaderboard", "odds"],
    openGraph: { type: "website", siteName: APP.name, title: `${APP.name} · ${APP.tagline}`, description: APP.description },
    twitter: { card: "summary_large_image", title: APP.name, description: APP.description },
    appleWebApp: { capable: true, title: APP.name, statusBarStyle: "black-translucent" },
    formatDetection: { telephone: false },
  };
}

export const viewport: Viewport = {
  themeColor: "#07080a",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "dark",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  const fresh = user ? await prisma.userBadge.findMany({ where: { userId: user.id, seen: false }, orderBy: { unlockedAt: "asc" }, take: 5 }) : [];
  const newBadges = fresh.flatMap((b) => {
    const d = BADGE_BY_ID.get(b.badge);
    return d ? [{ id: d.id, name: d.name, icon: d.icon, desc: d.desc }] : [];
  });
  return (
    <html lang="en" className="dark">
      <body className="font-sans">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[90] focus:rounded-lg focus:bg-ink focus:px-3 focus:py-2 focus:text-black">
          Skip to content
        </a>
        <header className="sticky top-0 z-30 border-b border-line/60 bg-bg/80 backdrop-blur-xl">
          <div className="mx-auto flex h-14 max-w-md items-center justify-between px-4">
            <Link href="/" className="flex items-center gap-2" aria-label={`${APP.name} home`}>
              <span className="grid h-7 w-7 place-items-center rounded-lg bg-yes text-sm font-black text-black">{APP.name[0]}</span>
              <span className="text-lg font-black tracking-tight">{APP.name}</span>
              <span className="ml-1 flex items-center gap-1 rounded-full border border-yes/30 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-widest text-yes">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-yes" /> Live
              </span>
            </Link>
            {user ? (
              <div className="flex items-center gap-3">
                <Link href="/badges" className="text-lg" aria-label="Badges">
                  🏅
                </Link>
                <Link href={`/u/${encodeURIComponent(user.username)}`} className="flex items-center gap-2 text-sm font-semibold">
                  <span className="hidden text-mute min-[380px]:inline">{user.username}</span>
                  <Avatar emoji={user.emoji} size="sm" />
                </Link>
              </div>
            ) : (
              <Link href="/welcome" className="rounded-lg bg-ink px-3 py-1.5 text-xs font-bold text-black">
                Join
              </Link>
            )}
          </div>
        </header>
        <main id="main" className="mx-auto max-w-md px-4 pb-6 pt-4">
          {children}
        </main>
        <footer className="mx-auto max-w-md px-4 pb-32 pt-4 text-center text-[11px] leading-relaxed text-mute">
          <p>{APP.disclaimer}</p>
          <p className="mt-2 flex justify-center gap-4">
            <Link href="/terms" className="hover:text-ink">
              Terms
            </Link>
            <Link href="/privacy" className="hover:text-ink">
              Privacy
            </Link>
            <Link href="/wrapped" className="hover:text-ink">
              Wrapped
            </Link>
          </p>
        </footer>
        {user && <BadgeToast badges={newBadges} userId={user.id} />}
        <BottomNav />
        <ServiceWorker />
      </body>
    </html>
  );
}
