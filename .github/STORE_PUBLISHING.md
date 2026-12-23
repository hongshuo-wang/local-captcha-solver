# Store publishing · 商店送审

[中文](#中文) · [English](#english)

## 中文

**先试跑，再按商店启用。** 工作流进入 `master` 后，打开 **Actions → Publish stores → Run workflow**，分支选 `master`，输入 `v2.0.0`，选择 `all`，保留 `dry_run` 勾选。可以空配置运行。Summary 会显示包校验结果和各商店缺少的字段。

试跑也会引用 GitHub 环境，可能自动创建空环境或等待审批。脚本只接收字段是否已配置的标记。密钥格式和商店账号权限在正式提交时验证。

### 1. 配置已有商店条目

在 **Settings → Environments** 给每家商店单独建立环境。只允许受保护的 `master` 分支和受信任的正式标签（例如标签规则 `v*`）部署，建议启用 Required reviewers。把变量放在 Environment variables，密钥放在 Environment secrets。只在 GitHub 后台输入密钥。保护 `master`、版本标签和工作流的修改权限。

| 环境 | 变量 | 密钥 | 在哪里取 |
| --- | --- | --- | --- |
| `store-chrome` | `CHROME_PUBLISHER_ID` | `CHROME_SERVICE_ACCOUNT_JSON` | 在 Google Cloud 启用 Chrome Web Store API，创建服务账号，在 [Chrome 开发者后台](https://chrome.google.com/webstore/devconsole) 为其授权。填发布者 ID 和完整的服务账号 JSON 密钥。目标扩展 `jdpjgicecfidnfbpfdnihpjhpjcahada`。 |
| `store-edge` | `EDGE_PRODUCT_ID` | `EDGE_CLIENT_ID`、`EDGE_API_KEY` | 在 [Partner Center](https://partner.microsoft.com/dashboard/microsoftedge/overview) 获取产品的 Product ID 和 [Add-ons API v1.1](https://learn.microsoft.com/en-us/microsoft-edge/extensions/update/api/using-addons-api) 的 Client ID、API key。产品 ID 与商店网址中的扩展 ID 不同。 |
| `store-firefox` | — | `FIREFOX_JWT_ISSUER`、`FIREFOX_JWT_SECRET` | 先在 AMO 确认已有 `captcha-helper@hongshuo-wang.github.io` 条目，在 [API credentials](https://addons.mozilla.org/developers/addon/api/key/) 获取 JWT issuer 和 secret。按 `listed` 渠道送审，附公开源码和 Node 22 构建说明。 |

### 2. 开启送审

先确认各商店的当前版本、待审版本和草稿，尤其是 Edge，API 会更新产品草稿。在 **Settings → Secrets and variables → Actions → Variables** 添加**仓库变量** `STORE_TARGETS`。只开 Chrome 填 `chrome`，三家全开填 `chrome,edge,firefox`。

- **自动**：发布正式 GitHub Release 后，`published` 事件向启用的商店分别提交。保留人工发布草稿的步骤；用默认 `GITHUB_TOKEN` 发布通常不会触发后续工作流。已发布版本不会自动补发。
- **手动**：在 `master` 上指定已发布的 `vX.Y.Z` 和单家商店，取消 `dry_run`，确认目标后运行。`all` 在正式模式下只选已启用的商店。提交成功表示商店已接收，审核和上线进度以各家后台为准。审核通过后可能直接上线。
- **重试**：查看失败任务的 Summary。提交前的错误修复后可按单店重跑。同一商店串行处理，提交记录保存在标签提交的 `stores/<商店>/<标签>` 状态中。`success` 自动跳过。`pending` 表示提交可能已送达；先查商店后台。仅在确认未送达后，新建单店手动运行并勾选 `retry_unconfirmed`。通过其他途径送审的版本需自行核对。
- **停发**：从变量里移除一家或删除整个变量，限制后续运行。另行取消排队中和运行中的任务，已提交的版本到商店后台处理。

### 3. 发布包与验证

[Release](workflows/release.yml) 通过测试后生成三个安装包、公开源码包和 SHA-256 清单，给清单签发 GitHub 构建证明。[Publish stores](workflows/publish-stores.yml) 使用 `master` 上的脚本，验证标签提交在 `master` 历史中、构建证明的工作流、标签、提交以及四个 ZIP 的内容。`v2.0.0` 使用首次发布时固定的提交和清单摘要。校验失败时先查发布来源。补发复用原附件，不重新构建。

## English

**Start with a dry run.** Once the workflow is on `master`, open **Actions → Publish stores → Run workflow**. Select `master`, enter `v2.0.0`, select `all`, and leave `dry_run` checked. No credentials are needed. The Summary lists package checks and missing fields per store.

A dry run can create empty GitHub environments or require approval. The script receives presence flags only. Key format and store access are checked during live submission.

### 1. Configure existing listings

Under **Settings → Environments**, create one environment per store. Restrict deployments to protected `master` and trusted release tags (e.g. a `v*` tag rule). Consider required reviewers. Use Environment variables and Environment secrets as listed below. Enter keys only in GitHub settings. Protect the branch, release tags and workflows.

| Environment | Variable | Secrets | Where to get them |
| --- | --- | --- | --- |
| `store-chrome` | `CHROME_PUBLISHER_ID` | `CHROME_SERVICE_ACCOUNT_JSON` | Enable Chrome Web Store API in Google Cloud, create a service account and authorize it in the [Chrome developer dashboard](https://chrome.google.com/webstore/devconsole). Use the publisher ID and full service account JSON key. Target item: `jdpjgicecfidnfbpfdnihpjhpjcahada`. |
| `store-edge` | `EDGE_PRODUCT_ID` | `EDGE_CLIENT_ID`, `EDGE_API_KEY` | Use the Product ID from [Partner Center](https://partner.microsoft.com/dashboard/microsoftedge/overview) and [Add-ons API v1.1](https://learn.microsoft.com/en-us/microsoft-edge/extensions/update/api/using-addons-api) credentials. The public store URL contains a different ID. |
| `store-firefox` | — | `FIREFOX_JWT_ISSUER`, `FIREFOX_JWT_SECRET` | Confirm the existing AMO listing for `captcha-helper@hongshuo-wang.github.io` and obtain [API credentials](https://addons.mozilla.org/developers/addon/api/key/). The `listed` update includes the public source ZIP and Node 22 build instructions. |

### 2. Enable submissions

Check current versions, pending reviews and drafts first, especially on Edge where the API updates the product draft. In **Settings → Secrets and variables → Actions → Variables**, create the **repository variable** `STORE_TARGETS`. Use `chrome` for Chrome alone or `chrome,edge,firefox` for all three.

- **Automatic**: publishing a stable GitHub Release triggers separate submissions to enabled stores. Publish the draft manually: events created by the default `GITHUB_TOKEN` generally do not trigger downstream workflows. Enabling stores does not replay past releases.
- **Manual**: run on `master` with an existing published `vX.Y.Z` and one store. Uncheck `dry_run` to submit. In live mode, `all` selects enabled stores only. A successful request confirms receipt. Track review and rollout in each dashboard; approval may trigger rollout automatically.
- **Retry**: check the failed job Summary. Fix pre-submission errors and rerun that store. Each store is serialized. Commit status `stores/<store>/<tag>` on the tagged commit records submissions. `success` skips repeats. For `pending`, check the store dashboard first. Only after confirming the prior submission did not arrive, start a fresh single-store manual run with `retry_unconfirmed` checked. Verify submissions made outside this workflow separately.
- **Stop**: remove a name or delete the variable for future runs. Cancel queued and active runs separately. Manage submissions already received in each store dashboard.

### 3. Package verification

[Release](workflows/release.yml) tests the build and attests the SHA-256 list for three extension ZIPs and the public source ZIP. [Publish stores](workflows/publish-stores.yml) uses scripts from `master`, checks tag ancestry, matches the attestation to the workflow, tag and commit, and verifies all four archives. The original commit and checksum-list digest are pinned for `v2.0.0`. Investigate any provenance failure. Retries reuse the release assets.

Offline tests / 离线测试（Node.js 22, `zip`, `unzip`）：

```sh
node --test tests/release/store-release.test.mjs
```
