# AGENTS.md

## 协作表达

- **主要供 AI 使用的执行细则**只写会影响执行或判断的项目特有要求，省略常识与重复说明。方案、巡检摘要及 Issue 回复只写核心结论、关键依据和待办，保留影响上架决策的风险项与未验证项。

## 仓库定位与红线

- **目录定位**：本仓库仅收录 EdgeEver 社区插件元数据与 Release 校验和，不托管插件源码；官方插件维护在 `tianma-if/edgeever`。
- **强约束**：
  - 禁止添加保留命名空间 `org.edgeever` / `org.edgeever.*` 或 `publisher` 字段。
  - `published-ids.json` 只增不减，禁止删除已发布插件文件（下架改为 `status: "revoked"` 并补齐 `reason` 和 `revokedAt`）。
- **内部巡检细则**：`docs/agent-issue-patrol.zh-CN.md` 和 `docs/agent-patrol-schedule.zh-CN.md` 仅维护中文版，不创建英文副本。

## GitHub 协作

- **中文巡检摘要（插件作用归纳）**：巡检或审核打开的插件上报 Issue 时，若尚未发过中文巡检摘要，单独发一条简洁通俗的中文评论，归纳该插件的核心作用、权限/外联范围及巡检结论。每个 Issue 仅发一次（仅插件目标、版本或核查结论发生实质变化时补充）。
- **作者沟通语言**：除面向维护者的中文巡检摘要外，向提交者反馈问题、补充材料或提交 PR 指引时，遵循对方指定语言，否则使用 Issue 正文或讨论的主要语言；混合或不明时默认英文，不受本地对话语言影响。若作者本就使用中文，可将摘要与反馈合并为一条中文评论，避免重复刷屏。

## 巡检共用约定

- 每轮读取本文件和 [Issue 巡检细则](docs/agent-issue-patrol.zh-CN.md)。常规写入按调用授权执行；未经明确授权，不得修改本仓库工作区文件、提交/推送代码、关闭 Issue、合并 PR 或直接修改 `plugins/`。
- **巡检标签约定**：`ready-to-list` 表示该上报插件经核查本身无阻塞问题、具备上架条件（等待或配合对应 PR 合并上架）。复查发现阻塞问题或回归时移除该标签并说明原因。
- **状态与锁**：状态默认存于 `${XDG_CACHE_HOME:-~/.cache}/agent-patrol/tianma-if-edgeever-plugins/`（不可写时回退 `${TMPDIR:-/tmp}/agent-patrol/tianma-if-edgeever-plugins/`），不提交进仓库；交接沿用同一目录。各轮次加独占锁并原子写入状态；扫描成功才推进水位，失败项保留待重试，状态丢失从 GitHub 历史恢复。无实质变化时只简报当前状态。
