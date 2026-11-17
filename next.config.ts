import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from "next/constants";
import { DEV_LOOPBACK_HOSTS, checkPublicAppUrl, deployIntended } from "./lib/app-url";

const appHost = (() => {
  try {
    return process.env.NEXT_PUBLIC_APP_URL ? new URL(process.env.NEXT_PUBLIC_APP_URL).host : null;
  } catch {
    return null;
  }
})();

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" },
  ...(process.env.NODE_ENV === "production" ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }] : []),
];

/** Share pages: crawlable for link previews (robots.txt allows them) but never indexed. */
const noindex = [{ key: "X-Robots-Tag", value: "noindex, nofollow" }];
const SHARE_PATHS = ["/b/:path*", "/join/:path*", "/u/:path*", "/wrapped/:path*", "/rivals/:path*", "/groups/:path*", "/api/og/:path*"];

/**
 * Crawlers that get blocking (non-streamed) metadata, so og:* tags are in the first HTML chunk.
 * Next's default list plus the link-preview bots from team/research/link-preview-spec.md 1.3.
 */
const PREVIEW_BOTS =
  /[\w-]+-Google|Google-[\w-]+|Chrome-Lighthouse|Slurp|DuckDuckBot|baiduspider|yandex|sogou|bitlybot|tumblr|vkShare|quora link preview|redditbot|ia_archiver|Bingbot|BingPreview|applebot|facebookexternalhit|facebookcatalog|meta-externalagent|Twitterbot|LinkedInBot|Slackbot|Discordbot|WhatsApp|TelegramBot|Snap URL Preview|Pinterest|SkypeUriPreview|Iframely|Embedly|Yeti|googleweblight/i;

/**
 * Fail loudly when a production server or a deploy build has no public https origin.
 * - `next start` (NODE_ENV=production): always, unless CALLIT_LOCAL_PROD=1 for a local smoke run.
 * - `next build`: only when a deploy is intended (CALLIT_DEPLOY=1, VERCEL, or CI), so the team's
 *   local `npm run build` with NEXT_PUBLIC_APP_URL=http://localhost:3100 keeps working.
 * CALLIT_LOCAL_PROD is ignored whenever a deploy is intended.
 */
function assertPublicAppUrl(phase: string) {
  const deploy = deployIntended();
  const enforce =
    (phase === PHASE_PRODUCTION_BUILD && deploy) || (phase === PHASE_PRODUCTION_SERVER && (deploy || process.env.CALLIT_LOCAL_PROD !== "1"));
  if (!enforce) return;
  const r = checkPublicAppUrl(process.env.NEXT_PUBLIC_APP_URL);
  if (!r.ok)
    throw new Error(
      `\n[callit] ${r.error}\n` +
        `Production ${phase === PHASE_PRODUCTION_BUILD ? "deploy build" : "server"} refused to start: share links and OG images need a public https origin.\n` +
        `Set NEXT_PUBLIC_APP_URL=https://your.domain (see .env.example).` +
        (phase === PHASE_PRODUCTION_SERVER && !deploy ? ` For a local production smoke run only, set CALLIT_LOCAL_PROD=1.` : "") +
        "\n",
    );
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  htmlLimitedBots: PREVIEW_BOTS,
  experimental: {
    serverActions: {
      // The public host when running behind a proxy that doesn't forward x-forwarded-host.
      allowedOrigins: appHost ? [appHost] : [],
    },
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      ...SHARE_PATHS.map((source) => ({ source, headers: noindex })),
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }, { key: "Service-Worker-Allowed", value: "/" }] },
    ];
  },
};

/**
 * Dev only: the QA harness drives the dev server at 127.0.0.1:3100 while NEXT_PUBLIC_APP_URL says
 * localhost:3100. Allow both (and the app host) for dev resources (HMR, chunks) and Server Actions.
 */
function devConfig(): NextConfig {
  const appHostname = appHost ? new URL(`http://${appHost}`).hostname : null;
  return {
    ...nextConfig,
    allowedDevOrigins: [...new Set(["127.0.0.1", "localhost", ...(appHostname ? [appHostname] : [])])],
    experimental: {
      ...nextConfig.experimental,
      serverActions: {
        ...nextConfig.experimental?.serverActions,
        allowedOrigins: [...new Set([...(appHost ? [appHost] : []), ...DEV_LOOPBACK_HOSTS])],
      },
    },
  };
}

export default function config(phase: string): NextConfig {
  assertPublicAppUrl(phase);
  return phase === PHASE_DEVELOPMENT_SERVER ? devConfig() : nextConfig;
}
