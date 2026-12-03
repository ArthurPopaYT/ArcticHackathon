"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

export interface HowItWorksStep {
  title: string;
  body: string;
}

interface HowItWorksTimelineProps {
  brandName: string;
  steps: HowItWorksStep[];
  /** Shown under the steps, e.g. the scoring details. */
  footer?: React.ReactNode;
}

// useLayoutEffect on the client (so hidden steps never flash before they
// animate in), useEffect on the server, where layout effects do not run.
const useIsoLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

// A step counts as reached once its circle crosses this line of the viewport.
const ANCHOR = 0.6;
// A step fades in once its top enters this part of the viewport.
const REVEAL = 0.88;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export default function HowItWorksTimeline({
  brandName,
  steps,
  footer,
}: HowItWorksTimelineProps) {
  const itemRefs = useRef<(HTMLLIElement | null)[]>([]);
  const circleRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const fillRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const reduceRef = useRef(false);

  // Before mount every step renders visible, so the section reads without JS.
  const [enhanced, setEnhanced] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [seen, setSeen] = useState<boolean[]>(() => steps.map(() => true));
  const [active, setActive] = useState(-1);

  useIsoLayoutEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;

    const update = () => {
      frame = 0;
      const vh = window.innerHeight;
      const reduce = reduceRef.current;
      // The section sits at the end of the page, so the last steps may never
      // scroll up to the anchor line. Over the last part of the page the line
      // slides down to the bottom edge, and the case is complete at the end.
      const remaining =
        document.documentElement.scrollHeight - (window.scrollY + vh);
      const endBlend = clamp01(1 - remaining / (vh * (1 - ANCHOR)));
      const anchor = vh * (ANCHOR + (1 - ANCHOR) * endBlend);

      let nextActive = -1;
      circleRefs.current.forEach((el, i) => {
        if (!el) return;
        const r = el.getBoundingClientRect();
        if (r.top + r.height / 2 <= anchor) nextActive = i;
      });

      // The line fills with the scroll position, segment by segment, so it
      // always meets the next circle exactly when that step is reached.
      fillRefs.current.forEach((el) => {
        const track = el?.parentElement;
        if (!el || !track) return;
        const r = track.getBoundingClientRect();
        const p = reduce ? 1 : clamp01((anchor - r.top) / (r.height || 1));
        el.style.transform = `scaleY(${p})`;
      });

      setActive((prev) => (prev === nextActive ? prev : nextActive));
      setSeen((prev) => {
        let changed = false;
        const next = prev.map((s, i) => {
          if (s) return s;
          const el = itemRefs.current[i];
          if (el && el.getBoundingClientRect().top < vh * REVEAL) {
            changed = true;
            return true;
          }
          return s;
        });
        return changed ? next : prev;
      });
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    const applyMotionPreference = () => {
      reduceRef.current = mq.matches;
      setReduceMotion(mq.matches);
      if (mq.matches) setSeen(steps.map(() => true));
      schedule();
    };

    // Steps already on screen at mount (e.g. a /#how-it-works link) stay
    // visible; only steps below the fold wait to fade in.
    reduceRef.current = mq.matches;
    setReduceMotion(mq.matches);
    const vh = window.innerHeight;
    setSeen(
      steps.map((_, i) => {
        if (mq.matches) return true;
        const el = itemRefs.current[i];
        return el ? el.getBoundingClientRect().top < vh * REVEAL : true;
      })
    );
    setEnhanced(true);
    update();

    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    mq.addEventListener("change", applyMotionPreference);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      mq.removeEventListener("change", applyMotionPreference);
    };
  }, [steps]);

  return (
    <section
      id="how-it-works"
      aria-labelledby="how-it-works-title"
      className="scroll-mt-20 border-t border-zinc-800/80 pt-10"
    >
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-12">
        <div className="space-y-2 lg:sticky lg:top-24 lg:self-start">
          <h2
            id="how-it-works-title"
            className="text-xl font-semibold tracking-tight text-zinc-50 sm:text-2xl"
          >
            How {brandName} builds the case
          </h2>
          <p className="text-sm text-zinc-400">
            Not a black box. A paper trail.
          </p>
        </div>

        <ol>
          {steps.map((step, i) => {
            const isLast = i === steps.length - 1;
            const isActive = i === active;
            const reached = reduceMotion || i <= active;
            const shown = !enhanced || seen[i];

            return (
              <li
                key={step.title}
                ref={(el) => {
                  itemRefs.current[i] = el;
                }}
                className={`relative grid grid-cols-[2rem_minmax(0,1fr)] gap-x-4 pb-10 last:pb-0 transition-[opacity,transform] duration-700 ease-out motion-reduce:transition-none ${
                  shown ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0"
                }`}
              >
                {!isLast && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-4 top-8 w-px -translate-x-1/2 overflow-hidden bg-zinc-800"
                  >
                    <span
                      ref={(el) => {
                        fillRefs.current[i] = el;
                      }}
                      className="block h-full w-full origin-top bg-emerald-500/60 [transform:scaleY(0)] transition-transform duration-200 ease-out motion-reduce:transition-none"
                    />
                  </span>
                )}

                <span
                  ref={(el) => {
                    circleRefs.current[i] = el;
                  }}
                  aria-hidden="true"
                  className={`relative flex h-8 w-8 items-center justify-center rounded-full bg-[#09090b] font-mono text-[11px] tabular-nums transition-[color,box-shadow,transform] duration-500 ease-out motion-reduce:transition-none ${
                    isActive
                      ? "scale-110 text-emerald-300 shadow-[0_0_0_4px_rgba(16,185,129,0.08),0_0_18px_rgba(16,185,129,0.2)] motion-reduce:scale-100"
                      : reached
                        ? "text-emerald-400/80"
                        : "text-zinc-500"
                  }`}
                >
                  <svg
                    viewBox="0 0 32 32"
                    className="absolute inset-0 h-full w-full -rotate-90"
                  >
                    <circle
                      cx="16"
                      cy="16"
                      r="15.5"
                      fill="none"
                      stroke="#27272a"
                    />
                    <circle
                      cx="16"
                      cy="16"
                      r="15.5"
                      fill="none"
                      stroke="#10b981"
                      strokeOpacity={isActive ? 0.9 : 0.55}
                      pathLength={1}
                      strokeDasharray="1"
                      strokeDashoffset={reached ? 0 : 1}
                      className="transition-[stroke-dashoffset,stroke-opacity] duration-700 ease-out motion-reduce:transition-none"
                    />
                  </svg>
                  <span className="relative">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                </span>

                <div className="pt-1">
                  <h3
                    className={`text-sm font-medium transition-colors duration-500 motion-reduce:transition-none ${
                      isActive ? "text-zinc-50" : "text-zinc-200"
                    }`}
                  >
                    {step.title}
                  </h3>
                  <p className="mt-1.5 max-w-md text-sm leading-relaxed text-zinc-400">
                    {step.body}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
        {footer && <div className="lg:col-start-2">{footer}</div>}
      </div>
    </section>
  );
}
