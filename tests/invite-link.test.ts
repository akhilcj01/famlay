import { describe, expect, it } from "vitest";
import QRCode from "qrcode";
import { INVITE_TEXT, inviteGroupName, inviteMessage, isAppleMessages, shortPath, smsHref } from "@/lib/invite-link";
import { qrPath } from "@/lib/qr";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const PIXEL = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";

describe("smsHref", () => {
  it("uses the & separator on iOS and ? everywhere else", () => {
    expect(smsHref("hi", IPHONE)).toBe("sms:&body=hi");
    expect(smsHref("hi", PIXEL)).toBe("sms:?body=hi");
    expect(smsHref("hi")).toBe("sms:?body=hi");
    expect(isAppleMessages(IPHONE)).toBe(true);
    expect(isAppleMessages(PIXEL)).toBe(false);
  });

  it("percent-encodes the body, link included", () => {
    const href = smsHref(inviteMessage("https://callit.app/join/abc123?x=1&y=2"), PIXEL);
    expect(href).toBe(`sms:?body=${encodeURIComponent(`${INVITE_TEXT} https://callit.app/join/abc123?x=1&y=2`)}`);
    expect(href).not.toMatch(/[ +]/);
    expect(href.match(/&/g)).toBeNull();
  });
});

describe("shortPath", () => {
  it("drops the origin, the query and the hash", () => {
    expect(shortPath("https://callit.app/join/abc123")).toBe("/join/abc123");
    expect(shortPath("http://localhost:3000/b/x7k2?s=tok&i=AJ#top")).toBe("/b/x7k2");
    expect(shortPath("https://callit.app")).toBe("/");
    expect(shortPath("/join/abc")).toBe("/join/abc");
  });
});

describe("inviteGroupName", () => {
  it("fits the 40 character group name cap", () => {
    expect(inviteGroupName("AJ")).toBe("AJ's friends");
    expect(inviteGroupName("x".repeat(60)).length).toBeLessThanOrEqual(40);
  });
});

describe("qrPath", () => {
  it("draws every dark module once, inside a 4 module quiet zone, at error correction M", () => {
    const url = "https://callit.app/join/abc12345";
    const qr = qrPath(url);
    const ref = QRCode.create(url, { errorCorrectionLevel: "M" });
    expect(qr.modules).toBe(ref.modules.size);
    expect(qr.size).toBe(ref.modules.size + 8);
    const dark = ref.modules.data.reduce((n: number, v: number) => n + (v ? 1 : 0), 0);
    // Runs are "M x y h w": the widths add up to the dark module count.
    const widths = [...qr.d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)].map((m) => ({ x: +m[1], y: +m[2], w: +m[3] }));
    expect(widths.reduce((n, r) => n + r.w, 0)).toBe(dark);
    for (const r of widths) {
      expect(r.x).toBeGreaterThanOrEqual(4);
      expect(r.y).toBeGreaterThanOrEqual(4);
      expect(r.x + r.w).toBeLessThanOrEqual(qr.size - 4);
    }
  });
});
