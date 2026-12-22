/** Plain wording for the reasons a lead can be waiting. */
export const REASONS: Record<string, string> = {
  MANDATORY_PROVIDER_INACTIVE: "A required provider is inactive",
  MANDATORY_PROVIDER_SUBSCRIPTION_INACTIVE: "A required provider has no active subscription",
  MANDATORY_PROVIDER_QUOTA_EXHAUSTED: "A required provider has used its monthly quota",
  INSUFFICIENT_ELIGIBLE_PROVIDERS: "Not enough optional providers are available",
  ALLOCATION_ERROR: "Allocation failed and can be retried",
  NOT_YET_ALLOCATED: "Allocation has not run yet",
};
