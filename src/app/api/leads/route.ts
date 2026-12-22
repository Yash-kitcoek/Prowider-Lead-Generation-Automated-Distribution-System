import { after } from "next/server";
import { ok, readBody, route } from "@/lib/http";
import { submitLead } from "@/lib/leads";
import { processOutbox } from "@/lib/notifications/outbox";
import { enforceRateLimit } from "@/lib/rate-limit";
import { leadSchema } from "@/lib/validation";

export const POST = route(async (request) => {
  await enforceRateLimit(request, "lead", 60);
  const result = await submitLead(await readBody(request, leadSchema));
  // Runs after the response is sent; a failed delivery stays in the outbox.
  after(() => processOutbox());
  return ok(result, 201);
});
