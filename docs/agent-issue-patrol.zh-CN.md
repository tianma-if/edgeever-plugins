# 社区插件 Issue 巡检执行细则

通用规则见 [仓库定位与红线](../AGENTS.md#仓库定位与红线)、[GitHub 协作](../AGENTS.md#github-协作)和[巡检共用约定](../AGENTS.md#巡检共用约定)。

## 巡检范围

- 首次巡检全量扫描所有 `open` 状态的 Issue。之后从上次成功扫描位置增量跟进新增或更新的 Issue，并复查尚未打 `ready-to-list` 且仍在等待作者修复/发版、或源仓库已有新 Release 的未结项。
- 区分**插件上报 Issue**（正文提供插件 ID 与 GitHub 仓库地址，或使用 `plugin-submission.yml` 模板）与**非上报类 Issue**（咨询、文档或流程反馈）：非上报类按作者语言简要回复并在汇报中列出，不打 `ready-to-list`。

## 插件核查标准

对每条插件上报 Issue，提取 `Plugin id`、`Repository URL`、`Notes` 并检查仓库内是否已存在对应 PR 或 `plugins/<id>.json`。所有远端代码仅做静态阅读与校验，**禁止执行插件代码**。

1. **标识与仓库合规**（对照 `scripts/registry-lib.mjs` 与 `scripts/osi-spdx-ids.json`）：
   - `Plugin id` 匹配 `^[a-z0-9]+(?:[._-][a-z0-9]+)+$`，非 `org.edgeever` / `org.edgeever.*`，且与 `published-ids.json` 及现有 `plugins/*.json` 不冲突。
   - 源仓库为公开可匿名访问的 GitHub 仓库（`https://github.com/<owner>/<repo>`），具备 OSI 认可的开源许可证（SPDX）。
   - 仓库包含 README 或构建说明；插件类还须包含除打包产物 `main.js` 之外的人类可读源码文件。
2. **Release 与 Manifest 核查**（对照 `scripts/verify-plugin.mjs`）：
   - 存在公开 GitHub Release（非 Draft），其 Tag 指向不可变 Commit SHA。
   - Release 资产包含 `manifest.json`（<= 256 KB）；插件类须含 `main.js`（<= 5 MB），主题类无需 `main.js`；如有 `styles.css` 须 <= 1 MB。
   - `manifest.json` 为合法 JSON，字段满足 EdgeEver 规范：`id` 与 Issue 上报一致（若作者后续 Release 已更名且符合 `ID_PATTERN`，记录差异并在提 PR 指引中明确要求以 Release Manifest ID 为准），具备合法 `version`，插件类具备 `apiVersion`（主题类具备 `themeApiVersion`，二者互斥），不含 `publisher`。
   - 可通过 `EDGEEVER_PLUGIN_API` 指向本机只读的 `plugin-api`（如兄弟仓库 `/Users/tianma/Developer/Projects/edgeever/packages/plugin-api/src/index.ts`，存在时优先使用，禁止向主工作区写入 `vendor/`），在内存中调用 `scripts/verify-plugin.mjs` 的 `loadReleaseCandidate` 与 `verifySubmission` 做无写入核验。
   - 确认作者身份关联：提交者是否为源仓库 Owner 或协作者；若无法直接确认，提醒提交 PR 时按 `README.md` 提供写权限或 `.edgeever/marketplace-claim`。
3. **功能梳理与源码安全审阅**：
   - 通读 README、`manifest.json` 与核心源码，归纳插件真实作用与使用场景，不机械复述标题。
   - 检查 `permissions` 与 `networkHosts` 是否最小化且与声明功能一致。
   - 静态扫描与人工审阅 Release 产物（`main.js` 与 `styles.css`）及源码（不得只看 `src/`）：检查 `eval`、间接 `eval`、`new Function`、远程脚本加载、未走宿主代理的原生网络调用（`XMLHttpRequest`/`WebSocket`/`window.fetch`/`sendBeacon`）、宿主存储/Cookie 访问、危险 DOM 注入、`styles.css` 外部 `url(http...)` / `@import` 外链，以及恶意混淆特征（允许常规 minify，拒绝字符串加密/控制流平坦化等混淆包）；核对 `main.js` 是否与源码功能明显一致。命中静态扫描规则须结合上下文判断，存在无法合理说明的安全风险或“源码与产物不一致”嫌疑时直接判为不通过。

## 处理与回复规则

1. **中文巡检摘要（面向维护者）**：
   - 尚未发过中文摘要的插件上报 Issue，单独发一条简洁通俗的中文评论，固定涵盖：
     - **插件作用**：1–3 句概括该插件做什么、面向什么场景、类型（插件/主题）及已核查版本。
     - **权限与外联**：声明的 `permissions`、`networkHosts`（无则注明“无”）及合理性结论。
     - **核查结论**：简明列出仓库/开源协议、源码与文档、Release 与 Manifest、安全审阅、PR 状态，并给出明确结论（**可上架** / **暂不可上架**及具体阻塞项）。
2. **维护 `ready-to-list` 标签**：
   - **插件本身无阻塞问题**（即使作者尚未提交 `plugins/<id>.json` PR，只要仓库、开源协议、可读源码/文档、公开 Release、Manifest 与安全审阅全部通过）：确保仓库存在 `ready-to-list` 标签并贴上，核对生效。
   - **插件存在阻塞问题**（如无公开 Release、缺 `manifest.json` / `main.js`、ID 不合法或不一致、无 OSI 许可证、无可读源码或说明、存在安全隐患或权限不合理）：不贴 `ready-to-list`；若此前贴过则移除并核对。
3. **按作者语言补充反馈（按需）**：
   - 存在阻塞项时，按作者语言另发一条简洁、可执行的反馈评论，逐条说明缺失/问题及修复方式。
   - 插件本身已通过核查但尚未看到对应 `plugins/<id>.json` PR 时，按作者语言简短回复已通过初审，并引导其按 `README.md` 提交仅新增 `plugins/<id>.json` 的 PR（附本地校验命令）。
   - 若 Issue 作者本身使用中文，可将摘要与给作者的引导合并在一条中文评论内，不重复刷屏。
4. **回执与幂等**：
   - 每条评论和标签变更后核对 GitHub 返回结果（评论 ID / 标签列表），拿到回执才记为已完成；失败不阻断其他 Issue，遇超时先查 GitHub 历史确认是否已落地。
   - 若 Issue 无新评论、关联 PR 状态未变且源仓库最新 Release / Commit 未变，不重复发表评论或重复折腾标签。

## 状态记录

状态文件 `issues.json` 保存于巡检状态目录，记录：
- `lastSuccessfulScanAt`：上次成功完成扫描的 ISO 时间。
- `issues["<number>"]`：Issue `updatedAt`、`pluginId`、`repositoryUrl`、已核查的 `releaseTag` 与 `sourceRevision`、中文摘要评论 ID（`zhSummaryCommentId`）、作者反馈评论 ID（`authorFeedbackCommentId`）、已核实的 `ready-to-list` 标签状态（`readyToList`）、关联 PR、核查结论与阻塞项列表。
