"use client";

import { useState } from "react";
import type { InvariantReport } from "@/lib/dashboard";
import type { TestToolsState } from "@/lib/test-tools";
import { api, errorMessage } from "./api-client";
import { REASONS } from "./labels";
import { ProviderBadges, QuotaMeter } from "./provider-status";
import { Alert, Badge, Button, Card, Field, inputClass, Loading } from "./ui";
import { usePolling } from "./use-polling";

type BatchResult = {
  passed: boolean;
  created: number;
  rejectedAsDuplicate: number;
  results: {
    request: number;
    serviceId: number;
    httpStatus: number;
    leadId?: string;
    status?: string;
    providerIds?: number[];
    pendingReason?: string;
    error?: string;
  }[];
  invariants: InvariantReport;
};
type Outcome = { title: string; tone: "good" | "bad" | "neutral"; detail: unknown; batch?: BatchResult };

export function TestTools() {
  const state = usePolling<TestToolsState>("/api/test-tools/state");
  const invariants = usePolling<InvariantReport>("/api/test-tools/invariants");
  const [service, setService] = useState("mixed");
  const [failNotifications, setFailNotifications] = useState(false);
  const [providerId, setProviderId] = useState(1);
  const [running, setRunning] = useState("");
  const [outcome, setOutcome] = useState<Outcome>();

  async function run(title: string, path: string, body: object) {
    setRunning(title);
    setOutcome(undefined);
    try {
      const detail = await api<BatchResult | object>(`/api/${path}`, body);
      const batch = "results" in detail && "invariants" in detail ? detail : undefined;
      setOutcome({ title, detail, batch, tone: batch ? (batch.passed ? "good" : "bad") : "neutral" });
    } catch (error) {
      setOutcome({ title, detail: errorMessage(error), tone: "bad" });
    } finally {
      setRunning("");
      state.refresh();
      invariants.refresh();
    }
  }

  const action = (title: string, path: string, body: object, variant: "primary" | "secondary" = "secondary") => (
    <Button key={title} variant={variant} disabled={!!running} onClick={() => run(title, path, body)}>
      {title}
    </Button>
  );
  const batch = (title: string, count: number, duplicates = false) =>
    action(title, "test-tools/generate-batch", {
      count,
      duplicates,
      service: service === "mixed" ? service : Number(service),
      simulateNotificationFailure: failNotifications,
    });
  const webhook = (title: string, mode: string) => action(title, "test-tools/simulate-webhook", { providerId, mode });

  const provider = state.data?.providers.find(({ id }) => id === providerId);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-4">
          <h2 className="font-semibold">Generate leads</h2>
          <Field id="batch-service" label="Service">
            <select id="batch-service" value={service} onChange={(event) => setService(event.target.value)} className={inputClass}>
              <option value="mixed">Mixed (1, 2, 3 in turn)</option>
              {[1, 2, 3].map((id) => (
                <option key={id} value={id}>
                  Service {id}
                </option>
              ))}
            </select>
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={failNotifications} onChange={(event) => setFailNotifications(event.target.checked)} />
            Make their notifications fail
          </label>
          <div className="flex flex-wrap gap-2">
            {batch("1 lead", 1)}
            {batch("10 at once", 10)}
            {batch("20 at once", 20)}
            {batch("10 duplicates at once", 10, true)}
          </div>
        </Card>

        <Card className="space-y-4">
          <h2 className="font-semibold">Payments and provider state</h2>
          <Field id="provider" label="Provider">
            <select id="provider" value={providerId} onChange={(event) => setProviderId(Number(event.target.value))} className={inputClass}>
              {[1, 2, 3, 4, 5, 6, 7, 8].map((id) => (
                <option key={id} value={id}>
                  Provider {id}
                </option>
              ))}
            </select>
          </Field>
          <div className="flex flex-wrap gap-2">
            {action("Request subscription only", "subscribe", { providerId, plan: "MONTHLY" })}
            {webhook("Successful payment", "success")}
            {webhook("Failed payment", "failed")}
            {webhook("Duplicate webhook", "duplicate")}
            {webhook("Invalid signature", "invalid-signature")}
          </div>
          <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-4">
            {provider &&
              action(provider.isActive ? "Deactivate provider" : "Activate provider", "test-tools/provider-state", {
                providerId,
                isActive: !provider.isActive,
              })}
            {action("Expire subscription", "test-tools/provider-state", { providerId, subscriptionStatus: "EXPIRED" })}
          </div>
        </Card>
      </div>

      {running && <Loading label={`Running: ${running}`} />}
      {outcome && <OutcomePanel outcome={outcome} />}

      <InvariantPanel report={invariants.data} error={invariants.error} onRun={invariants.refresh} />

      {state.error && <Alert tone="bad">{state.error}</Alert>}
      {!state.data && !state.error && <Loading />}
      {state.data && (
        <>
          <Card className="space-y-4">
            <h2 className="font-semibold">Provider quotas</h2>
            <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
              {state.data.providers.map((item) => (
                <div key={item.id} className="space-y-2">
                  <h3 className="text-sm font-medium">{item.name}</h3>
                  <ProviderBadges provider={item} />
                  <QuotaMeter provider={item} />
                </div>
              ))}
            </div>
          </Card>

          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Pending leads ({state.data.pending.total})</h2>
              {action("Retry all pending leads", "test-tools/retry-allocation", {})}
            </div>
            <Table
              empty="No leads are waiting."
              head={["Customer", "Mobile", "Service", "Reason", ""]}
              rows={state.data.pendingLeads.map((lead) => ({
                key: lead.id,
                cells: [
                  lead.customerName,
                  lead.mobile,
                  lead.service,
                  REASONS[lead.reason],
                  <Button key="retry" variant="secondary" disabled={!!running} aria-label={`Retry ${lead.customerName}`} onClick={() => run("Retry lead", "test-tools/retry-allocation", { leadId: lead.id })}>
                    Retry
                  </Button>,
                ],
              }))}
            />
          </Card>

          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold">Notifications not yet sent</h2>
                <p className="text-sm text-slate-600">
                  {state.data.deliveryMode === "simulated"
                    ? "Delivery is simulated: no real email leaves this app."
                    : "Delivery uses real email through Resend."}{" "}
                  {state.data.notificationCounts.map(({ status, count }) => `${status.toLowerCase()} ${count}`).join(", ")}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {action("Process due jobs", "internal/notifications/process", {})}
                {action("Retry all failed", "test-tools/retry-notifications", {})}
              </div>
            </div>
            <Table
              empty="Every notification has been sent."
              head={["Provider", "Status", "Attempts", "Last error", "Next attempt", ""]}
              rows={state.data.notifications.map((job) => ({
                key: job.id,
                cells: [
                  job.provider,
                  <Badge key="status" tone={job.status === "FAILED" ? "bad" : job.status === "RETRY" ? "warn" : "neutral"}>
                    {job.status}
                  </Badge>,
                  job.attempts,
                  job.lastError ?? "None",
                  job.status === "FAILED" ? "Manual retry only" : new Date(job.nextAttemptAt).toLocaleTimeString(),
                  (job.status === "RETRY" || job.status === "FAILED") && (
                    <span key="actions" className="flex gap-2">
                      <Button variant="secondary" disabled={!!running} onClick={() => run("Retry notification", "test-tools/retry-notifications", { id: job.id })}>
                        Retry
                      </Button>
                      <Button variant="secondary" disabled={!!running} onClick={() => run("Fail notification again", "test-tools/retry-notifications", { id: job.id, simulateFailure: true })}>
                        Fail again
                      </Button>
                    </span>
                  ),
                ],
              }))}
            />
          </Card>

          <Card className="space-y-4">
            <h2 className="font-semibold">Recent payments</h2>
            <Table
              empty="No payments yet."
              head={["Provider", "Status", "Webhook events", "Created"]}
              rows={state.data.payments.map((payment) => ({
                key: payment.id,
                cells: [
                  payment.provider,
                  <Badge key="status" tone={payment.status === "SUCCEEDED" ? "good" : payment.status === "FAILED" ? "bad" : "neutral"}>
                    {payment.status}
                  </Badge>,
                  payment.outcomes.join(", ") || "None accepted",
                  new Date(payment.createdAt).toLocaleString(),
                ],
              }))}
            />
          </Card>
        </>
      )}
    </div>
  );
}

