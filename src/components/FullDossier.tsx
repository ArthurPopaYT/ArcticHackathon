"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type {
  ScanReport,
  ClaimCategory,
  AtomicClaim,
  VerdictBucket,
  SkippedSource,
} from "@/types/dossier";
import EvidenceGraph from "@/components/EvidenceGraph";
import InteractiveTimeline from "@/components/InteractiveTimeline";
import DistributionBar from "@/components/DistributionBar";
import { exportDossierToMarkdown } from "@/lib/export-dossier";
import { isFallbackReport } from "@/lib/demo-fallback";
import {
  generateRightToRespondEmail,
  generateReferenceCheckKit,
} from "@/lib/recruiter-workflows";
import {
  VerdictBadge,
  SourceTierBadge,
  FlagBadge,
} from "@/components/EvidenceBadge";

type ClaimFilter = "ALL" | VerdictBucket | "FLAGGED";
type DossierTab = "overview" | "sources" | "compliance";
const TAB_ORDER: DossierTab[] = ["overview", "sources", "compliance"];

const categoryLabel: Record<ClaimCategory, string> = {
  WORK: "Work",
  STARTUP: "Startup",
  EDUCATION: "Education",
  OPEN_SOURCE: "Open Source",
  PRESS: "Press",
  AWARD: "Award",
  OTHER: "Other",
};

const targetTypeLabel: Record<string, string> = {
  TECHNICAL_PROBE: "Technical Probe",
  REFERENCE_CHECK: "Reference Check",
  CONTRADICTION_PROBE: "Contradiction Probe",
};

const toolbarButton =
  "px-3 py-1.5 text-xs rounded-md bg-zinc-900 text-zinc-300 border border-zinc-700 hover:bg-zinc-800 hover:text-zinc-100 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400";

function MetricCell({
  value,
  label,
  sublabel,
}: {
  value: number;
  label: string;
  sublabel?: string;
}) {
  return (
    <div className="flex flex-col items-center gap-0.5 py-4 px-2 min-w-0 bg-[#111113]">
      <span className="text-2xl font-semibold text-zinc-100 tabular-nums">
        {value}
      </span>
      <span className="text-xs text-zinc-400 text-center leading-snug">
        {label}
      </span>
      {sublabel && (
        <span className="text-[10px] text-zinc-600 text-center">{sublabel}</span>
      )}
    </div>
  );
}

/** Minimal client-side view of the server-generated certificate (compliance-audit is server-only). */
interface ComplianceCertificateView {
  certificateHash: string;
  evidenceBundle: { hash: string; entryCount: number };
  humanOversight: { legalReference: string };
  neutralHandling: { privateUnverifiableClaims: number; penaltyApplied: number };
}

interface CompliancePayload {
  certificate: ComplianceCertificateView;
  redactedMarkdown: string;
}

type CopyKey = "json" | "redacted" | "rtr" | "refkit";

function ToolkitRow({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="py-4 first:pt-0 last:pb-0 space-y-2">
      <p className="text-sm font-medium text-zinc-200">{title}</p>
      <p className="text-xs text-zinc-500 leading-relaxed">{description}</p>
      {children}
    </div>
  );
}

function formatCapturedAt(value: string): string {
  const d = new Date(value);
  // Deterministic (UTC, ISO date) to avoid locale/hydration drift.
  return Number.isNaN(d.getTime()) ? value : d.toISOString().slice(0, 10);
}

