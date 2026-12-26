import {
  COMMIT_PATTERN,
  assertSubmissionShape,
  compareVersions,
  githubGet,
  readJsonBody,
  sameIdentity,
} from "./registry-lib.mjs";

export const DEFAULT_REPO = "tianma-if/edgeever-plugins";
export const DEFAULT_BASE = "main";
export const READY_LABEL = "ready-to-list";
export const APPROVE_LISTING_LABEL = "approved-to-list";
export const REQUIRED_CHECK_NAME = "Verify plugin submissions";

const REPO_PATTERN = /^([^/]+)\/([^/]+)$/;
const PLUGIN_FILE_PATTERN = /^plugins\/([^/]+)\.json$/;
const MAX_TIMELINE_PAGES = 20;
const MAINTAINER_PERMISSIONS = new Set(["admin", "maintain", "write"]);
const FAILING_CONCLUSIONS = new Set([
  "failure",
  "timed_out",
  "cancelled",
  "action_required",
  "stale",
  "startup_failure",
]);

const encodePath = (path) => path.split("/").map(encodeURIComponent).join("/");

const parseNextLink = (header) => {
  if (!header) return null;
  for (const part of String(header).split(",")) {
    const match = /<([^>]+)>;\s*rel="next"/.exec(part.trim());
    if (match) return match[1];
  }
  return null;
};

const fetchTimelineEvents = async (request, repo, prNumber, token) => {
  const events = [];
  let nextUrl = `https://api.github.com/repos/${repo}/issues/${prNumber}/timeline?per_page=100`;
  for (let page = 0; page < MAX_TIMELINE_PAGES && nextUrl; page += 1) {
    const response = await githubGet(request, nextUrl, { token });
    if (!response.ok) {
      return { ok: false, error: `Failed to load PR #${prNumber} timeline (HTTP ${response.status}).`, events: [] };
    }
    const batch = await readJsonBody(response);
    if (!Array.isArray(batch)) {
      return { ok: false, error: `Invalid timeline payload for PR #${prNumber}.`, events: [] };
    }
    events.push(...batch);
    nextUrl = parseNextLink(response.headers?.get?.("link"));
  }
  if (nextUrl) {
    return {
      ok: false,
      error: `PR #${prNumber} timeline exceeded ${MAX_TIMELINE_PAGES} pages; cannot safely verify "${APPROVE_LISTING_LABEL}".`,
      events: [],
    };
  }
  return { ok: true, error: null, events };
};

const confirmMaintainerPermission = async (request, repo, actor, token) => {
  if (!actor) {
    return { ok: false, error: `Unable to determine who applied "${APPROVE_LISTING_LABEL}".` };
  }
  const match = REPO_PATTERN.exec(repo);
  const repoOwner = match?.[1] ?? "";
  if (repoOwner && actor.toLocaleLowerCase() === repoOwner.toLocaleLowerCase()) {
    return { ok: true, permission: "owner" };
  }
  const response = await githubGet(
    request,
    `https://api.github.com/repos/${repo}/collaborators/${encodeURIComponent(actor)}/permission`,
    { token },
  );
  if (!response.ok) {
    return {
      ok: false,
      error: `Failed to verify repository permission for "${actor}" (HTTP ${response.status}).`,
    };
  }
  const body = await readJsonBody(response);
  if (MAINTAINER_PERMISSIONS.has(body?.permission)) {
    return { ok: true, permission: body.permission };
  }
  return {
    ok: false,
    error: `User "${actor}" does not have write/maintain/admin permission to approve listing (permission=${body?.permission ?? "none"}).`,
  };
};

const fetchRawJson = async (request, repo, path, ref, token) => {
  const url = `https://api.github.com/repos/${repo}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`;
  const response = await githubGet(request, url, {
    token,
    accept: "application/vnd.github.raw+json",
  });
  if (!response.ok) {
    return { ok: false, error: `Failed to fetch ${path} at ${ref} (HTTP ${response.status}).` };
  }
  try {
    const data = JSON.parse(await response.text());
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: `Invalid JSON in ${path} at ${ref}: ${error.message}` };
  }
};

const isNewerRun = (candidate, current) => {
  const candidateId = Number(candidate?.id ?? 0);
  const currentId = Number(current?.id ?? 0);
  if (candidateId !== currentId) return candidateId > currentId;
  const candidateTime = Date.parse(candidate?.completed_at || candidate?.started_at || "") || 0;
  const currentTime = Date.parse(current?.completed_at || current?.started_at || "") || 0;
  return candidateTime >= currentTime;
};

