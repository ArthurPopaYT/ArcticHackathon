"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import ScanForm from "@/components/ScanForm";
import AgentStream from "@/components/AgentStream";
import TeaserSummary from "@/components/TeaserSummary";
import FullDossier from "@/components/FullDossier";
import { BRAND } from "@/config/brand";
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

  useEffect(() => {
    fetch("/api/config")
      .then((r) => r.json())
      .then((data: ConfigStatus) => setConfigStatus(data))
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
    setStreamEvents([]);
    setStreamVisible(true);
    setReport(null);
    setScanError(null);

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

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        // Keep incomplete last line in buffer for next chunk
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const raw = line.slice(6).trim();
          if (!raw) continue;

          try {
            const payload = JSON.parse(raw) as {
              type: string;
              event?: StreamEvent;
              report?: AnyReport;
              message?: string;
            };

            if (payload.type === "log" && payload.event) {
              setStreamEvents((prev) => [...prev, payload.event!]);
            } else if (payload.type === "complete" && payload.report) {
              setReport(payload.report);
            } else if (payload.type === "error") {
              setScanError(payload.message ?? "Scan failed.");
            }
            // "meta" events are silently acknowledged
          } catch {
            // Malformed SSE chunk — skip
          }
        }
      }

      // Flush any remaining data in buffer
      if (buffer.startsWith("data: ")) {
        const raw = buffer.slice(6).trim();
        if (raw) {
          try {
            const payload = JSON.parse(raw) as {
              type: string;
              report?: AnyReport;
            };
            if (payload.type === "complete" && payload.report) {
              setReport(payload.report);
            }
          } catch {
            // Skip
          }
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
    <main className="min-h-screen bg-[#09090B] text-[#FAFAFA]">
      <div className="max-w-2xl mx-auto px-4 py-12 space-y-8">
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
              onClick={() => setBannerDismissed(true)}
              className="text-xs text-zinc-500 hover:text-zinc-300 shrink-0 transition-colors"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Header */}
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold text-[#FAFAFA]">
            {BRAND.name}
          </h1>
          <p className="text-sm text-[#A1A1AA]">{BRAND.tagline}</p>
        </div>

        {/* Scan Form */}
        <div className="rounded-lg border border-zinc-800 bg-[#111113] p-5">
          <ScanForm onSubmit={handleScan} isScanning={isScanning} />
        </div>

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
                  onClick={() => setStreamVisible((v) => !v)}
                  className="text-xs text-zinc-600 hover:text-zinc-400 transition-colors"
                >
                  {streamVisible ? "Collapse" : "Expand"}
                </button>
              )}
            </div>
            {streamVisible && (
              <AgentStream events={streamEvents} isRunning={isScanning} />
            )}
          </div>
        )}

        {/* Result */}
        {report && (
          <div className="space-y-6">
            <div className="flex items-center">
              <Link
                href={`/report/${report.id}`}
                className="text-xs text-zinc-500 hover:text-zinc-300 underline underline-offset-2 transition-colors"
              >
                Shareable report link →
              </Link>
            </div>
            {isUnlocked(report) ? (
              <FullDossier report={report} />
            ) : (
              <TeaserSummary report={report} />
            )}
          </div>
        )}
      </div>
    </main>
  );
}