function SkippedSourcesList({
  skippedSources,
  unrelatedResultsFiltered,
}: {
  skippedSources: SkippedSource[];
  unrelatedResultsFiltered?: number;
}) {
  // Common names produce dozens of namesake skips: show a few, the rest on
  // demand. Print/PDF always lists every row (audit trail).
  const PREVIEW = 5;
  const [showAll, setShowAll] = useState(false);
  const namesakeCount = skippedSources.filter((s) => s.reason === "AMBIGUOUS_NAMESAKE").length;
  const gatedCount = skippedSources.length - namesakeCount;
  const hiddenCount = Math.max(0, skippedSources.length - PREVIEW);

  return (
    <>
      {skippedSources.length > 0 && (
        <p className="text-xs text-zinc-500">
          <span className="font-mono tabular-nums text-zinc-300">{skippedSources.length}</span> skipped
          {namesakeCount > 0 && <> · {namesakeCount} possible namesake{namesakeCount === 1 ? "" : "s"}</>}
          {gatedCount > 0 && <> · {gatedCount} login-gated</>}
          . None counts against the candidate.
        </p>
      )}
      {(unrelatedResultsFiltered ?? 0) > 0 && (
        <p className="text-xs text-zinc-500">
          {unrelatedResultsFiltered} unrelated search result
          {unrelatedResultsFiltered === 1 ? "" : "s"} without the
          candidate&apos;s full name filtered out and not used.
        </p>
      )}
      {skippedSources.length > 0 && (
        <ul className="divide-y divide-zinc-800/70 rounded-lg border border-zinc-800 bg-[#111113]">
          {skippedSources.map((s, i) => (
            <li
              key={i}
              className={`px-3 py-2 space-y-0.5 ${!showAll && i >= PREVIEW ? "hidden print:block" : ""}`}
            >
              <div className="flex items-baseline justify-between gap-3">
                {/* Only login-gated pages are linked; namesake URLs belong to other
                    people and are never hyperlinked (GDPR data minimisation). */}
                {s.reason === "LOGIN_GATED" ? (
                  <a
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-w-0 text-xs text-zinc-400 hover:text-zinc-200 underline underline-offset-2 transition-colors break-all"
                  >
                    {s.title}
                  </a>
                ) : (
                  <p className="min-w-0 text-xs text-zinc-400 break-words">{s.title}</p>
                )}
                <span className="shrink-0 text-[11px] text-zinc-600">
                  {s.reason === "LOGIN_GATED" ? "Login-gated" : "Namesake"} · neutral
                </span>
              </div>
              <p className="text-[11px] text-zinc-600 leading-relaxed">{s.detail}</p>
            </li>
          ))}
        </ul>
      )}
      {hiddenCount > 0 && (
        <button
          type="button"
          aria-expanded={showAll}
          onClick={() => setShowAll((v) => !v)}
          className="print:hidden text-xs text-zinc-400 hover:text-zinc-200 underline decoration-zinc-700 underline-offset-4 transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
        >
          {showAll ? "Show fewer" : `Show all ${skippedSources.length}`}
        </button>
      )}
    </>
  );
}

