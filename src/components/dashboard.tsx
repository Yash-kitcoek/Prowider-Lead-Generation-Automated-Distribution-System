"use client";

import { useEffect, useState } from "react";
import type { DashboardSnapshot } from "@/lib/dashboard";
import { REASONS } from "./labels";
import { ProviderBadges, QuotaMeter } from "./provider-status";
import { Alert, Badge, Button, Card, Field, inputClass, Loading } from "./ui";
import { usePolling } from "./use-polling";

type Provider = DashboardSnapshot["providers"][number];
const FIRST_PAGES = Array<number>(8).fill(1);

export function Dashboard() {
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [pages, setPages] = useState(FIRST_PAGES);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchText.trim());
      setPages(FIRST_PAGES);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchText]);

  const query = new URLSearchParams({ search, serviceId, pages: pages.join(",") });
  const { data, error, updatedAt } = usePolling<DashboardSnapshot>(`/api/dashboard/updates?${query}`);
  const isFiltered = !!search || !!serviceId;

  return (
    <div className="space-y-6">
      <div className="grid items-end gap-4 sm:grid-cols-[1fr_12rem_auto]">
        <Field id="search" label="Search leads by name, mobile or city">
          <input
            id="search"
            type="search"
            value={searchText}
            maxLength={100}
            onChange={(event) => setSearchText(event.target.value)}
            className={inputClass}
          />
        </Field>
        <Field id="service" label="Service">
          <select
            id="service"
            value={serviceId}
            onChange={(event) => {
              setServiceId(event.target.value);
              setPages(FIRST_PAGES);
            }}
            className={inputClass}
          >
            <option value="">All services</option>
            {[1, 2, 3].map((id) => (
              <option key={id} value={id}>
                Service {id}
              </option>
            ))}
          </select>
        </Field>
        <p className="flex items-center gap-2 pb-2 text-sm text-slate-600">
          <Badge tone={error ? "bad" : data ? "good" : "neutral"}>
            {error ? "Reconnecting" : data ? "Live" : "Connecting"}
          </Badge>
          {updatedAt && <span>Last updated {updatedAt.toLocaleTimeString()}</span>}
        </p>
      </div>

      {error && <Alert tone="bad">{error}</Alert>}
      {!data && !error && <Loading label="Loading providers" />}
      {data && (
        <>
          <PendingSummary pending={data.pending} />
          <div className="grid gap-4 lg:grid-cols-2">
            {data.providers.map((provider, index) => (
              <ProviderCard
                key={provider.id}
                provider={provider}
                isFiltered={isFiltered}
                onPage={(page) => setPages(pages.with(index, page))}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function PendingSummary({ pending }: { pending: DashboardSnapshot["pending"] }) {
  if (pending.total === 0) return <p className="text-sm text-slate-600">No leads are waiting for allocation.</p>;
  return (
    <Alert tone="warn">
      <p className="font-medium">
        {pending.total} {pending.total === 1 ? "lead is" : "leads are"} waiting for allocation
      </p>
      <ul className="mt-1 list-inside list-disc">
        {pending.byReason.map(({ reason, count }) => (
          <li key={reason}>
            {REASONS[reason]}: {count}
          </li>
        ))}
      </ul>
    </Alert>
  );
}

function ProviderCard({ provider, isFiltered, onPage }: { provider: Provider; isFiltered: boolean; onPage: (page: number) => void }) {
  const { leads } = provider;
  const pageCount = Math.max(1, Math.ceil(leads.total / leads.pageSize));
  return (
    <Card aria-label={provider.name} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">
            {provider.name} <span className="font-normal text-slate-600">({provider.code})</span>
          </h2>
          <p className="text-sm text-slate-600">{provider.services.map(({ name }) => name).join(", ")}</p>
        </div>
        <ProviderBadges provider={provider} />
      </div>
      <QuotaMeter provider={provider} />
      <p className="text-sm">
        <span className="font-medium">{provider.receivedCount}</span> leads received in total
        {isFiltered && `, ${leads.total} matching`}
      </p>
      {leads.items.length === 0 ? (
        <p className="rounded border border-dashed border-slate-300 p-4 text-sm text-slate-600">
          {isFiltered ? "No leads match these filters." : "No leads received yet."}
        </p>
      ) : (
        <ul className="divide-y divide-slate-200 border-y border-slate-200">
          {leads.items.map((lead) => (
            <li key={lead.assignmentId} className="space-y-1 py-3 text-sm">
              <div className="flex flex-wrap justify-between gap-x-4">
                <span className="font-medium break-words">{lead.customerName}</span>
                <time dateTime={lead.receivedAt} className="text-slate-600">
                  {new Date(lead.receivedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                </time>
              </div>
              <p className="text-slate-700">
                {lead.mobile} · {lead.city} · {lead.service}
              </p>
              <p className="break-words text-slate-600">{lead.description}</p>
            </li>
          ))}
        </ul>
      )}
      {(pageCount > 1 || leads.page > 1) && (
        <nav aria-label={`${provider.name} lead pages`} className="mt-auto flex items-center justify-between text-sm">
          <Button variant="secondary" disabled={leads.page <= 1} onClick={() => onPage(leads.page - 1)}>
            Previous
          </Button>
          <span>
            Page {leads.page} of {pageCount}
          </span>
          <Button variant="secondary" disabled={!leads.hasNextPage} onClick={() => onPage(leads.page + 1)}>
            Next
          </Button>
        </nav>
      )}
    </Card>
  );
}
