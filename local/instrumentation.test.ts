import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { register } from "./instrumentation";
import { startLocalSubscriptionAutoUpdateScheduler } from "./src/lib/subscription-auto-update-scheduler";

vi.mock("./src/lib/subscription-auto-update-scheduler", () => ({ startLocalSubscriptionAutoUpdateScheduler: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("NEXT_PHASE", "phase-production-server");
  vi.stubEnv("LOCAL_SUBSCRIPTION_SCHEDULER", "");
});
afterEach(() => vi.unstubAllEnvs());

it("starts the automatic scheduler in the production Node server", async () => {
  await register();
  expect(startLocalSubscriptionAutoUpdateScheduler).toHaveBeenCalledOnce();
});

it.each([
  ["NEXT_RUNTIME", "edge"], ["NODE_ENV", "development"],
  ["NEXT_PHASE", "phase-production-build"], ["LOCAL_SUBSCRIPTION_SCHEDULER", "false"],
])("does not start with %s=%s", async (key, value) => {
  vi.stubEnv(key, value);
  await register();
  expect(startLocalSubscriptionAutoUpdateScheduler).not.toHaveBeenCalled();
});
