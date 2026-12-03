"use client";

import { useState } from "react";
import type { ScanInput } from "@/types/dossier";
import { DEMO_PRESETS } from "@/config/presets";

interface ScanFormProps {
  onSubmit: (input: ScanInput) => void;
  isScanning: boolean;
}

const inputClass =
  "w-full bg-[#111113] border border-zinc-700 rounded-md px-3 py-2 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-zinc-500 focus:ring-1 focus:ring-zinc-400 transition-colors";

export default function ScanForm({ onSubmit, isScanning }: ScanFormProps) {
  const [name, setName] = useState("");
  const [anchorUrl, setAnchorUrl] = useState("");
  const [handle, setHandle] = useState("");
  const [companyOrOrg, setCompanyOrOrg] = useState("");
  const [bioText, setBioText] = useState("");
  const [anchorError, setAnchorError] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [extractError, setExtractError] = useState<string | null>(null);

  function applyPreset(id: string) {
    const preset = DEMO_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    setName(preset.name);
    setAnchorUrl(preset.anchorUrl ?? "");
    setHandle(preset.handle ?? "");
    setCompanyOrOrg(preset.companyOrOrg ?? "");
    setBioText(preset.bioText ?? "");
    setAnchorError(false);
    setExtractError(null);
    setPageCount(null);
  }

  async function handlePdfChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsExtracting(true);
    setExtractError(null);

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

      setPageCount(pages);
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
    const hasAnchor = Boolean(
      anchorUrl.trim() || handle.trim() || companyOrOrg.trim() || bioText.trim()
    );

    if (!hasAnchor) {
      setAnchorError(true);
      return;
    }

    setAnchorError(false);
    onSubmit({
      name: name.trim(),
      anchorUrl: anchorUrl.trim() || undefined,
      handle: handle.trim() || undefined,
      companyOrOrg: companyOrOrg.trim() || undefined,
      bioText: bioText.trim() || undefined,
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* Demo Preset Quick-fill */}
      <div>
        <p className="text-xs text-zinc-500 mb-2">Demo presets</p>
        <div className="flex flex-wrap gap-2">
          {DEMO_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset.id)}
              title={preset.description}
              className="px-3 py-1.5 text-xs rounded-md bg-zinc-900 text-zinc-300 border border-zinc-700 hover:bg-zinc-800 hover:text-zinc-100 transition-colors"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Row 1: Full Name + Company or University */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-zinc-400">
            Full Name{" "}
            <span className="font-normal text-zinc-600">(required)</span>
          </label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Mitchell Hashimoto"
            className={inputClass}
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-zinc-400">
            Company or University
          </label>
          <input
            type="text"
            value={companyOrOrg}
            onChange={(e) => {
              setCompanyOrOrg(e.target.value);
              setAnchorError(false);
            }}
            placeholder="e.g. HashiCorp, MIT"
            className={inputClass}
          />
        </div>
      </div>

      {/* Row 2: Profile URL + Handle */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-zinc-400">
            Profile URL
          </label>
          <input
            type="url"
            value={anchorUrl}
            onChange={(e) => {
              setAnchorUrl(e.target.value);
              setAnchorError(false);
            }}
            placeholder="https://github.com/username or website"
            className={inputClass}
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-zinc-400">
            Handle
          </label>
          <input
            type="text"
            value={handle}
            onChange={(e) => {
              setHandle(e.target.value);
              setAnchorError(false);
            }}
            placeholder="@username or GitHub handle"
            className={inputClass}
          />
        </div>
      </div>

      <div className="space-y-1">
        <p className="text-xs text-zinc-500">
          Name + at least one anchor required — bare name searches are
          disabled.
        </p>
        {anchorError && (
          <p className="text-xs text-rose-400">
            Provide a Profile URL, Handle, Company, or pasted Bio to anchor the
            search.
          </p>
        )}
      </div>

      {/* Bio / Resume Text */}
      <div className="space-y-1.5">
        <label className="block text-xs font-medium text-zinc-400">
          Bio / Resume / LinkedIn Text
        </label>
        <textarea
          value={bioText}
          onChange={(e) => setBioText(e.target.value)}
          rows={5}
          placeholder="Paste bio, resume text, or LinkedIn summary here..."
          className={`${inputClass} resize-y`}
        />
      </div>

      {/* PDF Upload */}
      <div className="space-y-2">
        <label className="block text-xs font-medium text-zinc-400">
          Upload LinkedIn / Resume PDF
        </label>
        <div className="flex items-center gap-3 flex-wrap">
          <label
            className={`cursor-pointer px-3 py-1.5 text-xs rounded-md bg-zinc-900 text-zinc-300 border border-zinc-700 hover:bg-zinc-800 transition-colors ${
              isExtracting ? "opacity-50 cursor-not-allowed" : ""
            }`}
          >
            {isExtracting ? "Extracting…" : "Choose PDF"}
            <input
              type="file"
              accept=".pdf"
              onChange={handlePdfChange}
              disabled={isExtracting || isScanning}
              className="sr-only"
            />
          </label>

          {isExtracting && (
            <span className="text-xs text-zinc-500 animate-pulse">
              Reading PDF…
            </span>
          )}

          {pageCount !== null && !isExtracting && (
            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-zinc-800 text-zinc-400 border border-zinc-700">
              {pageCount} {pageCount === 1 ? "page" : "pages"} extracted
            </span>
          )}

          {extractError && !isExtracting && (
            <span className="text-xs text-rose-400">{extractError}</span>
          )}
        </div>
      </div>

      {/* Submit */}
      <button
        type="submit"
        disabled={isScanning || isExtracting}
        className="w-full px-5 py-2.5 rounded-md bg-zinc-100 text-zinc-950 font-medium text-sm hover:bg-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {isScanning ? "Scanning…" : "Run Proof-of-Work Scan"}
      </button>
    </form>
  );
}
