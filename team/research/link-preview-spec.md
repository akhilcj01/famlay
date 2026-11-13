# Link preview spec (R12)

Research date: Friday, November 13, 2026, America/New_York. Research only. No app-code edits, no sign-ups, no contact, no public posting. Current metadata was read from the repo; this file is a testable checklist, not a patch.

Live bet URLs in the app are `/b/[slug]`, not `/bet/[id]`. Group invites are `/join/[code]`. Profiles are `/u/[username]`. Rivalry pages are `/rivals/[id]` and are auth-walled today. Wrapped share pages already exist at `/wrapped/u/[username]` and `/wrapped/g/[id]`.

## TL;DR

Ship v1 as a public HTTPS web preview: one canonical tag set, a 1200x630 PNG (keep the file under 600 KB so WhatsApp will use the large preview), absolute `https` image URLs from `NEXT_PUBLIC_APP_URL`, versioned image URLs when a bet's state changes, and `noindex` on share pages. Do not Disallow preview crawlers in `robots.txt`. Do not put IOU amounts, member lists, or private group data on a card unless the link is public-link enabled and unguessable. The current tree is not ready: `metadataBase` falls back to the request host (`http://127.0.0.1:3100` or `http://localhost:3000`), the bet OG card prints `formatStake(...)`, `app/robots.ts` Disallows `/b/` and `/join/` for `User-agent: *`, and join/rivalry/profile pages have no share metadata. v1 share path is Copy link plus `navigator.share` (files when `canShare` allows). A native iMessage extension (MSMessagesApp, in-place bubbles) is a later iOS app, not a PWA feature. Do not ship `og:video` in v1.

## How to read this file

- **Official** means a primary vendor doc cited inline.
- **Unofficial / empirical** means community reports, archived docs, or behavior we could not re-confirm from a current official page. Do not treat those as pass criteria unless a vendor doc is later found.
- Pass/fail boxes in Section 3 are what Product can run, including an iMessage test on a real device by Akhil. This research pass did not message anyone or run device tests.

---

## 0. Current Callit setup (read-only findings)

These are facts about the tree as of this date, not work to do in this pass.

