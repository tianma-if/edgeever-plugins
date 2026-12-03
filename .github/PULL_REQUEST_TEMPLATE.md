<!--
One plugin or theme per pull request. Add only `plugins/<id>.json`.
CI reads `repositoryUrl`, `releaseTag`, `sourceRevision`, and checksums from `plugins/<id>.json`.
Tip: run `bun run init <repositoryUrl>` locally to generate and verify the file automatically.

每个 PR 仅提交一个插件或主题，仅新增 `plugins/<id>.json`。
提示：可在本地运行 `bun run init <repositoryUrl>` 自动生成并校验该文件。
-->

## Summary / 简介

- **Plugin / Theme ID**:
- **Repository URL**:
- **Release Tag**:
- **What it does / 功能简介**:

## Checklist / 提交前检查

- [ ] This PR adds only `plugins/<id>.json` (filename matches `manifest.json` `id`, not under `org.edgeever.*`)
- [ ] The source repository is public, has an OSI-approved SPDX license, README/build instructions, and readable source code (for plugins)
- [ ] The GitHub release is published (non-draft) and includes `manifest.json` (plus `main.js` for plugins)
- [ ] Local verification passed: `bun scripts/verify-plugin.mjs plugins/<id>.json`
- [ ] The PR author has write access to the source repository (or `.edgeever/marketplace-claim` containing this PR URL is committed on `sourceRevision`)
