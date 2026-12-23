![Captcha Helper 在本机识别图片中的 14975，填入验证码框，等待用户提交](docs/assets/autofill-zh.webp)

<p align="center">
  <strong><a href="https://chromewebstore.google.com/detail/captcha-helper-%E6%9C%AC%E5%9C%B0%E9%AA%8C%E8%AF%81%E7%A0%81%E5%8A%A9%E6%89%8B/jdpjgicecfidnfbpfdnihpjhpjcahada">Chrome 应用商店</a></strong> &nbsp;·&nbsp;
  <strong><a href="https://microsoftedge.microsoft.com/addons/detail/captcha-helper-%E6%9C%AC%E5%9C%B0%E9%AA%8C%E8%AF%81%E7%A0%81%E5%8A%A9%E6%89%8B/pibbaaacfjbfcoahjfhnbfdlefgjfbfd">Edge 加载项</a></strong> &nbsp;·&nbsp;
  <strong><a href="https://addons.mozilla.org/firefox/addon/captcha-helper/">Firefox 附加组件</a></strong> &nbsp;·&nbsp;
  <a href="README.md">English</a>
</p>

**Captcha Helper · 本地验证码助手** 是一款开源浏览器扩展，支持静态图片中的数字、大小写英文字母、字母数字组合和一步算式。比如图片里是 `20+22=?`，它会算出 `42`，供你核对后提交。

