# Changelog

Features, usability improvements, and fixes in each release.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [2.0.1] - 2026-12-27

### 中文

#### 手动绑定

- 修复部分使用 Element Plus 的页面在重建表单后，已保存的验证码输入框绑定失效的问题。新绑定会跳过 `el-id-数字-数字` 形式的临时 ID，定位结果不唯一时会停下来，不会自动填入。
- 更新前已经保存的临时 ID 选择器不会自动转换。受影响的网站需要重新绑定一次。
- 补完整 2.0.0 的版本介绍，按用户流程说明本地识别、自动填充、手动绑定、滑块安全策略、诊断隐私、设置体验和暗色模式等变化。

### English

#### Manual binding

- Fixed saved CAPTCHA field bindings on some Element Plus pages after a form is recreated. New bindings skip temporary IDs in the `el-id-number-number` form, and a non-unique target stops automatic filling.
- Temporary-ID selectors saved before this update are not converted automatically. Rebind once on affected websites.
- Expanded the 2.0.0 introduction to follow the user workflow through local recognition, automatic filling, manual binding, slider safety, diagnostic privacy, Settings, and dark mode.

## [2.0.0] - 2026-12-22

### 中文

#### 本地识别与填写

- 2.0.0 将数字、英文字母、英数混合和一步整数算式的静态验证码识别统一放在本机运行。Chrome、Edge 和 Firefox 142+ 使用同一套随扩展安装的模型与运行时，不需要账号或网络识别服务。
- 识别结果达到证据门槛且页面上只有一个符合条件的空输入框时才自动填入。刷新验证码后会重新检查置信度和输入框匹配，答案冲突、目标不唯一或结果不确定时暂停；扩展始终由你提交表单。

#### 手动绑定与网站权限

- 自动发现没有找到验证码时，可以在面板中依次指定图片和输入框，并按网站来源与页面路径保存在本机。网页改版或目标变化后，可以重新绑定或删除。
- 验证码位于跨域 iframe 时，面板会列出可访问的文档，只为验证码所在的文档申请权限。手动绑定支持文字验证码和滑块部件，目标缺失、重复或结构不支持时会停下来并说明原因。

#### 拼图滑块

- Chrome 和 Edge 支持单缺口水平拼图滑块。收起状态默认只点击识别出的验证组件或明确标记的验证按钮，并按网站单独管理自动点击范围。普通业务按钮不会因为文字相似被自动触发。
- 拖动前会复核挑战位置和用户操作。挑战换了、位置漂移、挑战消失、页面进入后台、用户接手或结果无法确认时会停止；需要 `debugger` 权限的网站授权与静态验证码分开保存。

#### 设置、引导与版本记录

- 首次安装从欢迎页开始，按滚动分区完成静态验证码网站范围、填写偏好和可选滑块设置。设置页集中管理网站授权、绑定、自动填充、诊断与帮助入口。
- 每个版本都有独立的离线介绍与完整更新记录，面板和设置页可以重新打开。界面支持中文与英文，面板、设置和引导页跟随系统明暗主题；暗色模式使用更易分辨的石板灰背景和灰白文字。

#### 诊断与隐私

- 诊断最多保留 50 条本机记录，包含图片来源、评分依据、命中的验证码关键词、框架来源和失败原因，并过滤图片属性原文与周边网页文字。识别模型、图片和结果都留在设备上，不会上传验证码或运行远程代码。
- 复制结果失败时，关闭复制提示或离开当前页面会停止重试，避免旧页面继续写入剪贴板。

### English

#### Local recognition and filling

- Version 2.0.0 runs static CAPTCHA recognition for digits, English letters, alphanumeric strings, and one-step integer arithmetic on the device. Chrome, Edge, and Firefox 142+ use the same model and runtime bundled with the extension, with no account or network recognition service.
- The extension fills automatically only when the result clears its evidence threshold and exactly one eligible empty field matches. After a CAPTCHA refresh it checks confidence and field matching again, pausing for conflicting readings, ambiguous targets, or uncertain results. You always submit the form.

#### Manual binding and site access

- When automatic discovery misses a CAPTCHA, choose its image and input in the popup. The location stays on your device for the website origin and page path, and can be rebound or removed when the page changes.
- When a CAPTCHA lives inside a cross-origin iframe, the popup lists the documents it can reach and requests access only for the document containing the CAPTCHA. Manual binding covers text CAPTCHAs and slider parts, and stops with a reason when a target is missing, duplicated, or unsupported.

