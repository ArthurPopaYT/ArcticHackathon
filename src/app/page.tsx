"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { BRAND } from "@/config/brand";
import ScanForm from "@/components/ScanForm";
import ForensicMissionControl from "@/components/ForensicMissionControl";
import TeaserSummary from "@/components/TeaserSummary";
import FullDossier from "@/components/FullDossier";
import MethodologyPanel from "@/components/MethodologyPanel";
import type {
  ScanInput,
  StreamEvent,
  TeaserReport,
  ScanReport,
} from "@/types/dossier";

interface ConfigStatus {
  anthropic: boolean;
  keenable: boolean;
  creem: boolean;
}

type AnyReport = TeaserReport | ScanReport;

const HOW_IT_WORKS_STEPS: { title: string; body: string }[] = [
  {
    title: "Extract claims",
    body: "Splits a bio or LinkedIn PDF into single checkable claims with their dates.",
  },
  {
    title: "Search 14 sources",
    body: "Keenable, GitHub commits, RDAP, Wayback, arXiv, npm/PyPI, PRH and SEC.",
  },
  {
    title: "Grade the receipts",
    body: "Ranks independent registries above paid PR wires and checks dates against 71 tech releases.",
  },
  {
    title: "Hand it to a human",
    body: "Interview questions, an audit record and a right-to-respond kit. People decide, not the score.",
  },
];

function isUnlocked(report: AnyReport): report is ScanReport {
  return report.unlocked === true;
}

