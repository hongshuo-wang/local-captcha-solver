![Captcha Helper reads 14975 on the device and fills the verification field, leaving the form ready for review](docs/assets/autofill-en.webp)

<p align="center">
  <strong><a href="https://chromewebstore.google.com/detail/captcha-helper-%E6%9C%AC%E5%9C%B0%E9%AA%8C%E8%AF%81%E7%A0%81%E5%8A%A9%E6%89%8B/jdpjgicecfidnfbpfdnihpjhpjcahada">Chrome Web Store</a></strong> &nbsp;·&nbsp;
  <strong><a href="https://microsoftedge.microsoft.com/addons/detail/captcha-helper-%E6%9C%AC%E5%9C%B0%E9%AA%8C%E8%AF%81%E7%A0%81%E5%8A%A9%E6%89%8B/pibbaaacfjbfcoahjfhnbfdlefgjfbfd">Edge Add-ons</a></strong> &nbsp;·&nbsp;
  <strong><a href="https://addons.mozilla.org/firefox/addon/captcha-helper/">Firefox Add-ons</a></strong> &nbsp;·&nbsp;
  <a href="README.zh-CN.md">简体中文</a>
</p>

**Captcha Helper** is an open-source browser extension that reads digits, uppercase and lowercase English letters, alphanumeric codes and one-step arithmetic in static images. If the image says `20+22=?`, it works out `42`. You review the answer and submit the form.