#### Puzzle sliders

- Chrome and Edge support one-gap horizontal puzzle sliders. Collapsed widgets default to recognized verification components or explicitly marked verification buttons, with automatic-click scope managed per site. Ordinary business buttons are not triggered from similar wording alone.
- Before dragging, the extension rechecks the challenge and user activity. It stops when the challenge changes, the geometry drifts, the challenge disappears, the page goes into the background, you take over, or the outcome cannot be confirmed. Slider site access uses the `debugger` permission and stays separate from static CAPTCHA access.

#### Setup, Settings and release history

- First-install setup starts with a welcome scene and uses scrollable sections for static-CAPTCHA site access, filling preferences, and optional slider setup. Settings brings site access, bindings, automatic filling, diagnostics, and help together.
- Every version has its own offline introduction and full notes, reopenable from the popup and Settings. The interface supports Chinese and English, and the popup, Settings and guides follow the system theme. Dark mode uses clearer slate surfaces and off-white text.

#### Diagnostics and privacy

- Diagnostics keeps up to 50 local records with image source, scoring evidence, matched CAPTCHA keywords, frame origin and failure reason, while filtering raw image attributes and surrounding page text. The model, images and results stay on the device, with no CAPTCHA uploads or remote code.
- When copying a result fails, closing the copy prompt or leaving the page stops retries so an old page cannot keep writing to the clipboard.

## [1.7.0] - 2026-10-15

### 中文

#### 识别能力

- 更新本地识别模型：新增空心描边风格的英数混合与一步算术验证码，扩展手写风格英数混合和带波纹干扰的算术验证码覆盖。在项目的验证集上，整串识别准确率从 95.0% 升到 96.0%；在自动填充保持 99.5% 精确率的前提下，可以自动填入的比例从 81.9% 升到 86.9%。已经在用的简单验证码识别结果没有变差，运算符不清晰时仍然交由你填写。

#### 填写与绑定

- “设置 → 静态验证码”新增“自动填充置信度”：默认 90%，可在 80%~99% 之间调整。调低更容易填上，也更容易填错；调高更稳妥，但更多结果会先请你在页面上确认。此前这个门槛按验证码类型写死，现在由你决定，首次安装引导或本版本介绍页中也能直接调整。
- 手动指定可以选到 iframe 里的验证码：验证码由其他网站提供的框架渲染时，面板会列出当前页面能访问的每个文档，并只为验证码所在的那个框架申请权限，不会顺带取得其他页面的权限。指定一次后，刷新页面或重开面板都能继续使用；滑块的手动指定同样支持。
- 手动指定文字验证码时，点击唯一图片的包裹层或内部节点也能选中图片；多个图片无法确定时会要求重新选择。
- 保存的位置暂未出现、存在多个匹配目标或结构不支持时，面板会分别说明原因，并提供重新绑定入口；未发现滑块时会展开手动指定提示。
- “设置”按验证码类型列出每个网站保存的图片与输入框位置，不用回到对应页面就能删除；删除后该网站恢复自动识别。

#### 滑块

- 收起状态滑块的自动点击更安全：默认只点击能识别出的 GeeTest、阿里云、字节等验证组件或带验证标记的按钮，不再误点“发送验证码”这类普通按钮。可在“设置 → 拼图滑块”中改为“所有验证按钮”或“从不自动点击”，也可为单个网站单独设置。自动点击后没有出现滑块时不再弹出提示，并会记住该网站、之后不再自动点击；记住的网站可在设置中移除后重试。
- Chrome 和 Edge 的滑块拖动会复核挑战位置和用户活动，页面变化或用户接管时停止；挑战消失或结果无法确认时显示不确定状态。
- 自动处理滑块时页面保持安静：只有页面上确实出现了可拖动的滑块，才会显示“正在接管”的提示；为展开收起状态的验证组件而做的尝试如果没有带出滑块，页面上不会留下任何提示。

#### 诊断

