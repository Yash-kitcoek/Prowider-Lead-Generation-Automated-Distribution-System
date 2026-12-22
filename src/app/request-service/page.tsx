import type { Metadata } from "next";
import { EnquiryForm } from "@/components/enquiry-form";

export const metadata: Metadata = { title: "Request a service" };

export default function RequestServicePage() {
  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Request a service</h1>
        <p className="mt-1 text-slate-600">We will share your enquiry with three matching providers.</p>
        <p className="mt-1 text-sm text-slate-600">
          This is a public demo. Please use made-up details, because every visitor can see submitted enquiries.
        </p>
      </div>
      <EnquiryForm />
    </div>
  );
}
