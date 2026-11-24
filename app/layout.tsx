import { GameSweep } from "@/components/GameSweep";
import { MedalIcon, ReceiptIcon } from "@phosphor-icons/react/ssr";
import { LogoMark } from "@/components/Logo";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import Link from "next/link";
import "./globals.css";
import { Analytics } from "@/components/Analytics";
import { BadgeToast } from "@/components/BadgeToast";
import { BottomNav } from "@/components/BottomNav";
import { HeaderBell } from "@/components/HeaderBell";
import { SideRail } from "@/components/SideRail";
import { ServiceWorker } from "@/components/ServiceWorker";
import { Monogram } from "@/components/market/Monogram";
import { getCurrentUser } from "@/lib/auth";
import { BADGE_BY_ID } from "@/lib/badges";
import { APP } from "@/lib/config";
import { prisma } from "@/lib/db";
import { appUrl } from "@/lib/url";

/** Archivo (wdth axis), subset to scoreboard glyphs only: digits, + − % . , – : W L T. */
const archivo = localFont({
  src: "./fonts/archivo-numerals.woff2",
  variable: "--font-archivo",
  weight: "100 900",
  display: "swap",
  declarations: [{ prop: "font-stretch", value: "62% 125%" }],
});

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
  themeColor: "#0a0b0d",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // Where the browser supports it, the keyboard shrinks the page instead of covering it.
  interactiveWidget: "resizes-content",
  colorScheme: "dark",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  const fresh = user ? await prisma.userBadge.findMany({ where: { userId: user.id, seen: false }, orderBy: { unlockedAt: "asc" }, take: 5 }) : [];
  const unread = user ? await prisma.notification.count({ where: { userId: user.id, readAt: null } }) : 0;
  const newBadges = fresh.flatMap((b) => {
    const d = BADGE_BY_ID.get(b.badge);
    return d ? [{ id: d.id, name: d.name, icon: d.icon, tier: d.tier, desc: d.desc }] : [];
  });
  return (
    <html lang="en" className={`dark ${GeistSans.variable} ${GeistMono.variable} ${archivo.variable}`}>
      <body className="font-sans" data-rail={user ? "" : undefined}>
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[90] focus:rounded-[10px] focus:bg-ink focus:px-3 focus:py-2 focus:text-bg">
          Skip to content
        </a>
        {/* Desktop shell (§4.13): signed in, a fixed 240px rail sits left at lg+; everything else is offset by --rail-w (0 on phones, logged out, and the invite landing). */}
        {user && <SideRail />}
        <div className="pl-[var(--rail-w)]">
        <header className="sticky top-0 z-30 bg-bg/85 backdrop-blur-md">
          <div className="mx-auto flex h-[52px] max-w-md items-center justify-between px-4 lg:max-w-[1040px] lg:px-6">
            <Link href="/" data-header-wordmark className="flex h-11 shrink-0 items-center gap-2 text-[17px] font-medium tracking-[-0.02em]" aria-label={`${APP.name} home`}>
              <LogoMark size={28} />
              {APP.name}
            </Link>
            {user ? (
              <div className="flex min-w-0 items-center gap-1">
                <Link href="/feed" className="press grid h-11 w-11 place-items-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink" aria-label="Feed">
                  <ReceiptIcon size={20} />
                </Link>
                <HeaderBell unread={unread} />
                <Link href="/badges" className="press grid h-11 w-11 place-items-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink" aria-label="Badges">
                  <MedalIcon size={20} />
                </Link>
                <Link href={`/u/${encodeURIComponent(user.username)}`} className="flex h-11 min-w-0 items-center gap-2 text-label font-medium">
                  {/* A long username is cut short so the header never widens the page past the phone. */}
                  <span className="hidden min-w-0 max-w-[96px] truncate text-ink-2 min-[380px]:inline">{user.username}</span>
                  <span className="shrink-0"><Monogram id={user.id} name={user.username} size={32} /></span>
                </Link>
              </div>
            ) : (
              <Link href="/welcome" data-header-join className="press flex h-9 items-center rounded-full bg-ink px-4 text-label font-medium text-bg">
                Join
              </Link>
            )}
          </div>
        </header>
        <main id="main" className="mx-auto max-w-md px-4 pb-6 pt-2 lg:max-w-[688px] lg:px-6 lg:pb-10 lg:pt-6">
          {children}
        </main>
        <footer className="mx-auto max-w-md px-4 pb-32 pt-10 text-[12px] leading-[1.5] text-ink-3 lg:max-w-[688px] lg:px-6 lg:pb-10">
          <p>{APP.disclaimer}</p>
          <p className="mt-2 flex gap-4">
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
        </div>
        {user && <BadgeToast badges={newBadges} userId={user.id} />}
        {user && <BottomNav />}
        {user && <GameSweep />}
        <ServiceWorker />
        <Analytics userId={user?.id ?? null} />
      </body>
    </html>
  );
}