function Table({ head, rows, empty }: { head: string[]; rows: { key: string; cells: React.ReactNode[] }[]; empty: string }) {
  if (rows.length === 0) return <p className="text-sm text-slate-600">{empty}</p>;
  return (
    // relative: keeps the absolutely positioned sr-only header inside the scroll box.
    <div className="relative overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-slate-300">
            {head.map((label, index) => (
              <th key={index} scope="col" className="py-2 pr-4 font-medium">
                {label || <span className="sr-only">Actions</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, cells }) => (
            <tr key={key} className="border-b border-slate-200">
              {cells.map((cell, index) => (
                <td key={index} className="py-2 pr-4">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function OutcomePanel({ outcome: { title, tone, detail, batch } }: { outcome: Outcome }) {
  return (
    <Card aria-live="polite" className="space-y-4">
      <h2 className="flex items-center gap-2 font-semibold">
        Result: {title}
        {batch && <Badge tone={tone}>{batch.passed ? "PASS" : "FAIL"}</Badge>}
      </h2>
      {batch ? (
        <>
          <p className="text-sm">
            {batch.created} created, {batch.rejectedAsDuplicate} rejected as duplicates. Database checks after the batch:{" "}
            {batch.invariants.passed ? "all passed" : "at least one failed"}.
          </p>
          <Table
            empty=""
            head={["Request", "Service", "HTTP", "Result", "Providers or reason", "Lead id"]}
            rows={batch.results.map((row) => ({
              key: String(row.request),
              cells: [
                row.request,
                row.serviceId,
                row.httpStatus,
                row.status ?? row.error,
                row.providerIds?.join(", ") ?? (row.pendingReason ? REASONS[row.pendingReason] : ""),
                <code key="id" className="text-xs">{row.leadId}</code>,
              ],
            }))}
          />
        </>
      ) : typeof detail === "string" ? (
        <Alert tone="bad">{detail}</Alert>
      ) : (
        <pre className="max-h-80 overflow-auto rounded bg-slate-100 p-3 text-xs">{JSON.stringify(detail, null, 2)}</pre>
      )}
    </Card>
  );
}

function InvariantPanel({ report, error, onRun }: { report?: InvariantReport; error: string; onRun: () => void }) {
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold">
          Database checks
          {report && <Badge tone={report.passed ? "good" : "bad"}>{report.passed ? "PASS" : "FAIL"}</Badge>}
        </h2>
        <Button variant="secondary" onClick={onRun}>
          Run checks now
        </Button>
      </div>
      {error && <Alert tone="bad">{error}</Alert>}
      {!report && !error && <Loading label="Running checks" />}
      {report && (
        <Table
          empty=""
          head={["Check", "Count", "Status", "Meaning"]}
          rows={report.checks.map((check) => ({
            key: check.key,
            cells: [
              check.label,
              check.count,
              <Badge key="status" tone={check.status === "PASS" ? "good" : check.status === "FAIL" ? "bad" : "neutral"}>
                {check.status}
              </Badge>,
              check.explanation,
            ],
          }))}
        />
      )}
    </Card>
  );
}
