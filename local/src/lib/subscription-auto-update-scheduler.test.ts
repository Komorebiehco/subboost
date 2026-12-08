import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startLocalSubscriptionAutoUpdateScheduler } from "./subscription-auto-update-scheduler";
import { runLocalSubscriptionAutoUpdateJob } from "./subscription-auto-update-job";

vi.mock("./subscription-auto-update-job", () => ({ runLocalSubscriptionAutoUpdateJob: vi.fn() }));

let scheduler: ReturnType<typeof startLocalSubscriptionAutoUpdateScheduler> | undefined;
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.mocked(runLocalSubscriptionAutoUpdateJob).mockResolvedValue({
    success: true, skipped: true, reason: "already_running",
  });
});
afterEach(() => {
  scheduler?.stop();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("local subscription scheduler", () => {
  it("starts once, delays the first run, then polls without requiring a web request", async () => {
    scheduler = startLocalSubscriptionAutoUpdateScheduler();
    expect(startLocalSubscriptionAutoUpdateScheduler()).toBe(scheduler);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(runLocalSubscriptionAutoUpdateJob).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(runLocalSubscriptionAutoUpdateJob).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runLocalSubscriptionAutoUpdateJob).toHaveBeenCalledTimes(2);
  });

  it("does not overlap slow refreshes and stops without rescheduling an in-flight run", async () => {
    let finish!: () => void;
    vi.mocked(runLocalSubscriptionAutoUpdateJob).mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ success: true, skipped: true, reason: "already_running" });
    }));
    scheduler = startLocalSubscriptionAutoUpdateScheduler();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(runLocalSubscriptionAutoUpdateJob).toHaveBeenCalledTimes(1);
    scheduler.stop();
    finish();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(runLocalSubscriptionAutoUpdateJob).toHaveBeenCalledTimes(1);
  });

  it("recovers from a failed cycle without leaking the error message", async () => {
    vi.mocked(runLocalSubscriptionAutoUpdateJob).mockRejectedValueOnce(new Error("private upstream URL"));
    scheduler = startLocalSubscriptionAutoUpdateScheduler();
    await vi.advanceTimersByTimeAsync(90_000);
    expect(runLocalSubscriptionAutoUpdateJob).toHaveBeenCalledTimes(2);
    expect(console.error).toHaveBeenCalledWith("[local-subscription-scheduler] failed", { errorType: "Error" });
  });

  it("reports successful and skipped counts without logging subscription details", async () => {
    vi.mocked(runLocalSubscriptionAutoUpdateJob).mockResolvedValueOnce({
      success: true, timestamp: new Date().toISOString(), results: { total: 2, updated: 1, skipped: 1, failed: 0, errors: [] },
      updatedSubscriptions: [], failedSubscriptions: [], updatedUsers: [], topHosts: [],
    });
    scheduler = startLocalSubscriptionAutoUpdateScheduler();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(console.info).toHaveBeenCalledWith("[local-subscription-scheduler] completed",
      { total: 2, updated: 1, skipped: 1, failed: 0, errors: 0 });
  });
});
