/**
 * Dev only: run the notification sender every 30 s inside `next dev`, so the outbox drains without
 * a cron. Production uses /api/cron/notifications (Bearer CRON_SECRET). One loop per process, even
 * across HMR re-registers; a run never overlaps the previous one.
 */
const INTERVAL_MS = 30_000;
const g = globalThis as unknown as { __callitNotifyLoop?: ReturnType<typeof setInterval> };

export function startDevNotificationLoop() {
  if (process.env.NODE_ENV === "production" || process.env.VITEST || g.__callitNotifyLoop) return;
  let running = false;
  g.__callitNotifyLoop = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const [{ prisma }, { runNotificationSender }] = await Promise.all([import("./db"), import("./notify-send")]);
      await runNotificationSender(prisma);
    } catch (e) {
      console.warn("[callit:notify] dev sender run failed:", e instanceof Error ? e.message : String(e));
    } finally {
      running = false;
    }
  }, INTERVAL_MS);
  g.__callitNotifyLoop.unref?.();
}
