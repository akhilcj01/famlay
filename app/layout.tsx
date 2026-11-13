import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";
import { BottomNav } from "@/components/BottomNav";
import { Avatar } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { APP } from "@/lib/config";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
  title: { default: `${APP.name} — ${APP.tagline}`, template: `%s · ${APP.name}` },
  description: APP.description,
  applicationName: APP.name,
};

export const viewport: Viewport = {
  themeColor: "#07080a",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  return (
    <html lang="en" className="dark">
      <body className="font-sans">
        <header className="sticky top-0 z-30 border-b border-line/60 bg-bg/80 backdrop-blur-xl">
          <div className="mx-auto flex h-14 max-w-md items-center justify-between px-4">
            <Link href="/" className="flex items-center gap-2">
              <span className="grid h-7 w-7 place-items-center rounded-lg bg-yes text-sm font-black text-black">{APP.name[0]}</span>
              <span className="text-lg font-black tracking-tight">{APP.name}</span>
              <span className="ml-1 flex items-center gap-1 rounded-full border border-yes/30 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-widest text-yes">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-yes" /> Live
              </span>
            </Link>
            {user ? (
              <Link href={`/u/${encodeURIComponent(user.username)}`} className="flex items-center gap-2 text-sm font-semibold">
                <span className="hidden text-mute min-[380px]:inline">{user.username}</span>
                <Avatar emoji={user.emoji} size="sm" />
              </Link>
            ) : (
              <Link href="/welcome" className="rounded-lg bg-ink px-3 py-1.5 text-xs font-bold text-black">
                Join
              </Link>
            )}
          </div>
        </header>
        <main className="mx-auto max-w-md px-4 pb-32 pt-4">{children}</main>
        <BottomNav />
      </body>
    </html>
  );
}
