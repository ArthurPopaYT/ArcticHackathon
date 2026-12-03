/**
 * Public GitHub activity signals, not character judgments or plagiarism verdicts.
 * Private repos, old activity and missing APIs are UNKNOWN, never negative proof.
 * Uses only GitHub REST API, built-in fetch and optionally GITHUB_TOKEN.
 */
const TIMEOUT_MS = 8_000;

export type CommitSignal = {
  code: "burst" | "readme_only" | "bot_activity" | "author_mismatch" | "boilerplate_name" | "external_pr" | "multi_month_cadence";
  assessment: "review" | "positive" | "context";
  evidence: string;
};

export type CommitForensicsResult = {
  status: "ok" | "partial" | "unavailable";
  username: string;
  repositoriesChecked: string[];
  commitsChecked: number;
  monthsWithPublicActivity: number;
  externalPullRequests: number;
  signals: CommitSignal[];
  warnings: string[];
  limitations: string[];
};

type JsonResult = { data: unknown; error?: string };
type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => x !== null && typeof x === "object" && !Array.isArray(x) ? x as Obj : {};
const str = (x: unknown): string => typeof x === "string" ? x : "";
const arr = (x: unknown): unknown[] => Array.isArray(x) ? x : [];
const repoName = (name: string): boolean => /^[A-Za-z0-9._-]{1,100}$/.test(name) && name !== "." && name !== "..";

async function github(path: string): Promise<JsonResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const token = typeof process !== "undefined" ? process.env.GITHUB_TOKEN?.trim() : undefined;
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
    const response = await fetch(`https://api.github.com${path}`, { signal: controller.signal, headers });
    if (!response.ok) return { data: null, error: `GitHub HTTP ${response.status}${response.status === 403 ? " (possibly rate-limited)" : ""}` };
    return { data: await response.json() as unknown };
  } catch { return { data: null, error: "GitHub API unavailable or timed out after 8 seconds" }; }
  finally { clearTimeout(timer); }
}

function month(date: unknown): string | null {
  const s = str(date);
  if (!/^\d{4}-\d{2}-\d{2}T/.test(s) || !Number.isFinite(Date.parse(s))) return null;
  return s.slice(0, 7);
}

function normalizedName(name: string): string {
  return name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
}

function ownerMatch(authorLogin: string, commitName: string, commitEmail: string, username: string, profileName: string, profileEmail: string): boolean {
  const user = normalizedName(username);
  const profile = normalizedName(profileName);
  const login = normalizedName(authorLogin);
  const name = normalizedName(commitName);
  const emailMatches = Boolean(commitEmail && profileEmail && commitEmail.toLowerCase() === profileEmail.toLowerCase());
  return Boolean((login && login === user) || emailMatches || (name && (name === user || (profile && name === profile))));
}

