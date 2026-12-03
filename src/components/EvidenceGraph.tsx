"use client";

import { useMemo, useState, type KeyboardEvent } from "react";
import type {
  ClaimCategory,
  EvidenceItem,
  ScanReport,
  SourceTier,
  TeaserReport,
  VerdictBucket,
} from "@/types/dossier";
import { VerdictBadge, SourceTierBadge, FlagBadge } from "@/components/EvidenceBadge";

type EvidenceGraphProps =
  | { mode: "teaser"; report: TeaserReport; onUnlockClick?: () => void }
  | {
      mode: "full";
      report: ScanReport;
      onSelectClaimId?: (claimId: string | null) => void;
    };

interface ClaimNode {
  id: string;
  text: string;
  category: ClaimCategory;
  claimedDate?: string;
  bucket: VerdictBucket;
  paidAuthorityFlag: boolean;
  receiptCount: number;
  summary?: string;
  evidence: EvidenceItem[];
}

interface SourceNode {
  url: string;
  host: string;
  tier: SourceTier;
  paid: boolean;
  title: string;
  claimIds: string[];
}

const MAX_CLAIMS = 8;
const MAX_SOURCES = 10;
const ROW = 44;
const TOP = 34;
const X_SUBJECT = 95;
const X_CLAIM = 430;
const X_RIGHT = 775;
const SUBJECT_W = 150;
const CLAIM_W = 230;
const RIGHT_W = 190;
const CLAIM_H = 34;
const RIGHT_H = 30;

const BUCKET_COLOR: Record<VerdictBucket, string> = {
  VERIFIED: "#34d399",
  PRIVATE_UNVERIFIABLE: "#a1a1aa",
  CONTRADICTED: "#fb7185",
};

const TIER_RANK: Record<SourceTier, number> = {
  TIER_1_INDEPENDENT: 1,
  TIER_2_SELF_OR_PAID: 2,
  TIER_3_CONTRADICTED: 3,
};

const TIER_COLOR: Record<SourceTier, string> = {
  TIER_1_INDEPENDENT: "#34d399",
  TIER_2_SELF_OR_PAID: "#fbbf24",
  TIER_3_CONTRADICTED: "#fb7185",
};

const categoryLabel: Record<ClaimCategory, string> = {
  WORK: "Work",
  STARTUP: "Startup",
  EDUCATION: "Education",
  OPEN_SOURCE: "Open Source",
  PRESS: "Press",
  AWARD: "Award",
  OTHER: "Other",
};

function truncate(s: string, max: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function bezier(x1: number, y1: number, x2: number, y2: number): string {
  const mx = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
}

function activateOnKey(e: KeyboardEvent<SVGGElement>, fn: () => void) {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    fn();
  }
}

