import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compareVersions, parseRepositoryUrl, stableRegistryJson } from "./registry-lib.mjs";
import { loadReleaseCandidate, verifySubmission } from "./verify-plugin.mjs";

const pluginFiles = (directory) => readdirSync(directory)
  .filter((name) => name.endsWith(".json"))
  .sort()
  .map((name) => ({ name, submission: JSON.parse(readFileSync(join(directory, name), "utf8")) }));

export const collectReviewReasons = (submission, verified) => {
  const reasons = [];
  if (!verified.ok) reasons.push("verification errors");
  if ((verified.warnings?.length ?? 0) > 0) reasons.push("static scan warnings");
  if (submission.apiVersion && (submission.admitted?.permissions ?? []).includes("network")) {
    reasons.push("network permission requires diff review");
  }
  return reasons;
};

export const planReleaseRefresh = async (submissions, {
  request = fetch,
  token = process.env.GITHUB_TOKEN || "",
} = {}) => {
  const updates = [];
  for (const submission of submissions) {
    if (submission.status === "revoked") continue;
    const candidate = await loadReleaseCandidate(submission.repositoryUrl, {
      request,
      token: token || null,
      requireMain: Boolean(submission.apiVersion),
      requireStyles: Boolean(submission.verification?.checksums?.stylesCss),
    });
    if (!candidate.ok) {
      updates.push({ id: submission.id, action: "skip", errors: candidate.errors });
      continue;
    }
    if (compareVersions(candidate.manifest.version, submission.verification.version) <= 0) {
      updates.push({ id: submission.id, action: "current" });
      continue;
    }
    const next = {
      ...submission,
      releaseTag: candidate.releaseTag,
      sourceRevision: candidate.sourceRevision,
      verification: {
        ...submission.verification,
        version: candidate.manifest.version,
        checksums: candidate.checksums,
      },
    };
    const verified = await verifySubmission(next, {
      request,
      token,
      previous: submission,
      requireSubmissionAuth: false,
    });
    const reviewReasons = collectReviewReasons(next, verified);
    const repository = parseRepositoryUrl(submission.repositoryUrl);
    const compareUrl = repository && submission.sourceRevision && candidate.sourceRevision
      && submission.sourceRevision.toLocaleLowerCase() !== candidate.sourceRevision.toLocaleLowerCase()
      ? `${repository.repositoryUrl}/compare/${submission.sourceRevision}...${candidate.sourceRevision}`
      : null;
    updates.push({
      id: submission.id,
      action: reviewReasons.length === 0 ? "auto" : "review",
      from: submission.verification.version,
      to: candidate.manifest.version,
      fromRevision: submission.sourceRevision,
      toRevision: candidate.sourceRevision,
      ...(compareUrl ? { compareUrl } : {}),
      next,
      reviewReasons,
      errors: verified.errors,
      warnings: verified.warnings,
    });
  }
  const autoUpdates = updates.filter((item) => item.action === "auto");
  const reviewUpdates = updates.filter((item) => item.action === "review");
  const proposed = [...autoUpdates, ...reviewUpdates];
  const hasAutoUpdates = autoUpdates.length > 0;
  const hasReviewUpdates = reviewUpdates.length > 0;
  const eligibleForAutoMerge = proposed.length > 0 && reviewUpdates.length === 0;
  const summary = updates.map((item) => {
    const details = [
      ...(item.reviewReasons ?? []),
      ...(item.errors ?? []),
    ];
    const detail = details.length ? ` (${details.join("; ")})` : "";
    return `${item.id}: ${item.action}${detail}`;
  }).join("\n");
  return { updates, hasAutoUpdates, hasReviewUpdates, eligibleForAutoMerge, summary };
};

export const applyReleaseRefresh = (directory, plan, { action = "all" } = {}) => {
  const written = [];
  for (const update of plan.updates) {
    if (!update.next) continue;
    if (action !== "all" && update.action !== action) continue;
    const file = join(directory, `${update.id}.json`);
    writeFileSync(file, `${JSON.stringify(update.next, null, 2)}\n`);
    written.push(file);
  }
  return written;
};

const readArgs = (argv) => {
  const options = { directory: "plugins", plan: "", write: false, action: "all" };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--write") options.write = true;
    else if (arg === "--plugins") options.directory = argv[++index] ?? options.directory;
    else if (arg === "--plan") options.plan = argv[++index] ?? "";
    else if (arg === "--action") options.action = argv[++index] ?? "all";
    else throw new Error(`Unknown argument ${arg}.`);
  }
  if (!["all", "auto", "review"].includes(options.action)) {
    throw new Error(`Invalid --action value: ${options.action}. Expected all, auto, or review.`);
  }
  return options;
};

if (import.meta.main) {
  const options = readArgs(process.argv.slice(2));
  const submissions = pluginFiles(options.directory).map((file) => file.submission);
  const plan = await planReleaseRefresh(submissions);
  const publicPlan = {
    hasAutoUpdates: plan.hasAutoUpdates,
    hasReviewUpdates: plan.hasReviewUpdates,
    eligibleForAutoMerge: plan.eligibleForAutoMerge,
    summary: plan.summary,
    updates: plan.updates.map(({ id, action, from, to, compareUrl, reviewReasons, errors, warnings }) => ({
      id,
      action,
      from,
      to,
      ...(compareUrl ? { compareUrl } : {}),
      ...(reviewReasons?.length ? { reviewReasons } : {}),
      errors,
      warnings,
    })),
  };
  if (options.plan) writeFileSync(options.plan, stableRegistryJson(publicPlan));
  if (options.write) applyReleaseRefresh(options.directory, plan, { action: options.action });
  console.log(plan.summary || "No community plugins to refresh.");
  console.log(`Auto updates: ${plan.hasAutoUpdates ? "yes" : "no"}; Review updates: ${plan.hasReviewUpdates ? "yes" : "no"}.`);
}
