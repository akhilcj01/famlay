// QR matrix to one SVG path, computed locally with the `qrcode` package: no network call, no canvas.
// Pure, so it runs on the server and in client components alike. Tested in tests/invite-link.test.ts.
import QRCode from "qrcode";

/** Light modules around the code. The spec minimum is 4; scanners lose the finder patterns below that. */
export const QR_QUIET = 4;

export type QrPath = {
  /** Modules per side, without the quiet zone. */
  modules: number;
  /** viewBox side: modules plus the quiet zone on both edges. */
  size: number;
  /** One path of 1-module-high runs, in module units. */
  d: string;
};

/** Error correction M (15%): the best trade for a short URL shown on a phone at arm's length. */
export function qrPath(text: string): QrPath {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
  const n = modules.size;
  let d = "";
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!modules.data[y * n + x]) continue;
      let w = 1;
      while (x + w < n && modules.data[y * n + x + w]) w++;
      d += `M${x + QR_QUIET} ${y + QR_QUIET}h${w}v1h-${w}z`;
      x += w;
    }
  }
  return { modules: n, size: n + QR_QUIET * 2, d };
}