const inspectCheckRuns = (checkRuns, requiredCheckName = REQUIRED_CHECK_NAME) => {
  const reasons = [];
  const latestByName = new Map();
  for (const run of checkRuns ?? []) {
    if (!run?.name) continue;
    const previous = latestByName.get(run.name);
    if (!previous || isNewerRun(run, previous)) {
      latestByName.set(run.name, run);
    }
  }

  let requiredRun = null;
  let earliestRequiredStartedAt = null;
  for (const run of checkRuns ?? []) {
    if (run?.name !== requiredCheckName) continue;
    if (run.app?.slug && run.app.slug !== "github-actions") continue;
    const startedAt = Date.parse(run.started_at || "");
    if (!Number.isNaN(startedAt) && (earliestRequiredStartedAt === null || startedAt < earliestRequiredStartedAt)) {
      earliestRequiredStartedAt = startedAt;
    }
    if (!requiredRun || isNewerRun(run, requiredRun)) {
      requiredRun = run;
    }
  }

  if (!requiredRun) {
    reasons.push(`Required check "${requiredCheckName}" has not run on this commit.`);
  } else if (requiredRun.status !== "completed" || requiredRun.conclusion !== "success") {
    reasons.push(
      `Required check "${requiredCheckName}" is not green (status=${requiredRun.status ?? "unknown"}, conclusion=${requiredRun.conclusion ?? "none"}).`,
    );
  }

  for (const [name, run] of latestByName.entries()) {
    if (name === requiredCheckName) continue;
    if (run.status !== "completed") {
      reasons.push(`Check "${name}" is still ${run.status ?? "pending"}.`);
    } else if (FAILING_CONCLUSIONS.has(run.conclusion)) {
      reasons.push(`Check "${name}" did not pass (conclusion=${run.conclusion}).`);
    }
  }

  return { reasons, earliestRequiredStartedAt };
};

export const evaluateCheckRuns = (checkRuns, requiredCheckName = REQUIRED_CHECK_NAME) => (
  inspectCheckRuns(checkRuns, requiredCheckName).reasons
);

const verifyApproveListingEvent = async ({
  events,
  earliestRequiredStartedAt,
  request,
  repo,
  token,
}) => {
  const reasons = [];
  let lastLabeledIndex = -1;
  for (let index = 0; index < events.length; index += 1) {
    const item = events[index];
    if (item?.event === "labeled" && item?.label?.name === APPROVE_LISTING_LABEL) {
      lastLabeledIndex = index;
    }
  }
  if (lastLabeledIndex === -1) {
    return {
      reasons: [`Could not find a "${APPROVE_LISTING_LABEL}" label event in PR timeline.`],
      approvedBy: null,
      approvedAt: null,
    };
  }

  const approveEvent = events[lastLabeledIndex];
  const approvedBy = approveEvent?.actor?.login ?? null;
  const approvedAt = approveEvent?.created_at ?? null;

  for (let index = lastLabeledIndex + 1; index < events.length; index += 1) {
    const item = events[index];
    if (item?.event === "unlabeled" && item?.label?.name === APPROVE_LISTING_LABEL) {
      reasons.push(`Label "${APPROVE_LISTING_LABEL}" was later removed in PR timeline.`);
    }
    if (item?.event === "committed" || item?.event === "head_ref_force_pushed") {
      reasons.push(
        `PR received new commits or force-push after "${APPROVE_LISTING_LABEL}" was applied; re-apply "${APPROVE_LISTING_LABEL}" after re-reviewing.`,
      );
      break;
    }
  }

  const approveTime = Date.parse(approvedAt || "");
  if (!Number.isNaN(approveTime) && earliestRequiredStartedAt !== null && earliestRequiredStartedAt > approveTime) {
    reasons.push(
      `Label "${APPROVE_LISTING_LABEL}" was applied before "${REQUIRED_CHECK_NAME}" started on this commit; re-apply "${APPROVE_LISTING_LABEL}" after CI runs on the latest commit.`,
    );
  }

  const permission = await confirmMaintainerPermission(request, repo, approvedBy, token);
  if (!permission.ok) {
    reasons.push(permission.error);
  }

  return { reasons, approvedBy, approvedAt };
};