/** Rendered directly inside the "B2B & Compliance" tab; loads the certificate on mount. */
function ComplianceToolkit({ report }: { report: ScanReport }) {
  const [data, setData] = useState<CompliancePayload | null>(null);
  const [loadState, setLoadState] = useState<"idle" | "loading" | "error">("idle");
  const [copiedKey, setCopiedKey] = useState<CopyKey | null>(null);
  const requested = useRef(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const rightToRespond = generateRightToRespondEmail(report);
  const refKit = generateReferenceCheckKit(report);

  useEffect(() => {
    return () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);

  async function load() {
    if (requested.current) return;
    requested.current = true;
    setLoadState("loading");
    try {
      let sealedReport: string | null = report.sealedReport ?? null;
      if (!sealedReport) {
        try {
          sealedReport = sessionStorage.getItem(`verifyr_sealed_${report.id}`);
        } catch {
          // sessionStorage unavailable — server store only
        }
      }
      const res = await fetch(`/api/report/${report.id}/compliance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sealedReport ? { sealedReport } : {}),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setData((await res.json()) as CompliancePayload);
      setLoadState("idle");
    } catch {
      requested.current = false; // allow retry
      setLoadState("error");
    }
  }

  useEffect(() => {
    // The tab is open as soon as it mounts, so fetch the certificate right away.
    // load() is idempotent via `requested`; run once per mount.
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function copy(key: CopyKey, text: string) {
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopiedKey(key);
        if (copyTimer.current) clearTimeout(copyTimer.current);
        copyTimer.current = setTimeout(() => setCopiedKey(null), 2000);
      })
      .catch(() => {
        // Clipboard unavailable — fail silently.
      });
  }

  const cert = data?.certificate;

  return (
    <div className="rounded-lg border border-zinc-800 bg-[#111113] no-print">
      <p className="px-5 pt-4 text-sm font-medium text-zinc-300">
        B2B &amp; Compliance Toolkit
      </p>
      <div className="px-5 py-4 divide-y divide-zinc-800/70">
        <ToolkitRow
          title="EU AI Act Art. 14 / GDPR Audit Certificate"
          description="Tamper-evident SHA-256 hash of the evidence bundle with human-oversight attestation."
        >
          {loadState === "loading" && (
            <p className="text-xs text-zinc-500">Generating certificate…</p>
          )}
          {loadState === "error" && (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs text-zinc-500">Certificate unavailable.</p>
              <button
                type="button"
                onClick={() => void load()}
                className={toolbarButton}
              >
                Retry
              </button>
            </div>
          )}
          {cert && (
            <div className="space-y-2">
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                <div>
                  <dt className="text-zinc-600">Evidence bundle</dt>
                  <dd className="font-mono text-zinc-300">
                    {cert.evidenceBundle.hash.slice(0, 16)}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-600">Certificate</dt>
                  <dd className="font-mono text-zinc-300">
                    {cert.certificateHash.slice(0, 16)}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-600">Private / unverifiable claims</dt>
                  <dd className="text-zinc-300 tabular-nums">
                    {cert.neutralHandling.privateUnverifiableClaims}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-600">Penalty applied</dt>
                  <dd className="text-zinc-300 tabular-nums">
                    {cert.neutralHandling.penaltyApplied}
                  </dd>
                </div>
              </dl>
              <p className="text-xs text-zinc-500">
                {cert.humanOversight.legalReference}
              </p>
              <button
                type="button"
                onClick={() => copy("json", JSON.stringify(cert, null, 2))}
                className={toolbarButton}
              >
                <span aria-live="polite">
                  {copiedKey === "json" ? "Copied" : "Copy Compliance JSON"}
                </span>
              </button>
            </div>
          )}
        </ToolkitRow>

        <ToolkitRow
          title="PII-Redacted Share Export"
          description="Markdown dossier with emails, phone numbers and street addresses masked."
        >
          <button
            type="button"
            disabled={!data}
            onClick={() => data && copy("redacted", data.redactedMarkdown)}
            className={`${toolbarButton} disabled:opacity-50`}
          >
            <span aria-live="polite">
              {copiedKey === "redacted" ? "Copied" : "Copy Redacted Markdown"}
            </span>
          </button>
        </ToolkitRow>

        <ToolkitRow
          title="Recruiter Workflows — Right-to-Respond Email & Reference-Check Kit"
          description="Neutral, defamation-safe drafts. A human reviews before anything is sent."
        >
          {rightToRespond.shouldSend ||
          (refKit.items.length > 0 && refKit.outreachEmail) ? (
            <div className="flex flex-wrap gap-2">
              {rightToRespond.shouldSend && (
                <button
                  type="button"
                  onClick={() =>
                    copy(
                      "rtr",
                      `Subject: ${rightToRespond.subject}\n\n${rightToRespond.body}`
                    )
                  }
                  className={toolbarButton}
                >
                  <span aria-live="polite">
                    {copiedKey === "rtr" ? "Copied" : "Copy Right-to-Respond Email"}
                  </span>
                </button>
              )}
              {refKit.items.length > 0 && refKit.outreachEmail && (
                <button
                  type="button"
                  onClick={() =>
                    refKit.outreachEmail &&
                    copy(
                      "refkit",
                      `Subject: ${refKit.outreachEmail.subject}\n\n${refKit.outreachEmail.body}`
                    )
                  }
                  className={toolbarButton}
                >
                  <span aria-live="polite">
                    {copiedKey === "refkit" ? "Copied" : "Copy Reference Check Kit"}
                  </span>
                </button>
              )}
            </div>
          ) : (
            <p className="text-xs text-zinc-600">
              Nothing to clarify and no private claims need reference checks.
            </p>
          )}
        </ToolkitRow>
      </div>
    </div>
  );
}

export default function FullDossier({ report }: { report: ScanReport }) {
  const [copied, setCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const linkTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { summary, claims, skippedSources, identityWarnings } = report;
  const paidOrTimelineFlags =
    summary.paidAuthorityCount + summary.timelineMismatchCount;
  const [selectedFilter, setSelectedFilter] = useState<ClaimFilter>("ALL");
  const [activeTab, setActiveTab] = useState<DossierTab>("overview");
  const tabRefs = useRef<Record<DossierTab, HTMLButtonElement | null>>({
    overview: null,
    sources: null,
    compliance: null,
  });
  const totalSourcesCount = claims.reduce((n, c) => n + c.evidence.length, 0);
  const tabLabels: Record<DossierTab, string> = {
    overview: "Overview & Claims",
    sources: `Sources (${totalSourcesCount})`,
    compliance: "B2B & Compliance Toolkit",
  };

  function handleTabKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const idx = TAB_ORDER.indexOf(activeTab);
    let next: DossierTab | null = null;
    if (e.key === "ArrowRight") next = TAB_ORDER[(idx + 1) % TAB_ORDER.length];
    else if (e.key === "ArrowLeft")
      next = TAB_ORDER[(idx - 1 + TAB_ORDER.length) % TAB_ORDER.length];
    else if (e.key === "Home") next = TAB_ORDER[0];
    else if (e.key === "End") next = TAB_ORDER[TAB_ORDER.length - 1];
    if (!next) return;
    e.preventDefault();
    setActiveTab(next);
    tabRefs.current[next]?.focus();
  }

  const isFlagged = (c: AtomicClaim) =>
    c.paidAuthorityFlag || c.timeMachineDiff?.mismatch === true;
  const flaggedClaimsCount = claims.filter(isFlagged).length;
  const visibleClaims = claims.filter((c) =>
    selectedFilter === "ALL"
      ? true
      : selectedFilter === "FLAGGED"
        ? isFlagged(c)
        : c.bucket === selectedFilter
  );
  const filterOptions: {
    key: ClaimFilter;
    label: string;
    count: number;
    dot: string;
  }[] = [
    { key: "ALL", label: "All", count: claims.length, dot: "bg-zinc-300" },
    { key: "VERIFIED", label: "Verified", count: summary.verifiedCount, dot: "bg-emerald-500" },
    {
      key: "PRIVATE_UNVERIFIABLE",
      label: "Private · Neutral",
      count: summary.privateUnverifiableCount,
      dot: "bg-zinc-500",
    },
    { key: "CONTRADICTED", label: "Contradicted", count: summary.contradictedCount, dot: "bg-rose-500" },
    { key: "FLAGGED", label: "Flagged", count: flaggedClaimsCount, dot: "bg-amber-500" },
  ];

  useEffect(() => {
    return () => {
      if (linkTimer.current) clearTimeout(linkTimer.current);
    };
  }, []);

  function handleCopyShareLink() {
    const url = `${window.location.origin}/report/${report.id}`;
    navigator.clipboard
      .writeText(url)
      .then(() => {
        setLinkCopied(true);
        if (linkTimer.current) clearTimeout(linkTimer.current);
        linkTimer.current = setTimeout(() => setLinkCopied(false), 2000);
      })
      .catch(() => {
        // Clipboard unavailable (insecure context / denied) — fail silently.
      });
  }

  function handleCopyMarkdown() {
    const md = exportDossierToMarkdown(report);
    navigator.clipboard.writeText(md).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  function handleExportMd() {
    const content = exportDossierToMarkdown(report);
    const blob = new Blob([content], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `larpq-dossier-${report.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handlePrintDossier() {
    if (isPrinting) return;
    setIsPrinting(true);
    try {
      let sealedReport: string | null = report.sealedReport ?? null;
      if (!sealedReport) {
        try {
          sealedReport = sessionStorage.getItem(`verifyr_sealed_${report.id}`);
        } catch {
          // sessionStorage unavailable — server store only
        }
      }
      const res = await fetch(`/api/report/${report.id}/export-html`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sealedReport ? { sealedReport } : {}),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      const url = URL.createObjectURL(
        new Blob([html], { type: "text/html;charset=utf-8" })
      );
      // window.open with "noopener" always returns null, so the opener is
      // severed manually to keep popup-blocked detection working.
      const win = window.open(url, "_blank");
      if (!win) {
        URL.revokeObjectURL(url);
        window.print();
        return;
      }
      win.opener = null;
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      window.print();
    } finally {
      setIsPrinting(false);
    }
  }

  const telemetry = report.telemetry;
  const showFallbackBanner = isFallbackReport(report);

  return (
    <div className="space-y-8 min-w-0">
      {showFallbackBanner && (
        <p
          role="status"
          className="rounded-md border border-amber-800/40 bg-amber-950/20 px-3 py-2 text-xs text-amber-400"
        >
          CACHED DEMO SNAPSHOT — Live API temporarily unavailable (snapshot
          from {report.cachedAt ?? "earlier today"}).
        </p>
      )}

      {/* Top bar */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-xl font-semibold text-zinc-100 min-w-0 break-words">
            {summary.headline}
          </h1>
          <div className="flex flex-wrap items-center gap-2 no-print">
            {report.unlockPlan && (
              <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-zinc-800 text-zinc-400 border border-zinc-700">
                {report.unlockPlan === "PRO" ? "Pro" : "One-time purchase"}
              </span>
            )}
            <button
              type="button"
              onClick={handleCopyShareLink}
              className={toolbarButton}
            >
              <span aria-live="polite">
                {linkCopied ? "Link copied" : "Copy Share Link"}
              </span>
            </button>
            <button
              type="button"
              onClick={handleCopyMarkdown}
              className={toolbarButton}
            >
              <span aria-live="polite">
                {copied ? "Copied" : "Copy Markdown"}
              </span>
            </button>
            <button
              type="button"
              onClick={handleExportMd}
              className={toolbarButton}
            >
              Export .md
            </button>
            <button
              type="button"
              onClick={handlePrintDossier}
              disabled={isPrinting}
              aria-busy={isPrinting}
              className={`${toolbarButton} disabled:opacity-60`}
            >
              Print / Save PDF Dossier
            </button>
          </div>
        </div>
        <p className="text-sm text-[#A1A1AA] leading-relaxed">
          {summary.overallNote}
        </p>
      </div>

      <DistributionBar
        segments={[
          { label: "Verified", value: summary.verifiedCount, className: "bg-emerald-500" },
          { label: "Private · Neutral", value: summary.privateUnverifiableCount, className: "bg-zinc-500" },
          { label: "Contradicted", value: summary.contradictedCount, className: "bg-rose-500" },
          { label: "Flags", value: paidOrTimelineFlags, className: "bg-amber-500" },
        ]}
      />

      {/* Metric strip — gap-px over zinc-800 yields uniform 1px hairlines */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-zinc-800 rounded-lg overflow-hidden border border-zinc-800">
        <MetricCell value={summary.verifiedCount} label="Verified" />
        <MetricCell
          value={summary.privateUnverifiableCount}
          label="Private / Unverifiable"
          sublabel="Neutral · Zero Penalty"
        />
        <MetricCell value={summary.contradictedCount} label="Contradicted" />
        <MetricCell
          value={paidOrTimelineFlags}
          label="Paid PR / Timeline Flags"
        />
      </div>

      {telemetry && (
        <p className="-mt-6 font-mono text-[11px] text-zinc-500 tabular-nums">
          ${telemetry.estimatedCostUsd.toFixed(2)} COGS ·{" "}
          {Math.round(telemetry.grossMarginPercent)}% margin ·{" "}
          {telemetry.sourcesChecked} sources ·{" "}
          {telemetry.durationSeconds.toFixed(1)}s
        </p>
      )}

      {/* Dossier tabs */}
      <div
        role="tablist"
        aria-label="Dossier sections"
        onKeyDown={handleTabKeyDown}
        className="no-print flex flex-wrap gap-1 rounded-lg border border-zinc-800 bg-[#111113] p-1"
      >
        {TAB_ORDER.map((tab) => {
          const active = activeTab === tab;
          return (
            <button
              key={tab}
              ref={(el) => {
                tabRefs.current[tab] = el;
              }}
              id={`dossier-tab-${tab}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`dossier-panel-${tab}`}
              tabIndex={active ? 0 : -1}
              onClick={() => setActiveTab(tab)}
              className={`flex-1 min-w-[9rem] px-3 py-1.5 text-xs font-medium rounded-md transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400 ${
                active
                  ? "bg-zinc-800 text-zinc-100 border border-zinc-700"
                  : "text-zinc-400 border border-transparent hover:text-zinc-200 hover:bg-zinc-900"
              }`}
            >
              {tabLabels[tab]}
            </button>
          );
        })}
      </div>

      {activeTab === "sources" && (
        <div
          id="dossier-panel-sources"
          role="tabpanel"
          aria-labelledby="dossier-tab-sources"
          className="space-y-8"
        >
          <div className="space-y-4">
            <div className="space-y-1">
              <h2 className="text-sm font-medium text-zinc-300">
                Sources Behind Every Verdict
              </h2>
              <p className="text-xs text-zinc-500">
                {totalSourcesCount} source receipt
                {totalSourcesCount === 1 ? "" : "s"} across {claims.length} claim
                {claims.length === 1 ? "" : "s"}, grouped by claim.
              </p>
            </div>
            {claims.length === 0 && (
              <p className="text-xs text-zinc-600">No claims extracted.</p>
            )}
            {claims.map((claim) => (
              <div
                key={claim.id}
                className="rounded-lg border border-zinc-800 bg-[#111113] divide-y divide-zinc-800"
              >
                <div className="p-4 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <VerdictBadge bucket={claim.bucket} />
                    <span className="text-xs text-zinc-500">
                      {categoryLabel[claim.category] ?? categoryLabel.OTHER}
                    </span>
                    <span className="text-[10px] text-zinc-600 tabular-nums">
                      {claim.evidence.length} source
                      {claim.evidence.length === 1 ? "" : "s"}
                    </span>
                  </div>
                  <p className="text-sm text-zinc-100 leading-relaxed break-words">
                    {claim.text}
                  </p>
                </div>
                {claim.evidence.length === 0 ? (
                  <p className="p-4 text-xs text-zinc-600">
                    No public sources found
                    {claim.bucket === "PRIVATE_UNVERIFIABLE"
                      ? " — private / unverifiable, neutral (zero penalty)."
                      : "."}
                  </p>
                ) : (
                  <ul className="divide-y divide-zinc-800/70">
                    {claim.evidence.map((item, i) => (
                      <li key={i} className="p-4 space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <SourceTierBadge tier={item.tier} />
                          {item.capturedAt && (
                            <span className="text-[10px] text-zinc-600 font-mono">
                              Captured {formatCapturedAt(item.capturedAt)}
                            </span>
                          )}
                        </div>
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block text-xs text-zinc-200 hover:text-zinc-50 underline underline-offset-2 transition-colors break-words"
                        >
                          {item.title || item.url}
                        </a>
                        <p className="font-mono text-[10px] text-zinc-600 break-all">
                          {item.url}
                        </p>
                        {item.snippet && (
                          <p className="text-xs text-zinc-500 leading-relaxed">
                            {item.snippet}
                          </p>
                        )}
                        {item.paidPrFlags.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {item.paidPrFlags.map((f, j) => (
                              <FlagBadge key={j} label={f} tone="amber" />
                            ))}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>

          {(skippedSources.length > 0 || (summary.unrelatedResultsFiltered ?? 0) > 0) && (
          <div className="space-y-3">
            <h2 className="text-sm font-medium text-zinc-300">
              Skipped (Neutral — Zero Penalty)
            </h2>
            <p className="text-xs text-zinc-500">
              Login-gated pages and ambiguous namesakes are never counted against
              the candidate. Names of other people are withheld (GDPR data minimisation).
            </p>
            <SkippedSourcesList
              skippedSources={skippedSources}
              unrelatedResultsFiltered={summary.unrelatedResultsFiltered}
            />
          </div>
          )}
        </div>
      )}

      {activeTab === "compliance" && (
        <div
          id="dossier-panel-compliance"
          role="tabpanel"
          aria-labelledby="dossier-tab-compliance"
          className="space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-[#111113] px-5 py-4 no-print">
            <div className="space-y-0.5 min-w-0">
              <p className="text-sm font-medium text-zinc-200">
                Printable PDF Dossier
              </p>
              <p className="text-xs text-zinc-500">
                Full receipts, tiers and audit trail in a print-ready layout.
              </p>
            </div>
            <button
              type="button"
              onClick={handlePrintDossier}
              disabled={isPrinting}
              aria-busy={isPrinting}
              className="px-4 py-2 rounded-md bg-zinc-100 text-zinc-950 text-xs font-medium hover:bg-white transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400 focus-visible:ring-offset-1 focus-visible:ring-offset-[#111113]"
            >
              {isPrinting ? "Preparing…" : "Download / Print PDF Dossier"}
            </button>
          </div>
          <ComplianceToolkit report={report} />
        </div>
      )}

      {activeTab === "overview" && (
      <div
        id="dossier-panel-overview"
        role="tabpanel"
        aria-labelledby="dossier-tab-overview"
        className="space-y-8"
      >
      <EvidenceGraph
        mode="full"
        report={report}
        onSelectClaimId={(id) => {
          if (id) setSelectedFilter("ALL");
        }}
      />

      <InteractiveTimeline report={report} />

      {/* Identity & Paid Authority Warnings */}
      {(identityWarnings.length > 0 || report.paidAuthorityDetected) && (
        <div className="space-y-3">
          <h2 className="text-sm font-medium text-zinc-300">
            Identity &amp; Paid Authority Warnings
          </h2>
          {report.paidAuthorityDetected && identityWarnings.length === 0 && (
            <div className="rounded-lg border border-amber-800/40 bg-amber-950/20 p-4">
              <p className="text-xs text-amber-400">
                Paid authority sources detected. See individual claim receipts
                for details.
              </p>
            </div>
          )}
          {identityWarnings.map((warning, i) => (
            <div
              key={i}
              className={`rounded-lg border p-4 space-y-1.5 ${
                warning.severity === "HIGH"
                  ? "border-rose-800/40 bg-rose-950/20"
                  : "border-amber-800/40 bg-amber-950/20"
              }`}
            >
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                    warning.severity === "HIGH"
                      ? "bg-rose-950/60 text-rose-400 border border-rose-800/50"
                      : "bg-amber-950/60 text-amber-400 border border-amber-800/50"
                  }`}
                >
                  {warning.severity}
                </span>
                <span className="text-xs text-zinc-500 font-mono">
                  {warning.type.replace(/_/g, " ")}
                </span>
              </div>
              <p className="text-sm font-medium text-zinc-200">
                {warning.title}
              </p>
              <p className="text-xs text-[#A1A1AA] leading-relaxed">
                {warning.detail}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Claim-by-Claim Receipts */}
      {claims.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2 no-print" role="group" aria-label="Filter claims by verdict">
            {filterOptions.map((opt) => {
              const active = selectedFilter === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedFilter(opt.key)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400 ${
                    active
                      ? "border-zinc-400 bg-zinc-800 text-zinc-100"
                      : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${opt.dot}`} aria-hidden="true" />
                  {opt.label} ({opt.count})
                </button>
              );
            })}
          </div>
          <h2 className="text-sm font-medium text-zinc-300">
            Claim-by-Claim Receipts
          </h2>
          {visibleClaims.length === 0 && (
            <p className="text-xs text-zinc-600">No claims match this filter.</p>
          )}
          {visibleClaims.map((claim) => (
            <div
              key={claim.id}
              className="rounded-lg border border-zinc-800 bg-[#111113] divide-y divide-zinc-800"
            >
              {/* Claim header */}
              <div className="p-5 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <VerdictBadge bucket={claim.bucket} />
                  <span className="text-xs text-zinc-500">
                    {categoryLabel[claim.category] ?? categoryLabel.OTHER}
                  </span>
                  {claim.claimedDate && (
                    <span className="text-xs text-zinc-600 font-mono">
                      {claim.claimedDate}
                    </span>
                  )}
                  {claim.paidAuthorityFlag && (
                    <FlagBadge label="Paid Authority" tone="amber" />
                  )}
                </div>
                <p className="text-sm text-zinc-100 leading-relaxed">
                  {claim.text}
                </p>
                <p className="text-xs text-[#A1A1AA] leading-relaxed">
                  {claim.summary}
                </p>
              </div>

              {/* Time Machine Diff */}
              {claim.timeMachineDiff && (
                <div className="p-5 bg-[#18181B] space-y-3">
                  <p className="text-xs font-medium text-zinc-400">
                    Time Machine Diff
                  </p>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                    {[
                      ["Target", claim.timeMachineDiff.target],
                      ["Claimed", claim.timeMachineDiff.claimedDate],
                      ["Checked As Of", claim.timeMachineDiff.checkedAsOf],
                    ].map(([dt, dd]) => (
                      <div key={dt}>
                        <dt className="text-zinc-600">{dt}</dt>
                        <dd className="text-zinc-300 font-mono">{dd}</dd>
                      </div>
                    ))}
                    <div>
                      <dt className="text-zinc-600">Found in Index</dt>
                      <dd
                        className={
                          claim.timeMachineDiff.foundInIndex
                            ? "text-emerald-400"
                            : "text-rose-400"
                        }
                      >
                        {claim.timeMachineDiff.foundInIndex ? "Yes" : "No"}
                      </dd>
                    </div>
                  </dl>
                  <p
                    className={`text-xs leading-relaxed ${
                      claim.timeMachineDiff.mismatch
                        ? "text-rose-400"
                        : "text-zinc-400"
                    }`}
                  >
                    {claim.timeMachineDiff.mismatch ? "Mismatch: " : "Match: "}
                    {claim.timeMachineDiff.summary}
                  </p>
                  {claim.timeMachineDiff.sourceUrl && (
                    <a
                      href={claim.timeMachineDiff.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-zinc-500 hover:text-zinc-300 underline underline-offset-2 transition-colors break-all"
                    >
                      {claim.timeMachineDiff.sourceUrl}
                    </a>
                  )}
                </div>
              )}

              {/* Source Receipts */}
              {claim.evidence.length > 0 && (
                <div className="p-5 space-y-3">
                  <p className="text-xs font-medium text-zinc-400">
                    Source Receipts
                  </p>
                  <div className="divide-y divide-zinc-800/70">
                    {claim.evidence.map((ev, i) => (
                      <div key={i} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <SourceTierBadge tier={ev.tier} />
                          {ev.capturedAt && (
                            <span className="text-[10px] text-zinc-600 font-mono">
                              {ev.capturedAt}
                            </span>
                          )}
                        </div>
                        <a
                          href={ev.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block text-xs text-zinc-300 hover:text-zinc-100 underline underline-offset-2 transition-colors truncate"
                        >
                          {ev.title}
                        </a>
                        <p className="text-xs text-zinc-500 leading-relaxed">
                          {ev.snippet}
                        </p>
                        <p className="text-xs text-zinc-600 italic">
                          {ev.tierReason}
                        </p>
                        {ev.signalsMatched.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {ev.signalsMatched.map((s, j) => (
                              <FlagBadge key={j} label={s} tone="zinc" />
                            ))}
                          </div>
                        )}
                        {ev.paidPrFlags.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {ev.paidPrFlags.map((f, j) => (
                              <FlagBadge key={j} label={f} tone="amber" />
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* BS-Detector Interview Questions */}
              {claim.interviewQuestions.length > 0 && (
                <div className="p-5 space-y-3">
                  <p className="text-xs font-medium text-zinc-400">
                    BS-Detector Interview Questions
                  </p>
                  <div className="space-y-4">
                    {claim.interviewQuestions.map((q, i) => (
                      <div key={i} className="space-y-1.5">
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-zinc-800/60 text-zinc-500 border border-zinc-700/50">
                          {targetTypeLabel[q.targetType] ?? q.targetType}
                        </span>
                        <p className="text-sm text-zinc-200">{q.question}</p>
                        <p className="text-xs text-[#A1A1AA]">
                          <span className="text-zinc-600">
                            What to listen for:{" "}
                          </span>
                          {q.whatToListenFor}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Neutral Skips Audit Trail */}
      {(skippedSources.length > 0 || (summary.unrelatedResultsFiltered ?? 0) > 0) && (
        <div className="space-y-3">
          <h2 className="text-sm font-medium text-zinc-300">
            Neutral Skips Audit Trail
          </h2>
          <p className="text-xs text-zinc-500">
            Sources below were skipped — neutral, zero penalty applied. Names of
            other people are withheld (GDPR data minimisation).
          </p>
          <SkippedSourcesList
            skippedSources={skippedSources}
            unrelatedResultsFiltered={summary.unrelatedResultsFiltered}
          />
        </div>
      )}

      {/* Shortcut into the compliance tab (replaces the old accordion) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-[#111113] px-5 py-3">
        <p className="text-xs text-zinc-500">
          Audit certificate, PII-redacted copy, PDF dossier and recruiter drafts.
        </p>
        <button
          type="button"
          onClick={() => {
            setActiveTab("compliance");
            tabRefs.current.compliance?.focus();
          }}
          className={toolbarButton}
        >
          Open B2B &amp; Compliance Toolkit →
        </button>
      </div>
      </div>
      )}
    </div>
  );
}
