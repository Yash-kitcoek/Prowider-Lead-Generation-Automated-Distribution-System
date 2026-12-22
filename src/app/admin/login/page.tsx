import type { Metadata } from "next";
import { DemoLogin } from "@/components/demo-login";

export const metadata: Metadata = { title: "Admin login" };

export default function LoginPage() {
  return (
    <div className="mx-auto max-w-sm space-y-6">
      <h1 className="text-2xl font-bold">Admin login</h1>
      <DemoLogin />
    </div>
  );
}