export const evaluateAutoMergeEligibility = async ({
  repo = DEFAULT_REPO,
  prNumber,
  headSha,
  baseBranch = DEFAULT_BASE,
  requireReadyLabel = true,
  allowNetwork = true,
  allowApprovedLabel = true,
  request = fetch,
  token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "",
} = {}) => {
  const reasons = [];
  const normalizedSha = String(headSha ?? "").trim().toLowerCase();
  const parsedPr = Number(prNumber);

  if (!REPO_PATTERN.test(repo)) {
    reasons.push(`Invalid repository "${repo}". Expected owner/repo.`);
  }
  if (!Number.isInteger(parsedPr) || parsedPr <= 0) {
    reasons.push(`Invalid PR number "${prNumber}".`);
  }
  if (!COMMIT_PATTERN.test(normalizedSha)) {
    reasons.push("headSha must be a 40-character commit SHA.");
  }
  if (reasons.length > 0) {
    return {
      eligible: false,
      mode: "routine-update",
      changeKind: null,
      repo,
      prNumber: parsedPr,
      headSha: normalizedSha,
      pluginId: null,
      fromVersion: null,
      toVersion: null,
      hasNetworkPermission: false,
      approvedBy: null,
      approvedAt: null,
      reasons,
    };
  }

  const prResponse = await githubGet(request, `https://api.github.com/repos/${repo}/pulls/${parsedPr}`, { token });
  if (!prResponse.ok) {
    return {
      eligible: false,
      mode: "routine-update",
      changeKind: null,
      repo,
      prNumber: parsedPr,
      headSha: normalizedSha,
      pluginId: null,
      fromVersion: null,
      toVersion: null,
      hasNetworkPermission: false,
      approvedBy: null,
      approvedAt: null,
      reasons: [`Failed to load PR #${parsedPr} (HTTP ${prResponse.status}).`],
    };
  }
  const pr = await readJsonBody(prResponse);
  const labelNames = new Set((pr.labels ?? []).map((label) => label?.name).filter(Boolean));
  const hasApproveLabel = labelNames.has(APPROVE_LISTING_LABEL);
  const mode = allowApprovedLabel && hasApproveLabel ? "maintainer-approved" : "routine-update";

  if (pr.state !== "open") reasons.push(`PR #${parsedPr} is not open (state=${pr.state}).`);
  if (pr.draft) reasons.push(`PR #${parsedPr} is a draft.`);
  if (pr.base?.ref !== baseBranch) {
    reasons.push(`PR base branch is "${pr.base?.ref ?? "unknown"}", expected "${baseBranch}".`);
  }
  if ((pr.head?.sha ?? "").toLowerCase() !== normalizedSha) {
    reasons.push(`PR head SHA changed (expected ${normalizedSha}, actual ${pr.head?.sha ?? "unknown"}).`);
  }
  if (pr.mergeable === false || pr.mergeable_state === "dirty") {
    reasons.push(`PR #${parsedPr} is not cleanly mergeable (mergeable=${pr.mergeable}, state=${pr.mergeable_state}).`);
  }
  if (requireReadyLabel && !labelNames.has(READY_LABEL)) {
    reasons.push(`PR #${parsedPr} is missing the "${READY_LABEL}" label.`);
  }
  if (pr.changed_files !== 1) {
    reasons.push(`PR must modify exactly 1 file (found changed_files=${pr.changed_files}).`);
  }

  const filesResponse = await githubGet(
    request,
    `https://api.github.com/repos/${repo}/pulls/${parsedPr}/files?per_page=100`,
    { token },
  );
  let pluginId = null;
  let pluginFilename = null;
  let changeKind = null;
  if (!filesResponse.ok) {
    reasons.push(`Failed to load PR #${parsedPr} files (HTTP ${filesResponse.status}).`);
  } else {
    const files = await readJsonBody(filesResponse);
    if (!Array.isArray(files) || files.length !== 1) {
      reasons.push(`PR file list must contain exactly 1 entry (found ${Array.isArray(files) ? files.length : "invalid"}).`);
    } else {
      const [file] = files;
      const match = PLUGIN_FILE_PATTERN.exec(file.filename ?? "");
      if (!match) {
        reasons.push(`Changed file "${file.filename}" is not a top-level plugins/<id>.json file.`);
      } else if (mode === "routine-update" && file.status !== "modified") {
        reasons.push(
          `File "${file.filename}" has status "${file.status}"; only updates to existing plugins ("modified") are eligible without the "${APPROVE_LISTING_LABEL}" label.`,
        );
      } else if (mode === "maintainer-approved" && file.status !== "added" && file.status !== "modified") {
        reasons.push(
          `File "${file.filename}" has status "${file.status}"; only "added" or "modified" plugin files are eligible.`,
        );
      } else {
        pluginId = match[1];
        pluginFilename = file.filename;
        changeKind = file.status;
      }
    }
  }

  let fromVersion = null;
  let toVersion = null;
  let hasNetworkPermission = false;

  if (pluginId && pluginFilename && changeKind === "added") {
    const [publishedResult, nextResult] = await Promise.all([
      fetchRawJson(request, repo, "published-ids.json", baseBranch, token),
      fetchRawJson(request, repo, pluginFilename, normalizedSha, token),
    ]);

    if (!publishedResult.ok) {
      reasons.push(publishedResult.error);
    } else if (!Array.isArray(publishedResult.data?.ids)) {
      reasons.push(`Invalid published-ids.json on ${baseBranch}.`);
    } else if (publishedResult.data.ids.includes(pluginId)) {
      reasons.push(`Plugin "${pluginId}" is already listed in published-ids.json on ${baseBranch}.`);
    }

    if (!nextResult.ok) {
      reasons.push(nextResult.error);
    } else {
      const next = nextResult.data;
      const nextShapeErrors = assertSubmissionShape(next);
      if (nextShapeErrors.length > 0) {
        reasons.push(`Submitted ${pluginFilename} is invalid: ${nextShapeErrors.join("; ")}`);
      }
      if (next?.id !== pluginId) {
        reasons.push(`Plugin id mismatch for ${pluginFilename}.`);
      }
      if (next?.status === "revoked") {
        reasons.push("Revoked or revocation-changing submissions are never eligible for auto-merge.");
      }
      if (next?.apiVersion && !next?.verification?.checksums?.mainJs) {
        reasons.push(`Plugin "${pluginId}" must pin main.js checksum.`);
      }
      if (nextShapeErrors.length === 0) {
        toVersion = next.verification.version;
        hasNetworkPermission = (next.admitted?.permissions ?? []).includes("network")
          || (next.admitted?.networkHosts?.length ?? 0) > 0;
        if (!allowNetwork && hasNetworkPermission) {
          reasons.push("Plugins with network permission are excluded by --no-network.");
        }
      }
    }
  } else if (pluginId && pluginFilename && changeKind === "modified") {
    const [publishedResult, previousResult, nextResult] = await Promise.all([
      fetchRawJson(request, repo, "published-ids.json", baseBranch, token),
      fetchRawJson(request, repo, pluginFilename, baseBranch, token),
      fetchRawJson(request, repo, pluginFilename, normalizedSha, token),
    ]);

    if (!publishedResult.ok) {
      reasons.push(publishedResult.error);
    } else if (!Array.isArray(publishedResult.data?.ids) || !publishedResult.data.ids.includes(pluginId)) {
      reasons.push(`Plugin "${pluginId}" is not listed in published-ids.json on ${baseBranch}.`);
    }

    if (!previousResult.ok) reasons.push(previousResult.error);
    if (!nextResult.ok) reasons.push(nextResult.error);

    if (previousResult.ok && nextResult.ok) {
      const previous = previousResult.data;
      const next = nextResult.data;

      const previousShapeErrors = assertSubmissionShape(previous);
      const nextShapeErrors = assertSubmissionShape(next);
      if (previousShapeErrors.length > 0) {
        reasons.push(`Baseline ${pluginFilename} is invalid: ${previousShapeErrors.join("; ")}`);
      }
      if (nextShapeErrors.length > 0) {
        reasons.push(`Updated ${pluginFilename} is invalid: ${nextShapeErrors.join("; ")}`);
      }

      if (previous?.id !== pluginId || next?.id !== pluginId) {
        reasons.push(`Plugin id mismatch for ${pluginFilename}.`);
      }
      if (previous?.status === "revoked" || next?.status === "revoked") {
        reasons.push("Revoked or revocation-changing submissions are never eligible for auto-merge.");
      }
      if (next?.apiVersion && !next?.verification?.checksums?.mainJs) {
        reasons.push(`Plugin "${pluginId}" must pin main.js checksum.`);
      }

      if (previousShapeErrors.length === 0 && nextShapeErrors.length === 0) {
        fromVersion = previous.verification.version;
        toVersion = next.verification.version;
        hasNetworkPermission = (next.admitted?.permissions ?? []).includes("network")
          || (next.admitted?.networkHosts?.length ?? 0) > 0;

        if (mode === "routine-update") {
          if (!sameIdentity(previous, next)) {
            reasons.push("Submission changed identity, license, API version, or admitted permissions/networkHosts.");
          }
          if (compareVersions(toVersion, fromVersion) <= 0) {
            reasons.push(`Version must strictly increase (current=${fromVersion}, proposed=${toVersion}).`);
          }
        } else if (compareVersions(toVersion, fromVersion) < 0) {
          reasons.push(`Version cannot decrease (current=${fromVersion}, proposed=${toVersion}).`);
        }

        if (!allowNetwork && hasNetworkPermission) {
          reasons.push("Plugins with network permission are excluded by --no-network.");
        }
      }
    }
  }

  const checksResponse = await githubGet(
    request,
    `https://api.github.com/repos/${repo}/commits/${normalizedSha}/check-runs?per_page=100`,
    { token },
  );
  let earliestRequiredStartedAt = null;
  if (!checksResponse.ok) {
    reasons.push(`Failed to load check runs for ${normalizedSha} (HTTP ${checksResponse.status}).`);
  } else {
    const checksBody = await readJsonBody(checksResponse);
    const checkEvaluation = inspectCheckRuns(checksBody.check_runs ?? [], REQUIRED_CHECK_NAME);
    earliestRequiredStartedAt = checkEvaluation.earliestRequiredStartedAt;
    reasons.push(...checkEvaluation.reasons);
  }

  let approvedBy = null;
  let approvedAt = null;
  if (mode === "maintainer-approved") {
    const timelineResult = await fetchTimelineEvents(request, repo, parsedPr, token);
    if (!timelineResult.ok) {
      reasons.push(timelineResult.error);
    } else {
      const approval = await verifyApproveListingEvent({
        events: timelineResult.events,
        earliestRequiredStartedAt,
        request,
        repo,
        token,
      });
      approvedBy = approval.approvedBy;
      approvedAt = approval.approvedAt;
      reasons.push(...approval.reasons);
    }
  }

  return {
    eligible: reasons.length === 0,
    mode,
    changeKind,
    repo,
    prNumber: parsedPr,
    headSha: normalizedSha,
    pluginId,
    fromVersion,
    toVersion,
    hasNetworkPermission,
    approvedBy,
    approvedAt,
    reasons,
  };
};

