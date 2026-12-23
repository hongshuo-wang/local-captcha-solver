# Store publishing · 商店送审

[中文](#中文) · [English](#english)

## 中文

### 发布一个新版本

`master` 构建通过 → 推送版本标签 → [Release](workflows/release.yml) 创建草稿 → 维护者发布正式版 → [Publish stores](workflows/publish-stores.yml) 自动向已开启的商店送审。原仓三店目标为 `chrome,edge,firefox`。每次以仓库变量 `STORE_TARGETS` 的实际值为准。

1. **核对范围。** 在 `hongshuo-wang/local-captcha-solver` 对照上次正式版和 `origin/master`，检查本地改动、远端标签、Release（含草稿）、在途任务、商店待审版本和 Edge 草稿。确认 `STORE_TARGETS` 与目标一致。已有标签、草稿或发布时，核对版本和 SHA 后从相应阶段继续。首次配置见下文。
2. **准备版本。** 使用稳定版本 `X.Y.Z`。同步 `package.json` 和 `package-lock.json`；在 [CHANGELOG](../CHANGELOG.md) 加 `## [X.Y.Z] - YYYY-MM-DD`、`### 中文` 和 `### English`，更新底部版本及 Unreleased 链接。在 [本地版本记录](../src/releases/catalog.ts) 补双语介绍，核对[相关测试](../tests/release/)。补丁版本也要有自己的介绍。检查生成的发布说明和公开源码文件清单，源码包来自整个标签提交。
3. **验证并合入。** 用 Node.js 22 执行下方检查，在隔离环境运行浏览器测试。只提交本次公开文件。合入 `master` 后核对目标 SHA 的 Release 构建：测试、三端打包、Firefox 验证、Manifest 与许可检查均须通过。
4. **推送一个新标签。** 在已验证的提交上执行 `git tag "$tag" "$sha"` 和 `git push origin "refs/tags/$tag"`。等待该标签的 Release 构建和 `draft` 任务成功。核对草稿所指提交、双语说明、三个浏览器 ZIP、公开源码 ZIP、`SHA256SUMS.txt`、四项校验值及清单构建证明。遇到不符就停止，保留原标签和附件。
5. **发布草稿。** 再次核对目标，用维护者账号在 GitHub 发布该草稿，或执行 `gh release edit "$tag" -R "$repo" --draft=false`。保持正式版，避免使用工作流默认 `GITHUB_TOKEN` 发布：它生成的事件通常不会启动下游工作流。
6. **验收。** 跟踪该标签的 `release: published` 运行，核对每家 Summary 和下方提交状态。报告 Release、运行链接和各店结果。`Submission accepted` 表示商店受理，审核与上线以商店后台为准。若自动任务未出现，先检查事件、开关和已有记录，再按单店恢复。

在已更新版本号的公开工作树中验证。首次运行或 Playwright 升级后，用 `npx --no-install playwright install chromium` 安装匹配的测试浏览器。

```sh
repo=hongshuo-wang/local-captcha-solver
tag="v$(node -p 'require("./package.json").version')"
gh variable get STORE_TARGETS -R "$repo"
npm ci
npm run release:prepare -- "$tag"
npm run typecheck
npm test
node --test tests/release/store-release.test.mjs
npm run test:e2e:extension
# E2E 预授予网站权限，日常使用前重建常规包。
npm run build && npm run build:edge && npm run build:firefox && npm run verify:firefox
```

合入后核对发布提交。仅当 `sha` 与审核过的发布提交一致、对应运行结论为 `success` 且远端无同名标签时，才执行第 4 步。若 `master` 已前进，先核对新增改动。

```sh
git fetch origin master --tags
sha=$(git rev-parse origin/master)
git show --stat "$sha"
gh run list -R "$repo" --workflow release.yml --branch master --event push --commit "$sha" \
  --json headSha,status,conclusion,url
git ls-remote --tags origin "refs/tags/$tag"
```

### 单店恢复

先查下方运行记录和标签提交状态，并核对通过其他渠道提交的版本。仅补发 `STORE_TARGETS` 中的单个商店，复用原发布附件。

- **`success`**：已受理，跳过。审核进度和上线状态以商店后台为准。
- **确认在提交前失败**：修复原因，确认未送达后按下方命令补发。
- **`pending` 或结果不明**：先查商店后台。只有人工确认未送达并明确同意重试，才可**新建单店运行**。解除 `pending` 时将 `retry_unconfirmed` 改为 `true`。无法确认就暂停，避免重复提交。

```sh
gh run list -R "$repo" --workflow publish-stores.yml --limit 20
gh api "repos/$repo/commits/$tag/status?per_page=100" --paginate \
  --jq ".statuses[] | select(.context | startswith(\"stores/\") and endswith(\"/$tag\")) | {context,state,description,target_url}"
```

仅在上述检查允许时执行。将 `store` 设为待补发的 `chrome`、`edge` 或 `firefox`：

```sh
gh workflow run publish-stores.yml -R "$repo" --ref master \
  -f tag="$tag" -f store="${store:?select one store}" -f dry_run=false -f retry_unconfirmed=false
```

例如 `AMO listing: HTTP 401` 发生在 Firefox 上传前。用有该条目权限的账号核对同一组 JWT issuer 和 secret，在 GitHub 环境中更新两项。排查时只看字段名、更新时间和脱敏摘要。

### 首次配置与试跑

在 **Actions → Publish stores → Run workflow** 选择 `master`、一个已发布的正式标签和 `all`，保留 `dry_run` 勾选。试跑校验附件、列出缺失字段，可能创建空环境或等待审批。脚本只接收字段存在标记，正式提交时才验证商店鉴权。

在 **Settings → Environments** 给每家商店单独建立环境。只允许受保护的 `master` 分支和受信任的正式标签（例如标签规则 `v*`）部署，建议启用 Required reviewers。把变量放在 Environment variables，密钥放在 Environment secrets。只在 GitHub 后台输入密钥。保护 `master`、版本标签和工作流的修改权限。

| 环境 | 变量 | 密钥 | 在哪里取 |
| --- | --- | --- | --- |
| `store-chrome` | `CHROME_PUBLISHER_ID` | `CHROME_SERVICE_ACCOUNT_JSON` | 在 Google Cloud 启用 Chrome Web Store API，创建服务账号，在 [Chrome 开发者后台](https://chrome.google.com/webstore/devconsole) 为其授权。填发布者 ID 和完整的服务账号 JSON 密钥。目标扩展 `jdpjgicecfidnfbpfdnihpjhpjcahada`。 |
| `store-edge` | `EDGE_PRODUCT_ID` | `EDGE_CLIENT_ID`、`EDGE_API_KEY` | 在 [Partner Center](https://partner.microsoft.com/dashboard/microsoftedge/overview) 获取产品的 Product ID 和 [Add-ons API v1.1](https://learn.microsoft.com/en-us/microsoft-edge/extensions/update/api/using-addons-api) 的 Client ID、API key。产品 ID 与商店网址中的扩展 ID 不同。 |
| `store-firefox` | — | `FIREFOX_JWT_ISSUER`、`FIREFOX_JWT_SECRET` | 先在 AMO 确认已有 `captcha-helper@hongshuo-wang.github.io` 条目，在 [API credentials](https://addons.mozilla.org/developers/addon/api/key/) 获取 JWT issuer 和 secret。按 `listed` 渠道送审，附公开源码和 Node 22 构建说明。 |

### 开启与暂停

先确认各商店的当前版本、待审版本和草稿，尤其是 Edge，API 会更新产品草稿。在 **Settings → Secrets and variables → Actions → Variables** 添加**仓库变量** `STORE_TARGETS`。只开 Chrome 填 `chrome`，三家全开填 `chrome,edge,firefox`。

- **开启**：影响未来的正式发布和手动 `all` 送审。历史版本需单独补发。同一商店串行处理，记录在标签提交的 `stores/<商店>/<标签>` 状态中。审核通过后可能直接上线。
- **停发**：从变量里移除一家或删除整个变量，限制后续运行。另行取消排队中和运行中的任务，已提交的版本到商店后台处理。

### 发布包与验证

[Release](workflows/release.yml) 通过测试后生成三个安装包、公开源码包和 SHA-256 清单，给清单签发 GitHub 构建证明。[Publish stores](workflows/publish-stores.yml) 使用 `master` 上的脚本，验证标签提交在 `master` 历史中、构建证明的工作流、标签、提交以及四个 ZIP 的内容。`v2.0.0` 使用首次发布时固定的提交和清单摘要。校验失败时先查发布来源。补发复用原附件，不重新构建。

## English

### Publish a new version

`master` build → version tag → [Release](workflows/release.yml) draft → maintainer publishes a stable release → [Publish stores](workflows/publish-stores.yml) submits to enabled stores. The three-store setting is `chrome,edge,firefox`. Read `STORE_TARGETS` before every release.

1. **Check scope.** In `hongshuo-wang/local-captcha-solver`, compare the last stable release with `origin/master`. Check local changes, tags, drafts, existing releases, active runs, pending reviews and the Edge draft. Confirm the enabled stores. If a tag, draft or release exists, verify its version and SHA and resume at that stage.
2. **Prepare a stable `X.Y.Z`.** Update `package.json` and `package-lock.json`. In the [changelog](../CHANGELOG.md), add `## [X.Y.Z] - YYYY-MM-DD` with `### 中文` and `### English`, and update the release and Unreleased links. Add a bilingual [introduction](../src/releases/catalog.ts) for every version including patches, and check the [release tests](../tests/release/). Review the generated notes and the full tracked file list: the entire tagged tree ships as source.
3. **Verify and merge.** Run the [Node 22 commands above](#发布一个新版本) with an isolated browser profile. Run `npx --no-install playwright install chromium` on first use or after a Playwright update. Rebuild normal packages after E2E grants test host access. Commit only reviewed public files. After merging, check that `sha` matches the reviewed release commit, the Release build for that SHA on `master` passed and the remote tag is unused. Review any new commits if the branch advanced.
4. **Push one new tag.** Run `git tag "$tag" "$sha"` on that verified commit, then `git push origin "refs/tags/$tag"`. Wait for the tag build and `draft` job. Verify the commit, bilingual notes, three browser ZIPs, public source ZIP, four checksums in `SHA256SUMS.txt` and its attestation. Stop on any mismatch. Preserve published tags and assets.
5. **Publish the draft.** Recheck the targets. Use a maintainer account in GitHub or `gh release edit "$tag" -R "$repo" --draft=false` for a stable release. The workflow's default `GITHUB_TOKEN` generally suppresses downstream runs.
6. **Confirm receipt.** Follow the `release: published` run for this tag. Compare each job Summary with the commit statuses. Report the release, run links and outcomes per store. `Submission accepted` confirms receipt; check the dashboards for approval and rollout. If the run is missing, inspect the event, targets and ledger before retrying.

### Recover one store

Use the [history and single-store commands above](#单店恢复) with `store` set to `chrome`, `edge` or `firefox`. Check for submissions made outside Actions. Retry only one store enabled in `STORE_TARGETS`, using the original release assets.

- **`success`**: skip this store. It accepted the submission. Check its dashboard for approval and rollout.
- **Confirmed pre-submission failure**: fix the cause, confirm non-delivery and retry that store.
- **`pending` or uncertain outcome**: check the store dashboard. Only start a **new single-store run** after a person confirms non-delivery and explicitly approves the retry. Set `retry_unconfirmed=true` to clear a pending attempt. If in doubt, stop to avoid a duplicate submission.

For example, `AMO listing: HTTP 401` occurs before the Firefox upload. Check that the listing owner or an authorized maintainer supplied a matching JWT issuer and secret. Update both in the GitHub environment. Inspect only field names, timestamps and sanitized summaries.

### First-time setup and dry run

Open **Actions → Publish stores → Run workflow**. Select `master`, a published stable tag and `all`. Leave `dry_run` checked. A dry run verifies packages and reports missing fields. It may create empty environments or require approval. The script receives presence flags only. Live submission checks authentication.

Under **Settings → Environments**, create one environment per store. Restrict deployments to protected `master` and trusted release tags (e.g. a `v*` tag rule). Consider required reviewers. Use Environment variables and Environment secrets as listed below. Enter keys only in GitHub settings. Protect the branch, release tags and workflows.

| Environment | Variable | Secrets | Where to get them |
| --- | --- | --- | --- |
| `store-chrome` | `CHROME_PUBLISHER_ID` | `CHROME_SERVICE_ACCOUNT_JSON` | Enable Chrome Web Store API in Google Cloud, create a service account and authorize it in the [Chrome developer dashboard](https://chrome.google.com/webstore/devconsole). Use the publisher ID and full service account JSON key. Target item: `jdpjgicecfidnfbpfdnihpjhpjcahada`. |
| `store-edge` | `EDGE_PRODUCT_ID` | `EDGE_CLIENT_ID`, `EDGE_API_KEY` | Use the Product ID from [Partner Center](https://partner.microsoft.com/dashboard/microsoftedge/overview) and [Add-ons API v1.1](https://learn.microsoft.com/en-us/microsoft-edge/extensions/update/api/using-addons-api) credentials. The public store URL contains a different ID. |
| `store-firefox` | — | `FIREFOX_JWT_ISSUER`, `FIREFOX_JWT_SECRET` | Confirm the existing AMO listing for `captcha-helper@hongshuo-wang.github.io` and obtain [API credentials](https://addons.mozilla.org/developers/addon/api/key/). The `listed` update includes the public source ZIP and Node 22 build instructions. |

### Enable or pause submissions

Check current versions, pending reviews and drafts first, especially on Edge where the API updates the product draft. In **Settings → Secrets and variables → Actions → Variables**, create the **repository variable** `STORE_TARGETS`. Use `chrome` for Chrome alone or `chrome,edge,firefox` for all three.

- **Enable**: applies to future stable releases and manual `all` submissions. Past releases require separate action. Each store is serialized, with a `stores/<store>/<tag>` status on the tagged commit. Approval may trigger rollout automatically.
- **Stop**: remove a name or delete the variable for future runs. Cancel queued and active runs separately. Manage submissions already received in each store dashboard.

### Package verification

[Release](workflows/release.yml) tests the build and attests the SHA-256 list for three extension ZIPs and the public source ZIP. [Publish stores](workflows/publish-stores.yml) uses scripts from `master`, checks tag ancestry, matches the attestation to the workflow, tag and commit, and verifies all four archives. The original commit and checksum-list digest are pinned for `v2.0.0`. Investigate any provenance failure. Retries reuse the release assets.

Offline tests / 离线测试（Node.js 22, `zip`, `unzip`）：

```sh
node --test tests/release/store-release.test.mjs
```
