"use client";

import { useEffect, useMemo, useState } from "react";
import AgentStream from "@/components/AgentStream";
import type { StreamEvent, StreamStage } from "@/types/dossier";

interface ForensicMissionControlProps {
  events: StreamEvent[];
  isRunning: boolean;
  subjectName?: string;
}

type EngineState = "idle" | "active" | "hit" | "flag" | "neutral";
type EngineId =
  | "claude"
  | "keenable_search"
  | "keenable_fetch"
  | "dated_search"
  | "identity_graph"
  | "timeline"
  | "github"
  | "commit_forensics"
  | "builder_platforms"
  | "packages"
  | "arxiv"
  | "rdap"
  | "wayback"
  | "prh_sec";

interface EngineDef {
  id: EngineId;
  name: string;
  short: string;
  ring: "inner" | "outer";
  match: (ev: StreamEvent) => boolean;
}

/**
 * The 14 real engines, matched against the emitAndLog() messages in
 * src/lib/verifier.ts. Nothing here is decorative: a node only lights up
 * when the pipeline actually logged that engine's output.
 */
const ENGINES: EngineDef[] = [
  // Inner ring
  {
    id: "claude",
    name: "Claude Verdict",
    short: "Claude",
    ring: "inner",
    match: (ev) =>
      /Extracting claims|Extracted \d+ claims|Evaluating evidence|Verification complete/i.test(
        ev.message
      ),
  },
  {
    id: "keenable_search",
    name: "Keenable Search",
    short: "Search",
    ring: "inner",
    match: (ev) => /Keenable search|Searching:|Got \d+ results/i.test(ev.message),
  },
  {
    id: "keenable_fetch",
    name: "Keenable Fetch",
    short: "Fetch",
    ring: "inner",
    match: (ev) =>
      /Fetching|Fetched \d+ pages|Paid PR|Syndicated PR|LOGIN_GATED/i.test(ev.message),
  },
  {
    id: "dated_search",
    name: "Dated Search",
    short: "Dated",
    ring: "inner",
    match: (ev) =>
      ev.stage === "TIME_MACHINE" && !/^(RDAP|Wayback)\b/i.test(ev.message),
  },
  {
    id: "identity_graph",
    name: "Identity Graph",
    short: "Identity",
    ring: "inner",
    match: (ev) =>
      /URL partition:|Two active lives|Link graph|Degree inflation/i.test(ev.message),
  },
  {
    id: "timeline",
    name: "71-Tech Timeline",
    short: "71-Tech",
    ring: "inner",
    match: (ev) => /^(Timeline consistency:|LinkedIn:)/i.test(ev.message),
  },
  // Outer ring
  {
    id: "github",
    name: "GitHub API",
    short: "GitHub",
    ring: "outer",
    match: (ev) => /^GitHub:/i.test(ev.message),
  },
  {
    id: "commit_forensics",
    name: "Commit Forensics",
    short: "Commits",
    ring: "outer",
    match: (ev) => /^Commit forensics/i.test(ev.message),
  },
  {
    id: "builder_platforms",
    name: "HF · HN · DEV.to",
    short: "Builders",
    ring: "outer",
    match: (ev) => /^Builder platforms:/i.test(ev.message),
  },
  {
    id: "packages",
    name: "npm / PyPI",
    short: "npm/PyPI",
    ring: "outer",
    match: (ev) => /^Package registries:/i.test(ev.message),
  },
  {
    id: "arxiv",
    name: "arXiv Papers",
    short: "arXiv",
    ring: "outer",
    match: (ev) => /^arXiv:/i.test(ev.message),
  },
  {
    id: "rdap",
    name: "RDAP Domain",
    short: "RDAP",
    ring: "outer",
    match: (ev) => /^RDAP /i.test(ev.message),
  },
  {
    id: "wayback",
    name: "Wayback Machine",
    short: "Wayback",
    ring: "outer",
    match: (ev) => /^Wayback /i.test(ev.message),
  },
  {
    id: "prh_sec",
    name: "PRH & SEC EDGAR",
    short: "PRH/SEC",
    ring: "outer",
    match: (ev) => /^(PRH:|SEC EDGAR:)/i.test(ev.message),
  },
];

