import changelog from '../../CHANGELOG.md?raw';
import type { UiLocale } from '../platform/i18n';

export interface ReleaseSection {
  title: string;
  changes: string[];
}

export interface Release {
  version: string;
  date: string;
  notes: Record<UiLocale, ReleaseSection[]>;
}

export function parseReleases(source: string): Release[] {
  const releases: Release[] = [];
  let release: Release | undefined;
  let locale: UiLocale | undefined;
  let section: ReleaseSection | undefined;
  for (const line of source.split(/\r?\n/)) {
    const heading = /^## \[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})$/.exec(line);
    if (heading) {
      release = { version: heading[1], date: heading[2], notes: { zh_CN: [], en: [] } };
      releases.push(release);
      locale = undefined;
      section = undefined;
    } else if (/^## /.test(line)) {
      release = undefined;
    } else if (release && /^### (中文|English)$/.test(line)) {
      locale = line === '### 中文' ? 'zh_CN' : 'en';
      section = undefined;
    } else if (release && locale && /^#### /.test(line)) {
      section = { title: line.slice(5), changes: [] };
      release.notes[locale].push(section);
    } else if (release && locale && line.startsWith('- ')) {
      if (!section) {
        section = { title: '', changes: [] };
        release.notes[locale].push(section);
      }
      section.changes.push(line.slice(2));
    }
  }
  return releases;
}

export const releases = parseReleases(changelog);

type Copy = readonly [zh: string, en: string];
interface Introduction {
  title: Copy;
  headline: Copy;
  summary: Copy;
  highlights: readonly { title: Copy; body: Copy }[];
  note?: Copy;
  image?: 'binding';
  /** Ships an immediate, in-page switch for this setting on the current release's introduction. */
  setting?: 'autoFillConfidence';
}