export default function EvidenceGraph(props: EvidenceGraphProps) {
  const { mode } = props;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const claims: ClaimNode[] = useMemo(() => {
    if (props.mode === "teaser") {
      return props.report.claimPreviews.map((c) => ({
        id: c.id,
        text: c.text,
        category: c.category,
        claimedDate: c.claimedDate,
        bucket: c.bucket,
        paidAuthorityFlag: c.paidAuthorityFlag,
        receiptCount: c.evidenceCount,
        evidence: [],
      }));
    }
    return props.report.claims.map((c) => ({
      id: c.id,
      text: c.text,
      category: c.category,
      claimedDate: c.claimedDate,
      bucket: c.bucket,
      paidAuthorityFlag: c.paidAuthorityFlag,
      receiptCount: c.evidence.length,
      summary: c.summary,
      evidence: c.evidence,
    }));
  }, [props.mode, props.report]);

  const shown = claims.slice(0, MAX_CLAIMS);
  const hiddenCount = claims.length - shown.length;

  const sources: SourceNode[] = useMemo(() => {
    if (mode !== "full") return [];
    const byUrl = new Map<string, SourceNode>();
    for (const c of claims.slice(0, MAX_CLAIMS)) {
      for (const ev of c.evidence) {
        const existing = byUrl.get(ev.url);
        if (existing) {
          if (!existing.claimIds.includes(c.id)) existing.claimIds.push(c.id);
          if (TIER_RANK[ev.tier] > TIER_RANK[existing.tier]) existing.tier = ev.tier;
          if (ev.paidPrFlags.length > 0) existing.paid = true;
        } else {
          byUrl.set(ev.url, {
            url: ev.url,
            host: hostOf(ev.url),
            tier: ev.tier,
            paid: ev.paidPrFlags.length > 0,
            title: ev.title,
            claimIds: [c.id],
          });
        }
      }
    }
    return [...byUrl.values()]
      .sort(
        (a, b) =>
          TIER_RANK[a.tier] - TIER_RANK[b.tier] || b.claimIds.length - a.claimIds.length
      )
      .slice(0, MAX_SOURCES);
  }, [mode, claims]);

  if (claims.length === 0) return null;

  const rows = Math.max(shown.length, mode === "full" ? Math.ceil(sources.length * 0.8) : 0, 5);
  const height = Math.min(420, Math.max(320, TOP * 2 + rows * ROW));
  const claimY = (i: number) =>
    shown.length === 1
      ? height / 2
      : TOP + CLAIM_H / 2 + (i * (height - 2 * TOP - CLAIM_H)) / (shown.length - 1);
  const sourceY = (i: number) =>
    sources.length === 1
      ? height / 2
      : TOP + RIGHT_H / 2 + (i * (height - 2 * TOP - RIGHT_H)) / (sources.length - 1);
  const subjectY = height / 2;

  const claimIndex = new Map(shown.map((c, i) => [c.id, i]));

  const activeId = hoveredId ?? selectedId;
  const activeClaimId = activeId?.startsWith("claim:") ? activeId.slice(6) : null;
  const activeSourceUrl = activeId?.startsWith("src:") ? activeId.slice(4) : null;
  const activeSource = activeSourceUrl
    ? sources.find((s) => s.url === activeSourceUrl) ?? null
    : null;

  // Connected set for focus + dimming.
  const litClaims = new Set<string>();
  const litSources = new Set<string>();
  if (activeClaimId) {
    litClaims.add(activeClaimId);
    for (const s of sources) if (s.claimIds.includes(activeClaimId)) litSources.add(s.url);
  } else if (activeSource) {
    litSources.add(activeSource.url);
    for (const id of activeSource.claimIds) litClaims.add(id);
  }
  const focusing = activeId !== null;

  function select(id: string | null) {
    const next = id === selectedId ? null : id;
    setSelectedId(next);
    if (props.mode === "full") {
      props.onSelectClaimId?.(next?.startsWith("claim:") ? next.slice(6) : null);
    }
  }

  function hoverHandlers(id: string) {
    return {
      onMouseEnter: () => setHoveredId(id),
      onMouseLeave: () => setHoveredId(null),
      onFocus: () => setHoveredId(id),
      onBlur: () => setHoveredId(null),
    };
  }

  const subject = props.report.input;
  const subtitle = [subject.handle ? `@${subject.handle.replace(/^@/, "")}` : "", subject.companyOrOrg ?? ""]
    .filter(Boolean)
    .join(" · ");

  // Inspector target (selection wins over hover so the strip is stable while scanning)
  const inspectId = selectedId ?? hoveredId;
  const inspectClaim = inspectId?.startsWith("claim:")
    ? claims.find((c) => c.id === inspectId.slice(6)) ?? null
    : null;
  const inspectSource = inspectId?.startsWith("src:")
    ? sources.find((s) => s.url === inspectId.slice(4)) ?? null
    : null;

  return (
    <div className="rounded-lg border border-zinc-800 bg-[#111113] min-w-0 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-zinc-800">
        <h2 className="text-sm font-medium text-zinc-300">Evidence Constellation</h2>
        <span className="font-mono text-[10px] text-zinc-500">
          {claims.length} claim{claims.length === 1 ? "" : "s"}
          {mode === "full"
            ? ` · ${sources.length} top source${sources.length === 1 ? "" : "s"} (Tier 1 → 3)`
            : " · receipts locked"}
        </span>
      </div>

      <div className="overflow-hidden bg-[#0c0c0e]">
        <div className="overflow-x-auto">
          <svg
            viewBox={`0 0 920 ${height}`}
            className="block w-full min-w-[640px] h-auto"
            role="group"
            aria-label="Evidence constellation linking the subject, each claim and its source receipts"
          >
            {/* Column captions */}
            <g className="font-mono" fontSize="9" fill="#52525b">
              <text x={X_SUBJECT} y={16} textAnchor="middle">SUBJECT</text>
              <text x={X_CLAIM} y={16} textAnchor="middle">CLAIMS</text>
              <text x={X_RIGHT} y={16} textAnchor="middle">
                {mode === "full" ? "SOURCE RECEIPTS" : "LOCKED RECEIPTS"}
              </text>
            </g>

            {/* Subject → claim edges */}
            {shown.map((c, i) => {
              const lit = litClaims.has(c.id);
              return (
                <path
                  key={`se-${c.id}`}
                  d={bezier(X_SUBJECT + SUBJECT_W / 2, subjectY, X_CLAIM - CLAIM_W / 2, claimY(i))}
                  fill="none"
                  stroke={lit ? BUCKET_COLOR[c.bucket] : "#3f3f46"}
                  strokeWidth={lit ? 1.75 : 1}
                  strokeOpacity={lit ? 0.9 : 0.6}
                  className={`transition-opacity ${focusing && !lit ? "opacity-20" : ""}`}
                />
              );
            })}

            {/* Claim → right-column edges */}
            {mode === "teaser"
              ? shown.map((c, i) => {
                  const lit = litClaims.has(c.id);
                  return (
                    <path
                      key={`le-${c.id}`}
                      d={bezier(X_CLAIM + CLAIM_W / 2, claimY(i), X_RIGHT - RIGHT_W / 2, claimY(i))}
                      fill="none"
                      stroke={lit ? BUCKET_COLOR[c.bucket] : "#3f3f46"}
                      strokeWidth={lit ? 1.75 : 1}
                      strokeDasharray="3 4"
                      className={`transition-opacity ${focusing && !lit ? "opacity-20" : ""}`}
                    />
                  );
                })
              : sources.flatMap((s, si) =>
                  s.claimIds.map((cid) => {
                    const ci = claimIndex.get(cid);
                    if (ci === undefined) return null;
                    const claim = shown[ci];
                    const lit = litClaims.has(cid) && litSources.has(s.url);
                    return (
                      <path
                        key={`ce-${cid}-${s.url}`}
                        d={bezier(X_CLAIM + CLAIM_W / 2, claimY(ci), X_RIGHT - RIGHT_W / 2, sourceY(si))}
                        fill="none"
                        stroke={lit ? BUCKET_COLOR[claim.bucket] : "#3f3f46"}
                        strokeWidth={lit ? 1.75 : 1}
                        strokeOpacity={lit ? 0.95 : 0.6}
                        className={`transition-opacity ${focusing && !lit ? "opacity-20" : ""}`}
                      />
                    );
                  })
                )}

            {/* Subject node */}
            <g className={`transition-opacity ${focusing && !activeClaimId && !activeSource ? "opacity-20" : ""}`}>
              <rect
                x={X_SUBJECT - SUBJECT_W / 2}
                y={subjectY - 28}
                width={SUBJECT_W}
                height={56}
                rx={6}
                fill="#111113"
                stroke="#52525b"
              />
              <circle cx={X_SUBJECT - SUBJECT_W / 2 + 14} cy={subjectY - 8} r={3} fill="#10b981" />
              <text x={X_SUBJECT - SUBJECT_W / 2 + 24} y={subjectY - 5} fontSize="11" fill="#f4f4f5">
                {truncate(subject.name || "Subject", 19)}
              </text>
              <text
                x={X_SUBJECT - SUBJECT_W / 2 + 12}
                y={subjectY + 14}
                fontSize="9"
                fill="#71717a"
                className="font-mono"
              >
                {truncate(subtitle || "anchored subject", 24)}
              </text>
            </g>

            {/* Claim nodes */}
            {shown.map((c, i) => {
              const id = `claim:${c.id}`;
              const y = claimY(i);
              const lit = litClaims.has(c.id);
              const isSel = selectedId === id;
              const x0 = X_CLAIM - CLAIM_W / 2;
              return (
                <g
                  key={id}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSel}
                  aria-label={`Claim: ${c.text}. ${c.bucket.replace(/_/g, " ").toLowerCase()}`}
                  className={`cursor-pointer outline-none transition-opacity ${focusing && !lit ? "opacity-20" : ""}`}
                  onClick={() => select(id)}
                  onKeyDown={(e) => activateOnKey(e, () => select(id))}
                  {...hoverHandlers(id)}
                >
                  {c.paidAuthorityFlag && (
                    <rect
                      x={x0 - 3}
                      y={y - CLAIM_H / 2 - 3}
                      width={CLAIM_W + 6}
                      height={CLAIM_H + 6}
                      rx={7}
                      fill="none"
                      stroke="#fbbf24"
                      strokeOpacity="0.7"
                    />
                  )}
                  <rect
                    x={x0}
                    y={y - CLAIM_H / 2}
                    width={CLAIM_W}
                    height={CLAIM_H}
                    rx={5}
                    fill={isSel ? "#18181b" : "#111113"}
                    stroke={isSel || lit ? BUCKET_COLOR[c.bucket] : "#27272a"}
                  />
                  <rect x={x0} y={y - CLAIM_H / 2} width={3} height={CLAIM_H} rx={1.5} fill={BUCKET_COLOR[c.bucket]} />
                  <text x={x0 + 10} y={y - 2} fontSize="10.5" fill="#e4e4e7">
                    {truncate(c.text, 38)}
                  </text>
                  <text x={x0 + 10} y={y + 11} fontSize="8.5" fill="#71717a" className="font-mono">
                    {(categoryLabel[c.category] ?? categoryLabel.OTHER).toUpperCase()}
                    {c.claimedDate ? ` · ${truncate(c.claimedDate, 14)}` : ""}
                    {c.paidAuthorityFlag ? " · PAID" : ""}
                  </text>
                </g>
              );
            })}

            {/* Right column */}
            {mode === "teaser"
              ? shown.map((c, i) => {
                  const id = `claim:${c.id}`;
                  const y = claimY(i);
                  const lit = litClaims.has(c.id);
                  const x0 = X_RIGHT - RIGHT_W / 2;
                  return (
                    <g
                      key={`lock-${c.id}`}
                      role="button"
                      tabIndex={0}
                      aria-label={`${c.receiptCount} locked receipts for claim: ${c.text}`}
                      className={`cursor-pointer outline-none transition-opacity ${focusing && !lit ? "opacity-20" : ""}`}
                      onClick={() => select(id)}
                      onKeyDown={(e) => activateOnKey(e, () => select(id))}
                      {...hoverHandlers(id)}
                    >
                      <rect
                        x={x0}
                        y={y - RIGHT_H / 2}
                        width={RIGHT_W}
                        height={RIGHT_H}
                        rx={5}
                        fill="#0f0f11"
                        stroke={c.receiptCount > 0 ? "#b45309" : "#3f3f46"}
                        strokeOpacity={lit ? 1 : 0.6}
                        strokeDasharray="4 3"
                      />
                      <text x={x0 + 10} y={y + 3.5} fontSize="10" fill={c.receiptCount > 0 ? "#fbbf24" : "#71717a"}>
                        {c.receiptCount > 0
                          ? `🔒 ${c.receiptCount} receipt${c.receiptCount === 1 ? "" : "s"}`
                          : "No receipts found"}
                      </text>
                    </g>
                  );
                })
              : sources.map((s, si) => {
                  const id = `src:${s.url}`;
                  const y = sourceY(si);
                  const lit = litSources.has(s.url);
                  const isSel = selectedId === id;
                  const x0 = X_RIGHT - RIGHT_W / 2;
                  return (
                    <g
                      key={id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={isSel}
                      aria-label={`Source ${s.host}, tier ${TIER_RANK[s.tier]}${s.paid ? ", paid authority" : ""}, cited by ${s.claimIds.length} claim${s.claimIds.length === 1 ? "" : "s"}`}
                      className={`cursor-pointer outline-none transition-opacity ${focusing && !lit ? "opacity-20" : ""}`}
                      onClick={() => select(id)}
                      onKeyDown={(e) => activateOnKey(e, () => select(id))}
                      {...hoverHandlers(id)}
                    >
                      <rect
                        x={x0}
                        y={y - RIGHT_H / 2}
                        width={RIGHT_W}
                        height={RIGHT_H}
                        rx={5}
                        fill={isSel ? "#18181b" : "#111113"}
                        stroke={isSel || lit ? TIER_COLOR[s.tier] : "#27272a"}
                      />
                      <rect
                        x={x0 + 8}
                        y={y - 7}
                        width={20}
                        height={14}
                        rx={3}
                        fill="none"
                        stroke={TIER_COLOR[s.tier]}
                        strokeOpacity="0.6"
                      />
                      <text x={x0 + 18} y={y + 3} textAnchor="middle" fontSize="8.5" fill={TIER_COLOR[s.tier]} className="font-mono">
                        T{TIER_RANK[s.tier]}
                      </text>
                      <text x={x0 + 34} y={y + 3.5} fontSize="10" fill="#d4d4d8">
                        {truncate(s.host, 22)}
                      </text>
                      {s.paid && <circle cx={x0 + RIGHT_W - 12} cy={y} r={3} fill="#fbbf24" />}
                    </g>
                  );
                })}
          </svg>
        </div>
      </div>

      {hiddenCount > 0 && (
        <p className="px-4 pt-2 font-mono text-[10px] text-zinc-600">
          +{hiddenCount} more in list below
        </p>
      )}

      {/* Forensic inspector strip */}
      <div className="border-t border-zinc-800 px-4 py-3 space-y-2 mt-2" aria-live="polite">
        {inspectClaim ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <VerdictBadge bucket={inspectClaim.bucket} />
              <span className="text-xs text-zinc-500">{categoryLabel[inspectClaim.category]}</span>
              {inspectClaim.paidAuthorityFlag && <FlagBadge label="Paid Authority" tone="amber" />}
              {selectedId && (
                <button
                  type="button"
                  onClick={() => select(null)}
                  className="ml-auto text-xs text-zinc-500 hover:text-zinc-300 transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
                >
                  Clear
                </button>
              )}
            </div>
            <p className="text-sm text-zinc-200 leading-relaxed break-words">{inspectClaim.text}</p>
            {props.mode === "full" ? (
              <>
                {inspectClaim.summary && (
                  <p className="text-xs text-[#A1A1AA] leading-relaxed">{inspectClaim.summary}</p>
                )}
                {inspectClaim.evidence.length > 0 ? (
                  <ul className="space-y-2 max-h-56 overflow-y-auto">
                    {inspectClaim.evidence.map((ev, i) => (
                      <li key={`${ev.url}-${i}`} className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <SourceTierBadge tier={ev.tier} />
                          {ev.paidPrFlags.length > 0 && <FlagBadge label="Paid PR" tone="amber" />}
                          <a
                            href={ev.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-zinc-300 hover:text-zinc-100 underline underline-offset-2 truncate min-w-0 max-w-full"
                          >
                            {hostOf(ev.url)}
                          </a>
                        </div>
                        {ev.snippet && (
                          <p className="text-xs text-zinc-500 leading-relaxed line-clamp-2">{ev.snippet}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-zinc-600">No source receipts cited for this claim.</p>
                )}
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-zinc-500">
                  {inspectClaim.receiptCount} source receipt
                  {inspectClaim.receiptCount === 1 ? "" : "s"}, verdict reasoning and interview probes are gated.
                </p>
                {props.onUnlockClick && (
                  <button
                    type="button"
                    onClick={props.onUnlockClick}
                    className="px-3 py-1.5 text-xs rounded-md bg-zinc-100 text-zinc-950 font-medium hover:bg-white transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
                  >
                    Unlock full Tier 1–3 sources via Creem
                  </button>
                )}
              </div>
            )}
          </>
        ) : inspectSource && props.mode === "full" ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium text-zinc-100 break-all">{inspectSource.host}</span>
              <SourceTierBadge tier={inspectSource.tier} />
              {inspectSource.paid ? (
                <FlagBadge label="Paid PR signals" tone="amber" />
              ) : (
                <FlagBadge label="No paid-PR signals" tone="zinc" />
              )}
              {selectedId && (
                <button
                  type="button"
                  onClick={() => select(null)}
                  className="ml-auto text-xs text-zinc-500 hover:text-zinc-300 transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
                >
                  Clear
                </button>
              )}
            </div>
            <a
              href={inspectSource.url}
              target="_blank"
              rel="noopener noreferrer"
              className="block text-xs text-zinc-400 hover:text-zinc-200 underline underline-offset-2 truncate"
            >
              {inspectSource.title || inspectSource.url}
            </a>
            <p className="text-[11px] text-zinc-500">
              Backs {inspectSource.claimIds.length} claim{inspectSource.claimIds.length === 1 ? "" : "s"}:
            </p>
            <ul className="space-y-1.5">
              {claims
                .filter((c) => c.evidence.some((ev) => ev.url === inspectSource.url))
                .map((c) => (
                  <li key={c.id} className="flex items-start gap-2 text-xs text-zinc-300 min-w-0">
                    <span
                      className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: BUCKET_COLOR[c.bucket] }}
                      aria-hidden="true"
                    />
                    <span className="break-words min-w-0">{c.text}</span>
                  </li>
                ))}
            </ul>
          </>
        ) : (
          <p className="text-xs text-zinc-500">
            {mode === "full"
              ? "Hover or select a claim or source node to trace which receipts back it."
              : "Hover or select a claim to see what its locked receipts cover."}
          </p>
        )}
      </div>
    </div>
  );
}
