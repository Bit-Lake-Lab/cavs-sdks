import type { Metadata } from "next";
import Link from "next/link";

import "./globals.css";

export const metadata: Metadata = {
  title: "CAVS Dedup Playground",
  description: "A client for the CAVS Deduplication Service, built on @bitlakelab/dedup-sdk.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">
        <header className="border-b border-edge">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
            <Link href="/" className="flex items-center gap-2.5">
              <span className="grid h-7 w-7 place-items-center rounded-md bg-accent-dim text-sm font-bold text-accent">
                C
              </span>
              <span className="text-sm font-semibold">CAVS Dedup Playground</span>
            </Link>
            <span className="mono text-[11px] text-muted">
              {process.env.CAVS_API ?? "https://cavsnode.com"}
            </span>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
        <footer className="mx-auto max-w-6xl px-6 pb-10 pt-4 text-[11px] text-muted">
          Every call on these pages runs server-side through{" "}
          <code className="text-white/70">@bitlakelab/dedup-sdk</code>. The service-account token
          never reaches the browser.
        </footer>
      </body>
    </html>
  );
}
