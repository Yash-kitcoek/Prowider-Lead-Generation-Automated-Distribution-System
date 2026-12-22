import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { allocateLead } from "./allocation/allocate";
import { audit } from "./audit";
import { prisma } from "./db";
import { AppError } from "./errors";
import { maskMobile, normalizeMobile } from "./phone";
import type { LeadInput } from "./validation";

type Options = { actor?: string; isSynthetic?: boolean; simulateNotificationFailure?: boolean };

/** Saves the enquiry first, then allocates, so a failed allocation can never lose it. */
export async function submitLead(input: LeadInput, options: Options = {}) {
  const lead = await createLead(input, options);
  return { leadId: lead.id, ...(await allocateLead(lead.id, options)) };
}

export async function createLead(input: LeadInput, { actor = "public", isSynthetic = false }: Options = {}) {
  const mobileNormalized = normalizeMobile(input.mobile);
  if (!mobileNormalized) throw new AppError("VALIDATION_ERROR", "Enter a valid mobile number");
  try {
    return await prisma.$transaction(async (tx) => {
      const lead = await tx.lead.create({
        data: {
          customerName: input.customerName,
          mobileNormalized,
          mobileDisplay: input.mobile,
          city: input.city,
          description: input.description,
          serviceId: input.serviceId,
          isSynthetic,
        },
        select: { id: true },
      });
      await audit(tx, actor, "lead.created", "Lead", lead.id, {
        serviceId: input.serviceId,
        mobile: maskMobile(mobileNormalized),
      });
      return lead;
    });
  } catch (error) {
    // UNIQUE (mobileNormalized, serviceId) decides, even for simultaneous submissions.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new AppError("DUPLICATE_ENQUIRY", "You have already requested this service with this mobile number.");
    }
    throw error;
  }
}
