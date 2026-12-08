import { NextRequest } from "next/server";
import { json } from "@local/lib/http";
import { requireLocalCronAuth } from "@local/lib/cron-auth";
import { runLocalSubscriptionAutoUpdateJob } from "@local/lib/subscription-auto-update-job";
import { JobLeaseLostError } from "@local/lib/job-lease";

export async function POST(request: NextRequest) {
  const authError = requireLocalCronAuth(request);
  if (authError) return authError;

  try {
    return json(await runLocalSubscriptionAutoUpdateJob());
  } catch (error) {
    if (error instanceof JobLeaseLostError) {
      return json({ error: "Local subscription update lease lost.", code: "JOB_LEASE_LOST" }, 503);
    }
    throw error;
  }
}
