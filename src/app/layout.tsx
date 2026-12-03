import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import Link from "next/link";
import "./globals.css";
import { BRAND } from "@/config/brand";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: BRAND.name,
  description: BRAND.tagline,
};

const NAV_LINKS: { href: string; label: string; className?: string }[] = [
  { href: "/", label: "Scanner" },
  { href: "/individuals", label: "Individuals" },
  { href: "/companies", label: "Companies" },
  { href: "/#how-it-works", label: "How It Works", className: "hidden sm:inline-block" },
];

const FOOTER_LINKS: { href: string; label: string }[] = [
  { href: "/", label: "Scanner" },
  { href: "/individuals", label: "Individuals" },
  { href: "/companies", label: "Companies" },
];

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body>
        <header className="no-print sticky top-0 z-50 bg-[#09090b]/90 backdrop-blur-sm border-b border-zinc-800">
          <div className="max-w-5xl mx-auto px-5 h-14 flex items-center gap-4">
            <Link
              href="/"
              className="inline-flex items-center gap-2 text-zinc-50 font-semibold tracking-tight text-sm hover:text-white transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
            >
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                className="shrink-0"
              >
                <circle cx="8" cy="8" r="6.5" stroke="#3f3f46" strokeWidth="1" />
                <circle cx="8" cy="8" r="3.5" stroke="#52525b" strokeWidth="1" />
                <path
                  d="M8 0.5v3M8 12.5v3M0.5 8h3M12.5 8h3"
                  stroke="#a1a1aa"
                  strokeWidth="1"
                  strokeLinecap="round"
                />
                <path d="M8 8L12.6 3.4" stroke="#10b981" strokeWidth="1.25" strokeLinecap="round" />
                <circle cx="8" cy="8" r="1.25" fill="#10b981" />
              </svg>
              {BRAND.name}
            </Link>
            <nav
              aria-label="Primary"
              className="flex items-center gap-4 text-xs text-zinc-400 whitespace-nowrap"
            >
              {NAV_LINKS.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`${link.className ?? ""} hover:text-zinc-100 transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400`}
                >
                  {link.label}
                </Link>
              ))}
            </nav>
            <span className="hidden lg:flex ml-auto items-center gap-2 rounded-full border border-zinc-800 bg-[#111113] px-2.5 py-1 font-mono text-[10px] text-zinc-400 whitespace-nowrap">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
              14 Engines · 71 Tech Dates · EU AI Act Art. 14
            </span>
          </div>
        </header>
        <main>{children}</main>
        <footer className="no-print border-t border-zinc-800/80 mt-16 py-8">
          <div className="max-w-5xl mx-auto px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-zinc-500">
            <div className="space-y-1 max-w-md">
              <p className="font-semibold text-zinc-300">{BRAND.name}</p>
              <p>
                Proof-of-work verification, backed by receipts. Built for human
                oversight under EU AI Act Article 14 — never scores or rejects
                people.
              </p>
            </div>
            <div className="space-y-2 sm:text-right">
              <nav aria-label="Footer" className="flex flex-wrap gap-4 sm:justify-end">
                {FOOTER_LINKS.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className="text-zinc-400 hover:text-zinc-100 transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
                  >
                    {link.label}
                  </Link>
                ))}
              </nav>
              <p className="font-mono text-[10px] text-zinc-600">
                Powered by Keenable · Claude · Creem
              </p>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