- Root `generateMetadata` in `app/layout.tsx` sets `metadataBase: new URL(await appUrl())`, default title/description, `openGraph.type = "website"`, `openGraph.siteName`, and `twitter.card = "summary_large_image"`. Viewport `themeColor` is `#07080a` (this becomes `theme-color`, which Discord uses as the embed accent). ([Next.js `generateMetadata`](https://nextjs.org/docs/app/api-reference/functions/generate-metadata); [Discord Link Previews](https://docs.discord.com/developers/link-previews/overview))
- `lib/url.ts` `resolveAppUrl`: `NEXT_PUBLIC_APP_URL` wins; else `x-forwarded-host` / `Host`; else `http://localhost:3000`. With no env var, a request to the review app yields `http://127.0.0.1:3100`. Unit tests in `tests/url.test.ts` lock that in. `lib/env.ts` only warns in production if the env var is missing. Crawlers cannot fetch 127.0.0.1 or localhost, so every OG image and share URL is wrong until the public origin is set. Already flagged in `team/STATUS.md` ("Share / OG metadataBase defaults to localhost"). This is the 127.0.0.1 bug. Ties to E13.
- Bet pages: `app/b/[slug]/page.tsx` `generateMetadata` sets title and a short description, and `openGraph.type = "website"`, but does not set `og:url`, `robots`, or an explicit image. Next.js will attach `app/b/[slug]/opengraph-image.tsx` automatically ([file convention](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/opengraph-image)). That image is `runtime = "nodejs"`, 1200x630 PNG, and **renders `formatStake(bet.stakeAmount, bet.stakeType)` plus the creator emoji** in the header. That contradicts this spec and DIRECTION.md: no emoji, no currency signs, and no amounts on a public or shared surface; amounts are hidden from non-participants and never shown on OG or story images. See Section 1.5.
- Root `app/opengraph-image.tsx` is a generic 1200x630 marketing card (no `runtime` export; default ImageResponse path). Fonts are generic `sans-serif`, not Geist / Archivo as DIRECTION.md §3.10 specifies.
- Profile `app/u/[username]/page.tsx` only sets `title`. Rivalry `app/rivals/[id]/page.tsx` has no `generateMetadata` and redirects signed-out users to `/welcome?next=...`. Join `app/join/[code]/page.tsx` has no `generateMetadata`; the HTML itself lists member usernames and avatars to anyone who has the code.
- Wrapped pages do set `openGraph.images` to `/api/og/wrapped?...` at 1200x630 (`runtime = "nodejs"`). Image URLs are relative and depend on `metadataBase`. The card includes the owner's emoji (must be replaced with a monogram; no emoji on the preview).
- `app/robots.ts` allows `/`, `/welcome`, `/terms`, `/privacy` and **Disallows `/api/`, `/b/`, `/groups/`, `/join/`, `/rivals/`, `/u/`, `/wrapped/`** for `User-agent: *`. `app/sitemap.ts` only lists welcome/terms/privacy, which is correct, but a blanket Disallow can hide share pages from crawlers that honor `robots.txt` (notably Twitterbot, per archived X docs). Slack officially does **not** honor `robots.txt` ([Slack Robots](https://api.slack.com/robots)).
- `ShareBar` copies the absolute URL and calls `navigator.share({ title, text, url })` with no `files`. DIRECTION.md wants a story preview plus `navigator.share` with files where supported.
- Bet slugs are `randomCode(7)` from a 29-character alphabet (`lib/util.ts`, no `i l o 0 1`): 29^7 ≈ 1.72×10^10 values. Group invite codes are `randomCode(8)` (seed data uses a guessable `sundayrun`). There is no `publicLink` flag and no rotatable share token distinct from the slug.
- Icons: `app/apple-icon.png` and `public/icons/apple-touch-icon.png` are 180x180 PNG (above Apple's "at least 108 pixels per side" guideline in [TN3156](https://developer.apple.com/documentation/technotes/tn3156-create-rich-previews-for-messages)). Manifest icons are 192 and 512. `app/icon.svg` exists.
- `next.config.ts` sends `X-Frame-Options: DENY` on all paths. Link-preview crawlers fetch HTML and images with GET; they do not need to frame the page. Keep DENY. Do not put share images behind auth or a login redirect.

---

## 1. Platform previews, tags, limits, caching, and Next.js

### 1.1 Canonical tags every share page must emit

Server-render these in the first HTML response (no client-only injection; Discord, Apple, Meta, and WhatsApp all say they do not run JavaScript). Keep the `<head>` and these tags inside the first 300 KB of HTML (WhatsApp official) and definitely before the first 1 MB (Meta official).

| Tag | Required | Notes |
| --- | --- | --- |
| `og:title` | Yes | Page-specific; do not stuff the site name in the title ([TN3156](https://developer.apple.com/documentation/technotes/tn3156-create-rich-previews-for-messages); [ogp.me](https://ogp.me/)) |
| `og:description` | Yes | One or two sentences. WhatsApp official: 80 characters will suffice and it is limited to 1–2 lines. Discord official: trimmed at 350 bytes. |
| `og:image` | Yes | Absolute `https` URL, no auth, no HTML interstitial, no login redirect |
| `og:image:secure_url` | Recommended | Same `https` URL ([ogp.me](https://ogp.me/)) |
| `og:image:type` | Yes | `image/png` for ImageResponse cards |
| `og:image:width` / `og:image:height` | Yes | `1200` and `630`. Lets Facebook render on first share without a second fetch ([Images in Link Shares](https://developers.facebook.com/documentation/sharing/webmasters/images)); Discord measures the file if these are missing ([Link Previews](https://docs.discord.com/developers/link-previews/overview)) |
| `og:image:alt` | Yes | Short, no amounts. ogp.me: if you set `og:image`, set `og:image:alt`. |
| `og:url` | Yes | Canonical, undecorated, no session or user ids ([WhatsApp Link Previews](https://developers.facebook.com/documentation/business-messaging/whatsapp/link-previews); [ogp.me](https://ogp.me/)) |
| `og:type` | Yes | `website` for v1 (not `video.*`) |
| `og:site_name` | Yes | `Callit`. Discord provider name; Apple wants the site name here, not in `og:title`. Discord will **drop the whole preview** if this exceeds 256 characters. |
| `twitter:card` | Yes | `summary_large_image` so Discord and iMessage social-style previews use the large image ([Discord](https://docs.discord.com/developers/link-previews/overview); [TN3156](https://developer.apple.com/documentation/technotes/tn3156-create-rich-previews-for-messages)) |
| `twitter:title` / `twitter:description` / `twitter:image` | Recommended | Can mirror OG. Next.js will emit some of these from the `twitter` metadata field. |
| `theme-color` | Yes | `#07080a` (already the viewport token). Discord official: `#RRGGBB` or `#RRGGBBAA` only; this is the embed accent. |
| `apple-touch-icon` / favicon | Yes | Square, ≥108 px ([TN3156](https://developer.apple.com/documentation/technotes/tn3156-create-rich-previews-for-messages)). Already present at 180x180. |
| `link rel="canonical"` | Recommended | Same as `og:url` |
| `meta name="robots"` and `X-Robots-Tag` | Yes on share pages | `noindex, nofollow` (Section 1.5) |
| `og:video` | No in v1 | See 1.4 |

Copy limits to use when filling tags (already in `share-card-copy.md`): OG title ≤ 60 characters, OG description ≤ 110. Those are internal limits; they sit inside WhatsApp's "80 will suffice" guidance for description and Discord's 70-byte title / 350-byte description caps.

Default stake language on a public card: "For bragging rights". No currency signs, no amounts, no "winnings" language, no emoji.

**Canonical bet / home / invite preview copy** (v1, required):

- `og:title` / `twitter:title`: `Callit: pick your side` (22 characters, under the 60-character cap).
- `og:description` / `twitter:description`: `Lines on tonight's pickup game. Free to play, no real money.` (61 characters, under the 110-character cap).

The question and sides still appear on the OG image, not in the HTML title. TN3156 prefers the site name in `og:site_name` rather than stuffed into `og:title`; v1 still uses this approved title verbatim, with `og:site_name` = `Callit`.

### 1.2 Per platform

#### iMessage / Apple LinkPresentation — official: [TN3156](https://developer.apple.com/documentation/technotes/tn3156-create-rich-previews-for-messages)

- **Reads:** `og:title`, `og:image`, `og:site_name`, `og:description` (especially for social-style posts), `og:video` or `twitter:player:stream` if you want inline video, `twitter:card` of `summary` or `summary_large_image` for that social case, `apple-touch-icon` / favicon / `<link rel="icon">`.
- **Image / resource limits (Apple, "guidelines only"):** images at least **900 px wide**; images under **150 px** wide may be ignored or treated as icons; icons square and at least **108 px**; the main HTML resource at the shared URL is limited to **1 MB**; total associated resources (icons, images, videos) limited to **10 MB**.
- **Format:** a downloadable image (PNG/JPEG in practice). Video, if any, must be a **directly downloadable, playable file** (example given: MPEG-4). HLS streams require a tap. Embedded HTML players will not play inline.
- **Crawler / UA:** TN3156 tells you to **serve the same metadata to every user agent** and not to require a UA change. **Applebot** (Safari suggestions / Spotlight, not necessarily a paste-into-Messages fetch) is documented separately as containing `Applebot` and `+http://www.apple.com/go/applebot` ([About Applebot](https://support.apple.com/en-us/119829)). The exact User-Agent string used by LinkPresentation when someone pastes a link in Messages is **not specified in TN3156**. Treat "Applebot/LinkPresentation" as a search phrase, not a documented UA. Do not UA-gate preview HTML.
- **JS / redirects:** metadata must be on the linked page. **No JavaScript, no `<meta>` refresh.** HTTP server-side redirects are followed.
- **Auth pages:** still emit meaningful metadata, and **do not leak sensitive content**. Do not let every private URL preview as "Sign in".
- **Caching:** not officially documented as a TTL. Bust by changing the `og:image` URL (version query or content hash). Empirical reports of long iMessage caches are unofficial.
- **Video:** supported via `og:video` pointing at a file. Not a v1 requirement.
- **Pass, once a public host exists:** paste `https://{host}/b/{slug}` into iMessage on a real iPhone; the bubble shows the 1200x630 card, a short title, and the Callit site name, with no stake amount. Apple's "avoid text in preview images" is a guideline; our cards are typographic by design (DIRECTION.md). Product should still confirm the % and title remain legible at about 120 px tall (already a DIRECTION.md test).

#### WhatsApp — official: [Link Previews](https://developers.facebook.com/documentation/business-messaging/whatsapp/link-previews), updated May 21, 2026

- **Reads:** `og:title`, `og:description`, `og:url`, `og:image`. Tags must be in `<head>`, non-empty, within the **first 300 KB of the HTML**.
- **Image:** absolute URL, **under 600 KB**, **300 px wide or more**, aspect **4:1 or less** (width/height). 1200x630 is 1.91:1 and is in range. (Older unofficial posts said "~300 KB / 600 px". Those are **not** the current official numbers. Use 600 KB / 300 px.)
- **Title / description:** title is the unbranded content title, bold, at most 2 lines. Description is smaller, 1–2 lines; "80 characters will suffice."
- **`og:url`:** canonical, no session, no user-identifying query params, no counters.
- **Crawler UA (official):** `WhatsApp/2.x.x.x A|I|N` (Android / iOS / web), for example `WhatsApp/2.22.20.72 A`. HTTP GET. May send `Accept-Language` for the recipient's language.
- **Caching / test:** official test is: compose (do not send) and wait up to 10 seconds for a preview above the composer. If the large preview is missing, check the image rules. No official cache-TTL or debugger. Bust by changing `og:image` (and, unofficially, by appending a query to the **page** URL — do not put tracking params in `og:url`).
- **Pass:** large preview, title, and image; file size of the image URL < 600 KB; 1200x630.

#### Instagram DMs / Messenger / Facebook — official: [Meta Web Crawlers](https://developers.facebook.com/documentation/sharing/webmasters/web-crawlers), [Images in Link Shares](https://developers.facebook.com/documentation/sharing/webmasters/images), [Sharing Debugger](https://developers.facebook.com/tools/debug/)

- Instagram and Messenger shares are fetched by **FacebookExternalHit**, the crawler "for a … website that was shared on one of Meta's family of apps, such as Facebook, Instagram, or Messenger."
- **UA (official):** `facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)` or `facebookexternalhit/1.1`.
- **Reads:** standard OG tags (`og:title`, `og:description`, `og:image`, `og:url`, `og:type`, plus image width/height/type/alt/secure_url).
- **Images:** minimum **200x200**; file **≤ 8 MB**; **at least 1200x630 recommended**, **600x315 minimum** for the large feed image; keep close to **1.91:1**. Crawler accepts **gzip and deflate** only. Properties must appear before the **first 1 MB**. Fetch should complete "within a few seconds." Honor or ignore `Range` headers; official curl:

  `curl -v --compressed -H "Range: bytes=0-524288" -H "Connection: close" -A "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)" "$URL"`

- **Cache / refresh (official):** images are cached **by image URL** — a new image needs a **new URL**. The first share of an uncached URL may have no image unless you pre-cache with the Sharing Debugger, the Graph API scrape, or `og:image:width` / `height`. Updating a URL's image does not automatically refresh old shares.
- **robots.txt:** Meta documents robots.txt for its crawlers and says FacebookExternalHit **might bypass** robots.txt for security/integrity checks. Do not rely on Disallow to hide a share preview, and do not Disallow this UA on `/b/` or `/join/`.
- **Pass:** Sharing Debugger shows the 1200x630 image, title, and description on a first scrape; no 127.0.0.1 in any URL; "Time Scraped" updates after a re-scrape.

#### Discord — official: [Link Previews](https://docs.discord.com/developers/link-previews/overview), [About Discordbot](https://support.discord.com/hc/en-us/articles/42500550752919-About-Discord-Link-Previews-and-the-Discordbot)

- **Reads:** `og:title` / `twitter:title`, `og:description` / `twitter:description`, `og:site_name`, `og:image` (and url/secure_url), `og:image:width`/`height`/`type`/`alt`, `twitter:image`, `twitter:card`, `theme-color`, plus optional `og:video`. Tags from the **server-rendered** HTML only. 2xx, `text/html` (not `Content-Disposition: attachment`), ≤ 5 redirects, ≤ 50 MB, whole fetch including images **≤ 10 seconds**.
- **Layout:** `twitter:card = summary_large_image` is what gives the large image below the text. Without it, one image is a small thumbnail.
- **`theme-color`:** embed accent, `#RRGGBB` or `#RRGGBBAA`. Use `#07080a`.
- **Images:** png, gif, jpg, jpeg, webp, avif. Provide width and height. Relative image URLs must start with `/` (we should still emit absolute `https`).
- **Limits:** title 70 bytes / 3 lines (trimmed); description 350 bytes / 20 lines (trimmed); `og:site_name` 256 characters (**no preview at all** if over); alt 4,096; any URL 2,048.
- **UA (official):** `Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)`. Verify IPs from Discord's published ranges if you allowlist by IP.
- **Cache (official):** "about **30 minutes**." Same URL shows the old card until then. Bust immediately by sharing a new query string such as `?v=2` on the **page** URL. Official staff comment on a 2020 API issue (unofficial as product contract, consistent with the current doc): an embed already posted on a message is not retroactively updated; the unfurl result is cached per unique URL for up to 30 minutes.
- **Test:** [Embed Debugger](https://discord.com/developers/embed-debugger) (HTTP 200 this date; linked from the official Link Previews page).
- **Pass:** debugger and a fresh `?v=` paste show large-image layout, `#07080a` accent, correct title, no localhost.

#### Snapchat — official: [Snapchat Robots](https://developers.snap.com/robots)

- **Reads:** prioritizes `og:title` and `og:image`; falls back to `twitter:title` and `twitter:img:src` (their wording).
- **UA (official):** `Snap URL Preview Service; bot; snapchat; https://developers.snap.com/robots`
- **Cache (official):** **30 minutes** per URL.
- **Image size/format limits:** not specified officially. Use the canonical 1200x630 PNG under 600 KB.
- **Pass:** allow this UA; raw HTML includes `og:title` and `og:image`. Device confirmation is optional for v1.

#### Slack — official: [Slack Robots](https://api.slack.com/robots), [Unfurling links](https://docs.slack.dev/messaging/unfurling-links-in-messages) (api.slack.com currently redirects into docs.slack.dev)

- **Reads:** oEmbed and Twitter Card / Open Graph. If those tags point at an image/video/audio file, Slack fetches the file to check it. Uses HTTP Range requests and "fetches as little of the page as it can."
- **UA (official):** `Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)` for unfurls (not the generic `Slackbot 1.0` kitchen-sink UA).
- **Cache (official):** "cached globally … for around **30 minutes**."
- **robots.txt:** Slack **does not honor robots.txt**. A Disallow will not hide a preview.
- **Custom unfurls** (Slack app, `link_shared` + `chat.unfurl`) are a later integration, not v1.
- **Pass:** curl with the LinkExpanding UA returns 200 and OG tags in the first 512 KB; a Slack paste unfurls after the public host is live.

#### X — official docs are thin on this date

- Current `developer.twitter.com` / `developer.x.com` Cards URLs redirected to [docs.x.com/overview](https://docs.x.com/overview) when fetched this date. Treat image and cache numbers below as **archived official** ([Getting Started, archived 2023](https://web.archive.org/web/2023/https://developer.twitter.com/en/docs/twitter-for-websites/cards/guides/getting-started)) plus Next.js's current build check, not as a live X page.
- **Reads (archived):** `twitter:card`, `twitter:title`, `twitter:description`, `twitter:image`, with OG fallbacks.
- **Card:** `summary_large_image`.
- **Image (archived + Next.js):** Next.js refuses a `twitter-image` file **> 5 MB** and an `opengraph-image` file **> 8 MB** ([opengraph-image convention](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/opengraph-image)). Archived Twitter docs used a 5 MB cap and a ~1.91:1 large card.
- **UA (archived):** `Twitterbot/1.0`. Archived docs said Twitterbot **honors robots.txt** — a `Disallow: /b/` for `*` can produce **no card**. This is the sharpest reason to stop Disallowing share paths.
- **Cache (archived):** often cited as **7 days**. Refresh by changing the URL or (when it existed) the Card Validator. The validator at `cards-dev.twitter.com` may be gone; do not make it a v1 gate.
- **Pass:** curl as Twitterbot returns 200 and tags; `robots.txt` does not Disallow that path to Twitterbot.

#### Telegram — briefly, mostly unofficial

- No public Telegram developer page fetched this date specifies the link-preview tag set, image budget, or cache TTL. Instant View ([instantview.telegram.org](https://instantview.telegram.org/docs/)) is a different product.
- **Empirical / unofficial:** UA strings such as `TelegramBot (like TwitterBot)` are widely logged; people refresh previews with @WebpageBot. Do not treat those as pass criteria. Emit the canonical OG set; allow a User-Agent that contains `TelegramBot`.
- **Pass (weak):** curl with `-A "TelegramBot (like TwitterBot)"` returns 200 and tags. Device confirmation optional.

### 1.3 Crawler allowlist (do not block these)

Allow on share page HTML and on the image URLs. Do not require cookies, logins, or JS. Do not vary metadata by UA ([TN3156](https://developer.apple.com/documentation/technotes/tn3156-create-rich-previews-for-messages)).

| Token to allow | Official source |
| --- | --- |
| `facebookexternalhit` | [Meta Web Crawlers](https://developers.facebook.com/documentation/sharing/webmasters/web-crawlers) |
| `WhatsApp` | [WhatsApp Link Previews](https://developers.facebook.com/documentation/business-messaging/whatsapp/link-previews) |
| `Discordbot` | [Discord support](https://support.discord.com/hc/en-us/articles/42500550752919-About-Discord-Link-Previews-and-the-Discordbot) |
| `Twitterbot` | Archived X Cards docs |
| `Slackbot-LinkExpanding` | [Slack Robots](https://api.slack.com/robots) |
| `TelegramBot` | Unofficial; allow anyway |
| `Applebot` | [About Applebot](https://support.apple.com/en-us/119829) |
| `Snap URL Preview Service` | [Snapchat Robots](https://developers.snap.com/robots) |

Also allow ordinary browser-like GETs: LinkPresentation's UA is unspecified, and a friend opening the link should get the page.

`robots.txt` rules for v1:

- Keep `/welcome`, `/terms`, `/privacy` (and a marketing home, if any) allowed and in the sitemap.
- **Do not Disallow `/b/`, `/join/`, `/u/`, `/wrapped/`, or a future `/s/` share-token path** for `User-agent: *`.
- Keep `/api/` Disallowed except the OG image routes crawlers must fetch (or host images under a path that is allowed, e.g. `/b/[slug]/opengraph-image` which Next.js already serves as a page-adjacent URL).
- Control indexing with `noindex` / `X-Robots-Tag`, not with a crawl Disallow (Section 1.5).

### 1.4 Caching, versioned images, and video

**Bust rule (official across Meta and common everywhere):** cache keys off the **image URL**. When a bet moves from open → locked → settled, or when the visible title/sides/result should change, emit a new `og:image` (for example `/b/{slug}/opengraph-image?v={updatedAt}` or a content hash). Do not reuse the old URL. Keep old images reachable for a while; Meta says existing stories may still point at them ([Images in Link Shares](https://developers.facebook.com/documentation/sharing/webmasters/images)).

| Platform | Official cache note | How to refresh |
| --- | --- | --- |
| Facebook / Instagram / Messenger | Image URL is the cache key; first share may lack an image without width/height or a Debugger scrape | Sharing Debugger re-scrape; Graph API scrape; new image URL |
| WhatsApp | Not documented | Official: compose-to-test. Unofficial: new page or image URL |
| Discord | ~30 minutes per URL; posted message embeds are not retroactively rewritten | New query on the page URL (`?v=2`); Embed Debugger |
| Snapchat | 30 minutes | New URL or wait |
| Slack | ~30 minutes, global | New URL or wait |
| iMessage | Not documented | New `og:image` URL; delete and re-paste (empirical) |
| X | Archived: ~7 days | New URL; Card Validator may be gone |
| Telegram | Unofficial | Unofficial: @WebpageBot |

**Video / rich media:** skip in v1. If we add it later: a short muted MP4 at an `https` `og:video` URL, with `og:image` as the poster, `og:video:type`, and width/height. Apple will autoplay a downloadable MPEG-4 and will not inline an embed page or (without a tap) HLS ([TN3156](https://developer.apple.com/documentation/technotes/tn3156-create-rich-previews-for-messages)). Discord accepts `video/mp4`, `video/webm`, `video/quicktime`, requires `og:image`, and wants `og:type` `video` / `video.*` or `twitter:card=player` ([Link Previews](https://docs.discord.com/developers/link-previews/overview)). Stay inside Apple's 10 MB associated-resource guideline. An interactive iMessage bubble is not `og:video`; that is Section 2.

### 1.5 Privacy rules (non-negotiable)

Share previews are public to anyone who has the URL, and to every crawler that fetches it. Treat every OG image as a press photo.

1. **Public-link enabled.** A bet, rivalry, profile slice, or group invite is previewable only when the creator (or group admin) has turned on a public share link. Private groups default off. Auth-walled HTML is not a preview strategy — crawlers will follow a redirect to `/welcome` and cache "Sign in" ([TN3156](https://developer.apple.com/documentation/technotes/tn3156-create-rich-previews-for-messages)).
2. **Unguessable share token.** Do not treat a sequential id or a short memorable invite (`sundayrun` in seed) as enough. Prefer a high-entropy, rotatable token in the share URL (`/b/{slug}?s={token}` or `/s/{token}`). Today's 7-character slugs (29^7 ≈ 17.2 billion) are a start, not a permission system, and `Math.random()` is not a CSPRNG. Use `crypto` for tokens. Revoke = rotate the token; old previews may linger until caches expire.
3. **`noindex` on share pages.** Set `<meta name="robots" content="noindex, nofollow">` and `X-Robots-Tag: noindex, nofollow`. Keep share URLs out of `sitemap.xml` (already true). Do **not** Disallow the path in `robots.txt` (Section 1.3).
4. **Cards never leak private group data.** No member lists, no "you owe Maya an IOU", no meal IOUs, no points totals, no group names that aren't already in the share, no phone numbers, no emails, no unlisted bet text the creator did not put in the title. DIRECTION.md: amounts never appear on OG or story images; feed and share cards show stake *type* only; default footer is "For bragging rights". **IOU or points amounts may appear on a preview only if** (a) public-link is enabled, (b) the URL has an unguessable share token, (c) the page is `noindex`, **and** (d) the creator opted in to showing that amount. v1 recommendation: **never show amounts on OG**, even then. The current `opengraph-image.tsx` that prints `formatStake(...)` fails this rule.
5. **Invite previews** may show the group name and a member count ("6 friends on Callit"), not the roster or avatars of people who did not agree to be on a public card.
6. **Rivalry previews** may show two monograms, a W-L record, and "Run it back on Callit". No net IOU. Rivalry pages that require login need a separate public share URL, or crawlers will preview the welcome page.
7. **Wrapped** is already a share surface: keep it `noindex`, no currency signs, no amounts, monograms instead of emoji once D8 ships.

### 1.6 Per link type

Use one implementation pattern: `generateMetadata` + colocated `opengraph-image.tsx` (and later a 1080x1920 story image for Web Share files). Image URLs must be absolute via `metadataBase` from `NEXT_PUBLIC_APP_URL`.

**Bet, open (`/b/[slug]`).** Title = `Callit: pick your side`. Description = `Lines on tonight's pickup game. Free to play, no real money.` Image = DIRECTION.md §3.10 OG layout: question, up to three outcome tiles with implied % and American odds, "Pick a side on Callit" + short URL, no amounts, monograms not emoji. `og:url` = `https://{host}/b/{slug}` (token may be required as a query; if so, `og:url` should still be the canonical form you are willing to have cached). Version the image when lines or participants change if we decide the card should show who is in; v1 can omit picker faces until the state is stable.

**Bet, settled / result.** Same path, new `?v=` on the image when `status` becomes SETTLED (or VOID). The HTML title and description stay on the canonical preview copy above. The result line from `share-card-copy.md` ("You called it" / good-sport loss) belongs on the image, still without amounts. Do not advertise a payout.

**Profile (`/u/[username]`).** v1 card: monogram, username, public record (W-L, not bankroll), "On Callit". No recent private bets, no IOU ledger. Only if the user has enabled a public profile link.

**Rivalry.** Need a shareable URL that is not auth-blocked (a tokenized `/r/{token}` or a public flag on `/rivals/{id}`). Card: two monograms, record, optional "New leader", "Run it back on Callit". No amounts, ever (DIRECTION.md §3.10 rivalry card).

**Group invite (`/join/[code]`).** Title = "Join {group name} on Callit". Description = "{n} friends already in" or "You're invited." Image = group name, monogram, CTA. No member names. Code must stay unguessable; allow rotation.

### 1.7 Next.js App Router specifics

- **`generateMetadata`** must run on the server and write tags into the HTML a crawler GETs. It cannot live in a Client Component ([docs](https://nextjs.org/docs/app/api-reference/functions/generate-metadata)). File-based `opengraph-image` **overrides** metadata-object images.
- **Streaming risk:** as of Next.js 15.2, metadata can be **streamed after the initial UI** when the page is dynamic. Crawlers do not execute JS and may parse only the first chunk. QA must `curl` the raw HTML and see the tags without a browser. If they are missing, use a fully buffered share document or otherwise force the tags into the first response. Bet pages today export `dynamic = "force-dynamic"`.
- **`metadataBase`:** set from `NEXT_PUBLIC_APP_URL` in the root layout, and **require that env var in production** (E13). It must be a public `https` origin, no trailing slash, never `127.0.0.1`, never `localhost`. Relative `og:image` paths are composed against this base ([metadataBase](https://nextjs.org/docs/app/api-reference/functions/generate-metadata)). If it is wrong, every crawler caches a dead image.
- **`opengraph-image.tsx` / `ImageResponse`:** import from `next/og`. Export `alt`, `size = { width: 1200, height: 630 }`, `contentType = "image/png"`. Next.js then emits `og:image`, `og:image:type`, width, height, and alt ([convention](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/opengraph-image); [ImageResponse](https://nextjs.org/docs/app/api-reference/functions/image-response)).
- **Runtime:** bet and wrapped images already set `export const runtime = "nodejs"` because they use Prisma. Keep **nodejs** anywhere you read the database or `fs` fonts. The default ImageResponse path is not a Prisma environment. Edge is acceptable only for static marketing cards with inlined fonts.
- **Fonts:** ImageResponse supports `ttf`, `otf`, and `woff` (ttf/otf preferred). Load at module scope, pass a `fonts` array. DIRECTION.md: Geist Sans for text, Archivo `wdth` 75 for scoreboard numerals, no emoji, subset to keep the **500 KB ImageResponse bundle** limit. Satori is flexbox-only; no CSS grid.
- **Cache headers:** default file-convention images are cached unless a request-time API is used. For state-changing bet cards: short CDN TTL (for example `Cache-Control: public, max-age=60, s-maxage=60, stale-while-revalidate=300`) **plus** a versioned URL on state change so Discord/WhatsApp/Meta are not stuck on a 30-minute-to-7-day stale card. Do not send `no-store` on the image if you can version it — Meta wants old URLs to remain valid.
- **Range and compression:** honor `Range` or ignore it and return the full resource; support gzip/deflate (Meta official; Slack uses Range).
- **Timeouts:** Discord 10 s including image measure; Meta "a few seconds." A cold Prisma + ImageResponse on the first crawl must stay under that, or pre-render / warm the image when the share link is created.
- **WhatsApp 600 KB:** measure the generated PNG in QA. If a busy card exceeds 600 KB, flatten, reduce, or serve a JPEG variant for `og:image` (PNG can stay for Twitter/Facebook's larger caps).

---

## 2. Web share versus Friendly Wager's iMessage extension

Friendly Wager's live product is an iMessage app: a two-field bet slip sent as a bubble, accept-or-decline in the thread, declare-and-confirm settlement, and a companion app for records (`competitor-teardown.md`). That is a native **iMessage extension**, not a link preview.

### 2.1 What the web can do

**Web Share API** ([W3C Web Share](https://www.w3.org/TR/web-share/); [MDN `navigator.share`](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share), [`canShare`](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/canShare))

- Must run from a **user gesture** on a secure context (HTTPS, or localhost during dev).
- Payload: `title`, `text`, `url`, and optionally `files` (an array of `File`).
- `ShareBar` today shares `{ title, text, url }` only. DIRECTION.md already specifies files where supported.
- **Files on iOS Safari / Home Screen PWA:** supported in current Safari; confirm with `navigator.canShare({ files })` and fall back to URL-only. Exact first-iOS-version is a caniuse fact, not a W3C requirement — check [caniuse: share files](https://caniuse.com/mdn-api_navigator_share_data_files_parameter) before writing a support footnote in the UI. In a standalone PWA, share should still work when triggered from a tap; verify on a real iPhone (Akhil) because sheet targets (Messages, WhatsApp, Snapchat) vary by OS.
- Practical v1 payload: the canonical URL (so the receiver gets an LP/OG preview) **plus**, when allowed, a 1080x1920 PNG story card as a file (so the sender can post the image itself in chats that do not unfurl well).

**`sms:` / prefilled body**

- `sms:` URIs can open the platform messaging app with a body (`sms:&body=` / `sms:?&body=` — exact form is messy across iOS versions). This is a **prefilled text + URL**, not an iMessage bubble, not a file, and not a guarantee the message goes as iMessage versus SMS. There is no official, supported `imessage:` URL scheme that builds a rich, interactive bubble from a website. Treat this as a fallback for "text a friend the link," not as a Friendly Wager replacement. Mark the exact query syntax as empirical per iOS version.

**Universal Links and App Clips** — official: [Supporting universal links](https://developer.apple.com/documentation/xcode/supporting-universal-links-in-your-app); [App Clip invocations from your website and Messages](https://developer.apple.com/documentation/appclip/supporting-invocations-from-your-website-and-the-messages-app)

- Universal Links need a native app, the Associated Domains entitlement, and `https://{host}/.well-known/apple-app-site-association`. They make `https://{host}/b/{slug}` open the app when installed, and fall back to the web (and its LP preview) when not.
- App Clips can appear in Messages when a matching invocation URL is configured in App Store Connect and the AASA file includes an `appclips` entry. Still a native binary. Not available to a PWA.

### 2.2 What a native iMessage extension gives that the web cannot

Official surface: the [Messages framework](https://developer.apple.com/documentation/messages), [`MSMessagesAppViewController`](https://developer.apple.com/documentation/messages/msmessagesappviewcontroller), [`MSMessage`](https://developer.apple.com/documentation/messages/msmessage) / `MSSession`.

A Messages app can insert an **interactive bubble** into a thread. Using the same `MSSession`, a later `MSMessage` **updates that bubble in place** (pick a side, lock in, settled result) instead of dropping a new link. The compact/expanded app UI can host the slip itself — Friendly Wager's "two fields, like a poll," accept/decline, declare winner — without the recipient leaving Messages or loading your web app. The web cannot do this. LinkPresentation only shows a static title/image/video. `navigator.share` can hand Messages a URL and a PNG, not an `MSMessage`. A PWA cannot register an iMessage extension.

Cost: a shipping iOS app, an Apple Developer Program account, App Store review (and Apple 5.3 gambling rules already covered in `legal-notes.md`), and a companion or standalone Messages target. It is not a Next.js feature.

### 2.3 Closest web approximation

A **rich Link Presentation preview** (canonical tags + 1200x630 card that stays legible at ~120 px) plus a **live-updating, versioned `og:image`** when the bet changes state, plus **Web Share of the URL and a 9:16 PNG**. Receivers who already have the thread open may still see a stale bubble until cache expiry or a new URL (`?v=`). That is the known gap versus in-place `MSMessage` updates. For some chats, the attached story file is more reliable than the unfurl.

### 2.4 Recommendation

**v1 (web / PWA, this year, no native app):**

1. Fix `NEXT_PUBLIC_APP_URL` and privacy (Sections 1.5 and 1.7).
2. Ship the canonical tag set and state-versioned 1200x630 cards for bet, settled, invite, and (if public) profile/rivalry.
3. Share sheet: Copy link, `navigator.share({ title, text, url })`, and `files: [storyPng]` when `canShare` allows. No `sms:` as the primary path.
4. Do not build an iMessage extension, App Clip, or Universal Links until there is a native app.

**Later native path (only after a real iOS app is on the roadmap):**

1. Universal Links so `https://{host}/b/{slug}` opens the bet in-app.
2. An iMessage extension that can create a bet and accept a side **in the thread**, updating the same `MSSession` bubble on lock-in and settle.
3. Optional App Clip on the same HTTPS URLs so a recipient who does not have the app can still pick a side without a full install.
4. Keep the web OG preview as the fallback for WhatsApp, Discord, Android, Slack, and anyone pasting a URL.

Trying to "fake" Friendly Wager with a link and a PNG is fine for v1. Promising in-thread accept buttons from a PWA is not.

---

## 3. QA checklist Product can run

Run against the **public** `https` origin in `NEXT_PUBLIC_APP_URL`, not `127.0.0.1`. Replace `$HOST` and `$BET` (a public-link-enabled bet URL, including token if required). Image URL `$IMG` is the absolute `og:image`.

### 3.1 Host and robots

- [ ] `NEXT_PUBLIC_APP_URL` is `https://…` with no trailing slash and is not localhost or 127.0.0.1.
- [ ] A share link copied from the app starts with that origin. Fail if the UI shows `http://127.0.0.1:3100` or `http://localhost:3000`.
- [ ] `curl -sSf "$HOST/robots.txt"` does **not** Disallow `/b/` or `/join/` for `User-agent: *`. Twitterbot can fetch the bet URL.
- [ ] `$HOST/sitemap.xml` does not list bet, join, rivalry, or wrapped share URLs.

### 3.2 Curl each crawler UA (HTML)

For each UA below, the page URL must be **HTTP 200**, `Content-Type` starts with `text/html`, not an attachment, and the **raw body** (no JS) contains the canonical tags. Follow ≤ 5 redirects; the final URL must still be `https` on `$HOST`.

```bash
UAS=(
  'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'
  'WhatsApp/2.22.20.72 I'
  'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)'
  'Twitterbot/1.0'
  'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)'
  'TelegramBot (like TwitterBot)'
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15 (Applebot/0.1; +http://www.apple.com/go/applebot)'
  'Snap URL Preview Service; bot; snapchat; https://developers.snap.com/robots'
)
for ua in "${UAS[@]}"; do
  curl -sS -D - --compressed --max-time 8 \
    -H "Range: bytes=0-524288" \
    -A "$ua" \
    -o /tmp/lp-body.html \
    "$BET" | head
  # tags must appear in /tmp/lp-body.html
done
```

**Pass criteria for the HTML:**

- [ ] 200 (a 206 is acceptable if you honored Range and the bytes include `<head>`).
- [ ] `og:title`, `og:description`, `og:image`, `og:image:width=1200`, `og:image:height=630`, `og:image:type`, `og:image:alt`, `og:image:secure_url`, `og:url`, `og:type=website`, `og:site_name=Callit`, `twitter:card=summary_large_image`, `theme-color` (`#07080a`).
- [ ] `og:image` and `og:url` are absolute `https` URLs on `$HOST`. Fail on relative paths, `http://`, `127.0.0.1`, `localhost`.
- [ ] `robots` / `X-Robots-Tag` includes `noindex`.
- [ ] `og:title` is exactly `Callit: pick your side`. `og:description` is exactly `Lines on tonight's pickup game. Free to play, no real money.` Title and description contain no currency amounts, no "owe", no member roster, no emoji.
- [ ] Tags sit in the first 300 KB of the file (`wc -c` the prefix before `</head>`).
- [ ] Completes in under 8 seconds from a cold curl (margin under Discord's 10 s and Meta's "few seconds").

Also curl `$HOST/join/$CODE`, a public profile URL, a settled bet, and (if enabled) a rivalry share URL with the same checks.

### 3.3 Image URL

```bash
curl -sS -D - --compressed --max-time 8 -A "facebookexternalhit/1.1" -o /tmp/lp-og.png "$IMG"
file /tmp/lp-og.png
python3 - << 'PY'
from pathlib import Path
import struct
p = Path("/tmp/lp-og.png")
b = p.read_bytes()
assert b[:8] == b"\x89PNG\r\n\x1a\n"
w, h = struct.unpack(">II", b[16:24])
print(w, h, len(b))
assert w == 1200 and h == 630
assert len(b) < 600 * 1024
PY
```

**Pass criteria:**

- [ ] 200, `Content-Type: image/png` (or jpeg if we switch for WhatsApp), no login redirect.
- [ ] Exactly 1200x630 (or, if a JPEG variant is used, still ≥ 600x315 and 1.91:1, and ≥ 900 px wide for Apple).
- [ ] File size **< 600 KB** (WhatsApp official large-preview rule). Also < 5 MB (Twitter/Next.js) and < 8 MB (Facebook/Next.js).
- [ ] The pixels show no stake amount, no currency sign, no IOU figure, no private roster, no emoji. "For bragging rights" or no stake line.
- [ ] After settlement, `$IMG` has a **new** version query or hash; curling the new URL shows the result card; the old URL still returns 200 for a while.

### 3.4 Validator tools

- [ ] [Facebook Sharing Debugger](https://developers.facebook.com/tools/debug/) — scrape `$BET`. Pass: 1200x630 image, correct title/description, canonical `https` URL, no warnings about a missing image or a localhost fetch. Click "Scrape Again" after an image-URL change and confirm the new card. (Requires a Facebook login to operate the tool; Product/Akhil runs this. This research pass did not.)
- [ ] [Discord Embed Debugger](https://discord.com/developers/embed-debugger) — Pass: `summary_large_image` layout, theme color `#07080a`, site name Callit, large image. After a tag change, only a new `?v=` is guaranteed to show immediately (30-minute cache).
- [ ] [opengraph.xyz](https://www.opengraph.xyz/) or an equivalent third-party parser — **unofficial**, useful as a second pair of eyes, not a gate. Pass: it sees the same tags curl saw.
- [ ] X Card Validator — **do not gate on this**; the docs URL redirected to a generic overview this date.
- [ ] WhatsApp: on a real phone, paste `$BET` into the composer and wait ≤ 10 s (official test). Pass: large preview, correct title, image visible. Do not send the message to a stranger; a composer preview or a message to Akhil's own device is enough.
- [ ] iMessage, **Akhil, real device:** paste `$BET` into a thread with himself or a willing teammate. Pass: rich bubble with the 1200x630 card, short title, Callit as the site, no amounts, typography legible at preview size. Repeat after settlement with a new image version (or a `?v=` link) and confirm the card can update; if iMessage shows the old image, that is a known cache issue — re-paste the versioned URL. This step is Product's, not this research pass.

### 3.5 Privacy and share-sheet

- [ ] A bet with public-link **off** does not emit a useful public card (404, or a generic "This bet is private on Callit" card with no title/sides/amounts). It never dumps the private prompt into `og:title`.
- [ ] A group invite card has the group name and maybe a count, not the member list that `join/[code]/page.tsx` currently renders in HTML.
- [ ] `navigator.share` is only invoked from a tap. On an iPhone Safari or Home Screen PWA: URL-only share succeeds; if `canShare({ files })` is true, the 9:16 PNG is included and opens the share sheet.
- [ ] Web Share is a no-op fallback to Copy on browsers without the API.

### 3.6 Failure examples (automatic fail)

- Any tag or image URL contains `127.0.0.1`, `localhost`, or `http://` on a production host.
- WhatsApp shows only a small preview and the PNG is ≥ 600 KB.
- Twitterbot receives `403`/`robots.txt` Disallow and no card.
- OG image shows an IOU figure, an "owes" line, emoji, or a private roster.
- Crawler gets the welcome/sign-in page as the preview for a rivalry or bet.
- First Facebook share has a blank image because width/height were omitted and the Debugger was never run.

---

## Source index

Fetched or opened on Friday, November 13, 2026, America/New_York:

- [Open Graph protocol](https://ogp.me/)
- [Meta Web Crawlers](https://developers.facebook.com/documentation/sharing/webmasters/web-crawlers) (updated May 21, 2026)
- [Images in Link Shares](https://developers.facebook.com/documentation/sharing/webmasters/images) (updated June 30, 2026)
- [Sharing Debugger](https://developers.facebook.com/tools/debug/)
- [WhatsApp Link Previews](https://developers.facebook.com/documentation/business-messaging/whatsapp/link-previews) (updated May 21, 2026)
- [TN3156: Create rich previews for Messages](https://developer.apple.com/documentation/technotes/tn3156-create-rich-previews-for-messages)
- [About Applebot](https://support.apple.com/en-us/119829)
- [Messages framework](https://developer.apple.com/documentation/messages), [MSMessage](https://developer.apple.com/documentation/messages/msmessage)
- [Supporting universal links](https://developer.apple.com/documentation/xcode/supporting-universal-links-in-your-app)
- [App Clip invocations from your website and Messages](https://developer.apple.com/documentation/appclip/supporting-invocations-from-your-website-and-the-messages-app)
- [Discord Link Previews](https://docs.discord.com/developers/link-previews/overview)
- [About Discord Link Previews and the Discordbot](https://support.discord.com/hc/en-us/articles/42500550752919-About-Discord-Link-Previews-and-the-Discordbot)
- [Discord Embed Debugger](https://discord.com/developers/embed-debugger)
- [Slack Robots](https://api.slack.com/robots)
- [Unfurling links in messages](https://docs.slack.dev/messaging/unfurling-links-in-messages)
- [Snapchat Robots](https://developers.snap.com/robots)
- [Next.js generateMetadata / metadataBase](https://nextjs.org/docs/app/api-reference/functions/generate-metadata)
- [Next.js opengraph-image](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/opengraph-image)
- [Next.js ImageResponse](https://nextjs.org/docs/app/api-reference/functions/image-response)
- [W3C Web Share](https://www.w3.org/TR/web-share/), [MDN navigator.share](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share)
- Archived X Cards getting-started (2023): [web.archive.org](https://web.archive.org/web/2023/https://developer.twitter.com/en/docs/twitter-for-websites/cards/guides/getting-started)
- Internal: `app/layout.tsx`, `lib/url.ts`, `app/b/[slug]/page.tsx`, `app/b/[slug]/opengraph-image.tsx`, `app/robots.ts`, `components/ShareBar.tsx`, `team/design/DIRECTION.md` §3.10, `team/STATUS.md`, `team/research/share-card-copy.md`, `team/research/competitor-teardown.md`