- “设置 → 诊断”记录每条识别的完整判定依据：图片来源和所在网站、候选图片的属性摘要、命中“验证码”类关键词的词及上下文、评分和原因，以及在 iframe 中识别时的框架来源；跨域 iframe 中的识别也会被记录。遇到误识别时，复制诊断信息即可定位是哪张图、为什么被判定。
- 滑块停下时会分别说明是挑战换了、位置漂移、挑战消失、页面被切到后台，还是你自己接手了操作；手动绑定失败时会说明是网站权限没给、页面结构变了还是保存失败；记录中带上验证码所在页面与 iframe 的主机名。
- 诊断最多保留 50 条记录（原为 20 条），会显示本地记录能否正常读写，并按网站列出最近识别的置信度范围，方便你决定把自动填充置信度调到多少。每条记录也会带上当时使用的门槛，并分开显示“低于门槛”和“另一种读法接近”，方便你判断调整门槛是否有用。

#### 界面

- “设置 → 关于”新增 GitHub Star 引导：如果插件帮你省下了填验证码的时间，可以在这里直接打开仓库点个 Star。点“暂时不用”后不再出现，选择记在本机。
- 修正“设置 → 拼图滑块 → 自动点击验证按钮”的排版：这里的说明、选择项和按钮此前紧贴边框、间距不一致，现在与其它设置项对齐；窗口较窄时按钮也不再与选择框重叠。
- 修复工具栏弹窗把本地模型误判为不可用的问题：页面上进行过一次手动绑定后，弹窗会一直显示“识别暂不可用”，点“重试”也无法恢复。现在模型正常时弹窗如实显示状态。

### English

#### Recognition

- Updated the local recognition model: it adds hollow-outline alphanumeric and one-step arithmetic CAPTCHAs and broadens coverage of handwritten-style alphanumeric CAPTCHAs and arithmetic images with wave interference. On the project validation set, whole-string accuracy rose from 95.0% to 96.0%, and the share of images filled automatically rose from 81.9% to 86.9% while automatic filling held 99.5% precision. Recognition of the simple CAPTCHAs already in use did not get worse, and an unclear operator is still left for you to enter.

#### Filling and binding

- Settings → Static CAPTCHAs now offers an automatic fill confidence level: 90% by default, adjustable between 80% and 99%. Lowering it fills more often and can fill wrongly; raising it is steadier but more results ask you to confirm on the page first. The threshold used to be fixed per CAPTCHA type; now it is yours, and it can also be set during first-install setup or from this introduction.
- Manual binding reaches CAPTCHAs inside frames: when a CAPTCHA is rendered by a frame served from another site, the popup lists every document it can reach and asks for access to just the frame that holds the CAPTCHA, not the rest of the page. Choose it once and it keeps working after a refresh or when you reopen the popup; manual slider binding uses the same scope.
- When choosing a text CAPTCHA manually, clicking the wrapper or an inner node can select its unique image. Multiple possible images require another selection.
- The popup explains whether saved targets are waiting to appear, match multiple elements, or have an unsupported structure, and offers rebinding. When no slider is found, manual selection guidance opens automatically.
- Settings lists the image and input locations saved per site, grouped by CAPTCHA type, so one can be removed without returning to its page. Removing it returns that site to automatic detection.

#### Sliders

- Automatic clicks on collapsed sliders are safer by default: only buttons recognized as GeeTest, Aliyun, ByteDance, or explicitly marked verification controls are clicked, so ordinary buttons such as “send SMS code” are no longer triggered. Change this to “any verification button” or “never click automatically” in Settings → Puzzle sliders, or choose a different scope per site. When a click does not reveal a slider, the extension stays quiet, remembers the site, and stops clicking it automatically; remembered sites can be removed in settings to try again.
- Slider dragging on Chrome and Edge rechecks challenge geometry and user activity, stopping when the page changes or you take over. A vanished challenge or an unconfirmed outcome is reported as uncertain.
- Automatic slider handling keeps the page quiet: the takeover notice appears only when a draggable slider is actually on screen, and an attempt that expands a collapsed verification widget without revealing a slider leaves no notice behind.

#### Diagnostics

- Settings → Diagnostics records the full evidence for each recognition: image source and site, a summary of the candidate image's attributes, the matched CAPTCHA-related keyword with context, the score and its reasons, and the frame origin when recognition runs inside an iframe. Recognition inside cross-origin iframes is recorded too, so a copied diagnostic report shows which image was recognized and why.
- When a slider stops, the record separates a changed challenge, drifted geometry, a vanished challenge, a backgrounded tab, and your own input. Manual binding failures separate missing site access, a changed page structure, and a failed save, and records include the hostname of the page and frame that held the CAPTCHA.
- Diagnostics keeps up to 50 records (previously 20), shows whether local records can be written and read, and lists each site's recent confidence range so you can decide where to set the automatic fill confidence. Each record also carries the threshold that was applied and separates a value below it from a second reading that was too close, so you can tell whether changing the threshold would help.