export const introductions: Record<string, Introduction> = {
  '2.0.0': {
    title: ['暗色模式下，开关更好分辨', 'Clearer switches in dark mode'],
    headline: ['暗色模式，柔和一点。', 'A softer dark mode.'],
    summary: ['打开面板、设置或入门引导，背景都比之前亮了一些。灰白色的文字配上石板灰底，明暗反差更柔和。', 'The popup, settings and setup guide now pair a lighter slate background with off-white text for gentler contrast.'],
    highlights: [
      { title: ['一眼看清开关状态', 'See what’s on'], body: ['开启时，深绿色圆点在浅绿色滑轨右侧。关闭时，浅色圆点回到灰色滑轨左侧。', 'A dark green thumb on the right means on. A light thumb on the left of a gray track means off.'] },
      { title: ['跟随系统切换', 'Follows your system'], body: ['系统切换到暗色模式时，新配色会自动生效。浅色模式保留原来的配色。', 'The new colors appear when your system switches to dark mode. Light mode keeps its familiar colors.'] },
    ],
  },
  '1.7.0': {
    title: ['识别更准，填写更可控，滑块更安全', 'Sharper recognition, a fill threshold you control, and safer sliders'],
    headline: ['一次更新，把这段时间的变化都补上。', 'One update, catching up on everything.'],
    summary: ['新模型认得更多验证码，填写量比之前更多；自动填充的门槛由你调整，诊断能说清每次识别的依据和失败原因；滑块的自动点击、跨域验证码的手动指定也都更稳妥。', 'The new model recognizes more CAPTCHAs and fills more of them. The automatic fill threshold is yours to set, diagnostics explain each recognition and any failure, and slider clicking plus manual binding into vendor frames are steadier.'],
    highlights: [
      { title: ['描边空心字，也认得出。', 'Outlined glyphs included.'], body: ['新模型覆盖一类空心描边风格的验证码：白色底、彩色空心字、一条斜穿画面的细线，加上几个空心圆。这类图片此前几乎全部识别失败，现在在项目自己留出的测试集上，整串准确率从 83.6% 提升到 94.7%。手写风格的英数混合和带波纹干扰的算术验证码也一并改善。数字、英文和一步算术仍是同一套本地识别，运算符不清晰时依旧不填。', 'The new model covers a hollow-outline family: a white plate, colored outlined glyphs, one thin line across the frame, and a few unfilled circles. Almost all of these images failed before; on the project’s own held-out split, whole-string accuracy rose from 83.6% to 94.7%. Handwritten-style alphanumeric CAPTCHAs and arithmetic images with wave interference improved as well. Digits, letters, and one-step arithmetic stay in the same local model, and an unclear operator is still left unfilled.'] },
      { title: ['填得更多，也依然克制。', 'It fills more, and still holds back.'], body: ['在验证集上，整串识别准确率从 95.0% 升到 96.0%。把自动填充固定在 99.5% 精确率来看，可以自动填入的图片比例从 81.9% 升到 86.9%，其中普通文字从 77.8% 升到 82.7%，算术从 92.8% 升到 97.5%。原来就认得的简单验证码没有变差。', 'On the validation set, whole-string accuracy rose from 95.0% to 96.0%. Holding automatic filling at 99.5% precision, the share of images it can fill rose from 81.9% to 86.9%: ordinary text from 77.8% to 82.7% and arithmetic from 92.8% to 97.5%. The simple CAPTCHAs that already worked did not get worse.'] },
      { title: ['填多少，你说了算。', 'You set the bar.'], body: ['“设置 → 静态验证码”新增“自动填充置信度”：默认 90%，可调到 80%~99%。调低更容易填上，也更容易填错；调高更稳妥，但更多结果会先请你在页面上确认。此前这个门槛按验证码类型写死，现在由你决定，也可以直接在下方调整。', 'Settings → Static CAPTCHAs now has an automatic fill confidence level: 90% by default, adjustable from 80% to 99%. Lowering it fills more often and can fill wrongly; raising it is steadier but more results ask you to confirm on the page first. The threshold used to be fixed per CAPTCHA type; now it is yours, and you can set it right below.'] },
      { title: ['其他网站框架里的验证码，也能指定。', 'Vendor frames included.'], body: ['验证码由其他网站提供的框架渲染时，面板会列出当前页面能访问的每个文档，并只为验证码所在的那个框架申请权限，不会顺带取得其他页面的权限。指定一次后，刷新页面或重开面板都能继续使用；滑块的手动指定同样支持。手动指定文字验证码时，点击图片的包裹层或内部节点也能选中；目标暂未出现、匹配到多个或不支持时，面板会分别说明原因并给出重新指定入口。', 'When a CAPTCHA is rendered by a frame served from another site, the popup lists every document it can reach and asks for access to just the frame that holds the CAPTCHA, not the rest of the page. Choose it once and it keeps working after a refresh or when you reopen the popup; manual slider binding uses the same scope. When choosing a text CAPTCHA by hand, clicking the wrapper or an inner node can select its unique image, and a target that has not appeared, matches several elements, or is unsupported explains which case it is with a direct rebinding path.'] },
      { title: ['不再误点“发送验证码”。', 'No more accidental “send code” clicks.'], body: ['收起状态的滑块默认只自动点击识别出的 GeeTest、阿里云、字节等验证组件，或明确标注为验证的按钮。你的网站如果是“点发送验证码后先弹出滑块”，在“设置 → 拼图滑块”把范围改为“所有验证按钮”即可，也可以按网站单独设置。点击后没有出现滑块时不会留下提示，并会记住这个网站、之后不再自动点击。拖动前还会复核挑战位置和你的操作，页面变化、你接手操作或结果无法确认时会停下来。', 'Collapsed sliders now click only widgets recognized as GeeTest, Aliyun, or ByteDance, or buttons explicitly marked as verification. If your site opens a slider after “send code”, switch the scope to any verification button in Settings → Puzzle sliders, per site if you prefer. When a click reveals no slider, the extension stays quiet and remembers the site instead of clicking again. Before dragging it rechecks the challenge geometry and your activity, stopping when the page changes, you take over, or the outcome cannot be confirmed.'] },
      { title: ['保存的位置，一处管理。', 'All saved locations, in one place.'], body: ['“设置”按验证码类型列出每个网站保存的图片与输入框位置，不用回到对应页面就能删除。删除后该网站恢复自动识别。', 'Settings lists the image and input locations saved per site, grouped by CAPTCHA type, so you can remove one without returning to that page. Removing it returns the site to automatic detection.'] },
      { title: ['出问题，说得清楚。', 'Failures that explain themselves.'], body: ['“设置 → 诊断”记录每条识别的完整依据：哪张图片、来自哪个网站、命中了哪个词、评分多少，以及在 iframe 中识别时的框架来源。滑块停下时会分别说明是挑战换了、位置漂移、挑战消失、页面被切到后台，还是你自己接手了操作；手动指定失败时会区分是权限没给、页面结构变了还是保存失败。最多保留 50 条记录（原为 20 条），并按网站列出最近识别的置信度范围，方便你决定把自动填充置信度调到多少。', 'Settings → Diagnostics records the full evidence for each recognition: which image, which site, which keyword matched, the score, and the frame origin for iframe cases. When a slider stops, the record separates a changed challenge, drifted geometry, a vanished challenge, a backgrounded tab, and your own input. A failed manual binding separates missing access, a changed page structure, and a failed save. Up to 50 records are kept (previously 20), and each site’s recent confidence range is listed to help you decide where to set the automatic fill confidence.'] },
      { title: ['设置页更整洁。', 'Settings stop crowding.'], body: ['“拼图滑块 → 自动点击验证按钮”里的说明、选择项和按钮此前紧贴边框，间距和层级都与其它设置项不一致；窗口较窄时按钮还会压住选择框。现在这一块与其它设置对齐，窄窗口下按钮单独成行，标题和说明也改得更短、更容易看懂。工具栏弹窗在手动指定过一次后不再误报“识别暂不可用”。', 'In Puzzle sliders → Clicking verification buttons, the description, options, and button sat against the border with spacing and hierarchy unlike every other setting, and at narrow widths the button overlapped the selector. The section now lines up with the rest of Settings, the button takes its own row on narrow windows, and the headings and descriptions are shorter and easier to follow. The toolbar popup also no longer reports “recognition unavailable” after a manual binding.'] },
    ],
    setting: 'autoFillConfidence',
    note: ['诊断记录只保存在本机，最多 50 条，可随时在“设置 → 诊断”中复制或清空。识别始终在本机完成，新增风格来自项目自己生成的训练数据，不包含任何网站抓取的图片。', 'Diagnostic records stay on your device, up to 50 of them, and can be copied or cleared anytime in Settings → Diagnostics. Recognition always runs on your device, and the new style comes from project-generated training data with no images captured from websites.'],
  },
  '1.4.1': {
    title: ['识别后直接填入，提示不再遮挡验证码', 'Direct filling and prompts that stay clear'],
    headline: ['少一次确认。', 'One less confirmation.'],
    summary: ['可以选择识别后直接填入，不再等待确认；提示也会避开验证码图片，方便核对。', 'Choose direct filling and skip the confirmation step. Prompts now keep the CAPTCHA visible.'],
    highlights: [
      { title: ['识别完成，直接填入。', 'Recognized. Filled. Done.'], body: ['开启“识别后直接填入”后，识别结果直接进入输入框，不再弹出确认提示，填错时自行修改即可。开关在“设置 → 静态验证码 → 填写”，也可以在下方直接开启。[#16](https://github.com/hongshuo-wang/local-captcha-solver/issues/16)', 'Turn on “Fill recognized results directly” and answers go straight into the input without a confirmation prompt. Correct any mistake yourself. The switch lives in Settings → Static CAPTCHAs → Filling, or enable it below. [#16](https://github.com/hongshuo-wang/local-captcha-solver/issues/16)'] },
      { title: ['提示，不再挡住验证码。', 'Prompts keep the CAPTCHA visible.'], body: ['识别提示与确认面板会自动避开验证码图片，移到输入框旁边或下方，核对结果更方便。[#16](https://github.com/hongshuo-wang/local-captcha-solver/issues/16)', 'Recognition and confirmation prompts now avoid the CAPTCHA image, moving beside or below the input so you can check each answer. [#16](https://github.com/hongshuo-wang/local-captcha-solver/issues/16)'] },
    ],
    note: ['“识别后直接填入”默认关闭。开启后，把握不足的结果也会填入，提交前请检查。', 'Direct filling is off by default. When enabled, less certain answers are also filled, so review before submitting.'],
  },
  '1.4.0': {
    title: ['手动指定验证码，结果就在旁边', 'Choose a CAPTCHA and see its answer beside it'],
    headline: ['找到它。记住它。', 'Point it out. We’ll remember.'],
    summary: ['网页上的验证码没有被发现时，可以亲自指定位置并保存。', 'When a CAPTCHA is missed, choose its location and save it for next time.'],
    image: 'binding',
    highlights: [
      { title: ['指定一次，下次接着用。', 'Choose once. Reuse next time.'], body: ['在面板中展开“手动指定位置”，按引导选择验证码与输入框，或滑块部件。保存后可随时调整或删除。[#15](https://github.com/hongshuo-wang/local-captcha-solver/issues/15)', 'Expand manual location selection in the popup and follow the guide to choose a CAPTCHA and input, or slider parts. Change or remove saved locations anytime. [#15](https://github.com/hongshuo-wang/local-captcha-solver/issues/15)'] },
      { title: ['结果，就在验证码旁。', 'Answers, right where you need them.'], body: ['面板根据当前页提供识别或滑块操作。结果出现在验证码旁，填写时会高亮输入框，方便确认目标。', 'The popup offers recognition or slider handling for the current page. Results appear beside the CAPTCHA, and a brief highlight shows the filled input.'] },
    ],
    note: ['绑定保存在本机，按网站与页面路径生效。自动处理遵循你的授权与网站设置。', 'Bindings stay on your device for this website and path. Automatic handling follows your site permissions and settings.'],
  },
  '1.3.3': {
    title: ['B 站搜索框恢复正常', 'Bilibili search works normally'],
    headline: ['搜索，照常进行。', 'Keep searching as usual.'],
    summary: ['开启自动滑块处理后，也能正常使用 B 站搜索。', 'Use Bilibili search normally with automatic slider handling enabled.'],
    highlights: [
      { title: ['输入之后，再搜索。', 'Type first. Search when you choose.'], body: ['点击首页搜索框时，可以照常输入关键词，由你决定何时执行搜索。', 'Click the homepage search box, type your keywords, and choose when to run the search.'] },
    ],
  },
  '1.3.2': {
    title: ['阿里云拼图支持，按网站开关滑块', 'Aliyun puzzles and per-site slider controls'],
    headline: ['更多拼图，更细的选择。', 'More puzzles. More site control.'],
    summary: ['自动处理阿里云弹窗拼图，并记住每个网站的滑块开关。', 'Handle Aliyun popup puzzles and remember your slider choice for each website.'],
    highlights: [
      { title: ['弹窗里的拼图，也能处理。', 'Handle puzzles inside popups.'], body: ['新增阿里云弹窗拼图支持，改善相似缺口的判断，减少滑块拖错位置的情况。', 'Aliyun popup puzzles are now supported, with better handling of similar-looking gaps to reduce incorrect drags.'] },
      { title: ['关掉一个网站，记住这个选择。', 'Turn off a site and keep that choice.'], body: ['全站模式下可以单独停用网站，刷新后仍然生效。需要恢复时，打开滑块设置中的已禁用网站列表。[#14](https://github.com/hongshuo-wang/local-captcha-solver/issues/14)', 'Turn off individual websites in all-sites mode and keep that choice after a refresh. Restore them from the disabled-site list in Slider settings. [#14](https://github.com/hongshuo-wang/local-captcha-solver/issues/14)'] },
    ],
    note: ['拼图滑块 Beta 适用于桌面版 Chrome 和 Edge。', 'Puzzle-slider Beta is available in desktop Chrome and Edge.'],
  },
  '1.3.1': {
    title: ['刷新后的滑块可以继续处理', 'Keep handling sliders after a refresh'],
    headline: ['换一张，也能接着处理。', 'Ready for the next challenge.'],
    summary: ['改善重复登录时的滑块处理，并修复部分旧版浏览器中的启动问题。', 'Improve sliders during repeated sign-ins and fix handling in some older browsers.'],
    highlights: [
      { title: ['再次登录，也能接着用。', 'Ready for your next sign-in.'], body: ['改善奇安信登录页的定位。GeeTest 刷新、重置或登录失效后出现的新滑块，可以继续自动处理。[#11](https://github.com/hongshuo-wang/local-captcha-solver/issues/11)', 'Improve positioning on Qianxin’s sign-in page and handle new GeeTest puzzles after a refresh, reset, or expired login. [#11](https://github.com/hongshuo-wang/local-captcha-solver/issues/11)'] },
      { title: ['修复旧版浏览器的启动问题。', 'Fix handling in older browsers.'], body: ['部分使用较旧 Chromium 内核的浏览器中，滑块功能无法启动的问题已修复。[#12](https://github.com/hongshuo-wang/local-captcha-solver/issues/12)', 'Fix slider handling failing to start in some browsers using older Chromium versions. [#12](https://github.com/hongshuo-wang/local-captcha-solver/issues/12)'] },
    ],
    note: ['拼图滑块 Beta 适用于桌面版 Chrome 和 Edge。', 'Puzzle-slider Beta is available in desktop Chrome and Edge.'],
  },
  '1.3.0': {
    title: ['Firefox 支持', 'Firefox support'],
    headline: ['在 Firefox，一样本地识别。', 'Local recognition comes to Firefox.'],
    summary: ['在 Firefox 中识别常见文字与算术验证码，沿用熟悉的填写方式。', 'Recognize common text and arithmetic CAPTCHAs in Firefox with familiar filling controls.'],
    highlights: [
      { title: ['熟悉的操作，都在这里。', 'The controls you already know.'], body: ['支持自动填入、面板识别、图片右键操作和网站设置，Firefox 用户也能使用。[#10](https://github.com/hongshuo-wang/local-captcha-solver/issues/10)', 'Use automatic filling, popup recognition, image context menus, and site settings in Firefox. [#10](https://github.com/hongshuo-wang/local-captcha-solver/issues/10)'] },
      { title: ['图片与结果，留在本机。', 'Images and answers stay on your device.'], body: ['验证码在你的设备上识别。可靠结果可以填入，表单仍由你提交。', 'Recognition runs on your device. Reliable answers can be filled, while you submit the form.'] },
    ],
    note: ['Firefox 支持静态文字验证码；拼图滑块 Beta 适用于 Chrome 和 Edge。', 'Firefox supports static text CAPTCHAs; puzzle-slider Beta is available in Chrome and Edge.'],
  },
  '1.2.0': {
    title: ['拼图滑块 Beta 与验证码类型', 'Puzzle-slider Beta and CAPTCHA types'],
    headline: ['让拼图滑块，也省一步。', 'A little help with puzzle sliders.'],
    summary: ['新增常见拼图滑块的自动处理，也能为每个网站选择合适的文字验证码类型。', 'Handle common puzzle sliders automatically and choose the text CAPTCHA type for each website.'],
    highlights: [
      { title: ['在哪里处理，由你决定。', 'Choose where sliders run.'], body: ['为拼图滑块单独选择所有网站或指定网站。设置页会说明所需权限，拖动期间浏览器可能短暂显示正在调试的提示。', 'Choose all sites or selected sites for puzzle sliders separately. Settings explain the required permission and the brief debugging notice the browser may show during a drag.'] },
      { title: ['按网站选择验证码类型。', 'Choose the type for each website.'], body: ['网站一直使用同类验证码时，可以选纯数字、纯英文、英数混合或算术，也能随时恢复自动判断。', 'For websites using a consistent type, select digits, English letters, alphanumeric, or arithmetic. Restore automatic detection anytime.'] },
    ],
    note: ['拼图滑块 Beta 适用于桌面版 Chrome 和 Edge，已在 GeeTest 演示页验证。', 'Puzzle-slider Beta is available in desktop Chrome and Edge and was verified on the GeeTest demo.'],
  },
  '1.1.0': {
    title: ['一键识别与深浅色界面', 'One-click recognition and light and dark themes'],
    headline: ['打开这一页，识别这一页。', 'Open a page. Recognize its CAPTCHA.'],
    summary: ['需要时一键识别当前页，界面跟随系统深浅色，也更适应旧式登录页面。', 'Recognize the current page when needed, follow the system theme, and work better on older login pages.'],
    highlights: [
      { title: ['需要时，识别一次。', 'Recognize when you need it.'], body: ['点击“立即识别当前页”，即可手动识别一次；网站自动识别关闭时也能使用。', 'Choose Recognize this page now for a one-time scan, including when automatic recognition is off for the site.'] },
      { title: ['识别之后，找到填写位置。', 'Find the field after recognition.'], body: ['改善部分旧式登录页识别成功却找不到输入框的问题。结果与操作提示尽量避开登录、提交和刷新按钮。', 'Improve older login pages where recognition succeeded but the input was missed. Results and prompts stay clear of login, submit, and refresh buttons where possible.'] },
    ],
  },
  '1.0.0': {
    title: ['本地验证码助手，首次发布', 'The first local CAPTCHA helper release'],
    headline: ['验证码，在本机处理。', 'Your CAPTCHA. Handled locally.'],
    summary: ['在 Chrome 和 Edge 中识别常见文字与算术验证码，帮你完成填写。', 'Recognize common text and arithmetic CAPTCHAs in Chrome and Edge and get help filling them.'],
    highlights: [
      { title: ['识别留在本机，提交交给你。', 'Recognize locally. You submit.'], body: ['支持数字、英文字母、英数混合和一步整数算术。图片和结果留在设备上，可靠答案可以自动填入，表单始终由你提交。', 'Recognize digits, English letters, alphanumeric text, and one-step integer arithmetic. Images and results stay on your device. Reliable answers can be filled, and you submit the form.'] },
      { title: ['按你的习惯识别。', 'Recognize your way.'], body: ['选择允许运行的网站，通过面板、图片右键或鼠标快捷操作识别；需要时可复制结果，界面支持中文和英文。', 'Choose which websites can run recognition and use the popup, image context menu, or mouse shortcuts. Copy answers when needed, in a Chinese or English interface.'] },
    ],
    note: ['首个版本提供 Chrome 和 Microsoft Edge 扩展。', 'The first release provides Chrome and Microsoft Edge extensions.'],
  },
};

export function releaseCopy(copy: Copy, locale: UiLocale): string {
  return copy[locale === 'zh_CN' ? 0 : 1];
}

export function releaseUrl(version?: string): string {
  return version ? `onboarding.html?flow=upgrade&version=${encodeURIComponent(version)}&manual=1` : 'onboarding.html?flow=history';
}
