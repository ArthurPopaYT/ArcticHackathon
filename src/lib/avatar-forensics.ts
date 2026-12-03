/**
 * Non-biometric image provenance signals. No face detection, identification, embeddings,
 * similarity search, or inference about the person depicted.
 * These weak signals must never be treated as proof that an identity is fake.
 */
import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";

const MAX_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 8_000;
const MAX_REDIRECTS = 3;
const MAX_COMPARISONS = 8;

export type AvatarSignal = {
  code: "stock_host" | "generator_metadata" | "c2pa_metadata" | "square_no_metadata" | "exact_reuse";
  level: "info" | "review";
  detail: string;
};

export type AvatarForensicsResult = {
  status: "ok" | "invalid_url" | "fetch_failed";
  imageUrl: string;
  format: "png" | "jpeg" | "webp" | "unknown";
  width: number | null;
  height: number | null;
  sha256: string | null;
  bytes: number;
  metadataPresent: boolean;
  generatorMarkers: string[];
  identicalUrls: string[];
  signals: AvatarSignal[];
  warnings: string[];
};

const GENERATORS: Array<[string, RegExp]> = [
  ["Midjourney", /midjourney/i],
  ["DALL-E", /dall[\s-]?[eé](?:\s*\d)?/i],
  ["Stable Diffusion", /stable[\s_-]*diffusion|automatic1111/i],
  ["ComfyUI", /comfy[\s_-]*ui|\"(?:prompt|workflow)\"\s*:\s*\{/i],
  ["Adobe Firefly", /(?:adobe[\s_-]*)?firefly/i],
];

function allowedPublicHttps(raw: string): URL | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.username || u.password || u.port !== "") return null;
    const host = u.hostname.toLowerCase().replace(/\.$/, "");
    if (!host || host === "localhost" || host.endsWith(".localhost") ||
      host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".test") ||
      host.endsWith(".invalid") || host.endsWith(".example") || host.includes(":") ||
      host === "0.0.0.0" || host === "metadata.google.internal") return null;
    // Reject literal IPv4, including less familiar compact/encoded forms normalized by URL.
    if (/^\d+(?:\.\d+){0,3}$/.test(host)) return null;
    if (!/^[a-z0-9.-]+$/.test(host) || !host.includes(".")) return null;
    return u;
  } catch { return null; }
}

async function getImage(raw: string): Promise<{ bytes?: Buffer; error?: string; finalUrl?: string }> {
  let current = allowedPublicHttps(raw);
  if (!current) return { error: "Invalid or non-public HTTPS image URL" };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const response = await fetch(current, {
        signal: controller.signal, redirect: "manual",
        headers: { Accept: "image/png,image/jpeg,image/webp;q=0.9,*/*;q=0.1" },
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location || hop === MAX_REDIRECTS) return { error: "Too many or invalid redirects" };
        current = allowedPublicHttps(new URL(location, current).href);
        if (!current) return { error: "Redirect to invalid or non-public URL" };
        continue;
      }
      if (!response.ok) return { error: `Image HTTP ${response.status}` };
      const declared = Number(response.headers.get("content-length"));
      if (Number.isFinite(declared) && declared > MAX_BYTES) return { error: "Image exceeds 5MB" };
      const reader = response.body?.getReader();
      if (!reader) return { error: "Missing response body" };
      const chunks: Uint8Array[] = [];
      let total = 0;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > MAX_BYTES) { await reader.cancel(); return { error: "Image exceeds 5MB" }; }
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
      return { bytes: Buffer.concat(chunks.map(x => Buffer.from(x)), total), finalUrl: current.href };
    }
    return { error: "Too many redirects" };
  } catch { return { error: "Image request failed or exceeded 8 seconds" }; }
  finally { clearTimeout(timeout); }
}

type Parsed = { format: AvatarForensicsResult["format"]; width: number | null; height: number | null; metadata: string[]; hasMetadata: boolean };
const excerpt = (data: Buffer): string => data.subarray(0, 256 * 1024).toString("latin1");