#### Interface

- Settings → About now includes a GitHub Star reminder: if the extension has saved you some CAPTCHA entries, you can open the repository and star it from there. Choosing “Not now” hides it for good, and the choice is stored on your device.
- Fixed the layout of Settings → Puzzle sliders → Clicking verification buttons: its description, options, and button sat against the border with uneven spacing. They now line up with the rest of the settings, and the button no longer overlaps the selector at narrow widths.
- Fixed the toolbar popup treating the local model as unavailable: after any manual binding on a page, the popup kept showing “recognition unavailable” and “Retry” could not clear it. The popup now reports the real state whenever the model is ready.

## [1.4.1] - 2026-09-16

### 中文

- 新增“识别后直接填入”开关：开启后识别结果直接填入输入框，不再弹出确认提示，填错时可自行修改。可在“设置 → 静态验证码 → 填写”、首次安装引导或本版本介绍页中开启。[#16](https://github.com/hongshuo-wang/local-captcha-solver/issues/16)
- 识别提示与确认面板不再遮挡验证码图片，会自动移到输入框旁边或下方，方便核对识别结果。[#16](https://github.com/hongshuo-wang/local-captcha-solver/issues/16)

### English

- New “Fill recognized results directly” switch: recognized answers are filled without a confirmation prompt and can be corrected by hand. Enable it in Settings → Static CAPTCHAs → Filling, during first-install setup, or from this release’s introduction. [#16](https://github.com/hongshuo-wang/local-captcha-solver/issues/16)
- Recognition and confirmation prompts no longer cover the CAPTCHA image; they move beside or below the input so you can check each answer. [#16](https://github.com/hongshuo-wang/local-captcha-solver/issues/16)

## [1.4.0] - 2026-09-15

### 中文

- 可以手动指定文字验证码的图片与输入框，或拼图滑块的背景、按钮和轨道。位置保存在本机，下次访问同一网站和页面路径时可继续使用，也能重新指定或删除。[#15](https://github.com/hongshuo-wang/local-captcha-solver/issues/15)
- 手动绑定遇到问题时，可从“设置 → 诊断”复制操作记录、插件版本和浏览器信息，用于反馈问题。
- 扩展面板根据当前网页提供文字识别或滑块操作，手动指定位置和网站设置可按需展开。
- 识别结果显示在验证码或输入框旁，填写时短暂高亮目标，方便确认填到了哪里。
- 静态与滑块设置先展示运行的网站范围，再集中管理网站、填写偏好和使用引导。
- 界面提供“中文 / EN”直接切换，并记住你的语言选择。
- 首次安装从欢迎页向下滚动完成设置。可选的滑块设置留在同一标签页，支持返回并保留选择；设置页可以重新打开完整入门引导。
- 每个版本都有独立更新介绍和完整记录，可从面板“新功能”或版本记录入口重看，离线也能浏览。
- 部分来自其他网站的验证码图片，现在可以通过本地截图识别。需要额外访问权限时会说明用途，由你选择授权范围。
- 修改网站运行范围后，已打开的网页也会同步生效；验证码刷新或页面变化时会放弃过期结果，避免填入上一张验证码的答案。

### English

- Choose the image and input for a text CAPTCHA, or the background, handle, and track for a puzzle slider. Saved locations stay on your device and can be reused on the same website and page path, changed, or removed. [#15](https://github.com/hongshuo-wang/local-captcha-solver/issues/15)
- When manual binding fails, copy its activity records, extension version, and browser information from Settings → Diagnostics to include in an issue.
- The popup offers text recognition or slider handling to match the current page. Expand manual location selection and site settings when needed.
- Results appear beside the CAPTCHA or input, with a brief highlight showing where an answer was filled.
- Static and slider settings begin with site access, followed by site management, filling preferences, and setup help.
- Switch directly between 中文 and EN. The extension remembers your language choice.
- Scroll from the welcome page through first-install setup. Optional slider setup stays in the same tab, with Back and your choices preserved. Reopen the complete getting-started guide from Settings.
- Every version has its own introduction and full notes. Revisit them through What’s new or Release history in the popup, including offline.
- Some CAPTCHA images served by another website can now be recognized from a local screenshot. When extra access is needed, the extension explains why and lets you choose its scope.
- Site-access changes also apply to open pages. Refreshed CAPTCHAs and page changes discard outdated results to avoid filling an answer for the previous image.

## [1.3.3] - 2026-09-11

### 中文

- 修复开启自动滑块处理后，点击 B 站首页搜索框会意外执行搜索的问题。搜索框可以正常输入和使用。

### English

- Fixed unintended searches when clicking Bilibili’s homepage search box with automatic slider handling enabled. You can type and search normally.

## [1.3.2] - 2026-09-11

### 中文

- 拼图滑块 Beta 支持阿里云弹窗拼图，并改善相似缺口的判断，减少拖错位置的情况。
- 在滑块“所有网站”模式下，可以单独停用某个网站，刷新页面后仍保留选择。需要恢复时，可到滑块设置中的已禁用网站列表操作。[#14](https://github.com/hongshuo-wang/local-captcha-solver/issues/14)

### English

- Puzzle-slider Beta now handles Aliyun popup puzzles and better distinguishes similar gaps to reduce incorrect drag destinations.
- Turn off slider handling for individual websites in all-sites mode and keep that choice after a page refresh. Restore a site from the disabled-site list in Slider settings. [#14](https://github.com/hongshuo-wang/local-captcha-solver/issues/14)

## [1.3.1] - 2026-08-26

### 中文

- 改善奇安信登录页的滑块定位，并修复 GeeTest 验证码刷新、重置或登录失效后，新滑块无法继续自动处理的问题。[#11](https://github.com/hongshuo-wang/local-captcha-solver/issues/11)
- 已完成的滑块不会重复拖动；位置不够确定时交由你处理，减少误拖动。
- 验证成功后，点击页面其他位置可以正常操作，不会误触发滑块暂停提示。
- 修复部分使用较旧 Chromium 内核的浏览器中，滑块功能无法启动的问题。[#12](https://github.com/hongshuo-wang/local-captcha-solver/issues/12)
- 当前页检测到拼图滑块时，打开扩展面板会直接显示滑块操作。

### English

- Improved slider positioning on the Qianxin sign-in page and fixed automatic handling of new GeeTest challenges after a refresh, reset, or expired login. [#11](https://github.com/hongshuo-wang/local-captcha-solver/issues/11)
- Completed sliders are not dragged again. Uncertain positions are left for you to handle, reducing incorrect drags.
- Clicking elsewhere on the page after successful verification no longer triggers an unintended slider pause notice.
- Fixed slider handling failing to start in some browsers using older Chromium versions. [#12](https://github.com/hongshuo-wang/local-captcha-solver/issues/12)
- The popup shows slider actions directly when a puzzle slider is detected on the current page.

## [1.3.0] - 2026-08-26

### 中文

- 新增 Firefox 支持，可在本机识别常见文字与算术验证码，并使用自动填入、扩展面板、图片右键识别和设置管理。[#10](https://github.com/hongshuo-wang/local-captcha-solver/issues/10)
- Firefox 引导页和面板会说明可用功能。静态文字验证码可在 Firefox 中使用；拼图滑块 Beta 适用于桌面版 Chrome 和 Edge。

### English

- Added Firefox support for local text and arithmetic CAPTCHA recognition, automatic filling, popup actions, image context-menu recognition, and Settings. [#10](https://github.com/hongshuo-wang/local-captcha-solver/issues/10)
- Firefox setup and popup explain which features are available. Static text CAPTCHAs work in Firefox; puzzle-slider Beta is available in desktop Chrome and Edge.

## [1.2.0] - 2026-08-23

### 中文

- 可以为单个网站选择纯数字、纯英文、英数混合或算术验证码类型，也能在设置页恢复自动判断。
- 新增拼图滑块 Beta，支持常见的单缺口水平拼图。可单独选择在所有网站或指定网站运行，并从 GeeTest 演示页体验。
- 安装后可在独立欢迎页了解并设置文字与滑块验证码；更新后会打开一次新功能介绍。
- 滑块设置会说明浏览器所需的调试权限，以及拖动期间可能出现的浏览器提示，方便你决定是否开启。

### English

- Choose digits, English letters, alphanumeric, or arithmetic recognition for individual websites. Restore automatic type detection from Settings.
- Added puzzle-slider Beta for common single-gap horizontal puzzles. Choose all sites or selected sites independently, and try it on the GeeTest demo page.
- A standalone welcome page introduces text and slider setup after installation. An update introduction opens once after upgrading.
- Slider settings explain the required debugging permission and the browser notice that may appear during a drag, so you can decide whether to enable it.

## [1.1.0] - 2026-08-02

### 中文

- 面板新增“立即识别当前页”，可在未开启网站自动识别时，手动识别一次。
- 引导页、面板、设置页和网页内结果提示跟随系统浅色与深色模式。
- 改善旧式登录页的验证码图片与输入框匹配，修复部分政企网站识别成功却找不到填写位置的问题。
- 首次设置会说明网站访问范围，由你选择在指定网站或所有网站运行；完成后关闭引导页。
- 填写与复制成功后显示短暂通知；需要你确认结果、授权或处理已有输入内容时，保留操作提示，并尽量避开登录、提交和验证码刷新按钮。

### English

- Added Recognize this page now to the popup for one-time recognition on sites where automatic recognition is off.
- Setup, popup, Settings, and in-page results follow the system’s light or dark theme.
- Improved CAPTCHA image and input matching on older login pages, fixing cases where recognition succeeded but the answer field could not be found.
- First-install setup explains site access and lets you choose selected sites or all sites. The guide closes when setup is complete.
- Successful fills and copies show brief notifications. Prompts remain available when you need to confirm an answer, grant access, or handle existing input, and stay clear of login, submit, and CAPTCHA refresh buttons where possible.

## [1.0.0] - 2026-07-31

### 中文

- 首次提供 Chrome 和 Microsoft Edge 扩展，在本机识别常见的数字、英文字母、英数混合和一步整数算术验证码。
- 可靠结果可以自动填入；不够确定时由你填写，表单始终由你提交。
- 可选择所有网站或指定网站授权，并管理已授权和已禁用的网站。
- 首次安装有独立引导，设置页面集中管理网站范围和填写偏好。
- 支持扩展面板、图片右键菜单、鼠标快捷操作和可选的结果复制。
- 本地识别遇到问题时，可以重试，并查看或复制本机诊断记录以便排查。
- 界面支持简体中文和英文。
- 验证码图片和识别结果留在你的设备上，使用时无需注册账号。

### English

- First release for Chrome and Microsoft Edge, recognizing common digits, English letters, alphanumeric strings, and one-step integer arithmetic CAPTCHAs locally.
- Reliable answers can be filled automatically. Uncertain answers are left for you to enter, and you always submit the form.
- Choose all-site or selected-site access and manage authorized and disabled websites.
- A standalone first-install guide introduces setup, with site access and filling preferences managed in Settings.
- Recognize through the popup, image context menu, or mouse shortcuts, with optional answer copying.
- Retry local recognition when needed, and view or copy local diagnostic records to help resolve a problem.
- The interface supports Simplified Chinese and English.
- CAPTCHA images and results stay on your device. No account is required.

[Unreleased]: https://github.com/hongshuo-wang/local-captcha-solver/compare/v2.0.1...HEAD
[2.0.1]: https://github.com/hongshuo-wang/local-captcha-solver/compare/v2.0.0...v2.0.1
[2.0.0]: https://github.com/hongshuo-wang/local-captcha-solver/releases/tag/v2.0.0
[1.7.0]: https://github.com/hongshuo-wang/local-captcha-solver/compare/v1.4.1...v1.7.0
[1.4.1]: https://github.com/hongshuo-wang/local-captcha-solver/compare/v1.4.0...v1.4.1
[1.4.0]: https://github.com/hongshuo-wang/local-captcha-solver/compare/v1.3.3...v1.4.0
[1.3.3]: https://github.com/hongshuo-wang/local-captcha-solver/compare/v1.3.2...v1.3.3
[1.3.2]: https://github.com/hongshuo-wang/local-captcha-solver/compare/v1.3.1...v1.3.2
[1.3.1]: https://github.com/hongshuo-wang/local-captcha-solver/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/hongshuo-wang/local-captcha-solver/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/hongshuo-wang/local-captcha-solver/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/hongshuo-wang/local-captcha-solver/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/hongshuo-wang/local-captcha-solver/releases/tag/v1.0.0
