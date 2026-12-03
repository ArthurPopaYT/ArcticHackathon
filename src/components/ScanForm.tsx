"use client";

import { useEffect, useRef, useState } from "react";
import type { ScanInput } from "@/types/dossier";
import { DEMO_PRESETS } from "@/config/presets";
import type {
  CertInEducationRisk,
  ParsedLinkedInPdf,
} from "@/lib/linkedin-parser";

interface ScanFormProps {
  onSubmit: (input: ScanInput) => void;
  isScanning: boolean;
}

const focusRing =
  "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400";

const inputClass = `w-full bg-[#111113] border border-zinc-700 rounded-md px-3 py-2 text-sm text-zinc-100 placeholder-zinc-600 focus:border-zinc-500 ${focusRing} transition-colors`;

const presetBase = `inline-flex items-center gap-2 px-3 py-1.5 rounded-md border text-xs transition-colors min-w-0 ${focusRing}`;
const presetIdle =
  "border-zinc-800 text-zinc-300 hover:border-zinc-600 hover:text-zinc-100";
const presetActive = "border-zinc-400 bg-zinc-800/60 text-zinc-100";

const GITHUB_URL_RE = /^https?:\/\/(www\.)?github\.com\/[A-Za-z0-9-]+(\/.*)?$/i;
const LINKEDIN_URL_RE = /^https?:\/\/([a-z]{2,3}\.)?linkedin\.com\/in\/[^/\s]+(\/.*)?$/i;
const GITHUB_URL_ERROR =
  "Enter a valid GitHub profile URL (e.g. https://github.com/username).";
const LINKEDIN_URL_ERROR =
  "Enter a valid LinkedIn profile URL (e.g. https://linkedin.com/in/slug).";

const presetDot: Record<string, string> = {
  "verified-builder": "bg-emerald-400",
  "private-corporate": "bg-zinc-400",
  "paid-pr-larp": "bg-rose-400",
};

