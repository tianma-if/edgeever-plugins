# EdgeEver community plugins

[简体中文](README.zh-CN.md) | **English**

This repository is the listing index for EdgeEver community plugins. **It does not host plugin code**—each entry only points to a developer's GitHub Release and records its file checksums.

> - Submit community plugins **by Pull Request only** (use Issues only for bug reports, security reports, revocations, or process questions).
> - Official EdgeEver plugins live in [tianma-if/edgeever](https://github.com/tianma-if/edgeever) (`apps/web/public/extensions/registry.json`). Do not add `org.edgeever.*` or `publisher` here.

## Submit a plugin in 3 steps

### 1. Prepare a public repo and GitHub Release

Make sure your GitHub repository has:

- **Public access** and an OSI-approved open-source license (SPDX ID such as `MIT` or `Apache-2.0`; see [`scripts/osi-spdx-ids.json`](scripts/osi-spdx-ids.json)).
- A README or build guide, plus readable source code alongside `main.js` (for plugins).
- A published GitHub Release with `manifest.json` attached (plus `main.js` for plugins; themes do not need `main.js`; `styles.css` is optional).

### 2. Add `plugins/<id>.json` via Pull Request

Each plugin has one file named after its plugin ID, and your PR should **only add that file**. Pick either way:

- **Option 1: Use EdgeEver's in-app Precheck (easiest)**
  1. Go to EdgeEver **Settings → Plugin Marketplace → Submit community plugin**, paste your repo URL, and click **Precheck**.
  2. Click **Open Pull Request on GitHub** to open a pre-filled `plugins/<id>.json` draft (including checksums, `licenseSpdx`, and `sourceRevision`).
  3. Review and open the PR. If either field could not be auto-detected, replace its placeholder before submitting:
     - `licenseSpdx`: Your license's SPDX ID (e.g., `"MIT"`).
     - `sourceRevision`: The full **40-character lowercase commit SHA** that your release tag points to.

- **Option 2: Generate locally with the CLI (auto-fills everything)**
  ```bash
  bash scripts/vendor-plugin-api.sh
  bun install
  bun run init https://github.com/<owner>/<repo> --category <Category>
  ```
  If you edit `plugins/<id>.json` by hand, run `bun scripts/verify-plugin.mjs plugins/<id>.json` to run the same checks as CI.

### 3. Pass checks, get merged, and go live

- **Automated checks**: CI fetches `repositoryUrl` from your JSON file (ignoring links in the PR description) to verify public visibility, license, source code, tag-to-commit match, checksums, and your write access to the source repo.
  - If the GitHub API cannot confirm your write access, add `.edgeever/marketplace-claim` containing the full PR URL on the `sourceRevision` commit.
- **Review & publish**: Once a maintainer reviews and merges your PR into `main`, the workflow automatically signs and publishes the catalog. Your plugin appears in EdgeEver's Plugin Marketplace within about a minute.

> **Note**: Automated checks do not prove `main.js` was compiled from `sourceRevision`, and static scan findings (`eval`, `new Function`, remote scripts, etc.) are review signals rather than automatic merge blockers. "Admitted" means the checks and review passed—not a safety guarantee.

## Updates and revocations

- **Releasing new versions (usually no PR needed)**: A scheduled job detects new releases and only updates version, `releaseTag`, `sourceRevision`, and checksums (never `admitted`):
  - **Auto-merged**: Routine updates with unchanged repo identity, ID, license, API version, and permissions, **no `network` permission**, and zero static security warnings.
  - **Manual review**: Updates with `network` permission, any static scan warning (including obfuscation signals or external CSS URLs), or identity/permission/license/API changes open a review PR with commit diffs for a maintainer to merge.
- **Revoking a plugin (never delete the file)**: `published-ids.json` is append-only; deleting a published file breaks publishing. Keep `plugins/<id>.json`, set `status` to `"revoked"`, and add `reason` and `revokedAt`.

## Example `plugins/<id>.json`

```json
{
  "id": "com.example.readwise",
  "name": "Readwise",
  "description": "Imports Readwise highlights into notes.",
  "author": "Example",
  "category": "Import",
  "repositoryUrl": "https://github.com/example/readwise",
  "licenseSpdx": "MIT",
  "sourceRevision": "0123456789abcdef0123456789abcdef01234567",
  "releaseTag": "v1.2.0",
  "apiVersion": "2",
  "verification": {
    "version": "1.2.0",
    "checksums": {
      "manifestJson": "<sha256>",
      "mainJs": "<sha256>"
    }
  },
  "admitted": {
    "permissions": ["notes:write"],
    "networkHosts": ["readwise.io"]
  }
}
```

For themes, use `themeApiVersion` instead of `apiVersion` and omit `mainJs` from `checksums`.

## Publishing & self-hosting

- Every push to `main` builds `community-registry.json` and `community-registry.json.sig` (signed with Actions secret `EDGE_EVER_COMMUNITY_REGISTRY_SIGNING_KEY`; matching Ed25519 public key in EdgeEver: `vkaOJCCApTIzFvkDRGguUW+hg7tK7oF9WsWoNfUbB8g=`) and uploads them to the `community-registry` GitHub Release.
- When `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` are configured, both files also sync to Cloudflare R2 (`edgeever-plugins-registry`, `Cache-Control: public, max-age=60`), served at `https://plugins.edgeever.org/community-registry.json` (signature at `.sig`).
- EdgeEver uses this official catalog by default. Set `EDGE_EVER_COMMUNITY_REGISTRY_URL` to another HTTPS URL to self-host, or `off` / `disabled` to disable community plugins.