const STAGE_ENGINES: Partial<Record<StreamStage, EngineId[]>> = {
  INIT: ["github"],
  EXTRACT: ["claude"],
  SEARCH: [
    "keenable_search",
    "commit_forensics",
    "builder_platforms",
    "packages",
    "arxiv",
    "prh_sec",
  ],
  TIME_MACHINE: ["dated_search", "rdap", "wayback"],
  FETCH: ["keenable_fetch"],
  VERIFY: ["timeline", "identity_graph", "claude"],
};

const FLAG_RE =
  /contradict|paid pr|syndicated|conflict|inflation|backdated|impossible|before it existed|mismatch|before the first|certificate\(s\)|two active lives|flags detected/i;
const NEUTRAL_RE =
  /unavailable|neutral|not[ _-]?found|no packages maintained|no filings|login_gated|no historical checks required|no exact-name/i;

function eventText(ev: StreamEvent): string {
  return `${ev.message} ${ev.detail ?? ""}`;
}

function classify(matched: StreamEvent[]): EngineState {
  const flagged = matched.some((ev) =>
    FLAG_RE.test(eventText(ev).replace(/\b0 contradict\w*/gi, ""))
  );
  if (flagged) return "flag";
  if (matched.every((ev) => NEUTRAL_RE.test(ev.message))) return "neutral";
  return "hit";
}

const STATE_COLOR: Record<EngineState, string> = {
  idle: "#3f3f46",
  active: "#38bdf8",
  hit: "#34d399",
  flag: "#fb7185",
  neutral: "#a1a1aa",
};

const STATE_LABEL: Record<EngineState, string> = {
  idle: "Idle",
  active: "Running",
  hit: "Evidence",
  flag: "Flagged",
  neutral: "Neutral",
};

const STATE_PILL: Record<EngineState, string> = {
  idle: "bg-zinc-900 text-zinc-500 border-zinc-800",
  active: "bg-sky-950/60 text-sky-400 border-sky-800/50",
  hit: "bg-emerald-950/60 text-emerald-400 border-emerald-800/50",
  flag: "bg-rose-950/60 text-rose-400 border-rose-800/50",
  neutral: "bg-zinc-800/60 text-zinc-400 border-zinc-700/50",
};

/* ------------------------------------------------------------------ */
/* Stage stepper                                                       */
/* ------------------------------------------------------------------ */

const STEPS: { label: string; stage: StreamStage }[] = [
  { label: "Extract", stage: "EXTRACT" },
  { label: "Search", stage: "SEARCH" },
  { label: "Historical", stage: "TIME_MACHINE" },
  { label: "Fetch", stage: "FETCH" },
  { label: "Verify", stage: "VERIFY" },
];

const STAGE_INDEX: Partial<Record<StreamStage, number>> = {
  INIT: 0,
  EXTRACT: 0,
  SEARCH: 1,
  TIME_MACHINE: 2,
  FETCH: 3,
  VERIFY: 4,
  DONE: 5,
};

/* ------------------------------------------------------------------ */
/* Geometry                                                            */
/* ------------------------------------------------------------------ */

const HUB = { x: 280, y: 195 };
const R_INNER = 84;
const R_OUTER = 152;
const NODE_R = 11;

interface PlacedEngine extends EngineDef {
  x: number;
  y: number;
  lx: number;
  ly: number;
  anchor: "start" | "middle" | "end";
}