const readArgs = (argv) => {
  const options = {
    repo: DEFAULT_REPO,
    prNumber: "",
    headSha: "",
    baseBranch: DEFAULT_BASE,
    requireReadyLabel: true,
    allowNetwork: true,
    allowApprovedLabel: true,
    json: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--repo") options.repo = argv[++index] ?? "";
    else if (arg === "--pr") options.prNumber = argv[++index] ?? "";
    else if (arg === "--head-sha") options.headSha = argv[++index] ?? "";
    else if (arg === "--base") options.baseBranch = argv[++index] ?? "";
    else if (arg === "--no-network") options.allowNetwork = false;
    else if (arg === "--no-approved-label") options.allowApprovedLabel = false;
    else if (arg === "--skip-ready-label") options.requireReadyLabel = false;
    else if (arg === "--json") options.json = true;
    else throw new Error(`Unknown argument ${arg}.`);
  }
  return options;
};

if (import.meta.main) {
  const options = readArgs(process.argv.slice(2));
  const result = await evaluateAutoMergeEligibility(options);
  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.eligible) {
    const versionPart = result.fromVersion && result.toVersion
      ? ` (${result.fromVersion} -> ${result.toVersion})`
      : result.toVersion
        ? ` (v${result.toVersion})`
        : "";
    const modePart = result.mode === "maintainer-approved"
      ? ` [maintainer-approved by ${result.approvedBy}]`
      : " [routine-update]";
    console.log(
      `PASS: PR #${result.prNumber} (${result.pluginId}${versionPart}, head=${result.headSha})${modePart} is eligible for auto-merge.`,
    );
  } else {
    console.error(`BLOCKED: PR #${result.prNumber} is not eligible for auto-merge:`);
    for (const reason of result.reasons) {
      console.error(`- ${reason}`);
    }
  }
  if (!result.eligible) process.exit(1);
}
