# EdgeEver community plugins

[简体中文](README.zh-CN.md) | **English**

This repository lists community plugins for EdgeEver. It does not host plugin code. Each listing points at a developer's GitHub release, and the signed catalog only records the checksums of those release files.

Official EdgeEver plugins stay in [tianma-if/edgeever](https://github.com/tianma-if/edgeever) (`apps/web/public/extensions/registry.json`). Do not add `org.edgeever.*` or `publisher` here.

## Submit a plugin

Community plugins are submitted **by Pull Request only** (do not open an issue to submit a plugin; use Issues for bug reports, security reports, revocations, or process questions).

1. Publish a public GitHub release that contains `manifest.json` and, for a plugin, `main.js`. A theme does not need `main.js`. Optional `styles.css` is pinned when you include its checksum.
2. Generate and verify `plugins/<id>.json` (the filename must match the plugin id; you can also run the precheck in EdgeEver Settings → Plugin Marketplace to jump straight to GitHub's new-file PR form):

   ```bash
   bash scripts/vendor-plugin-api.sh
   bun install
   bun run init https://github.com/<owner>/<repo> --category <Category>
   ```

   If you create or edit `plugins/<id>.json` manually (see the example below), run the same check CI runs:

   ```bash
   bun scripts/verify-plugin.mjs plugins/<id>.json
   ```

3. Open a pull request that only adds that file. CI fetches the `repositoryUrl` in the file. It does not trust the pull request description.
4. You need write access to the source repository. CI checks that with the GitHub API. If the API cannot see it, put the full pull request URL in `.edgeever/marketplace-claim` on the admitted commit.

The mechanical check confirms a public repository, an OSI SPDX license, readable source and a build note, an immutable release tag, and checksums. It does not prove that `main.js` was built from that commit. A static scan for `eval`, `new Function`, and remote script loads is a review signal. It does not block the merge by itself. “Admitted” means those checks passed. It is not a safety guarantee.

`published-ids.json` only grows. Revoke a plugin by setting `status` to `revoked` and adding `reason` and `revokedAt`. Keep the file. Deleting a published plugin file fails the publish job.

## Updates

When an admitted repository publishes a newer release, a scheduled job splits updates by risk tier. The bot may only change the version, release tag, commit SHA, and checksums, and never edits `admitted`:

- **Low-risk auto-merge**: Only when the owner, repository, id, license, and API version are unchanged, the new manifest stays within `admitted`, the plugin does **not** declare the `network` permission, and static security scanning of `main.js` and `styles.css` produces zero warnings.
- **Manual review PR**: Updates for plugins with `network` permission, any static security scan warning (including obfuscation signals or external CSS URLs), or identity/permission/license/API changes are opened in a separate review PR with upstream commit comparison links and are never auto-merged.

## Publishing the catalog

On each push to `main` of `tianma-if/edgeever-plugins`, the publish workflow writes `community-registry.json` and `community-registry.json.sig`, then uploads both to the `community-registry` GitHub release. The private Ed25519 key is the Actions secret `EDGE_EVER_COMMUNITY_REGISTRY_SIGNING_KEY`. It is not stored in this repository. The matching public key is embedded in the EdgeEver client (`vkaOJCCApTIzFvkDRGguUW+hg7tK7oF9WsWoNfUbB8g=`).

The release is the artifact. When `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` secrets are configured, the publish workflow also syncs both files to Cloudflare R2 (`edgeever-plugins-registry`) with `Cache-Control: public, max-age=60` (official hosted catalog: `https://plugins.edgeever.org/community-registry.json`). The signature URL is the registry URL plus `.sig`. EdgeEver instances use this official catalog by default; override `EDGE_EVER_COMMUNITY_REGISTRY_URL` with another HTTPS URL or set it to `off` / `disabled` to show only built-in official plugins.

## Example listing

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

Use `themeApiVersion` instead of `apiVersion` for a theme, and omit the `main.js` checksum.
