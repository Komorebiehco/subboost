import { runLocalSubscriptionAutoUpdateCron } from "./auto-update-service";
import {
  acquireLocalJobLease,
  releaseLocalJobLease,
  startLocalJobLeaseHeartbeat,
  type LocalJobLease,
} from "./job-lease";

const LEASE_NAME = "local-subscription-auto-update";
const LEASE_MS = 5 * 60 * 1000;
const HEARTBEAT_MS = 60 * 1000;

export async function runLocalSubscriptionAutoUpdateJob() {
  let lease: LocalJobLease | null = null;
  let heartbeat: ReturnType<typeof startLocalJobLeaseHeartbeat> | null = null;
  try {
    lease = await acquireLocalJobLease({ name: LEASE_NAME, leaseMs: LEASE_MS });
    if (!lease) return { success: true as const, skipped: true as const, reason: "already_running" as const };

    heartbeat = startLocalJobLeaseHeartbeat({ lease, leaseMs: LEASE_MS, intervalMs: HEARTBEAT_MS });
    const summary = await runLocalSubscriptionAutoUpdateCron(new Date(), {
      assertLease: heartbeat.assertOwned,
    });
    return { success: true as const, ...summary, timestamp: new Date().toISOString() };
  } finally {
    await heartbeat?.stop();
    if (lease) await releaseLocalJobLease(lease).catch(() => undefined);
  }
}