The model ships with the extension. Images and answers stay on your device. No account, ads or telemetry. [Privacy policy](PRIVACY.md) · [Release notes](CHANGELOG.md) · [Report an issue](https://github.com/hongshuo-wang/local-captcha-solver/issues)

<details>
<summary>Install from GitHub or build from source</summary>

Download the ZIP for your browser and `SHA256SUMS.txt` from [GitHub Releases](https://github.com/hongshuo-wang/local-captcha-solver/releases). Verify the checksum and unzip the package. To build from source instead, install Node.js 22 or later, run `npm ci` in the project root and use the command for your browser.

| Browser | Build command and output | Load the extension |
| --- | --- | --- |
| Chrome | `npm run build` → `.output/chrome-mv3` | At `chrome://extensions`, enable Developer mode and load the unpacked directory. |
| Edge | `npm run build:edge` → `.output/edge-mv3` | At `edge://extensions`, enable Developer mode and load the unpacked directory. |
| Firefox 142+ | `npm run build:firefox` → `.output/firefox-mv3` | At `about:debugging#/runtime/this-firefox`, load the directory’s `manifest.json` as a temporary add-on. Reload it after restarting Firefox. |

</details>

## Quick start

1. **Choose a site.** Keep the default **Selected sites only** during setup. Visit a site you use, open the extension and choose **Allow this site**. You can also choose **All sites** in Settings for regular HTTP/HTTPS pages.
2. **Read a CAPTCHA.** On an allowed site, the extension fills in a reliable answer when exactly one empty field matches. To run it yourself, choose **Recognize this page** in the popup, middle-click the image (the default shortcut) or use its context menu.
3. **Review and submit.** Check the result beside the image or field. Choose **Fill** or **Copy** if prompted. The extension never clicks a submit button or submits a form.

Want to try it first? Use the local example at the end of setup. To pause automatic recognition for one site, turn off **Automatic recognition on this site** in the popup.

### Missed a CAPTCHA? Show the extension where it is

With the CAPTCHA visible, open the extension and expand **Manual binding**. Under **Text CAPTCHA**, choose **Start binding**. Click the **image**, then the **input field**. Check the green outlines and choose **Save & recognize** (**Save** on narrow screens). Go back a step to change a selection, or press Esc to cancel.

![Start binding in the popup on the left. The page on the right highlights the selected image and input field above the Save toolbar.](docs/assets/binding-en.webp)

Bindings stay on your device and apply to the page’s origin (scheme, hostname and port) and path. When the code refreshes or you revisit the page, the extension looks for those targets again. You can rebind or remove them in the popup if the layout changes.

<details>
<summary>What if the CAPTCHA is inside an embedded page?</summary>

The image and field must share a document. Select the embedded page (iframe) containing both in the popup, grant access if prompted and start binding. The binding uses that frame’s origin and path. Shadow DOM targets are unsupported. If a target is missing or ambiguous, reopen the CAPTCHA or bind it again.

</details>

### When does it fill in an answer?

- **Automatic fill** requires 95% confidence by default. You can set it from 80% to 99% in Settings. A lower threshold fills more answers but risks more mistakes. Conflicting readings pause automatic filling.
- **After a refresh**, the extension replaces its last answer only if the field still contains that value. With **Fill recognized results directly** enabled, a manual run can replace an earlier value. Edits made during recognition are preserved.
- **Always digits on this site?** Choose **More → CAPTCHA type → Digits only** in the popup. The choice applies to that hostname across automatic recognition, the popup, shortcuts and the context menu. Switch back to **Automatic** at any time.

One-step integer arithmetic supports `+`, `-`, `*`, `/`, `x`, `X`, `×` and `÷`, with an optional `=?`, `=` or `?` suffix. Subtraction must give a nonnegative result and division must be exact. Static recognition excludes image selection, animation, behavioral challenges, non-Latin scripts, decimals and multi-step math.

### Puzzle sliders (Beta)

Desktop **Chrome and Edge** also support horizontal puzzles with one gap. Choose sites separately under **Settings → Puzzle sliders**. You can start a manual run in the popup even when automatic handling is off. To bind a slider, select the background, the handle and an empty part of the track, in that order.

The browser may ask you to confirm the `debugger` permission. The extension connects only for the duration of a slider attempt. It stops if it cannot read the images reliably or if the gap or outcome is unclear. Use **More** to turn off automatic slider handling for the current site.

## Privacy and permissions

Site rules, bindings and up to 50 sanitized diagnostic records stay on your device. The extension can write to the clipboard but cannot read it. See the [privacy policy](PRIVACY.md).

<details>
<summary>Why does the browser ask for all websites when I add just one?</summary>

When a CAPTCHA image comes from another domain or port, the extension first tries to read the displayed image directly. If the browser restricts that access, it captures the source tab and crops the visible CAPTCHA locally.

If capture access is missing, a consent window shows the page and image origins and offers **Add this site only**, **Enable on all websites**, and **Not now**. Automatic capture requires the browser’s `<all_urls>` permission for either enabling choice. The first adds the current site to the selected-site list and uses selected-site mode; the second enables all HTTP/HTTPS sites. Individually disabled sites remain excluded. Recognition resumes after permission is granted.

Manage the operating scope under **Settings → Static CAPTCHAs** and revoke browser access in the browser’s extension permission settings. The entire CAPTCHA must be visible. Full-page captures are never saved or uploaded.

</details>

<details>
<summary>What each browser permission does</summary>

| Permission | Purpose |
| --- | --- |
| `activeTab` | Temporarily access the active page after an explicit user action. |
| `clipboardWrite` | Copy a result through an explicit command or optional setting; the extension cannot read the clipboard. |
| `contextMenus` | Add user-initiated recognition for page images. |
| `debugger` (Chrome/Edge) | Send trusted mouse input only for a manually requested slider run or a slider site explicitly enabled by the user; the connection is detached after every attempt. |
| `offscreen` (Chrome/Edge) | Run the bundled ONNX/WebAssembly model in a Manifest V3 offscreen document. Firefox runs the same local model in its background extension page. |
| `scripting` | Install the page helper after the user grants access. |
| `storage` | Store settings, permission state, model state, and up to 50 sanitized diagnostic records locally. |
| Optional hosts | Grant page-helper access by site. Automatic cross-origin capture explains and requests `<all_urls>`; automatic operation follows the chosen website scope. Chrome/Edge puzzle-slider scope is managed independently. |

</details>

## Model and evaluation

<details>
<summary>Bundled model and training data</summary>

The repository bundles `phase1b-mixed-continuation` (2,247,919 bytes), derived from the PP-OCRv6 tiny recognition network. It uses a PPLCNetV4 tiny backbone and the CTC branch of PaddleOCR's recognition head:

```text
image -> BGR resize/pad to [3, 48, 320] -> PPLCNetV4 tiny -> CTC head
      -> 71-class probabilities -> CTC decode -> text or arithmetic answer
```

The fixed alphabet contains 70 visible characters; class 0 is the CTC blank. The exported ONNX model runs through ONNX Runtime Web using bundled WASM assets. The same model handles digits, letters, alphanumeric strings, and arithmetic; category-specific decoding and confidence thresholds determine whether to return or automatically fill a result.

### Training data

The final training stage used 320,000 entries: 100,000 synthetic examples and 220,000 entries sampled from a balanced mix of synthetic and public data. The base and stress validation sets are separate. The [model notice](third_party/captcha-ctc-model-NOTICE.md) lists the upstream checkpoint, dataset versions, licenses and SHA-256 checksums.

Groups never cross splits, and frozen benchmark hashes are rejected from training and validation. The synthetic generator covers font variation, color and contrast, rotation, shear, spacing, waves, outlines, shadows, noise, interference lines, blur, resampling, and compression artifacts.

</details>

### Historical results

In a historical test with the category supplied, the model got **9,558 of 10,000 synthetic images right** (95.58%). At the default 0.95 cutoff it accepted 9,087 (90.87%). Of those, 8,993 were correct: 98.97% of accepted results, **89.93% of all images**.

Accuracy was 58.71% on a separate synthetic stress set. The model got 1 of 8 authorized real images right. We haven’t measured how often it fills in the correct answer on a live page on the first try.

## Development and releases

Each update opens its introduction once. Reopen it from **What’s new** in the popup. **More → Release history** includes introductions and full notes for every version, available offline.

Maintainers: [publish a release, submit to stores or recover one store](.github/STORE_PUBLISHING.md#english). Report security issues privately using the [security policy](SECURITY.md).

<details>
<summary>Run tests and release checks</summary>

This repository includes unit tests, [Chromium end-to-end tests](tests/e2e/) with local fixtures and [release checks](.github/workflows/release.yml). The end-to-end tests build the extension with site access pre-granted. Before loading it for everyday use, run the regular build for your browser to make site access optional again.

```sh
npm ci
npm run typecheck
npm test
node --test tests/release/store-release.test.mjs
npx --no-install playwright install chromium
npm run test:e2e:extension
npm run build
npm run build:edge
npm run build:firefox
npm run verify:firefox
tag="v$(node -p 'require("./package.json").version')"
npm run release:prepare -- "$tag"
```

`release:prepare` checks the version and extracts the bilingual release notes locally. The maintainers keep training and full model evaluation tools separately. Repeating the full evaluation also requires authorized access to the frozen datasets.

</details>

## Support

All features are free. You can [report an issue](https://github.com/hongshuo-wang/local-captcha-solver/issues), join the [Linux.do community](https://linux.do) or [buy me a coffee on Ko-fi](https://ko-fi.com/hongshuowang).

<details>
<summary>Support development via WeChat</summary>

<img src="public/support/wechat.png" width="240" alt="WeChat collection QR code for Hongshuo Wang" />

Scan with WeChat, or [save the image](public/support/wechat.png) and open it in WeChat’s scanner. You can also find it under **More → Support the developer** in the popup.

</details>

## License

The source code is licensed under the [GNU Affero General Public License v3.0 (AGPL-3.0-only)](LICENSE). The extension includes the trained model, but not the training datasets or fonts used to generate samples. See the [third-party notices](THIRD_PARTY_NOTICES.md) for component and data licenses.
