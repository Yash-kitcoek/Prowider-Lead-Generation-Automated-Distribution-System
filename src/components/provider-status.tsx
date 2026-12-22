import type { DashboardSnapshot } from "@/lib/dashboard";
import { Badge } from "./ui";

type Provider = Omit<DashboardSnapshot["providers"][number], "leads">;

export function ProviderBadges({ provider }: { provider: Provider }) {
  const { isActive, subscriptionStatus } = provider;
  return (
    <span className="flex flex-wrap gap-1">
      <Badge tone={isActive ? "good" : "bad"}>{isActive ? "Active" : "Inactive"}</Badge>
      <Badge tone={subscriptionStatus === "ACTIVE" ? "good" : "bad"}>
        Subscription {subscriptionStatus.toLowerCase()}
      </Badge>
    </span>
  );
}

export function QuotaMeter({ provider: { name, quota } }: { provider: Provider }) {
  if (!quota) return <p className="text-sm text-slate-600">No quota period yet</p>;
  const { used, limit, remaining, periodEnd } = quota;
  return (
    <div className="space-y-1 text-sm">
      <div className="flex justify-between gap-2">
        <span>
          {used} of {limit} leads used
        </span>
        <span className="font-medium">{remaining} left</span>
      </div>
      <div
        role="meter"
        aria-label={`${name} quota used`}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={used}
        className="h-2 overflow-hidden rounded bg-slate-200"
      >
        <div className={`h-full ${remaining === 0 ? "bg-red-700" : "bg-teal-700"}`} style={{ width: `${(used / limit) * 100}%` }} />
      </div>
      <p className="text-xs text-slate-600">Period ends {new Date(periodEnd).toLocaleDateString("en-IN", { dateStyle: "medium" })}</p>
    </div>
  );
}
