import { existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  canonicalLicense,
  githubGet,
  parseRepositoryUrl,
  stableRegistryJson,
} from "./registry-lib.mjs";
import { loadReleaseCandidate, verifySubmission } from "./verify-plugin.mjs";

const fetchRepositoryDescription = async (request, repository, token) => {
  try {
    const response = await githubGet(
      request,
      `https://api.github.com/repos/${repository.owner}/${repository.repo}`,
      { token },
    );
    if (!response.ok) return "";
    const body = await response.json();
    return typeof body.description === "string" ? body.description.trim() : "";
  } catch {
    return "";
  }
};

export const buildSubmissionDraft = (candidate, overrides = {}) => {
  if (!candidate?.ok || !candidate.manifest || !candidate.repository) {
    throw new Error("A verified release candidate is required to build a submission.");
  }
  const { manifest, repository } = candidate;
  const licenseSpdx = overrides.licenseSpdx || candidate.license;
  if (!licenseSpdx) {
    throw new Error(`Could not identify an OSI-approved license for ${repository.repositoryUrl}.`);
  }
  const name = String(overrides.name || manifest.name || "").trim();
  if (!name) throw new Error("Plugin name is required.");
  const description = String(overrides.description || manifest.description || "").trim();
  if (!description) {
    throw new Error("Description is required. Add description to manifest.json or pass --description.");
  }
  const author = String(overrides.author || manifest.author || repository.owner || "").trim();
  const category = String(overrides.category || (manifest.type === "theme" ? "Themes" : "General")).trim();
  const locales = manifest.locales && typeof manifest.locales === "object" && Object.keys(manifest.locales).length > 0
    ? manifest.locales
    : undefined;

  return {
    id: manifest.id,
    name,
    description,
    ...(locales ? { locales } : {}),
    author,
    category,
    repositoryUrl: repository.repositoryUrl,
    licenseSpdx: canonicalLicense(licenseSpdx),
    sourceRevision: candidate.sourceRevision.toLocaleLowerCase(),
    releaseTag: candidate.releaseTag,
    ...(manifest.type === "plugin"
      ? { apiVersion: manifest.apiVersion }
      : { themeApiVersion: manifest.themeApiVersion }),
    verification: {
      version: manifest.version,
      checksums: {
        manifestJson: candidate.checksums.manifestJson,
        ...(candidate.checksums.mainJs ? { mainJs: candidate.checksums.mainJs } : {}),
        ...(candidate.checksums.stylesCss ? { stylesCss: candidate.checksums.stylesCss } : {}),
      },
    },
    admitted: {
      permissions: manifest.type === "plugin" ? [...(manifest.permissions ?? [])] : [],
      networkHosts: manifest.type === "plugin" ? [...(manifest.networkHosts ?? [])] : [],
    },
  };
};

const readArgs = (argv) => {
  const options = {
    repositoryUrl: "",
    tag: "",
    category: "",
    author: "",
    description: "",
    stdout: false,
    force: false,
    verify: true,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--tag") options.tag = argv[++index] ?? "";
    else if (arg === "--category") options.category = argv[++index] ?? "";
    else if (arg === "--author") options.author = argv[++index] ?? "";
    else if (arg === "--description") options.description = argv[++index] ?? "";
    else if (arg === "--stdout") options.stdout = true;
    else if (arg === "--force") options.force = true;
    else if (arg === "--no-verify") options.verify = false;
    else if (!options.repositoryUrl) options.repositoryUrl = arg;
  }
  return options;
};

if (import.meta.main) {
  const options = readArgs(process.argv.slice(2));
  if (!options.repositoryUrl) {
    console.error("Usage: bun scripts/init-plugin.mjs <repositoryUrl> [--tag TAG] [--category NAME] [--author NAME] [--description TEXT] [--stdout] [--force] [--no-verify]");
    process.exit(2);
  }
  const parsed = parseRepositoryUrl(options.repositoryUrl);
  if (!parsed) {
    console.error("repositoryUrl must be a public GitHub repository URL such as https://github.com/owner/repo.");
    process.exit(2);
  }
  const token = process.env.GITHUB_TOKEN || null;
  const candidate = await loadReleaseCandidate(parsed.repositoryUrl, {
    token,
    releaseTag: options.tag,
  });
  if (!candidate.ok) {
    console.error(JSON.stringify({ ok: false, errors: candidate.errors }, null, 2));
    process.exit(1);
  }
  const fallbackDescription = options.description
    || candidate.manifest.description
    || await fetchRepositoryDescription(fetch, parsed, token);
  const submission = buildSubmissionDraft(candidate, {
    category: options.category,
    author: options.author,
    description: fallbackDescription,
  });
  const json = stableRegistryJson(submission);

  if (options.stdout) {
    process.stdout.write(json);
    process.exit(0);
  }

  const targetPath = resolve("plugins", `${submission.id}.json`);
  if (existsSync(targetPath) && !options.force) {
    console.error(`Refusing to overwrite existing ${targetPath}. Pass --force to replace it.`);
    process.exit(1);
  }
  writeFileSync(targetPath, json, "utf8");
  console.log(`Wrote plugins/${submission.id}.json`);

  if (options.verify) {
    const result = await verifySubmission(submission, { token: token || "" });
    console.log(JSON.stringify({ file: `plugins/${submission.id}.json`, ...result }, null, 2));
    if (!result.ok) process.exit(1);
  }
}
