import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Prowider", template: "%s | Prowider" },
  description: "Lead generation and automated distribution platform",
};

const LINKS = [
  { href: "/request-service", label: "Request a service" },
  { href: "/dashboard", label: "Dashboard" },
  { href: "/test-tools", label: "Test tools" },
];

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col antialiased">
        <header className="border-b border-slate-200 bg-white">
          <nav
            aria-label="Main"
            className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 text-sm"
          >
            <Link href="/" className="text-lg font-bold text-teal-800">
              Prowider
            </Link>
            {LINKS.map(({ href, label }) => (
              <Link key={href} href={href} prefetch={false} className="text-slate-700 hover:text-teal-800 hover:underline">
                {label}
              </Link>
            ))}
          </nav>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8">{children}</main>
      </body>
    </html>
  );
}
