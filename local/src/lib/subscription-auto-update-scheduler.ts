import { runLocalSubscriptionAutoUpdateJob } from "./subscription-auto-update-job";

const INITIAL_DELAY_MS = 30_000;
const POLL_INTERVAL_MS = 60_000;
type Scheduler = { stop: () => void };
const runtime = globalThis as typeof globalThis & { subboostSubscriptionScheduler?: Scheduler };

export function startLocalSubscriptionAutoUpdateScheduler(): Scheduler {
  if (runtime.subboostSubscriptionScheduler) return runtime.subboostSubscriptionScheduler;

  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  const schedule = (delay: number) => {
    timer = setTimeout(() => { void tick(); }, delay);
    timer.unref?.();
  };
  const tick = async () => {
    try {
      const result = await runLocalSubscriptionAutoUpdateJob();
      console.info("[local-subscription-scheduler] completed", "results" in result
        ? { ...result.results, errors: result.results.errors.length }
        : { skipped: true, reason: result.reason });
    } catch (error) {
      // Avoid logging upstream URLs or credentials from an unexpected exception.
      console.error("[local-subscription-scheduler] failed", {
        errorType: error instanceof Error ? error.name : "UnknownError",
      });
    } finally {
      if (!stopped) schedule(POLL_INTERVAL_MS);
    }
  };
  const scheduler: Scheduler = {
    stop() {
      stopped = true;
      clearTimeout(timer);
      if (runtime.subboostSubscriptionScheduler === scheduler) delete runtime.subboostSubscriptionScheduler;
    },
  };
  runtime.subboostSubscriptionScheduler = scheduler;
  schedule(INITIAL_DELAY_MS);
  console.info("[local-subscription-scheduler] started", { pollIntervalSeconds: POLL_INTERVAL_MS / 1000 });
  return scheduler;
}
