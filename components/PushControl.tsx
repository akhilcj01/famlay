"use client";

import { BellSimpleIcon, BellSimpleSlashIcon, ExportIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { isIosUserAgent, pushAllowedOn } from "@/lib/push-platform";

type State = "checking" | "unsupported" | "ios-tab" | "denied" | "off" | "on" | "busy";

function deviceInfo() {
  const ios = isIosUserAgent(navigator.userAgent, navigator.maxTouchPoints ?? 0);
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return { ios, standalone };
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration() {
  await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}

/**
 * Push opt-in for the inbox (notification-catalog.md). Permission is only requested from this
 * button, never on load, and never re-prompted after a denial. On iOS in a Safari tab, web push is
 * impossible (16.4 rule), so it shows a quiet "Add to Home Screen" hint instead of a button.
 */
export function PushControl({ publicKey }: { publicKey: string | null }) {
  const [state, setState] = useState<State>("checking");
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    const { ios, standalone } = deviceInfo();
    if (!pushAllowedOn({ ios, standalone })) return setState("ios-tab");
    if (!publicKey || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setState("unsupported");
    if (Notification.permission === "denied") return setState("denied");
    navigator.serviceWorker
      .getRegistration()
      .then((r) => r?.pushManager.getSubscription())
      .then((s) => setState(s && Notification.permission === "granted" ? "on" : "off"))
      .catch(() => setState("off"));
  }, [publicKey]);

  async function turnOn() {
    if (!publicKey) return;
    setState("busy");
    setNote(null);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState(perm === "denied" ? "denied" : "off");
      const reg = await registration();
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
      const { ios, standalone } = deviceInfo();
      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subscription: sub.toJSON(), standalone, ios, tz: Intl.DateTimeFormat().resolvedOptions().timeZone }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; inAppOnly?: boolean; error?: string };
      if (body.inAppOnly) {
        await sub.unsubscribe().catch(() => {});
        return setState("ios-tab");
      }
      if (!res.ok || !body.ok) throw new Error(body.error ?? "Could not turn on pings");
      setState("on");
    } catch (e) {
      setNote(e instanceof Error && e.message.length < 80 ? e.message : "Could not turn on pings. Try again.");
      setState("off");
    }
  }

  async function turnOff() {
    setState("busy");
    try {
      const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push/subscribe", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
        await sub.unsubscribe().catch(() => {});
      }
    } finally {
      setState("off");
    }
  }

  if (state === "checking" || state === "unsupported") return null;

  if (state === "ios-tab")
    return (
      <p data-push-hint className="mt-3 flex items-start gap-2 text-label text-ink-3">
        <ExportIcon size={16} className="mt-px shrink-0" aria-hidden />
        <span>Add to Home Screen to get alerts. In Safari, tap Share, then Add to Home Screen, and open Callit from there.</span>
      </p>
    );

  if (state === "denied")
    return (
      <p className="mt-3 flex items-start gap-2 text-label text-ink-3">
        <BellSimpleSlashIcon size={16} className="mt-px shrink-0" aria-hidden />
        <span>Pings are blocked for Callit in this browser&apos;s settings. Everything still lands here.</span>
      </p>
    );

  return (
    <div className="mt-3 flex items-center justify-between gap-3 rounded-[10px] border border-line bg-panel px-3.5 py-3">
      <p className="min-w-0 text-label text-ink-2">
        {state === "on" ? "Pings are on for this device. Quiet 10 PM to 8 AM." : "Get a ping when someone takes the other side or invites you to a bet."}
        {note && <span className="mt-1 block text-no">{note}</span>}
      </p>
      {state === "on" ? (
        <button type="button" onClick={turnOff} className="press h-9 shrink-0 rounded-[10px] px-3 text-label font-semibold text-ink-2 hover:text-ink">
          Turn off
        </button>
      ) : (
        <button
          type="button"
          onClick={turnOn}
          disabled={state === "busy"}
          className="press flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] bg-ink px-3 text-label font-semibold text-bg disabled:opacity-60"
        >
          <BellSimpleIcon size={16} weight="bold" aria-hidden />
          Turn on pings
        </button>
      )}
    </div>
  );
}
