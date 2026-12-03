/** Offline regression tests. No network calls, real accounts, tokens, or payments. */
import assert from "node:assert/strict";
import { test } from "node:test";
// Native Node >=22 TypeScript stripping executes these .ts files with no runner dependency.
// The `typeof import` casts preserve compile-time checking under the project's strict tsconfig.
const { inspectAvatarForensics } = (await import(new URL("../src/lib/avatar-forensics.ts", import.meta.url).href)) as typeof import("../src/lib/avatar-forensics");
const { inspectCommitForensics } = (await import(new URL("../src/lib/commit-forensics.ts", import.meta.url).href)) as typeof import("../src/lib/commit-forensics");
const { inspectBuilderPlatforms } = (await import(new URL("../src/lib/social-forensics.ts", import.meta.url).href)) as typeof import("../src/lib/social-forensics");

type Stub = (url: URL, init: RequestInit) => Response | Promise<Response>;
const originalFetch = globalThis.fetch;
function mockFetch(stub: Stub): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) =>
    stub(new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url), init)) as typeof fetch;
}
function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
}
function png512(metadata?: string): Buffer {
  function chunk(tag: string, payload: Buffer): Buffer {
    const length = Buffer.alloc(4); length.writeUInt32BE(payload.length);
    // Parser skips CRC; zeroes are fine for this isolated parser unit test.
    return Buffer.concat([length, Buffer.from(tag, "ascii"), payload, Buffer.alloc(4)]);
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(512, 0); ihdr.writeUInt32BE(512, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk("IHDR", ihdr),
    ...(metadata ? [chunk("tEXt", Buffer.from(`Comment\0${metadata}`))] : []), chunk("IEND", Buffer.alloc(0))]);
}
function responseBytes(data: Buffer, extra?: Record<string, string>): Response {
  return new Response(new Uint8Array(data), { headers: { "content-type": "image/png", ...extra } });
}

test("avatar rejects localhost without fetching", async () => {
  let called = false;
  mockFetch(() => { called = true; return json({}); });
  const result = await inspectAvatarForensics("https://127.0.0.1/secret");
  assert.equal(result.status, "invalid_url"); assert.equal(called, false);
});

test("avatar metadata, SHA-256, exact byte reuse and stock host", async () => {
  const bytes = png512("Software=Stable Diffusion; C2PA assertion");
  mockFetch(() => responseBytes(bytes));
  const result = await inspectAvatarForensics("https://images.pexels.com/photo.png", ["https://example.org/another.png"]);
  assert.equal(result.status, "ok");
  assert.equal(result.width, 512);
  assert.equal(result.format, "png");
  assert.equal(result.sha256?.length, 64);
  assert.deepEqual(result.identicalUrls, ["https://example.org/another.png"]);
  assert.ok(result.generatorMarkers.includes("Stable Diffusion"));
  assert.ok(result.signals.some(s => s.code === "stock_host"));
  assert.ok(result.signals.some(s => s.code === "c2pa_metadata"));
});

test("avatar square image with no parsed metadata produces neutral signal", async () => {
  mockFetch(() => responseBytes(png512()));
  const result = await inspectAvatarForensics("https://example.com/image.png");
  assert.equal(result.status, "ok");
  assert.ok(result.signals.some(s => s.code === "square_no_metadata" && s.level === "info"));
  assert.ok(!result.signals.some(s => s.code === "generator_metadata"));
});

test("avatar refuses oversized image by content length", async () => {
  mockFetch(() => responseBytes(png512(), { "content-length": "5242881" }));
  const result = await inspectAvatarForensics("https://example.com/image.png");
  assert.equal(result.status, "fetch_failed");
  assert.ok(result.warnings.some(w => w.includes("5MB")));
});

test("avatar rejects private redirect targets", async () => {
  mockFetch(() => new Response(null, { status: 302, headers: { location: "https://localhost/private" } }));
  const result = await inspectAvatarForensics("https://example.com/avatar");
  assert.equal(result.status, "fetch_failed");
  assert.ok(result.warnings.some(w => w.includes("Redirect")));
});

