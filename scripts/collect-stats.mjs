import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { githubGet, parseRepositoryUrl, stableRegistryJson } from "./registry-lib.mjs";

export const STATS_VERSION = "1";
export const DEFAULT_OFFICIAL_REGISTRY_URL =
  "https://raw.githubusercontent.com/tianma-if/edgeever/main/apps/web/public/extensions/registry.json";
const MAX_RELEASE_PAGES = 10;

const isHttpUrl = (value) => /^https?:\/\//i.test(String(value ?? "").trim());

export const parseNextLink = (linkHeader) => {
  if (typeof linkHeader !== "string" || !linkHeader.trim()) return null;
  for (const part of linkHeader.split(",")) {
    const match = part.match(/<([^>]+)>\s*;\s*rel="next"/i);
    if (!match) continue;
    try {
      const url = new URL(match[1]);
      if (url.protocol === "https:" && url.hostname.toLocaleLowerCase() === "api.github.com") {
        return url.href;
      }
    } catch {
      return null;
    }
  }
  return null;
};

export const listRepositoryReleases = async (repository, {
  request = fetch,
  token = process.env.GITHUB_TOKEN || "",
} = {}) => {
  const releases = [];
  let nextUrl = `https://api.github.com/repos/${repository.owner}/${repository.repo}/releases?per_page=100`;
  for (let page = 0; page < MAX_RELEASE_PAGES && nextUrl; page += 1) {
    const response = await githubGet(request, nextUrl, { token: token || null });
    if (!response.ok) {
      throw new Error(`GitHub releases request failed with HTTP ${response.status}.`);
    }
    const batch = await response.json();
    if (!Array.isArray(batch)) {
      throw new Error("GitHub releases response is not an array.");
    }
    releases.push(...batch);
    if (batch.length < 100) break;
    nextUrl = parseNextLink(response.headers?.get?.("link") ?? "");
  }
  return releases;
};

const pickLatestReleaseTimestamp = (releases) => {
  let latestMs = -Infinity;
  let latestIso = null;
  for (const release of releases) {
    const candidate = typeof release?.published_at === "string" && release.published_at.trim()
      ? release.published_at.trim()
      : typeof release?.created_at === "string" && release.created_at.trim()
        ? release.created_at.trim()
        : "";
    if (!candidate) continue;
    const ms = Date.parse(candidate);
    if (Number.isNaN(ms)) continue;
    if (ms > latestMs) {
      latestMs = ms;
      latestIso = new Date(ms).toISOString();
    }
  }
  return latestIso;
};

export const summarizeReleases = (releases, { isTheme = false } = {}) => {
  const published = releases.filter((release) => release && release.draft !== true);
  const stable = published.filter((release) => release.prerelease !== true);
  const targetAssetName = isTheme ? "manifest.json" : "main.js";
  let downloads = 0;
  for (const release of published) {
    const assets = Array.isArray(release.assets) ? release.assets : [];
    for (const asset of assets) {
      if (asset?.name !== targetAssetName) continue;
      if (typeof asset.download_count === "number" && Number.isFinite(asset.download_count) && asset.download_count > 0) {
        downloads += Math.floor(asset.download_count);
      }
    }
  }
  const updatedAt = pickLatestReleaseTimestamp(stable) ?? pickLatestReleaseTimestamp(published);
  return {
    downloads,
    ...(updatedAt ? { updatedAt } : {}),
  };
};

export const readCommunityTargets = (directory) => readdirSync(directory)
  .filter((name) => name.endsWith(".json"))
  .sort()
  .map((name) => JSON.parse(readFileSync(join(directory, name), "utf8")))
  .filter((submission) => submission && submission.status !== "revoked" && typeof submission.id === "string")
  .map((submission) => ({
    id: submission.id,
    repositoryUrl: submission.repositoryUrl,
    isTheme: Boolean(submission.themeApiVersion),
  }));

export const loadOfficialTargets = async (source, { request = fetch } = {}) => {
  if (!source || source === "none") return [];
  let payload;
  if (isHttpUrl(source)) {
    const response = await request(source, {
      redirect: "follow",
      headers: { Accept: "application/json", "User-Agent": "edgeever-plugins" },
    });
    if (!response.ok) {
      throw new Error(`Official registry lookup failed with HTTP ${response.status}.`);
    }
    payload = await response.json();
  } else {
    payload = JSON.parse(readFileSync(source, "utf8"));
  }
  const entries = Array.isArray(payload?.entries) ? payload.entries : [];
  return entries
    .filter((entry) => entry && typeof entry.id === "string" && entry.distribution?.type === "github")
    .map((entry) => ({
      id: entry.id,
      repositoryUrl: entry.distribution.repositoryUrl ?? entry.repositoryUrl,
      isTheme: Boolean(entry.themeApiVersion),
    }));
};

