"use client";

import { useEffect, useRef, useState } from "react";

export interface HowItWorksStep {
  title: string;
  body: string;
}

interface HowItWorksTimelineProps {
  brandName: string;
  steps: HowItWorksStep[];
}

/** Fraction of the viewport height at which a step becomes the active one. */
const ACTIVE_ANCHOR = 0.6;

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Scroll-driven vertical timeline for the "How it works" section.
 * - Steps fade and slide in once as they enter the viewport (IntersectionObserver).
 * - A thin line fills from the first to the last step as the user scrolls.
 * - The step whose marker has passed the anchor line is highlighted.
 * - prefers-reduced-motion: everything is shown at once, with no transitions or pulse.
 * Before hydration (and without JS) all steps render fully visible.
 */
export default function HowItWorksTimeline({ brandName, steps }: HowItWorksTimelineProps) {
  const listRef = useRef<HTMLOListElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLLIElement | null)[]>([]);
  const dotRefs = useRef<(HTMLSpanElement | null)[]>([]);

  const [mounted, setMounted] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [revealed, setRevealed] = useState<boolean[]>(() => steps.map(() => false));
  const [active, setActive] = useState(-1);
  const [line, setLine] = useState<{ top: number; height: number } | null>(null);

  // Track the reduced-motion preference (and react if the user changes it).
  useEffect(() => {
    setMounted(true);
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  // Reveal each step once as it scrolls into view.
  useEffect(() => {
    if (reducedMotion || typeof IntersectionObserver === "undefined") {
      setRevealed(steps.map(() => true));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const i = Number((entry.target as HTMLElement).dataset.index);
          setRevealed((prev) => (prev[i] ? prev : prev.map((v, j) => (j === i ? true : v))));
          io.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -12% 0px", threshold: 0.15 }
    );
    itemRefs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, [reducedMotion, steps]);

  // Line geometry, fill progress and active step, throttled to one update per animation frame.
  useEffect(() => {
    let frame = 0;

    const measure = () => {
      frame = 0;
      const list = listRef.current;
      if (!list) return;

      // offsetTop ignores CSS transforms, so the slide-in offset never skews the line.
      const centers: number[] = [];
      for (let i = 0; i < steps.length; i++) {
        const item = itemRefs.current[i];
        const dot = dotRefs.current[i];
        if (!item || !dot) return;
        centers.push(item.offsetTop + dot.offsetTop + dot.offsetHeight / 2);
      }
      const first = centers[0] ?? 0;
      const last = centers[centers.length - 1] ?? first;
      const height = Math.max(0, last - first);
      setLine((prev) =>
        prev && Math.abs(prev.top - first) < 0.5 && Math.abs(prev.height - height) < 0.5
          ? prev
          : { top: first, height }
      );

      const listTop = list.getBoundingClientRect().top;
      const anchor = window.innerHeight * ACTIVE_ANCHOR;
      // The section is at the bottom of the page: let the last step activate even if the
      // page cannot scroll far enough to bring it up to the anchor line.
      const atPageEnd =
        window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;

      let idx = -1;
      centers.forEach((c, i) => {
        if (listTop + c <= anchor) idx = i;
      });
      if (atPageEnd && listTop + last <= window.innerHeight) idx = steps.length - 1;
      setActive(idx);

      let progress = height > 0 ? (anchor - (listTop + first)) / height : 0;
      if (atPageEnd && idx === steps.length - 1) progress = 1;
      progress = Math.min(1, Math.max(0, progress));
      if (fillRef.current) {
        // Written straight to the DOM: no React re-render on every scroll frame.
        fillRef.current.style.transform = `scaleY(${reducedMotion ? 1 : progress})`;
      }
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };

    measure();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    // Scan results above this section can appear or grow without any scroll/resize event.
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    ro?.observe(document.body);
    if (listRef.current) ro?.observe(listRef.current);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      ro?.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [reducedMotion, steps.length]);

  const animate = mounted && !reducedMotion;

  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
      {/* Heading: sticky on desktop (top-24 clears the 56px sticky site header) */}
      <div className="space-y-3 lg:sticky lg:top-24 lg:self-start">
        <h2
          id="how-it-works-title"
          className="text-xl sm:text-2xl font-semibold tracking-tight text-zinc-50"
        >
          How {brandName} builds the case
        </h2>
        <p className="text-sm leading-relaxed text-zinc-400">Not a black box. A paper trail.</p>
        <p
          aria-hidden="true"
          className="hidden lg:block pt-3 font-mono text-xs tabular-nums text-zinc-600"
        >
          <span className="text-zinc-300">{pad(Math.max(active, 0) + 1)}</span> / {pad(steps.length)}
        </p>
      </div>

      {/* Timeline */}
      <ol ref={listRef} className="relative">
        {/* Track + scroll-driven fill, spanning first to last marker centre */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-4 w-px -translate-x-1/2 bg-zinc-800"
          style={line ? { top: line.top, height: line.height } : { top: 16, bottom: 16 }}
        >
          <div
            ref={fillRef}
            className="h-full w-full origin-top bg-gradient-to-b from-zinc-400 to-emerald-400/90 transition-transform duration-200 ease-out motion-reduce:transition-none"
            style={{ transform: "scaleY(0)" }}
          />
        </div>

        {steps.map((step, i) => {
          const isActive = i === active;
          const reached = reducedMotion || i <= active;
          const shown = !animate || revealed[i];

          const dotTone = isActive
            ? "scale-110 border-emerald-400/80 bg-zinc-950 text-emerald-300 shadow-[0_0_0_4px_rgba(52,211,153,0.10),0_0_22px_rgba(52,211,153,0.28)]"
            : reached
              ? "border-zinc-500 bg-zinc-900 text-zinc-200"
              : "border-zinc-800 bg-[#09090b] text-zinc-500";

          return (
            <li
              key={step.title}
              ref={(el) => {
                itemRefs.current[i] = el;
              }}
              data-index={i}
              aria-current={isActive ? "step" : undefined}
              style={animate ? { transitionDelay: shown ? "60ms" : "0ms" } : undefined}
              className={`relative pl-14 pb-12 last:pb-0 sm:pb-16 transition-[opacity,transform] duration-700 ease-out motion-reduce:transition-none ${
                shown ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"
              }`}
            >
              {/* Numbered marker */}
              <span
                ref={(el) => {
                  dotRefs.current[i] = el;
                }}
                className={`absolute left-0 top-0 flex h-8 w-8 items-center justify-center rounded-full border font-mono text-[11px] tabular-nums transition-all duration-500 motion-reduce:transition-none ${dotTone}`}
              >
                {isActive && !reducedMotion && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 rounded-full border border-emerald-400/40 motion-safe:animate-[ping_2.4s_cubic-bezier(0,0,0.2,1)_infinite]"
                  />
                )}
                <span aria-hidden="true">{pad(i + 1)}</span>
              </span>

              {/* Step card */}
              <div
                className={`-mt-1 rounded-lg border px-4 py-3 transition-colors duration-500 motion-reduce:transition-none ${
                  isActive ? "border-zinc-700/80 bg-zinc-900/40" : "border-transparent"
                }`}
              >
                <h3
                  className={`text-sm font-medium transition-colors duration-500 motion-reduce:transition-none ${
                    reached ? "text-zinc-100" : "text-zinc-300"
                  }`}
                >
                  <span className="sr-only">Step {i + 1}: </span>
                  {step.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">{step.body}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
