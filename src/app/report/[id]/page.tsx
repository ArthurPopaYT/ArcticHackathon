"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import TeaserSummary from "@/components/TeaserSummary";
import FullDossier from "@/components/FullDossier";
import ForensicMissionControl from "@/components/ForensicMissionControl";
import type { TeaserReport, ScanReport } from "@/types/dossier";

type AnyReport = TeaserReport | ScanReport;

function isUnlocked(report: AnyReport): report is ScanReport {
  return report.unlocked === true;
}

const bone = "rounded bg-zinc-800/60 motion-safe:animate-pulse";

function ReportSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading report"
      className="space-y-6 min-w-0"
    >
      <span className="sr-only">Loading report…</span>

      {/* Header */}
      <div aria-hidden="true" className="space-y-2">
        <div className={`h-7 w-3/4 max-w-md ${bone}`} />
        <div className={`h-4 w-full ${bone}`} />
        <div className={`h-4 w-5/6 ${bone}`} />
        <div className={`h-3 w-32 ${bone}`} />
      </div>

      {/* 4-cell metric strip */}
      <div
        aria-hidden="true"
        className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-zinc-800 rounded-lg overflow-hidden border border-zinc-800"
      >
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-[88px] bg-[#111113] flex flex-col items-center justify-center gap-2"
          >
            <div className={`h-6 w-8 ${bone}`} />
            <div className={`h-3 w-16 ${bone}`} />
          </div>
        ))}
      </div>

      {/* 2 claim card outlines */}
      <div aria-hidden="true" className="space-y-3">
        <div className={`h-4 w-28 ${bone}`} />
        {[0, 1].map((i) => (
          <div
            key={i}
            className="rounded-lg border border-zinc-800 bg-[#111113] p-4 space-y-3"
          >
            <div className="flex gap-2">
              <div className={`h-5 w-20 ${bone}`} />
              <div className={`h-5 w-14 ${bone}`} />
            </div>
            <div className={`h-4 w-full ${bone}`} />
            <div className={`h-4 w-2/3 ${bone}`} />
          </div>
        ))}
      </div>
    </div>
  );
}

const MAX_POLL_ATTEMPTS = 12;
const POLL_INTERVAL_MS = 1500;

function ReportView() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const id = params.id;
  const checkoutId = searchParams.get("checkout_id") ?? undefined;
  const checkoutSuccess = searchParams.get("checkout") === "success";

  const [report, setReport] = useState<AnyReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmingPayment, setConfirmingPayment] = useState(false);
  const pollCount = useRef(0);
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  async function fetchReport(signal?: AbortSignal): Promise<AnyReport> {
    let sealedReport: string | null = null;
    try {
      sealedReport = sessionStorage.getItem(`verifyr_sealed_${id}`);
    } catch {}

    const queryParams = Object.fromEntries(searchParams.entries());

    let res: Response;
    if (sealedReport) {
      res = await fetch(`/api/report/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sealedReport, checkoutId, queryParams }),
        signal,
      });
    } else {
      const qs = checkoutId
        ? `?checkout_id=${encodeURIComponent(checkoutId)}`
        : "";
      res = await fetch(`/api/report/${id}${qs}`, { signal });
    }

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(
        (err as { error?: string })?.error ?? `HTTP ${res.status}`
      );
    }
    const data = (await res.json()) as AnyReport;
    if (data.sealedReport) {
      try {
        sessionStorage.setItem(`verifyr_sealed_${id}`, data.sealedReport);
      } catch {}
    }
    return data;
  }

  // Initial load
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);

    fetchReport(controller.signal)
      .then((data) => {
        setReport(data);
        if (checkoutSuccess && !data.unlocked) {
          pollCount.current = 0;
          setConfirmingPayment(true);
        }
      })
      .catch((err: Error) => {
        if (err.name !== "AbortError") {
          setError(err.message ?? "Failed to load report.");
        }
      })
      .finally(() => setLoading(false));

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Payment confirmation polling
  useEffect(() => {
    if (!confirmingPayment) return;

    pollTimer.current = setInterval(async () => {
      pollCount.current += 1;

      if (pollCount.current > MAX_POLL_ATTEMPTS) {
        clearInterval(pollTimer.current!);
        setConfirmingPayment(false);
        return;
      }

      try {
        const data = await fetchReport();
        if (data.unlocked) {
          clearInterval(pollTimer.current!);
          setConfirmingPayment(false);
          setReport(data);
        }
      } catch {
        // Keep polling — transient failure
      }
    }, POLL_INTERVAL_MS);

    return () => {
      if (pollTimer.current) clearInterval(pollTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confirmingPayment]);

  if (loading) {
    return <ReportSkeleton />;
  }

  if (error) {
    return (
      <div className="space-y-4">
        <div className="rounded-lg border border-rose-800/40 bg-rose-950/20 px-4 py-3">
          <p className="text-xs text-rose-400">{error}</p>
        </div>
        <Link
          href="/"
          className="inline-block text-xs text-zinc-500 hover:text-zinc-300 underline underline-offset-2 transition-colors"
        >
          ← Back to New Scan
        </Link>
      </div>
    );
  }

  if (!report) return null;

  return (
    <div className="space-y-6">
      {/* Payment confirmation status bar */}
      {confirmingPayment && (
        <div className="rounded-lg border border-zinc-700 bg-[#111113] px-4 py-3 flex items-center gap-3">
          <span className="relative flex h-2 w-2 shrink-0">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-zinc-400 opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-zinc-500" />
          </span>
          <span className="text-xs text-[#A1A1AA]">
            Confirming Creem payment webhook…
          </span>
        </div>
      )}

      {/* Stream log (collapsed view for completed reports) */}
      {report.streamLog.length > 0 && (
        <details className="group">
          <summary className="text-xs text-zinc-600 hover:text-zinc-400 cursor-pointer select-none transition-colors list-none flex items-center gap-1">
            <span className="group-open:hidden">▶</span>
            <span className="hidden group-open:inline">▼</span>
            Agent log ({report.streamLog.length} steps)
          </summary>
          <div className="mt-2">
            <ForensicMissionControl
              events={report.streamLog}
              isRunning={report.status === "RUNNING"}
              subjectName={report.input.name}
            />
          </div>
        </details>
      )}

      {/* Report body */}
      {isUnlocked(report) ? (
        <FullDossier report={report} />
      ) : (
        <TeaserSummary report={report} />
      )}

      <Link
        href="/"
        className="inline-block text-xs text-zinc-500 hover:text-zinc-300 underline underline-offset-2 transition-colors"
      >
        ← Back to New Scan
      </Link>
    </div>
  );
}

export default function ReportPage() {
  return (
    <div className="max-w-5xl mx-auto px-5 py-10 overflow-x-hidden">
      <Suspense fallback={<ReportSkeleton />}>
        <ReportView />
      </Suspense>
    </div>
  );
}