export const loadPreviousStats = async (source, { request = fetch } = {}) => {
  if (!source || source === "none") return {};
  try {
    let payload;
    if (isHttpUrl(source)) {
      const response = await request(source, {
        redirect: "follow",
        headers: { Accept: "application/json", "User-Agent": "edgeever-plugins" },
      });
      if (!response.ok) return {};
      payload = await response.json();
    } else {
      payload = JSON.parse(readFileSync(source, "utf8"));
    }
    if (!payload || typeof payload !== "object" || !payload.plugins || typeof payload.plugins !== "object") {
      return {};
    }
    return payload.plugins;
  } catch {
    return {};
  }
};

const normalizeFallbackEntry = (entry) => {
  if (!entry || typeof entry !== "object") return null;
  const downloads = typeof entry.downloads === "number" && Number.isFinite(entry.downloads) && entry.downloads >= 0
    ? Math.floor(entry.downloads)
    : undefined;
  const updatedAt = typeof entry.updatedAt === "string" && !Number.isNaN(Date.parse(entry.updatedAt))
    ? new Date(Date.parse(entry.updatedAt)).toISOString()
    : undefined;
  if (downloads === undefined && updatedAt === undefined) return null;
  return {
    ...(downloads !== undefined ? { downloads } : {}),
    ...(updatedAt !== undefined ? { updatedAt } : {}),
  };
};

export const collectPluginStats = async ({
  targets,
  previousPlugins = {},
  request = fetch,
  token = process.env.GITHUB_TOKEN || "",
  updatedAt = new Date().toISOString(),
}) => {
  const uniqueTargets = [];
  const seen = new Set();
  for (const target of targets) {
    if (!target?.id || seen.has(target.id)) continue;
    seen.add(target.id);
    uniqueTargets.push(target);
  }
  uniqueTargets.sort((left, right) => left.id.localeCompare(right.id));

  const plugins = {};
  const errors = [];
  for (const target of uniqueTargets) {
    const repository = parseRepositoryUrl(target.repositoryUrl);
    if (!repository) {
      errors.push({ id: target.id, error: "Invalid GitHub repository URL." });
      continue;
    }
    try {
      const releases = await listRepositoryReleases(repository, { request, token });
      plugins[target.id] = summarizeReleases(releases, { isTheme: Boolean(target.isTheme) });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push({ id: target.id, error: message });
      const fallback = normalizeFallbackEntry(previousPlugins[target.id]);
      if (fallback) plugins[target.id] = fallback;
    }
  }

  const stats = {
    statsVersion: STATS_VERSION,
    updatedAt,
    plugins,
  };
  return { stats, json: stableRegistryJson(stats), errors };
};

const readArgs = (argv) => {
  const options = {
    directory: "plugins",
    officialRegistry: DEFAULT_OFFICIAL_REGISTRY_URL,
    previous: "",
    out: "dist/plugin-stats.json",
    updatedAt: new Date().toISOString(),
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--plugins") options.directory = argv[++index] ?? options.directory;
    else if (arg === "--official-registry") options.officialRegistry = argv[++index] ?? options.officialRegistry;
    else if (arg === "--previous") options.previous = argv[++index] ?? "";
    else if (arg === "--out") options.out = argv[++index] ?? options.out;
    else if (arg === "--updated-at") options.updatedAt = argv[++index] ?? options.updatedAt;
    else throw new Error(`Unknown argument ${arg}.`);
  }
  return options;
};

if (import.meta.main) {
  const options = readArgs(process.argv.slice(2));
  const officialTargets = await loadOfficialTargets(options.officialRegistry);
  const communityTargets = readCommunityTargets(options.directory);
  const previousPlugins = await loadPreviousStats(options.previous);
  const result = await collectPluginStats({
    targets: [...officialTargets, ...communityTargets],
    previousPlugins,
    updatedAt: options.updatedAt,
  });
  for (const failure of result.errors) {
    console.warn(`Failed to collect stats for ${failure.id}: ${failure.error}`);
  }
  if (Object.keys(result.stats.plugins).length === 0 && (officialTargets.length + communityTargets.length) > 0) {
    console.error("Failed to collect stats for every plugin target.");
    process.exit(1);
  }
  mkdirSync(dirname(options.out), { recursive: true });
  writeFileSync(options.out, result.json);
  console.log(`Wrote stats for ${Object.keys(result.stats.plugins).length} plugins (${result.errors.length} warnings).`);
}