export async function inspectCommitForensics(username: string): Promise<CommitForensicsResult> {
  const result: CommitForensicsResult = {
    status: "unavailable", username: typeof username === "string" ? username : "",
    repositoriesChecked: [], commitsChecked: 0, monthsWithPublicActivity: 0,
    externalPullRequests: 0, signals: [], warnings: [],
    limitations: ["Only public events and recent public repository commits are sampled", "Author mismatch and project naming are not evidence of copying or deception", "Missing public activity does not count against private or corporate work"],
  };
  try {
    if (typeof username !== "string" || !/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i.test(username)) {
      result.warnings.push("Invalid GitHub username"); return result;
    }
    const encoded = encodeURIComponent(username);
    const [profileReply, eventsReply, reposReply] = await Promise.all([
      github(`/users/${encoded}`),
      github(`/users/${encoded}/events/public?per_page=100`),
      github(`/users/${encoded}/repos?sort=pushed&per_page=100&type=owner`),
    ]);
    for (const [label, reply] of [["profile", profileReply], ["events", eventsReply], ["repositories", reposReply]] as const) {
      if (reply.error) result.warnings.push(`${label}: ${reply.error}`);
    }
    const profile = obj(profileReply.data);
    const profileName = str(profile.name);
    const profileEmail = str(profile.email);
    const login = str(profile.login) || username;
    const events = arr(eventsReply.data).map(obj);
    const publicRepos = arr(reposReply.data).map(obj)
      .filter(repo => repo.fork === false && repo.private !== true && repoName(str(repo.name)))
      .sort((a, b) => (Date.parse(str(b.pushed_at)) || 0) - (Date.parse(str(a.pushed_at)) || 0))
      .slice(0, 5);
    result.repositoriesChecked = publicRepos.map(repo => str(repo.full_name) || `${login}/${str(repo.name)}`);
    const candidateCommits: { repo: string; sha: string; authorName: string; authorEmail: string; authorLogin: string; authorDate: string; message: string; bot: boolean }[] = [];
    const commitsReplies = await Promise.all(publicRepos.map(repo => github(`/repos/${encoded}/${encodeURIComponent(str(repo.name))}/commits?per_page=20`)));
    for (let i = 0; i < publicRepos.length; i++) {
      const repo = publicRepos[i];
      const reply = commitsReplies[i];
      if (reply.error) { result.warnings.push(`${str(repo.name)} commits: ${reply.error}`); continue; }
      const full = str(repo.full_name) || `${login}/${str(repo.name)}`;
      for (const item of arr(reply.data)) {
        const record = obj(item);
        const author = obj(obj(record.commit).author);
        const ghAuthor = obj(record.author);
        const authorLogin = str(ghAuthor.login);
        const name = str(author.name);
        const msg = str(obj(record.commit).message);
        candidateCommits.push({ repo: full, sha: str(record.sha), authorName: name, authorEmail: str(author.email),
          authorLogin, authorDate: str(author.date), message: msg,
          bot: /\[bot\]$|dependabot|renovate|github-actions/i.test(`${authorLogin} ${name}`),
        });
      }
    }
    result.commitsChecked = candidateCommits.length;
    const months = new Set<string>();
    for (const ev of events) {
      const m = month(ev.created_at); if (m) months.add(m);
      if (ev.type === "PullRequestEvent") {
        const pr = obj(obj(ev.payload).pull_request);
        const source = str(obj(ev.repo).name);
        const owner = source.split("/")[0] ?? "";
        if (owner && owner.toLowerCase() !== login.toLowerCase() && (obj(ev.payload).action === "opened" || obj(ev.payload).action === "closed" || obj(ev.payload).action === "reopened")) {
          result.externalPullRequests++;
        }
        // pr can be absent in events, so never require it for the signal.
        void pr;
      }
    }
    for (const commit of candidateCommits) { const m = month(commit.authorDate); if (m) months.add(m); }
    result.monthsWithPublicActivity = months.size;
    if (result.externalPullRequests > 0) {
      result.signals.push({ code: "external_pr", assessment: "positive", evidence: `${result.externalPullRequests} recent public PR events in external repositories; events may include reopened/closed actions for the same PR` });
    }
    if (months.size >= 3) {
      result.signals.push({ code: "multi_month_cadence", assessment: "positive", evidence: `Public events or sampled commits appear in ${months.size} distinct calendar months` });
    }
    const botCount = candidateCommits.filter(c => c.bot).length;
    if (botCount >= 3) result.signals.push({ code: "bot_activity", assessment: "context", evidence: `${botCount} sampled commit records have known automation author labels` });

    const mismatches = candidateCommits.filter(c => !c.bot && (c.authorLogin || c.authorName) &&
      !ownerMatch(c.authorLogin, c.authorName, c.authorEmail, login, profileName, profileEmail));
    if (candidateCommits.length >= 5 && mismatches.length / candidateCommits.length >= 0.6) {
      result.signals.push({ code: "author_mismatch", assessment: "review", evidence: `${mismatches.length}/${candidateCommits.length} sampled commits use a different author identity; team contributions, email aliases and migrations are legitimate explanations` });
    }
    const templates = publicRepos.map(repo => str(repo.name)).filter(name => /(?:^|[-_])(cs50|netflix[-_]?clone|todo[-_]?app)(?:$|[-_])/i.test(name));
    if (templates.length > 0) result.signals.push({ code: "boilerplate_name", assessment: "context", evidence: `Repository titles resemble common tutorial/project names: ${templates.slice(0, 5).join(", ")}; name alone proves nothing about originality` });

    const dayCounts = new Map<string, number>();
    for (const c of candidateCommits) {
      const day = month(c.authorDate) ? c.authorDate.slice(0, 10) : "";
      if (day) dayCounts.set(day, (dayCounts.get(day) ?? 0) + 1);
    }
    const burst = [...dayCounts.entries()].filter(([, count]) => count >= 5).sort((a,b) => b[1]-a[1]);
    if (burst.length > 0) result.signals.push({ code: "burst", assessment: "review", evidence: `${burst[0][1]} sampled commits dated ${burst[0][0]}; hackathons and real work also produce bursts` });

    // Commit-list responses do not include changed files. Inspect at most 10 commit details.
    const inspect = candidateCommits.filter(c => c.sha && repoName(c.repo.split("/")[1] ?? ""))
      .slice(0, 10);
    const detailReplies = await Promise.all(inspect.map(c => {
      const name = c.repo.split("/")[1] ?? "";
      return github(`/repos/${encoded}/${encodeURIComponent(name)}/commits/${encodeURIComponent(c.sha)}`);
    }));
    let readmeOnly = 0;
    let detailsChecked = 0;
    for (const reply of detailReplies) {
      if (reply.error) continue;
      const files = arr(obj(reply.data).files).map(obj);
      if (!files.length) continue;
      detailsChecked++;
      if (files.every(f => /(?:^|\/)README(?:\.[A-Za-z0-9]+)?$/i.test(str(f.filename)))) readmeOnly++;
    }
    if (detailsChecked >= 3 && readmeOnly >= 3 && readmeOnly / detailsChecked >= 0.7) {
      result.signals.push({ code: "readme_only", assessment: "context", evidence: `${readmeOnly}/${detailsChecked} sampled detailed commits edited only README files; documentation work is legitimate` });
    }
    if (detailReplies.some(r => r.error)) result.warnings.push("Some detailed commit requests could not be completed; README-only sampling is incomplete");
    result.status = profileReply.error && eventsReply.error && reposReply.error ? "unavailable" :
      result.warnings.length > 0 ? "partial" : "ok";
    return result;
  } catch { result.status = "partial"; result.warnings.push("Unexpected GitHub analysis failure"); return result; }
}
