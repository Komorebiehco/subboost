export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production"
    || process.env.NEXT_PHASE === "phase-production-build"
    || process.env.LOCAL_SUBSCRIPTION_SCHEDULER === "false") return;

  const { startLocalSubscriptionAutoUpdateScheduler } = await import("./src/lib/subscription-auto-update-scheduler");
  startLocalSubscriptionAutoUpdateScheduler();
}