function placeEngines(): PlacedEngine[] {
  const inner = ENGINES.filter((e) => e.ring === "inner");
  const outer = ENGINES.filter((e) => e.ring === "outer");
  const place = (list: EngineDef[], r: number, startDeg: number) =>
    list.map((e, i) => {
      const deg = startDeg + (360 / list.length) * i;
      const rad = (deg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const lr = r + NODE_R + 8;
      const anchor: PlacedEngine["anchor"] =
        Math.abs(cos) < 0.3 ? "middle" : cos > 0 ? "start" : "end";
      return {
        ...e,
        x: HUB.x + r * cos,
        y: HUB.y + r * sin,
        lx: HUB.x + lr * cos,
        ly: HUB.y + lr * sin + (sin > 0.3 ? 8 : sin < -0.3 ? -2 : 3.5),
        anchor,
      };
    });
  return [...place(inner, R_INNER, -90), ...place(outer, R_OUTER, -90 + 22.5)];
}

const PLACED = placeEngines();

function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function sumMatches(events: StreamEvent[], re: RegExp): number {
  let total = 0;
  for (const ev of events) {
    const m = ev.message.match(re);
    if (m) total += Number(m[1]) || 0;
  }
  return total;
}

function lastMatch(events: StreamEvent[], re: RegExp): number | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const m = events[i].message.match(re);
    if (m) return Number(m[1]);
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function ForensicMissionControl({
  events,
  isRunning,
  subjectName,
}: ForensicMissionControlProps) {
  const [selectedId, setSelectedId] = useState<EngineId | null>(null);
  const [hoveredId, setHoveredId] = useState<EngineId | null>(null);

  // Elapsed timer: ticks at 100ms while running, freezes on completion.
  // The start timestamp lives in the effect closure, so the frozen value is
  // exact even if the last tick was skipped.
  const [liveMs, setLiveMs] = useState<number | null>(null);

  useEffect(() => {
    if (!isRunning) return;
    const start = Date.now();
    setLiveMs(0);
    const tick = setInterval(() => setLiveMs(Date.now() - start), 100);
    return () => {
      clearInterval(tick);
      setLiveMs(Date.now() - start);
    };
  }, [isRunning]);

  const eventSpanMs = useMemo(() => {
    if (events.length < 2) return 0;
    const first = Date.parse(events[0].timestamp);
    const last = Date.parse(events[events.length - 1].timestamp);
    return Number.isFinite(first) && Number.isFinite(last) && last > first
      ? last - first
      : 0;
  }, [events]);

  const elapsedMs = isRunning ? (liveMs ?? 0) : (liveMs ?? eventSpanMs);

  const currentStage: StreamStage | null =
    events.length > 0 ? events[events.length - 1].stage : isRunning ? "INIT" : null;

  const furthestIndex = useMemo(() => {
    let max = -1;
    for (const ev of events) {
      const idx = STAGE_INDEX[ev.stage];
      if (idx !== undefined && idx > max) max = idx;
    }
    return max;
  }, [events]);

  const hasError = events.some((ev) => ev.stage === "ERROR");
  const isDone = events.some((ev) => ev.stage === "DONE");

  const engineData = useMemo(() => {
    const activeSet = new Set<EngineId>(
      isRunning && currentStage ? (STAGE_ENGINES[currentStage] ?? []) : []
    );
    const map = new Map<EngineId, { matched: StreamEvent[]; state: EngineState }>();
    for (const e of ENGINES) {
      const matched = events.filter(e.match);
      const state: EngineState =
        matched.length > 0 ? classify(matched) : activeSet.has(e.id) ? "active" : "idle";
      map.set(e.id, { matched, state });
    }
    return map;
  }, [events, isRunning, currentStage]);

  const engagedCount = ENGINES.filter(
    (e) => (engineData.get(e.id)?.matched.length ?? 0) > 0
  ).length;

  const claimsParsed =
    lastMatch(events, /(\d+) claims evaluated/i) ??
    lastMatch(events, /Extracted (\d+) claims/i);

  const pagesAndReceipts =
    sumMatches(events, /Got (\d+) results/i) +
    (lastMatch(events, /Fetched (\d+) pages/i) ?? 0) +
    sumMatches(events, /(\d+) public receipt\(s\)/i) +
    sumMatches(events, /: (\d+) commits/i) +
    sumMatches(events, /(\d+) package\(s\) maintained/i) +
    sumMatches(events, /arXiv: (\d+) paper\(s\)/i) +
    sumMatches(events, /SEC EDGAR: (\d+) filing\(s\)/i);

  const uniqueMatched = events.filter((ev) => ENGINES.some((e) => e.match(ev))).length;
  const verifyReached = furthestIndex >= 4;
  const signalsAudited = uniqueMatched + (verifyReached ? 71 : 0);

  const selected = selectedId ? PLACED.find((p) => p.id === selectedId) ?? null : null;
  const selectedData = selectedId ? engineData.get(selectedId) : undefined;
  const filteredEvents = selectedData ? selectedData.matched : events;
  const focusId = hoveredId ?? selectedId;

  function toggle(id: EngineId) {
    setSelectedId((cur) => (cur === id ? null : id));
  }

  const hubLabel = truncate(subjectName?.trim() || "Subject", 16);

  return (
    <div className="rounded-lg border border-zinc-800 bg-[#111113] p-4 sm:p-5 space-y-4 min-w-0">
      {/* Stage header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ol className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
          {STEPS.map((step, i) => {
            const complete = isDone || i < furthestIndex || (!isRunning && !hasError && i <= furthestIndex);
            const current = !complete && i === Math.max(0, furthestIndex) && (isRunning || hasError);
            const errored = current && hasError && !isRunning;
            return (
              <li key={step.stage} className="flex items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 transition-colors ${
                    errored
                      ? "border-rose-800/60 bg-rose-950/30 text-rose-400"
                      : current
                        ? "border-sky-800/60 bg-sky-950/30 text-sky-300"
                        : complete
                          ? "border-emerald-900/60 bg-emerald-950/20 text-emerald-400"
                          : "border-zinc-800 bg-zinc-900/40 text-zinc-600"
                  }`}
                  aria-current={current ? "step" : undefined}
                >
                  {complete ? (
                    <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none">
                      <path d="M2 5.2l2 2L8 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  ) : (
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 rounded-full ${
                        errored
                          ? "bg-rose-400"
                          : current
                            ? "bg-sky-400 motion-safe:animate-pulse"
                            : "bg-zinc-700"
                      }`}
                    />
                  )}
                  {i + 1}. {step.label}
                </span>
                {i < STEPS.length - 1 && (
                  <span aria-hidden="true" className="text-zinc-700">
                    →
                  </span>
                )}
              </li>
            );
          })}
        </ol>
        <span className="font-mono text-xs tabular-nums text-zinc-400" aria-label="Elapsed time">
          {(elapsedMs / 1000).toFixed(1)}s
        </span>
      </div>

      {/* KPI tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-zinc-800 rounded-md overflow-hidden border border-zinc-800">
        {[
          { label: "Active engines", value: `${engagedCount} / 14` },
          { label: "Claims parsed", value: claimsParsed !== null ? String(claimsParsed) : "—" },
          { label: "Pages and receipts", value: String(pagesAndReceipts) },
          {
            label: "Signals audited",
            value: verifyReached ? `${signalsAudited}+` : String(signalsAudited),
          },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-[#0c0c0e] px-3 py-2.5 min-w-0">
            <p className="text-[11px] text-zinc-500 truncate">
              {kpi.label}
            </p>
            <p className="mt-0.5 font-mono text-base font-medium tabular-nums text-zinc-100">
              {kpi.value}
            </p>
          </div>
        ))}
      </div>

      {/* Body */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Radar */}
        <div className="lg:col-span-7 min-w-0 rounded-md border border-zinc-800 bg-[#0c0c0e] overflow-hidden">
          <div className="overflow-hidden">
            <svg
              viewBox="0 0 560 390"
              className="block w-full h-auto"
              role="group"
              aria-label="Forensic engine signal radar"
            >
              <defs>
                <radialGradient id="fmc-hub" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#10b981" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
                </radialGradient>
                {/* Fades from the trailing edge (top) to the leading edge (bottom),
                    so the clockwise sweep reads like a radar beam with a tail. */}
                <linearGradient id="fmc-sweep" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10b981" stopOpacity="0" />
                  <stop offset="100%" stopColor="#10b981" stopOpacity="0.28" />
                </linearGradient>
              </defs>

              {/* Rings */}
              <circle cx={HUB.x} cy={HUB.y} r={R_OUTER + 26} fill="url(#fmc-hub)" opacity="0.5" />
              <circle cx={HUB.x} cy={HUB.y} r={R_INNER} fill="none" stroke="#27272a" strokeDasharray="2 4" />
              <circle cx={HUB.x} cy={HUB.y} r={R_OUTER} fill="none" stroke="#27272a" strokeDasharray="2 4" />
              <line x1={HUB.x - R_OUTER - 14} y1={HUB.y} x2={HUB.x + R_OUTER + 14} y2={HUB.y} stroke="#18181b" />
              <line x1={HUB.x} y1={HUB.y - R_OUTER - 14} x2={HUB.x} y2={HUB.y + R_OUTER + 14} stroke="#18181b" />

              {/* Radar sweep (CSS animation is gated by prefers-reduced-motion) */}
              {isRunning && (
                <g className="animate-radar-sweep" aria-hidden="true">
                  <circle cx={HUB.x} cy={HUB.y} r={R_OUTER} fill="none" stroke="none" />
                  <path
                    d={`M ${HUB.x} ${HUB.y} L ${HUB.x + R_OUTER} ${HUB.y} A ${R_OUTER} ${R_OUTER} 0 0 0 ${
                      HUB.x + R_OUTER * Math.cos(-Math.PI / 4)
                    } ${HUB.y + R_OUTER * Math.sin(-Math.PI / 4)} Z`}
                    fill="url(#fmc-sweep)"
                  />
                  {/* Leading edge of the beam */}
                  <line
                    x1={HUB.x}
                    y1={HUB.y}
                    x2={HUB.x + R_OUTER}
                    y2={HUB.y}
                    stroke="#10b981"
                    strokeOpacity="0.6"
                    strokeWidth="1.25"
                    strokeLinecap="round"
                  />
                </g>
              )}

              {/* Wires */}
              {PLACED.map((p) => {
                const state = engineData.get(p.id)?.state ?? "idle";
                if (state === "idle") return null;
                const dim = focusId !== null && focusId !== p.id;
                const isActive = state === "active";
                return (
                  <line
                    key={`w-${p.id}`}
                    x1={HUB.x}
                    y1={HUB.y}
                    x2={p.x}
                    y2={p.y}
                    stroke={STATE_COLOR[state]}
                    strokeWidth={focusId === p.id ? 1.5 : 1}
                    strokeOpacity={dim ? 0.12 : isActive ? 0.7 : 0.35}
                    strokeDasharray={isActive ? "4 4" : undefined}
                    className={isActive && isRunning ? "animate-signal-dash" : undefined}
                  />
                );
              })}

              {/* Hub */}
              <circle cx={HUB.x} cy={HUB.y} r={30} fill="#111113" stroke="#3f3f46" />
              <circle cx={HUB.x} cy={HUB.y} r={3} fill={isRunning ? "#38bdf8" : "#10b981"} />
              <text
                x={HUB.x}
                y={HUB.y + 46}
                textAnchor="middle"
                className="fill-zinc-200 font-mono"
                fontSize="11"
              >
                {hubLabel}
              </text>

              {/* Engine nodes */}
              {PLACED.map((p) => {
                const data = engineData.get(p.id);
                const state = data?.state ?? "idle";
                const count = data?.matched.length ?? 0;
                const isSel = selectedId === p.id;
                const isHover = hoveredId === p.id;
                const dim = focusId !== null && focusId !== p.id;
                return (
                  <g
                    key={p.id}
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSel}
                    aria-label={`${p.name}: ${STATE_LABEL[state]}, ${count} log event${count === 1 ? "" : "s"}`}
                    className="cursor-pointer outline-none"
                    opacity={dim ? 0.35 : 1}
                    onClick={() => toggle(p.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        toggle(p.id);
                      }
                    }}
                    onMouseEnter={() => setHoveredId(p.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onFocus={() => setHoveredId(p.id)}
                    onBlur={() => setHoveredId(null)}
                  >
                    {(isSel || isHover) && (
                      <circle
                        cx={p.x}
                        cy={p.y}
                        r={NODE_R + 5}
                        fill="none"
                        stroke={isSel ? "#e4e4e7" : "#71717a"}
                        strokeWidth="1"
                      />
                    )}
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={NODE_R}
                      fill="#111113"
                      stroke={STATE_COLOR[state]}
                      strokeOpacity={state === "idle" ? 1 : 0.8}
                    />
                    <circle cx={p.x} cy={p.y} r={4} fill={STATE_COLOR[state]} />
                    {state === "active" && (
                      <circle
                        cx={p.x}
                        cy={p.y}
                        r={NODE_R}
                        fill="none"
                        stroke="#38bdf8"
                        strokeOpacity="0.5"
                        className="motion-safe:animate-pulse"
                      />
                    )}
                    <text
                      x={p.lx}
                      y={p.ly}
                      textAnchor={p.anchor}
                      fontSize="10"
                      className={`font-mono ${isSel || isHover ? "fill-zinc-100" : "fill-zinc-400"}`}
                    >
                      {p.short}
                    </text>
                    {count > 0 && (
                      <g aria-hidden="true">
                        <circle cx={p.x + 10} cy={p.y - 10} r={6.5} fill="#18181b" stroke="#3f3f46" />
                        <text
                          x={p.x + 10}
                          y={p.y - 7.2}
                          textAnchor="middle"
                          fontSize="8"
                          className="fill-zinc-300 font-mono"
                        >
                          {count > 9 ? "9+" : count}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Legend */}
          <div className="flex flex-wrap gap-x-3 gap-y-1 px-3 pb-2 text-[10px] font-mono text-zinc-500">
            {(["hit", "flag", "neutral", "active", "idle"] as EngineState[]).map((s) => (
              <span key={s} className="inline-flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: STATE_COLOR[s] }} />
                {STATE_LABEL[s]}
              </span>
            ))}
          </div>

          {/* Inspector */}
          <div className="border-t border-zinc-800 px-3 py-3 space-y-2" aria-live="polite">
            {selected && selectedData ? (
              <>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-medium text-zinc-100">{selected.name}</span>
                  <span
                    className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-medium ${STATE_PILL[selectedData.state]}`}
                  >
                    {STATE_LABEL[selectedData.state]}
                  </span>
                  <span className="text-[10px] font-mono text-zinc-600">
                    {selectedData.matched.length} event{selectedData.matched.length === 1 ? "" : "s"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedId(null)}
                    className="ml-auto text-xs text-zinc-500 hover:text-zinc-300 transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
                  >
                    Clear
                  </button>
                </div>
                {selectedData.matched.length > 0 ? (
                  <ul className="max-h-32 overflow-y-auto space-y-1">
                    {selectedData.matched.map((ev) => (
                      <li key={ev.id} className="text-xs text-zinc-300 leading-snug break-words">
                        {ev.message}
                        {ev.detail && (
                          <span className="block font-mono text-[10px] text-zinc-500 break-all">
                            {ev.detail}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-zinc-500">
                    {selectedData.state === "active"
                      ? "Engine running — waiting for its first log line."
                      : "No telemetry from this engine in this scan (not triggered or nothing to report)."}
                  </p>
                )}
              </>
            ) : (
              <p className="text-xs text-zinc-500">
                Click any of the 14 engine nodes to inspect its live telemetry
              </p>
            )}
          </div>
        </div>

        {/* Live forensic log */}
        <div className="lg:col-span-5 min-w-0">
          <AgentStream events={filteredEvents} isRunning={isRunning} />
          {selected && filteredEvents.length === 0 && !isRunning && (
            <p className="text-xs text-zinc-600 px-1">No log lines for {selected.name}.</p>
          )}
        </div>
      </div>
    </div>
  );
}