function parseImage(data: Buffer): Parsed {
  const result: Parsed = { format: "unknown", width: null, height: null, metadata: [], hasMetadata: false };
  if (data.length < 16) return result;
  if (data.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) {
    result.format = "png";
    let pos = 8;
    while (pos + 12 <= data.length) {
      const length = data.readUInt32BE(pos);
      if (length > MAX_BYTES || pos + 12 + length > data.length) break;
      const tag = data.toString("ascii", pos + 4, pos + 8);
      const payload = data.subarray(pos + 8, pos + 8 + length);
      if (tag === "IHDR" && payload.length >= 8) {
        result.width = payload.readUInt32BE(0);
        result.height = payload.readUInt32BE(4);
      }
      if (["tEXt", "iTXt", "zTXt", "eXIf", "caBX"].includes(tag)) {
        result.hasMetadata = true;
        // Bounded metadata decoding; avoids zip bombs in compressed text.
        if (tag === "zTXt") {
          const nul = payload.indexOf(0);
          if (nul >= 0 && nul + 2 < payload.length && payload[nul + 1] === 0) {
            try { result.metadata.push(excerpt(inflateSync(payload.subarray(nul + 2), { maxOutputLength: 64 * 1024 }))); } catch { /* malformed compressed metadata */ }
          }
        } else {
          result.metadata.push(excerpt(payload));
        }
      }
      pos += 12 + length;
      if (tag === "IEND") break;
    }
  } else if (data[0] === 0xff && data[1] === 0xd8) {
    result.format = "jpeg";
    let pos = 2;
    while (pos + 4 <= data.length) {
      if (data[pos] !== 0xff) break;
      while (data[pos] === 0xff) pos++;
      const marker = data[pos++];
      if (marker === 0xda || marker === 0xd9) break;
      if (marker >= 0xd0 && marker <= 0xd7) continue;
      if (pos + 2 > data.length) break;
      const size = data.readUInt16BE(pos);
      if (size < 2 || pos + size > data.length) break;
      const payload = data.subarray(pos + 2, pos + size);
      if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker) && payload.length >= 5) {
        result.height = payload.readUInt16BE(1);
        result.width = payload.readUInt16BE(3);
      }
      if (marker === 0xe1 || marker === 0xed || marker === 0xfe || marker === 0xeb) {
        result.hasMetadata = true;
        result.metadata.push(excerpt(payload));
      }
      pos += size;
    }
  } else if (data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP") {
    result.format = "webp";
    let pos = 12;
    while (pos + 8 <= data.length) {
      const tag = data.toString("ascii", pos, pos + 4);
      const size = data.readUInt32LE(pos + 4);
      if (size > MAX_BYTES || pos + 8 + size > data.length) break;
      const payload = data.subarray(pos + 8, pos + 8 + size);
      if (tag === "VP8X" && payload.length >= 10) {
        result.width = 1 + payload[4] + (payload[5] << 8) + (payload[6] << 16);
        result.height = 1 + payload[7] + (payload[8] << 8) + (payload[9] << 16);
      } else if (tag === "VP8 " && payload.length >= 10 && payload[3] === 0x9d && payload[4] === 0x01 && payload[5] === 0x2a) {
        result.width = payload.readUInt16LE(6) & 0x3fff;
        result.height = payload.readUInt16LE(8) & 0x3fff;
      } else if (tag === "VP8L" && payload.length >= 5 && payload[0] === 0x2f) {
        const bits = payload.readUInt32LE(1);
        result.width = 1 + (bits & 0x3fff);
        result.height = 1 + ((bits >>> 14) & 0x3fff);
      }
      if (["EXIF", "XMP ", "C2PA"].includes(tag)) {
        result.hasMetadata = true;
        result.metadata.push(excerpt(payload));
      }
      pos += 8 + size + (size & 1);
    }
  }
  return result;
}

