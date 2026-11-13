/**
 * Client-safe platform rules for Web Push (notification-catalog.md, "Web push feasibility").
 * iOS/iPadOS 16.4+ delivers web push only to a Home Screen web app (display-mode standalone);
 * a Safari tab gets in-app only.
 */

/** iPhone / iPod / iPad, including iPadOS 13+ which reports a Mac UA (pass navigator.maxTouchPoints). */
export function isIosUserAgent(ua: string | null | undefined, maxTouchPoints = 0): boolean {
  if (!ua) return false;
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  return /Macintosh/i.test(ua) && maxTouchPoints > 1;
}

/** May this device hold a push subscription? iOS only as an installed Home Screen web app. */
export function pushAllowedOn(device: { ios: boolean; standalone: boolean }): boolean {
  return !device.ios || device.standalone;
}