识别模型随扩展安装，图片和结果留在本机。无需账号，没有广告或遥测。[隐私政策](PRIVACY.md) · [更新记录](CHANGELOG.md) · [问题反馈](https://github.com/hongshuo-wang/local-captcha-solver/issues)

<details>
<summary>从 GitHub 安装或从源码构建</summary>

从 [GitHub Releases](https://github.com/hongshuo-wang/local-captcha-solver/releases) 下载对应浏览器的 ZIP 和 `SHA256SUMS.txt`，校验后解压。若从源码构建，先安装 Node.js 22 或更高版本，在项目根目录运行 `npm ci`，再按下表构建。

| 浏览器 | 构建命令和输出目录 | 加载方式 |
| --- | --- | --- |
| Chrome | `npm run build` → `.output/chrome-mv3` | 在 `chrome://extensions` 打开开发者模式，加载已解压的目录。 |
| Edge | `npm run build:edge` → `.output/edge-mv3` | 在 `edge://extensions` 打开开发者模式，加载已解压的目录。 |
| Firefox 142+ | `npm run build:firefox` → `.output/firefox-mv3` | 在 `about:debugging#/runtime/this-firefox` 临时载入目录中的 `manifest.json`。重启后需重新载入。 |

</details>

## 快速上手

1. **选网站。** 初次设置时保留默认的「仅指定网站」。打开常用网页，在扩展面板点「允许此网站」。也可以在设置中选择「所有网站」，覆盖普通 HTTP/HTTPS 网页。
2. **识别验证码。** 在已授权的网站，识别结果可靠且只有一个匹配的空输入框时，扩展会自动填入。想手动识别，可在面板点「识别当前页」，或用鼠标中键点击图片（默认快捷操作）。右键菜单也能识别图片。
3. **核对后提交。** 在图片或输入框旁查看结果，需要时点「填入」或「复制」。扩展不会点击提交按钮或提交表单。

想先试试？完成初次设置后，可以直接用引导页里的本地示例。要暂停某个网站的自动识别，在面板中关闭「自动识别此网站」。

### 没找到验证码？手动绑定一次

在网页上显示验证码，打开扩展面板，展开「手动绑定」。在「文字验证码」下点「开始绑定」，依次点击**验证码图片**和**输入框**，核对绿色边框后点「保存并识别」（窄屏显示「保存」）。选错了可退回上一步，按 Esc 取消。

![左侧是扩展面板的开始绑定按钮，右侧是网页中已标记的验证码图片、输入框和保存工具条](docs/assets/binding-zh.webp)

绑定按网站来源（协议、主机名和端口）与页面路径保存在本机。验证码刷新或再次打开同一页面时，扩展会重新查找这两个位置。页面改版后，可在面板中重新绑定或删除。

<details>
<summary>验证码在嵌入的网页里怎么办？</summary>

图片与输入框须在同一文档内。先在面板中选择包含两者的嵌入网页（iframe），按提示授权后再绑定。绑定按该框架的来源和路径保存。暂不支持 Shadow DOM 内的目标。找不到唯一目标时，重新打开验证码或重新绑定。

</details>

### 填写方式与识别范围

- **自动填充**的置信度门槛默认为 95%，在设置中可调到 80%～99%。调低后会填得更多，也更容易出错。结果冲突时会暂停填入。
- **换一张图片**时，只有框里仍是扩展上次填入的值，才会自动替换。开启「识别后直接填入」后，手动识别可以替换原值，但会保留识别期间的编辑。
- **网站只用数字？** 在面板的「更多 → 验证码类型」选择「纯数字」。规则按主机名保存，对自动识别、面板、快捷操作和右键菜单都生效。随时可切回「自动判断」。

一步整数算式支持 `+`、`-`、`*`、`/`、`x`、`X`、`×`、`÷`，末尾可带 `=?`、`=`、`?` 或留空。减法结果须非负，除法须整除。静态识别不支持选图、动画、行为验证、非拉丁文字、小数和多步算式。

### 拼图滑块（Beta）

仅桌面版 **Chrome 和 Edge** 支持单缺口、水平轨道的拼图滑块。打开「设置 → 滑块验证码」单独选择网站。即使关闭自动处理，仍可在面板中手动发起。手动绑定时依次选择背景图片、拖动按钮和轨道空白处。

处理滑块需要 `debugger` 权限，浏览器可能提示确认。扩展只在处理期间连接，结束后断开。图片无法稳定读取、缺口位置或结果不明确时会停下，交给你继续。可在「更多」中单独关闭当前网站的自动滑块处理。

## 隐私与权限

网站规则、绑定和最多 50 条脱敏诊断记录保存在本机。扩展只能写入剪贴板，不能读取。详见[隐私政策](PRIVACY.md)。

<details>
<summary>为什么只添加一个网站，浏览器却提示访问所有网站？</summary>

当前页面与验证码图片的域名或端口不同时，插件会优先读取已经显示的图片；直接读取受限时，使用浏览器截图在本地裁出验证码。验证码需要完整位于可见区域。

缺少截图权限时，授权窗口会列出页面和图片的来源，并提供“仅添加此网站”“在所有网站启用”和“暂不授权”。浏览器要求 `<all_urls>` 权限才能自动截图，两个启用选项申请相同的浏览器权限；前者将当前网站加入已选名单并使用指定网站模式，后者使用所有 HTTP/HTTPS 网站模式。已单独禁用的网站会继续排除。授权成功后，插件会继续识别当前验证码。

可以在“设置 → 静态验证码”调整运行范围，在浏览器的扩展权限设置中撤销网站访问权限。截图只在本地处理，完整页面截图不会保存或上传。

</details>

<details>
<summary>查看每项浏览器权限的用途</summary>

| 权限 | 用途 |
| --- | --- |
| `activeTab` | 用户明确操作后临时访问当前页面。 |
| `clipboardWrite` | 通过明确命令或可选设置复制结果；扩展不能读取剪贴板。 |
| `contextMenus` | 为网页图片添加由用户主动触发的识别命令。 |
| `debugger`（Chrome/Edge） | 在手动处理滑块，或设置中配置的自动处理网站上发送可信鼠标输入；每次尝试结束后都会断开连接。 |
| `offscreen`（Chrome/Edge） | 在 Manifest V3 离屏文档中运行内置 ONNX/WebAssembly 模型；Firefox 在扩展后台页运行同一本地模型。 |
| `scripting` | 用户授权后安装页面辅助脚本。 |
| `storage` | 在本地保存设置、权限状态、模型状态和最多 50 条经过清理的诊断记录。 |
| 可选网站权限 | 按网站授权页面辅助脚本；自动截取跨域验证码时会说明并申请 `<all_urls>`，插件自动运行范围仍由所选网站模式决定。Chrome/Edge 拼图滑块的网站范围单独管理。 |

</details>

## 模型与评测

<details>
<summary>查看内置模型与训练数据</summary>

仓库内置模型为 `phase1b-mixed-continuation`（2,247,919 字节），由 PP-OCRv6 tiny 文字识别网络派生。模型使用 PPLCNetV4 tiny 主干和 PaddleOCR 识别头中的 CTC 分支：

```text
图片 -> BGR 缩放/补边至 [3, 48, 320] -> PPLCNetV4 tiny -> CTC head
     -> 71 类概率 -> CTC 解码 -> 普通文本或算术答案
```

固定字符表包含 70 个可见字符，第 0 类是 CTC blank。导出的 ONNX 模型通过 ONNX Runtime Web 和扩展内置的 WASM 资源运行。同一个模型处理数字、字母、英数字和算术，再由分类解码与置信度阈值决定是否返回结果或自动填入。

### 训练数据

最后一个训练阶段使用了 320,000 条记录：100,000 条合成样本，另有 220,000 条从合成数据和公开数据组成的平衡清单中抽取。基础验证集与压力集分开评测。[模型来源说明](third_party/captcha-ctc-model-NOTICE.md)列出了上游模型、数据集版本、许可和 SHA-256 校验值。

任何 `group` 都不能跨越数据划分，冻结基准图片的哈希会被训练与验证预检拒绝。合成生成器覆盖字体、颜色和对比度、旋转、错切、字符间距、波形、描边、阴影、噪点、干扰线、模糊、重采样和压缩退化。

</details>

### 历史评测

历史单图评测预先指定了类别，**10,000 张基础合成图答对 9,558 张**（95.58%）。默认 0.95 档接受了 9,087 张（90.87%），其中 8,993 张答对，占已接受结果的 98.97%，占全部样本的 **89.93%**。

在另一组合成压力测试中，答对率为 58.71%。8 张获授权的真实图片中答对了 1 张。尚未测量实际网页上一次填对的比例。

## 开发与发布

每次更新后会打开一次版本介绍，点击面板右上角的「新功能」可以重看。「更多 → 版本记录」提供各版介绍与完整更新记录，离线也能查看。

维护者请参阅[发布新版本、三店送审与单店恢复](.github/STORE_PUBLISHING.md#中文)。安全问题请按[安全政策](SECURITY.md)私下报告。

<details>
<summary>运行测试与发布检查</summary>

本仓库包含单元测试、[Chromium 端到端测试](tests/e2e/)和[发布检查](.github/workflows/release.yml)。端到端测试使用本地测试页面，并为测试版预先授予网站权限。日常使用前，请重新运行对应浏览器的常规构建命令，让网站权限恢复为可选。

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

`release:prepare` 在本地核对版本号并提取双语发布说明。模型训练和完整评测工具由维护者另行管理。复跑完整评测还需获得冻结数据集的访问授权。

</details>

## 支持开发

所有功能免费使用。欢迎[反馈问题](https://github.com/hongshuo-wang/local-captcha-solver/issues)、参与 [Linux.do 社区](https://linux.do)讨论，也可以通过 [Ko-fi](https://ko-fi.com/hongshuowang) 请我喝杯咖啡。

<details>
<summary>通过微信支持开发</summary>

<img src="public/support/wechat.png" width="240" alt="Hongshuo Wang 的微信收款二维码" />

用微信扫一扫，或[保存图片](public/support/wechat.png)后从相册选取。也可在面板的「更多 → 支持开发者」中查看。

</details>

## 许可证

源代码采用 [GNU Affero General Public License v3.0（AGPL-3.0-only）](LICENSE)。扩展内置训练好的模型，不包含训练数据集和生成样本所用的字体。组件和数据的许可见[第三方声明](THIRD_PARTY_NOTICES.md)。
