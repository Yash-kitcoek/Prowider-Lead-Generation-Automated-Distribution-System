import type { Metadata } from "next";
import { LogoutButton } from "@/components/logout-button";
import { TestTools } from "@/components/test-tools";
import { requireAdminPage } from "@/lib/auth";

export const metadata: Metadata = { title: "Test tools" };

export default async function TestToolsPage() {
  await requireAdminPage();
  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Test tools</h1>
          <p className="mt-1 text-slate-600">
            Admin-only simulation. Actions write real rows to this database; generated leads are marked [TEST].
          </p>
        </div>
        <LogoutButton />
      </div>
      <TestTools />
    </div>
  );
}
