"use client";

import { useEffect, useRef } from "react";
import type { StreamEvent, StreamStage } from "@/types/dossier";

interface AgentStreamProps {
  events: StreamEvent[];
  isRunning: boolean;
}

const stageLabel: Record<StreamStage, string> = {
  INIT: "Init",
  EXTRACT: "Extract",
  SEARCH: "Search",
  TIME_MACHINE: "Time Machine",
  FETCH: "Fetch",
  VERIFY: "Verify",
  DONE: "Done",
  ERROR: "Error",
};

function formatTime(iso: string): string {
  try {
    return new Date(iso).toTimeString().slice(0, 8);
  } catch {
    return "—";
  }
}

export default function AgentStream({ events, isRunning }: AgentStreamProps) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    bottomRef.current?.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "nearest",
    });
  }, [events]);

  if (events.length === 0 && !isRunning) return null;

  return (
    <div className="rounded-lg border border-zinc-800 bg-[#111113] overflow-hidden">
      {/* Header bar */}
      <div className="flex items-center gap-2.5 px-4 py-3 border-b border-zinc-800">
        {isRunning ? (
          <span className="relative flex h-2 w-2 shrink-0">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
          </span>
        ) : (
          <span className="h-2 w-2 rounded-full bg-zinc-600 shrink-0" />
        )}
        <span className="text-xs font-medium text-zinc-400">
          {isRunning ? "Scanning…" : "Scan complete"}
        </span>
        {events.length > 0 && (
          <span className="ml-auto text-[10px] text-zinc-600 font-mono">
            {events.length} steps
          </span>
        )}
      </div>

      {/* Event feed */}
      <div
        className="max-h-72 overflow-y-auto px-4 py-3 space-y-2"
        aria-live="polite"
        aria-busy={isRunning}
      >
        {isRunning && events.length === 0 && (
          <div className="flex gap-3 items-start min-w-0">
            <span className="font-mono text-[10px] text-zinc-700 mt-px shrink-0 w-[52px] tabular-nums">
              --:--:--
            </span>
            <span className="text-xs text-zinc-500 leading-snug motion-safe:animate-pulse">
              Initializing verification pipeline…
            </span>
          </div>
        )}
        {events.map((ev) => (
          <div key={ev.id} className="flex gap-3 items-start min-w-0">
            {/* Timestamp */}
            <span className="font-mono text-[10px] text-zinc-600 mt-px shrink-0 w-[52px] tabular-nums">
              {formatTime(ev.timestamp)}
            </span>

            {/* Content */}
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className="font-mono text-[11px] font-medium text-zinc-400 shrink-0">
                  {stageLabel[ev.stage] ?? ev.stage}
                </span>
                <span className="text-xs text-zinc-300 leading-snug">
                  {ev.message}
                </span>
              </div>
              {ev.detail && (
                <p className="mt-0.5 font-mono text-[10px] text-zinc-500 break-all leading-relaxed">
                  {ev.detail}
                </p>
              )}
            </div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}