export default function ScanForm({ onSubmit, isScanning }: ScanFormProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const [name, setName] = useState("");
  const [anchorUrl, setAnchorUrl] = useState("");
  const [githubUrl, setGithubUrl] = useState("");
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [showUrlErrors, setShowUrlErrors] = useState(false);
  const [handle, setHandle] = useState("");
  const [companyOrOrg, setCompanyOrOrg] = useState("");
  const [bioText, setBioText] = useState("");
  const [anchorError, setAnchorError] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [certInEducationRisk, setCertInEducationRisk] = useState<
    CertInEducationRisk | undefined
  >(undefined);
  const [pdfParsedSummary, setPdfParsedSummary] = useState<string | null>(
    null
  );
  const [isMac, setIsMac] = useState(false);
  const [moreAnchorsOpen, setMoreAnchorsOpen] = useState(false);

  const isBusy = isScanning || isExtracting;
  // Website + handle stay tucked away until asked for, or until a preset fills them.
  const showMoreAnchors =
    moreAnchorsOpen || anchorUrl.trim() !== "" || handle.trim() !== "";
  const activePreset = DEMO_PRESETS.find((p) => p.id === activePresetId);

  const githubUrlInvalid =
    githubUrl.trim() !== "" && !GITHUB_URL_RE.test(githubUrl.trim());
  const linkedinUrlInvalid =
    linkedinUrl.trim() !== "" && !LINKEDIN_URL_RE.test(linkedinUrl.trim());
  // Errors surface after the user leaves a field or tries to submit.
  const showGithubError = showUrlErrors && githubUrlInvalid;
  const showLinkedinError = showUrlErrors && linkedinUrlInvalid;

  useEffect(() => {
    // Resolved after mount to avoid SSR hydration mismatch.
    setIsMac(/Mac|iPhone|iPad|iPod/i.test(navigator.userAgent));
  }, []);

  function applyPreset(id: string) {
    const preset = DEMO_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    setName(preset.name);
    if (preset.anchorUrl && /github\.com/i.test(preset.anchorUrl)) {
      setGithubUrl(preset.anchorUrl);
      setAnchorUrl("");
    } else {
      setAnchorUrl(preset.anchorUrl ?? "");
      setGithubUrl("");
    }
    setLinkedinUrl("");
    setShowUrlErrors(false);
    setHandle(preset.handle ?? "");
    setCompanyOrOrg(preset.companyOrOrg ?? "");
    setBioText(preset.bioText ?? "");
    setAnchorError(false);
    setExtractError(null);
    setPageCount(null);
    setCertInEducationRisk(undefined);
    setPdfParsedSummary(null);
    setActivePresetId(preset.id);
  }

  function firstNonLinkedInUrl(urls: string[] | undefined): string | undefined {
    for (const raw of urls ?? []) {
      try {
        if (!new URL(raw).hostname.toLowerCase().includes("linkedin.com")) {
          return raw;
        }
      } catch {
        // skip malformed URL
      }
    }
    return undefined;
  }

  async function handlePdfChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsExtracting(true);
    setExtractError(null);
    setCertInEducationRisk(undefined);
    setPdfParsedSummary(null);

    try {
      const form = new FormData();
      form.append("file", file);

      const res = await fetch("/api/extract-pdf", {
        method: "POST",
        body: form,
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error ?? `HTTP ${res.status}`);
      }

      const data = await res.json();
      const extracted: string = data.text ?? "";
      const pages: number = data.totalPages ?? data.pageCount ?? 0;
      const parsed: ParsedLinkedInPdf | undefined = data.parsed;

      if (parsed) {
        if (!name.trim() && parsed.name) setName(parsed.name);
        if (!companyOrOrg.trim() && parsed.currentCompany) {
          setCompanyOrOrg(parsed.currentCompany);
        }
        const ghUrl = (parsed.extractedUrls ?? []).find((u) =>
          GITHUB_URL_RE.test(u)
        );
        if (!githubUrl.trim() && ghUrl) setGithubUrl(ghUrl);
        if (!anchorUrl.trim()) {
          const url = firstNonLinkedInUrl(
            (parsed.extractedUrls ?? []).filter((u) => u !== ghUrl)
          );
          if (url) setAnchorUrl(url);
        }
      }
      setCertInEducationRisk(parsed?.certInEducationRisk);
      setPdfParsedSummary(
        parsed?.isLinkedInPdf
          ? "LinkedIn PDF parsed — fields auto-populated"
          : null
      );

      setPageCount(pages);
      setActivePresetId(null);
      setAnchorError(false);
      setBioText((prev) =>
        prev ? `${prev.trimEnd()}\n\n${extracted}` : extracted
      );
    } catch (err) {
      setExtractError(
        err instanceof Error ? err.message : "PDF extraction failed."
      );
    } finally {
      setIsExtracting(false);
      e.target.value = "";
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (githubUrlInvalid || linkedinUrlInvalid) {
      setShowUrlErrors(true);
      return;
    }

    const hasAnchor = Boolean(
      githubUrl.trim() ||
        linkedinUrl.trim() ||
        anchorUrl.trim() ||
        handle.trim() ||
        companyOrOrg.trim() ||
        bioText.trim()
    );

    if (!hasAnchor) {
      setAnchorError(true);
      return;
    }

    setAnchorError(false);
    onSubmit({
      name: name.trim(),
      githubUrl: githubUrl.trim() || undefined,
      linkedinUrl: linkedinUrl.trim() || undefined,
      anchorUrl: anchorUrl.trim() || undefined,
      handle: handle.trim() || undefined,
      companyOrOrg: companyOrOrg.trim() || undefined,
      bioText: bioText.trim() || undefined,
      ...(certInEducationRisk ? { certInEducationRisk } : {}),
    });
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLFormElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      if (!isBusy && name.trim()) {
        // requestSubmit runs native validation + handleSubmit (anchor check).
        formRef.current?.requestSubmit();
      }
    }
  }

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      onKeyDown={handleKeyDown}
      aria-busy={isBusy}
      className="space-y-5"
    >
      {/* Demo Preset Quick-fill */}
      <div>
        <p className="text-xs text-zinc-500 mb-2">Demo presets</p>
        <div className="flex flex-wrap gap-2">
          {DEMO_PRESETS.map((preset) => {
            const active = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset.id)}
                title={preset.description}
                aria-pressed={active}
                className={`${presetBase} ${active ? presetActive : presetIdle}`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    presetDot[preset.id] ?? "bg-zinc-500"
                  }`}
                />
                <span className="truncate">{preset.label}</span>
              </button>
            );
          })}
        </div>
        {activePreset && (
          <p className="mt-2 text-xs leading-relaxed text-zinc-500">
            {activePreset.description}
          </p>
        )}
      </div>

      {/* Row 1: Full Name + Company or University */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5 min-w-0">
          <label
            htmlFor="scan-name"
            className="block text-xs font-medium text-zinc-400"
          >
            Full Name{" "}
            <span className="font-normal text-zinc-600">(required)</span>
          </label>
          <input
            id="scan-name"
            type="text"
            required
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setActivePresetId(null);
            }}
            placeholder="e.g. Mitchell Hashimoto"
            className={inputClass}
          />
        </div>

        <div className="space-y-1.5 min-w-0">
          <label
            htmlFor="scan-company"
            className="block text-xs font-medium text-zinc-400"
          >
            Company or University
          </label>
          <input
            id="scan-company"
            type="text"
            value={companyOrOrg}
            onChange={(e) => {
              setCompanyOrOrg(e.target.value);
              setAnchorError(false);
              setActivePresetId(null);
            }}
            placeholder="e.g. HashiCorp, MIT"
            className={inputClass}
          />
        </div>
      </div>

      {/* Row 2: GitHub + LinkedIn profile URLs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5 min-w-0">
          <label
            htmlFor="scan-github-url"
            className="block text-xs font-medium text-zinc-400"
          >
            GitHub Profile URL
          </label>
          <input
            id="scan-github-url"
            type="url"
            inputMode="url"
            autoComplete="url"
            value={githubUrl}
            onChange={(e) => {
              setGithubUrl(e.target.value);
              setAnchorError(false);
              setActivePresetId(null);
            }}
            onBlur={() => setShowUrlErrors(true)}
            aria-invalid={showGithubError}
            aria-describedby={showGithubError ? "scan-github-url-error" : undefined}
            placeholder="https://github.com/username"
            className={`${inputClass} ${showGithubError ? "border-rose-700" : ""}`}
          />
          {showGithubError && (
            <p id="scan-github-url-error" role="alert" className="text-xs text-rose-400">
              {GITHUB_URL_ERROR}
            </p>
          )}
        </div>

        <div className="space-y-1.5 min-w-0">
          <label
            htmlFor="scan-linkedin-url"
            className="block text-xs font-medium text-zinc-400"
          >
            LinkedIn Profile URL
          </label>
          <input
            id="scan-linkedin-url"
            type="url"
            inputMode="url"
            value={linkedinUrl}
            onChange={(e) => {
              setLinkedinUrl(e.target.value);
              setAnchorError(false);
              setActivePresetId(null);
            }}
            onBlur={() => setShowUrlErrors(true)}
            aria-invalid={showLinkedinError}
            aria-describedby={
              showLinkedinError
                ? "scan-linkedin-url-error scan-linkedin-url-help"
                : "scan-linkedin-url-help"
            }
            placeholder="https://linkedin.com/in/slug"
            className={`${inputClass} ${showLinkedinError ? "border-rose-700" : ""}`}
          />
          {showLinkedinError && (
            <p id="scan-linkedin-url-error" role="alert" className="text-xs text-rose-400">
              {LINKEDIN_URL_ERROR}
            </p>
          )}
          <p id="scan-linkedin-url-help" className="text-[11px] text-zinc-600 leading-snug">
            Self-reported identity anchor only (never scraped). Upload the
            LinkedIn PDF export below for full extraction.
          </p>
        </div>
      </div>

      {/* Row 3: Website + Handle (progressive disclosure) */}
      {!showMoreAnchors ? (
        <button
          type="button"
          aria-expanded={false}
          aria-controls="scan-more-anchors"
          onClick={() => setMoreAnchorsOpen(true)}
          className={`text-xs text-zinc-400 underline decoration-zinc-700 underline-offset-4 hover:text-zinc-200 hover:decoration-zinc-400 transition-colors rounded-sm ${focusRing}`}
        >
          Add a website or handle
        </button>
      ) : (
      <div id="scan-more-anchors" className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5 min-w-0">
          <label
            htmlFor="scan-url"
            className="block text-xs font-medium text-zinc-400"
          >
            Website or Portfolio URL{" "}
            <span className="font-normal text-zinc-600">(optional)</span>
          </label>
          <input
            id="scan-url"
            type="url"
            value={anchorUrl}
            onChange={(e) => {
              setAnchorUrl(e.target.value);
              setAnchorError(false);
              setActivePresetId(null);
            }}
            placeholder="https://your-site.com or press link"
            className={inputClass}
          />
        </div>

        <div className="space-y-1.5 min-w-0">
          <label
            htmlFor="scan-handle"
            className="block text-xs font-medium text-zinc-400"
          >
            Handle
          </label>
          <input
            id="scan-handle"
            type="text"
            value={handle}
            onChange={(e) => {
              setHandle(e.target.value);
              setAnchorError(false);
              setActivePresetId(null);
            }}
            placeholder="@username or GitHub handle"
            className={inputClass}
          />
        </div>
      </div>
      )}

      <div className="space-y-1">
        <p className="text-xs text-zinc-500">
          A name alone is not searched. Add a profile URL, company, handle,
          website or bio.
        </p>
        {anchorError && (
          <p role="alert" className="text-xs text-rose-400">
            Add a GitHub or LinkedIn URL, company, handle, website or bio to
            anchor the search.
          </p>
        )}
      </div>

      {/* Bio / Resume Text */}
      <div className="space-y-1.5">
        <label
          htmlFor="scan-bio"
          className="block text-xs font-medium text-zinc-400"
        >
          Bio / Resume / LinkedIn Text
        </label>
        <textarea
          id="scan-bio"
          value={bioText}
          onChange={(e) => {
            setBioText(e.target.value);
            setAnchorError(false);
            setActivePresetId(null);
          }}
          rows={5}
          placeholder="Paste bio, resume text, or LinkedIn summary here..."
          className={`${inputClass} resize-y`}
        />
      </div>

      {/* PDF Upload */}
      <div className="space-y-2">
        <p className="block text-xs font-medium text-zinc-400">
          Upload LinkedIn / Resume PDF
        </p>
        {/* Fixed min-height + fixed-width trigger: zero layout shift while extracting */}
        <div className="flex items-center gap-3 flex-wrap min-h-[30px]">
          <label
            className={`inline-flex justify-center min-w-[6.5rem] px-3 py-1.5 text-xs rounded-md bg-zinc-900 text-zinc-300 border border-zinc-700 transition-colors focus-within:ring-1 focus-within:ring-zinc-400 ${
              isBusy
                ? "opacity-50 cursor-not-allowed"
                : "cursor-pointer hover:bg-zinc-800"
            }`}
          >
            {isExtracting ? "Extracting…" : "Choose PDF"}
            <input
              type="file"
              accept=".pdf"
              onChange={handlePdfChange}
              disabled={isBusy}
              className="sr-only"
            />
          </label>

          <span aria-live="polite" className="text-xs min-w-0">
            {isExtracting && (
              <span className="text-zinc-500 motion-safe:animate-pulse">
                Reading PDF…
              </span>
            )}

            {pageCount !== null && !isExtracting && (
              <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-zinc-800 text-zinc-400 border border-zinc-700">
                {pageCount} {pageCount === 1 ? "page" : "pages"} extracted
              </span>
            )}

            {pdfParsedSummary && !isExtracting && (
              <span className="ml-2 text-zinc-400">{pdfParsedSummary}</span>
            )}

            {certInEducationRisk?.flagged && !isExtracting && (
              <span className="ml-2 text-amber-400/90">
                Online course listed under Education — will be checked as a
                possible credential inflation.
              </span>
            )}

            {extractError && !isExtracting && (
              <span className="text-rose-400 break-words">{extractError}</span>
            )}
          </span>
        </div>
      </div>

      {/* Submit */}
      <button
        type="submit"
        disabled={isBusy}
        aria-busy={isBusy}
        aria-keyshortcuts={isMac ? "Meta+Enter" : "Control+Enter"}
        className={`w-full inline-flex items-center justify-center gap-2.5 px-5 py-2.5 rounded-md bg-zinc-100 text-zinc-950 font-medium text-sm hover:bg-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400 focus-visible:ring-offset-1 focus-visible:ring-offset-[#111113]`}
      >
        <span>{isScanning ? "Scanning…" : "Run Proof-of-Work Scan"}</span>
        <kbd
          aria-hidden="true"
          className="hidden sm:inline font-mono text-[11px] font-normal text-zinc-500"
        >
          {isMac ? "⌘↵" : "Ctrl+↵"}
        </kbd>
      </button>
    </form>
  );
}