test("GitHub samples public repo commits and notes public evidence limitations", async () => {
  const commit = (sha: string, authorName: string) => ({ sha, author: { login: authorName },
    commit: { author: { name: authorName, date: "2026-12-01T10:00:00Z" }, message: "update" } });
  mockFetch((url, init) => {
    assert.ok(url.host === "api.github.com");
    assert.equal((init.headers as Record<string, string>).Accept, "application/vnd.github+json");
    if (url.pathname === "/users/builder" && !url.search) return json({ login: "builder", name: "Builder Person" });
    if (url.pathname.endsWith("/events/public")) return json([
      { type: "PullRequestEvent", created_at: "2026-10-01T00:00:00Z", repo: { name: "outside/real" }, payload: { action: "opened" } },
      { type: "PushEvent", created_at: "2026-11-01T00:00:00Z", repo: { name: "builder/awesome" } },
    ]);
    if (url.pathname.endsWith("/repos") && url.pathname.startsWith("/users/")) return json([
      { name: "todo-app", full_name: "builder/todo-app", fork: false, private: false, pushed_at: "2026-12-01T00:00:00Z" },
      { name: "fork", full_name: "builder/fork", fork: true, pushed_at: "2026-12-02T00:00:00Z" },
    ]);
    if (url.pathname.endsWith("/commits")) return json(Array.from({ length: 5 }, (_, i) => commit(`sha${i}`, "Someone Else")));
    if (/\/commits\/sha\d+$/.test(url.pathname)) return json({ files: [{ filename: "README.md" }] });
    return json({}, 404);
  });
  const result = await inspectCommitForensics("builder");
  assert.equal(result.status, "ok");
  assert.equal(result.repositoriesChecked.length, 1);
  assert.equal(result.commitsChecked, 5);
  assert.equal(result.externalPullRequests, 1);
  assert.ok(result.monthsWithPublicActivity >= 3);
  assert.ok(result.signals.some(s => s.code === "boilerplate_name"));
  assert.ok(result.signals.some(s => s.code === "readme_only"));
  assert.ok(result.signals.some(s => s.code === "burst"));
  assert.ok(result.signals.some(s => s.code === "author_mismatch"));
  assert.ok(result.signals.some(s => s.code === "external_pr"));
  assert.ok(result.signals.some(s => s.code === "multi_month_cadence"));
});

test("GitHub network failures return UNKNOWN not fake", async () => {
  mockFetch(() => { throw new Error("offline"); });
  const result = await inspectCommitForensics("builder");
  assert.equal(result.status, "unavailable");
  assert.equal(result.signals.length, 0);
});

test("Hugging Face, Show HN and DEV.to receipts handle attribution separately", async () => {
  mockFetch(url => {
    if (url.host === "huggingface.co") return json([{ id: "builder/my-model", createdAt: "2026-01-02T00:00:00Z" }]);
    if (url.host === "hn.algolia.com") return json({ hits: [
      { title: "Show HN: My launch", author: "builder", objectID: "1234", created_at: "2026-03-01T00:00:00Z" },
      { title: "Show HN: Similar keyword", author: "another", objectID: "4321", created_at: "2026-03-01T00:00:00Z" },
    ] });
    if (url.host === "dev.to") return json([{ user: { username: "builder" }, url: "https://dev.to/builder/my-article", title: "My article" }]);
    return json({}, 404);
  });
  const result = await inspectBuilderPlatforms("Builder Person", "@builder");
  assert.equal(result.receipts.length, 4);
  assert.equal(result.platforms.length, 3);
  assert.ok(result.receipts.some(r => r.platform === "hackernews" && r.attribution === "search_candidate"));
  assert.ok(result.receipts.some(r => r.platform === "huggingface" && r.attribution === "handle_match"));
});

test("Social platform partial failure and invalid handle do not throw", async () => {
  mockFetch(() => { throw new Error("offline"); });
  const result = await inspectBuilderPlatforms("Example", "@invalid/slash");
  assert.equal(result.handle, null);
  assert.equal(result.platforms.find(p => p.platform === "huggingface")?.status, "skipped");
  assert.equal(result.platforms.find(p => p.platform === "hackernews")?.status, "unavailable");
  assert.equal(result.platforms.find(p => p.platform === "devto")?.status, "skipped");
});

test("restore fetch", () => { globalThis.fetch = originalFetch; assert.equal(globalThis.fetch, originalFetch); });
