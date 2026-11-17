"use client";

import { CircleHalfIcon } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { shortPath } from "@/lib/invite-link";
import { qrPath } from "@/lib/qr";
import { cn } from "@/lib/util";

/**
 * A QR code for an absolute URL, drawn as one inline SVG path from a matrix computed locally
 * (lib/qr.ts, the `qrcode` package): no third-party request ever sees the link.
 *
 * In the app's look: ink modules on the `bg` canvas, a 4 module quiet zone, one radius-14 object,
 * the link's short path under it. Ink on bg is 17:1, and current iOS and Android cameras read a
 * light-on-dark code, but a few older scanners only read dark-on-light: "Flip colors" swaps the two.
 * Never narrower than 220px, so a module stays about 6px or more for a join or bet link.
 */
export function InviteQR({ url, label, className }: { url: string; /** what the code opens, for screen readers */ label: string; className?: string }) {
  const qr = useMemo(() => qrPath(url), [url]);
  const [flipped, setFlipped] = useState(false);
  return (
    <figure className={cn("w-full min-w-[220px] max-w-[320px]", className)} data-invite-qr>
      <div className={cn("overflow-hidden rounded-[14px] border", flipped ? "border-ink" : "border-line")}>
        <svg viewBox={`0 0 ${qr.size} ${qr.size}`} role="img" aria-label={`QR code: ${label}`} shapeRendering="crispEdges" className="block h-auto w-full">
          <rect width={qr.size} height={qr.size} fill={flipped ? "var(--color-ink)" : "var(--color-bg)"} />
          <path d={qr.d} fill={flipped ? "var(--color-bg)" : "var(--color-ink)"} />
        </svg>
      </div>
      <figcaption className="flex items-center justify-between gap-3">
        <span className="num min-w-0 truncate text-[13px] text-ink-3">{shortPath(url)}</span>
        <button type="button" onClick={() => setFlipped((f) => !f)} aria-pressed={flipped} title="Not scanning? Flip the colors." className="press inline-flex min-h-11 shrink-0 items-center gap-1.5 text-[13px] text-ink-3 hover:text-ink">
          <CircleHalfIcon size={14} aria-hidden />
          Flip colors
        </button>
      </figcaption>
    </figure>
  );
}
