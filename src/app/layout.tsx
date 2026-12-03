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
              className="text-zinc-50 font-semibold tracking-tight text-sm hover:text-white transition-colors"
            >
              {BRAND.name}
            </Link>
            <span className="hidden md:block text-zinc-500 text-xs">
              {BRAND.tagline}
            </span>
          </div>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
