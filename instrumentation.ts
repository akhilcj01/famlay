export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { env } = await import("./lib/env");
    env(); // throws with a readable message if the environment is misconfigured
    if (process.env.NODE_ENV !== "production") {
      const { startDevNotificationLoop } = await import("./lib/notify-dev-loop");
      startDevNotificationLoop();
    }
  }
}
