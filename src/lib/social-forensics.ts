/**
 * Public developer artifacts (Hugging Face, Show HN, DEV.to).
 * Matching public handles are leads, not proof two accounts belong to the same person.
 * No API keys, scraping, or biometric matching. Fetch failures yield UNKNOWN, never "fake".
 */
const TIMEOUT_MS = 8_000;
type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => x !== null && typeof x === "object" && !Array.isArray(x) ? x as Obj : {};
const arr = (x: unknown): unknown[] => Array.isArray(x) ? x : [];
const str = (x: unknown): string => typeof x === "string" ? x : "";

export type BuilderReceipt = {
  platform: "huggingface" | "hackernews" | "devto";
  title: string;
  url: string;
  publishedAt: string | null;
  attribution: "handle_match" | "search_candidate";
};

export type PlatformStatus = {
  platform: BuilderReceipt["platform"];
  status: "ok" | "skipped" | "unavailable";
  count: number;
  note: string;
};

export type BuilderPlatformsResult = {
  name: string;
  handle: string | null;
  receipts: BuilderReceipt[];
  platforms: PlatformStatus[];
  warnings: string[];
  disclaimer: string;
};

async function getJson(url: string): Promise<{ data: unknown; error?: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
    if (!response.ok) return { data: null, error: `HTTP ${response.status}` };
    return { data: await response.json() as unknown };
  } catch { return { data: null, error: "Request failed or timed out after 8 seconds" }; }
  finally { clearTimeout(timeout); }
}

const safeHandle = (handle: string): string | null => {
  const value = handle.trim().replace(/^@/, "");
  return /^[\w-]{1,39}$/.test(value) ? value : null;
};

export async function inspectBuilderPlatforms(name: string, handle?: string): Promise<BuilderPlatformsResult> {
  const result: BuilderPlatformsResult = {
    name: typeof name === "string" ? name : "", handle: null, receipts: [], platforms: [], warnings: [],
    disclaimer: "Public account artifacts are not proof that named people control those accounts. Absence of public receipts is not negative evidence; only user-confirmed handles support an account attribution.",
  };
  try {
    const cleanedName = typeof name === "string" ? name.trim().slice(0, 120) : "";
    const cleanedHandle = typeof handle === "string" && handle.trim() ? safeHandle(handle) : null;
    if (handle && !cleanedHandle) result.warnings.push("Invalid handle; handle-specific lookups skipped");
    result.handle = cleanedHandle;
    const calls: Array<Promise<{ data: unknown; error?: string }> | null> = [
      cleanedHandle ? getJson(`https://huggingface.co/api/models?author=${encodeURIComponent(cleanedHandle)}&limit=20`) : null,
      cleanedName || cleanedHandle ? getJson(`https://hn.algolia.com/api/v1/search?tags=show_hn&query=${encodeURIComponent(cleanedHandle ?? cleanedName)}&hitsPerPage=30`) : null,
      cleanedHandle ? getJson(`https://dev.to/api/articles?username=${encodeURIComponent(cleanedHandle)}&per_page=30`) : null,
    ];
    const replies = await Promise.all(calls.map(c => c ?? Promise.resolve(null)));
    const [hf, hn, dev] = replies;
    if (hf === null) result.platforms.push({ platform: "huggingface", status: "skipped", count: 0, note: "No valid handle supplied" });
    else if (hf.error || !Array.isArray(hf.data)) result.platforms.push({ platform: "huggingface", status: "unavailable", count: 0, note: hf.error ?? "Unexpected response" });
    else {
      const receipts: BuilderReceipt[] = [];
      for (const raw of hf.data.slice(0, 20)) {
        const model = obj(raw), id = str(model.id);
        if (!id || !id.startsWith(`${cleanedHandle}/`)) continue;
        receipts.push({ platform: "huggingface", title: id, url: `https://huggingface.co/${encodeURIComponent(id.split("/")[0])}/${encodeURIComponent(id.split("/").slice(1).join("/"))}`,
          publishedAt: str(model.createdAt) || null, attribution: "handle_match" });
      }
      result.receipts.push(...receipts);
      result.platforms.push({ platform: "huggingface", status: "ok", count: receipts.length, note: "Public model listings for supplied handle; ownership not independently verified" });
    }
    if (hn === null) result.platforms.push({ platform: "hackernews", status: "skipped", count: 0, note: "No name or handle to search" });
    else if (hn.error || !Array.isArray(obj(hn.data).hits)) result.platforms.push({ platform: "hackernews", status: "unavailable", count: 0, note: hn.error ?? "Unexpected response" });
    else {
      const receipts: BuilderReceipt[] = [];
      for (const raw of arr(obj(hn.data).hits).slice(0, 30)) {
        const hit = obj(raw), title = str(hit.title) || str(hit.story_title);
        if (!/^show hn\s*:/i.test(title)) continue;
        const id = str(hit.objectID);
        if (!/^\d+$/.test(id)) continue;
        const exact = Boolean(cleanedHandle && str(hit.author).toLowerCase() === cleanedHandle.toLowerCase());
        receipts.push({ platform: "hackernews", title, url: `https://news.ycombinator.com/item?id=${encodeURIComponent(id)}`,
          publishedAt: str(hit.created_at) || null, attribution: exact ? "handle_match" : "search_candidate" });
      }
      result.receipts.push(...receipts);
      result.platforms.push({ platform: "hackernews", status: "ok", count: receipts.length, note: "Search matches are leads; do not attribute to a person without matching verified account ownership" });
    }
    if (dev === null) result.platforms.push({ platform: "devto", status: "skipped", count: 0, note: "No valid handle supplied" });
    else if (dev.error || !Array.isArray(dev.data)) result.platforms.push({ platform: "devto", status: "unavailable", count: 0, note: dev.error ?? "Unexpected response" });
    else {
      const receipts: BuilderReceipt[] = [];
      for (const raw of dev.data.slice(0, 30)) {
        const article = obj(raw), url = str(article.url);
        const author = str(obj(article.user).username);
        if (!url.startsWith("https://dev.to/") || author.toLowerCase() !== cleanedHandle?.toLowerCase()) continue;
        receipts.push({ platform: "devto", title: str(article.title), url,
          publishedAt: str(article.published_at) || null, attribution: "handle_match" });
      }
      result.receipts.push(...receipts);
      result.platforms.push({ platform: "devto", status: "ok", count: receipts.length, note: "Public articles for supplied handle; authorship not independently verified" });
    }
    return result;
  } catch {
    result.warnings.push("Unexpected platform analysis failure");
    return result;
  }
}
