import Link from "next/link";
import { Card } from "@/components/ui";

const PAGES = [
  {
    href: "/request-service",
    title: "Request a service",
    text: "Public enquiry form. Every accepted enquiry goes to exactly three providers.",
  },
  {
    href: "/dashboard",
    title: "Provider dashboard",
    text: "Quotas, subscriptions and received leads for all eight providers, updated live. Admin login.",
  },
  {
    href: "/test-tools",
    title: "Test tools",
    text: "Concurrent leads, payment webhooks, notification failures and database checks. Admin login.",
  },
];

export default function Home() {
  return (
    <div className="space-y-8">
      <div className="max-w-2xl space-y-3">
        <h1 className="text-3xl font-bold">Leads shared fairly with the right providers</h1>
        <p className="text-slate-600">
          Tell us what you need once. Prowider passes your enquiry to three providers who offer that service.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {PAGES.map(({ href, title, text }) => (
          <Card key={href}>
            <h2 className="font-semibold">
              <Link href={href} prefetch={false} className="text-teal-800 underline underline-offset-4">
                {title}
              </Link>
            </h2>
            <p className="mt-2 text-sm text-slate-600">{text}</p>
          </Card>
        ))}
      </div>
    </div>
  );
}
