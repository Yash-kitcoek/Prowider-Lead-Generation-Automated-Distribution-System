import type { Metadata } from "next";
import { Dashboard } from "@/components/dashboard";
import { LogoutButton } from "@/components/logout-button";
import { requireAdminPage } from "@/lib/auth";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  await requireAdminPage();
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">Provider dashboard</h1>
        <LogoutButton />
      </div>
      <Dashboard />
    </div>
  );
}