function stockHost(url: string): string | null {
  try {
    const host = new URL(url).hostname.toLowerCase();
    for (const domain of ["unsplash.com", "unsplash.it", "pexels.com", "shutterstock.com", "gettyimages.com"]) {
      if (host === domain || host.endsWith(`.${domain}`)) return domain;
    }
  } catch { /* invalid url handled elsewhere */ }
  return null;
}

export async function inspectAvatarForensics(imageUrl: string, otherAvatarUrls: string[] = []): Promise<AvatarForensicsResult> {
  const result: AvatarForensicsResult = {
    status: "fetch_failed", imageUrl: typeof imageUrl === "string" ? imageUrl : "", format: "unknown",
    width: null, height: null, sha256: null, bytes: 0, metadataPresent: false,
    generatorMarkers: [], identicalUrls: [], signals: [], warnings: [],
  };
  try {
    if (!allowedPublicHttps(imageUrl)) {
      result.status = "invalid_url";
      result.warnings.push("Only public HTTPS image URLs are permitted");
      return result;
    }
    const image = await getImage(imageUrl);
    if (!image.bytes) { result.warnings.push(image.error ?? "Cannot retrieve image"); return result; }
    result.status = "ok";
    result.bytes = image.bytes.length;
    result.sha256 = createHash("sha256").update(image.bytes).digest("hex");
    const parsed = parseImage(image.bytes);
    result.format = parsed.format;
    result.width = parsed.width;
    result.height = parsed.height;
    result.metadataPresent = parsed.hasMetadata;
    if (parsed.format === "unknown") {
      result.status = "fetch_failed";
      result.sha256 = null;
      result.warnings.push("Unrecognized or unsupported image bytes; refusing to analyze as a photo");
      return result;
    }
    const stock = stockHost(image.finalUrl ?? imageUrl);
    if (stock) result.signals.push({ code: "stock_host", level: "info", detail: `Image delivered from ${stock}; this does not establish licensing or identity` });
    const text = parsed.metadata.join("\n");
    if (/c2pa|content credentials|jumbf/i.test(text)) {
      result.generatorMarkers.push("C2PA / Content Credentials");
      result.signals.push({ code: "c2pa_metadata", level: "info", detail: "Content-credentials-related metadata found; authenticity not cryptographically verified" });
    }
    for (const [label, pattern] of GENERATORS) {
      if (pattern.test(text)) result.generatorMarkers.push(label);
    }
    if (result.generatorMarkers.some(x => x !== "C2PA / Content Credentials")) {
      result.signals.push({ code: "generator_metadata", level: "review", detail: `Metadata contains generator-related text: ${result.generatorMarkers.filter(x => x !== "C2PA / Content Credentials").join(", ")}; metadata can be edited` });
    }
    if (!parsed.hasMetadata && parsed.width === parsed.height && [512, 1024].includes(parsed.width ?? 0)) {
      result.signals.push({ code: "square_no_metadata", level: "info", detail: "Common square export dimensions with no parsed metadata; occurs in ordinary camera/app uploads too" });
    }
    if (Array.isArray(otherAvatarUrls)) {
      const urls = Array.from(new Set(otherAvatarUrls.filter((x): x is string => typeof x === "string"))).slice(0, MAX_COMPARISONS);
      const checks = await Promise.all(urls.filter(u => allowedPublicHttps(u) && u !== imageUrl).map(async url => {
        const candidate = await getImage(url);
        if (!candidate.bytes) return null;
        const candidateHash = createHash("sha256").update(candidate.bytes).digest("hex");
        return candidateHash === result.sha256 ? url : null;
      }));
      result.identicalUrls = checks.filter((x): x is string => x !== null);
      if (result.identicalUrls.length > 0) result.signals.push({ code: "exact_reuse", level: "info", detail: "Identical image bytes at supplied URLs; does not establish that accounts belong to the same person" });
      if (otherAvatarUrls.length > MAX_COMPARISONS) result.warnings.push(`Only first ${MAX_COMPARISONS} comparison URLs were checked`);
    }
    return result;
  } catch {
    result.warnings.push("Unexpected analysis failure");
    return result;
  }
}