export default function HomePage() {
  const [configStatus, setConfigStatus] = useState<ConfigStatus | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [streamEvents, setStreamEvents] = useState<StreamEvent[]>([]);
  const [streamVisible, setStreamVisible] = useState(false);
  const [report, setReport] = useState<AnyReport | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [activeSubjectName, setActiveSubjectName] = useState<string>("");

  useEffect(() => {
    fetch("/api/config")
      .then((r) => r.json())
      .then((data: { envStatus?: ConfigStatus }) =>
        setConfigStatus(data.envStatus ?? null)
      )
      .catch(() => {
        // /api/config not yet implemented — banner stays hidden
      });
  }, []);

  const missingCapabilities: string[] = [];
  if (configStatus) {
    if (!configStatus.anthropic)
      missingCapabilities.push("AI analysis (Anthropic key missing)");
    if (!configStatus.keenable)
      missingCapabilities.push("Time Machine diffs (Keenable key missing)");
    if (!configStatus.creem)
      missingCapabilities.push("Checkout (Creem key missing)");
  }

  async function handleScan(input: ScanInput) {
    setIsScanning(true);
    setActiveSubjectName(input.name);
    setStreamEvents([]);
    setStreamVisible(true);
    setReport(null);
    setScanError(null);
    // New scan: drop the previous report's URL.
    try {
      window.history.replaceState(null, "", "/");
    } catch {}

    try {
      const res = await fetch("/api/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });

      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => ({}));
        throw new Error(
          (err as { error?: string })?.error ?? `HTTP ${res.status}`
        );
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      function processFrame(frame: string) {
        let eventName = "";
        let dataStr = "";
        for (const line of frame.split("\n")) {
          if (line.startsWith("event: ")) eventName = line.slice(7).trim();
          else if (line.startsWith("data: ")) dataStr = line.slice(6).trim();
        }
        if (!dataStr) return;
        try {
          if (eventName === "log") {
            setStreamEvents((prev) => [
              ...prev,
              JSON.parse(dataStr) as StreamEvent,
            ]);
          } else if (eventName === "complete") {
            const r = JSON.parse(dataStr) as AnyReport;
            if (!r.unlocked && (r as TeaserReport).sealedReport) {
              try {
                sessionStorage.setItem(
                  `verifyr_sealed_${r.id}`,
                  (r as TeaserReport).sealedReport!
                );
              } catch {}
            }
            setReport(r);
            // Put the report in the URL so a reload (or a shared link) opens
            // /report/<id>, which restores it, instead of an empty home page.
            try {
              window.history.replaceState(null, "", `/report/${r.id}`);
            } catch {}
          } else if (eventName === "error") {
            setScanError(
              (JSON.parse(dataStr) as { message?: string }).message ??
                "Scan failed."
            );
          }
          // "meta" events silently acknowledged
        } catch {
          // Malformed frame — skip
        }
      }

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          // Flush trailing buffered frame
          if (buffer.trim()) processFrame(buffer);
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";

        for (const frame of frames) {
          if (frame.trim()) processFrame(frame);
        }
      }
    } catch (err) {
      setScanError(
        err instanceof Error ? err.message : "Scan failed. Please try again."
      );
    } finally {
      setIsScanning(false);
    }
  }

  return (
    <div className="max-w-5xl mx-auto px-5 py-10 space-y-8">
      {/* Setup banner */}
      {!bannerDismissed && missingCapabilities.length > 0 && (
        <div className="rounded-lg border border-amber-800/40 bg-amber-950/20 px-4 py-3 flex items-start justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-xs font-medium text-amber-400">
              Setup incomplete
            </p>
            <p className="text-xs text-[#A1A1AA]">
              Missing: {missingCapabilities.join(", ")}.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setBannerDismissed(true)}
            className="text-xs text-zinc-500 hover:text-zinc-300 shrink-0 transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Hero: text on the canvas; the scan form below is the one primary action */}
      <section className="space-y-3 pt-2">
        <h1 className="max-w-2xl text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-50">
          Check proof of work before you hire or invest
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-zinc-400">
          Cross-checks public commits, registries, historical snapshots and
          paid PR claims against independent sources. Every verdict cites a
          receipt; a human makes the call.
        </p>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500">
          <Link
            href="/individuals"
            className="text-zinc-300 underline decoration-zinc-700 underline-offset-4 hover:text-zinc-100 hover:decoration-zinc-400 transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
          >
            Individuals
          </Link>
          <span className="font-mono tabular-nums">{BRAND.unlockPriceLabel} per dossier</span>
          <span aria-hidden="true" className="text-zinc-700">·</span>
          <Link
            href="/companies"
            className="text-zinc-300 underline decoration-zinc-700 underline-offset-4 hover:text-zinc-100 hover:decoration-zinc-400 transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
          >
            Companies and VCs
          </Link>
          <span className="font-mono tabular-nums">from {BRAND.proPriceLabel}</span>
        </p>
      </section>

      {/* Scan Form */}
      <div className="rounded-lg border border-zinc-800 bg-[#111113] p-5">
        <ScanForm onSubmit={handleScan} isScanning={isScanning} />
      </div>

      {/* Methodology */}
      <MethodologyPanel />

      {/* Error state */}
      {scanError && (
        <div className="rounded-lg border border-rose-800/40 bg-rose-950/20 px-4 py-3">
          <p className="text-xs text-rose-400">{scanError}</p>
        </div>
      )}

      {/* Agent stream */}
      {(streamEvents.length > 0 || isScanning) && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-500">Agent log</span>
            {!isScanning && streamEvents.length > 0 && (
              <button
                type="button"
                aria-expanded={streamVisible}
                onClick={() => setStreamVisible((v) => !v)}
                className="text-xs text-zinc-600 hover:text-zinc-400 transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
              >
                {streamVisible ? "Collapse" : "Expand"}
              </button>
            )}
          </div>
          {streamVisible && (
            <ForensicMissionControl
              events={streamEvents}
              isRunning={isScanning}
              subjectName={activeSubjectName}
            />
          )}
        </div>
      )}

      {/* Result placeholder — reserves metric-strip height to minimize layout jump */}
      {isScanning && !report && (
        <div aria-hidden="true" className="space-y-3">
          <div className="h-6 w-2/3 rounded bg-zinc-800/60 motion-safe:animate-pulse" />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-zinc-800 rounded-lg overflow-hidden border border-zinc-800">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-[88px] bg-[#111113] flex flex-col items-center justify-center gap-2"
              >
                <div className="h-6 w-8 rounded bg-zinc-800/60 motion-safe:animate-pulse" />
                <div className="h-3 w-16 rounded bg-zinc-800/60 motion-safe:animate-pulse" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Result */}
      {report && (
        <div className="space-y-6">
          {isUnlocked(report) ? (
            <FullDossier report={report} />
          ) : (
            <TeaserSummary report={report} />
          )}
        </div>
      )}

      {/* How it works — kept below results so a live scan is never pushed down */}
      <section
        id="how-it-works"
        aria-labelledby="how-it-works-title"
        className="pt-4 border-t border-zinc-800/80 space-y-4 scroll-mt-20"
      >
        <h2
          id="how-it-works-title"
          className="text-sm font-semibold tracking-tight text-zinc-100"
        >
          How {BRAND.name} works
        </h2>
        <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-5">
          {HOW_IT_WORKS_STEPS.map((step, i) => (
            <li key={step.title} className="space-y-1.5">
              <p className="text-xs font-medium text-zinc-200">
                <span className="mr-2 font-mono tabular-nums text-zinc-500">
                  {String(i + 1).padStart(2, "0")}
                </span>
                {step.title}
              </p>
              <p className="text-xs leading-relaxed text-zinc-400">
                {step.body}
              </p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
