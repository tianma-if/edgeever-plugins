# EdgeEver 社区插件

**简体中文** | [English](README.md)

本仓库是 EdgeEver 社区插件的上架索引，**不托管插件代码**，只记录开发者的 GitHub Release 地址与文件校验和。

> - 社区插件**仅通过 Pull Request 上架**（Issue 仅用于反馈问题、安全举报、下架申诉或流程咨询）。
> - 官方插件维护在 [tianma-if/edgeever](https://github.com/tianma-if/edgeever)（`apps/web/public/extensions/registry.json`），请勿提交 `org.edgeever.*` 或 `publisher` 字段。

## 如何上架插件（3 步）

### 1. 准备好公开仓库和 GitHub Release

确认你的 GitHub 仓库满足以下条件：

- 仓库为 **公开**，包含常见的开源协议（OSI 认可的 SPDX 标识，如 `MIT`、`Apache-2.0`，完整列表见 [`scripts/osi-spdx-ids.json`](scripts/osi-spdx-ids.json)）。
- 仓库里有 README 或构建说明；如果是插件，还需保留 `main.js` 之外的可读源码。
- 已发布 GitHub Release，附件包含 `manifest.json`（插件还需 `main.js`；主题不需要 `main.js`；可选附带 `styles.css`）。

### 2. 提交清单文件 `plugins/<id>.json`

每个插件在本仓库对应一个同 ID 的 JSON 文件，PR 中**只需新增这一个文件**。任选一种方式：

- **方式一：在 EdgeEver 里一键预检提交（最省事）**
  1. 打开 EdgeEver **设置 → 插件市场 → 提交社区插件**，填入你的仓库地址，点击 **预检**。
  2. 预检通过后点击 **前往 GitHub 创建 Pull Request**，系统会自动填好 `plugins/<id>.json`（含校验和、`licenseSpdx` 与 `sourceRevision`）。
  3. 确认草稿无误即可提交 PR；若某项未能自动识别（如未放置标准开源协议文件），按提示补全占位符后提交即可：
     - `licenseSpdx`：开源协议代号，例如 `"MIT"`。
     - `sourceRevision`：本次 Release 标签对应的完整 **40 位小写 Commit 哈希**。

- **方式二：本地命令自动生成（免手填）**
  ```bash
  bash scripts/vendor-plugin-api.sh
  bun install
  bun run init https://github.com/<owner>/<repo> --category <Category>
  ```
  脚本会自动补齐全部字段并校验。若手动编辑过文件，可用 `bun scripts/verify-plugin.mjs plugins/<id>.json` 运行与 CI 相同的检查。

### 3. 等待校验与合并，自动上架

- **自动校验**：提交 PR 后，CI 会根据文件里的 `repositoryUrl`（忽略 PR 描述中的链接）自动检查仓库公开性、协议、源码、标签与 Commit 一致性、文件校验和，以及提交人是否拥有源仓库写权限。
  - 若 GitHub API 无法确认你的写权限，可在对应 Commit 下添加 `.edgeever/marketplace-claim`，内容写该 PR 的完整链接。
- **审核并上架**：维护者结合安全扫描与源码审阅后合并 PR；合并到 `main` 后，工作流会自动签名并发布目录，约 1 分钟内你的插件就会出现在 EdgeEver 插件市场。

> **说明**：自动检查无法证明 `main.js` 一定由该 Commit 编译而来；静态扫描（`eval`、`new Function`、远程脚本加载等）仅供审核参考。「已收录」表示通过基础检查与审阅，不代表官方安全保证。

## 上架后的更新与下架

- **发布新版本（通常无需再提 PR）**：定时任务会自动发现已收录仓库的新 Release，并只更新版本号、`releaseTag`、`sourceRevision` 和校验和（不会改动 `admitted`）：
  - **自动合并**：仓库归属、ID、协议、API 版本和权限都未变，**未声明 `network` 权限**，且静态安全扫描 0 告警的常规更新。
  - **人工审阅**：含 `network` 权限、命中安全扫描告警（含混淆特征或 CSS 外链），或涉及权限/协议/归属/API 变更的更新，会单独开待审 PR（附 Commit 对比链接）由维护者审阅后合并。
- **下架插件（不要删除文件）**：`published-ids.json` 只增不减，删除已发布文件会导致发布失败。如需下架，保留 `plugins/<id>.json`，把 `status` 改为 `"revoked"` 并填写 `reason` 和 `revokedAt`。

## `plugins/<id>.json` 示例

```json
{
  "id": "com.example.readwise",
  "name": "Readwise",
  "description": "把 Readwise 标注导入笔记。",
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

主题请用 `themeApiVersion` 替代 `apiVersion`，且不填 `mainJs` 校验和。

## 目录发布与自建配置

- 每次推送到 `main` 会生成 `community-registry.json` 与签名 `community-registry.json.sig`（私钥存在 Actions secret `EDGE_EVER_COMMUNITY_REGISTRY_SIGNING_KEY`，客户端内置对应 Ed25519 公钥 `vkaOJCCApTIzFvkDRGguUW+hg7tK7oF9WsWoNfUbB8g=`），发布到 `community-registry` Release。
- 配置 `CLOUDFLARE_ACCOUNT_ID` 和 `CLOUDFLARE_API_TOKEN` 后会自动同步至 Cloudflare R2（`edgeever-plugins-registry`，`Cache-Control: public, max-age=60`），官方地址为 `https://plugins.edgeever.org/community-registry.json`（签名在同名 `.sig`）。
- EdgeEver 默认使用官方目录；如需使用自建镜像或关闭社区市场，设置环境变量 `EDGE_EVER_COMMUNITY_REGISTRY_URL` 为自定义 HTTPS 地址，或设为 `off` / `disabled`。
