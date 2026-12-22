# Captcha Helper design system

Captcha Helper is a quiet browser utility. Its promise is simple: **验证码，在本机处理。 / Your CAPTCHA. Handled locally.** The product helps with the current task, explains decisions clearly, and returns attention to the website.

## Brand foundations

| Element | Direction |
| --- | --- |
| Product name | Captcha Helper; repository name: local-captcha-solver |
| Mark | Use the bundled mark in `public/icons` and `public/brand` |
| Character | Calm, clear, dependable, and local |
| Voice | Short, concrete sentences. Name the action and its effect. |
| Hierarchy | One primary action; secondary controls appear when needed |
| Imagery | Real product screenshots captured from redistributable local fixtures |
| Typography | Native system fonts, including Apple, Segoe UI, PingFang SC, and Microsoft YaHei |
| Motion | Scroll-linked scenes for welcome and release introductions, elastic control feedback, and reduced-motion support |

The visual reference is Apple's restraint in hierarchy, spacing, and progressive disclosure. The implementation uses native HTML and CSS with neutral graphite surfaces and a forest-green action color; green marks actions and success rather than tinting every surface.

## Shared colors

`src/ui/theme.css` is the source of truth for every extension page, including settings and the image-access authorization page. Light and dark appearances share the same structure. Standalone pages use `src/ui/page.css` and `src/ui/page-header.ts` for the shared foundation, brand header, and language control. Page stylesheets consume the `--ch-*` variables and never define their own palette.

| Role | Light | Dark |
| --- | --- | --- |
| Canvas | `#F3F5F7` | `#30343A` |
| Surface | `#FFFFFF` | `#393E45` |
| Soft surface | `#EDF1F4` | `#424951` |
| Text | `#17212B` | `#E0E4E8` |
| Supporting text | `#5F6C78` | `#BAC3CC` |
| Hairline | `#DBE2E8` | `#535B64` |
| Action | `#1F6B4A` | `#88D5B0` |
| On action | `#F7FBF8` | `#19372B` |
| Brand header | `#18362D` | `#304B41` |
| On brand | `#F7FBF8` | `#E4EEE9` |
| Warning | `#8A5A00` | `#F5C26B` |
| Error | `#B3261E` | `#FFB4AB` |

Use the accent for actions and selected states. Separate content with space and hairlines. Round the edges of grouped preferences and reserve depth for overlays.

## Type and spacing

- Popup: 384 px wide, 20 px side padding, up to 600 px tall with internal scrolling. Use an 18 px hostname with ellipsis and the full name on hover. Keep the command full width, followed by the site switch and manual binding. Use 12 px text for utilities.
- Settings: a 212 px sidebar on the canvas and a surface-colored main area. Use a 760 px column for preferences and up to 960 px for diagnostics. At 840 px and below move navigation above the main area. Group related rows inside a 10 px radius hairline, with 19 px side padding and 50 px rows on desktop. Place the shared confidence control directly under automatic filling and dim and disable it when automatic filling is off. Keep permission problems visible and preserve disclosure state and focus on refresh.
- Setup: a full-height welcome scene followed by site access and filling preferences in one scrolling document. Setting scenes are at most 680 px wide, with 32–40 px headings and 15 px body text. Present controls directly on the page, using open rows, spacing, and hairlines. Radios and accent text identify the selected site scope. Place a quiet Back link that names its destination above each setting heading, and a centered downward scroll link after site access. Setting chapters reached through the chapter navigation do not repeat a chapter label above the heading, which already carries their name. The confidence value sits beside automatic filling with the same shared control and the same disabled state as Settings. Use a filled button for Finish setup. Welcome headings are 40–64 px. Primary controls have a minimum height of 44 px. A forest-green header (`--ch-brand`) with a light wordmark and three-part chapter navigation stay available while scrolling. Place chapter navigation below the header on narrow screens and near the bottom on desktop.
- Release introductions: a brief full-height welcome scene, a benefit overview at most 940 px wide, then complete records and Start using. Welcome headings are 40–64 px; overview headings are 30–44 px; complete notes are 13 px. A version can place its own live setting after the highlights of the installed version’s introduction only, using the shared control from `src/ui/confidence-control.ts` and saving on change. Every archived version uses the same sequence.
- Support: 860 px maximum content width, with a short author message beside a 280 px collection QR image. Stack these below 640 px; preserve the image’s white background and quiet zone in either appearance.
- Version history: left-aligned heading, flat rows, version and date beside the main change. Rows stack at 640 px.
- Page headers align with the settings column or release content. Keep the brand and language control on one row at narrow widths. Use the 64 px mark above the welcome title.
- Language controls share `src/ui/language-switch.ts` and its stylesheet. Display “中文” and “EN” side by side in a compact segmented control, with the current language highlighted and a 44 px minimum target for each button. Activate either language directly by click or keyboard, save the choice, and retain focus and the current view. Initially resolve the browser language; an explicit choice persists across pages. Settings places the control beside “语言” / “Language” in the sidebar.
- Utility icons use `src/ui/icons.css` and 44 px targets. Give icon-only controls a localized accessible name. The popup header pairs a What’s new text button with the Settings gear. The footer aligns model status and retry, Feedback, and More. Show tooltips on hover or keyboard focus; Escape dismisses them and returns focus to the summary of an open disclosure.
- Numeric versions use tabular figures. Titles wrap naturally on narrow screens. Secondary text remains readable in either appearance.

## Interaction by surface

| Surface | Structure and behavior |
| --- | --- |
| Popup | The primary action follows the detected CAPTCHA. More contains the site’s CAPTCHA type, the slider switch on supported browsers, release history with the installed version, and support. Feedback opens a blank GitHub issue; the user chooses what to share. |
| Manual binding | Introduce the task, guide one target at a time, show selected targets, then save and recognize. Provide Back, Cancel, Esc, and Move guide. |
| Recognition feedback | Position results beside the CAPTCHA or input while keeping form controls accessible. Keep status on one line. After filling, show the value and Undo when available. |
| First installation | Scroll through welcome, site access, and filling preferences. Buttons and the chapter navigation reach the same sections. Keep choices while navigating or changing language. Finish setup requests the selected permissions and saves the setup. The completion page offers local practice and optional slider settings in the same tab, with a Back action. Enabling sliders saves its own scope and leads directly to a slider completion screen. |
| Current release | Open once per update. Start with a concise welcome scene and the version’s headline, then scroll into benefits, screenshots when useful, and complete records. End with “开始使用” / “Start using”. Apply the shared sequence to each bundled release. |
| Version history | List every bundled release with date and summary. Link to its own introduction and complete records. Retain prior entries when adding a release. |
| Support | “请我喝杯咖啡” / “Buy me a coffee” opens a local page from the popup’s More menu or Settings → About. Place a native Ko-fi link beside the author’s message, opening in a new tab, and show the WeChat collection QR, scanning instructions, and image download. Use the brand accent for the Ko-fi action and a quiet secondary style for saving the image. Keep support voluntary and all features freely available. |
| Settings → Diagnostics | Show model status, retry, record count, and the scope of copying. Offer a collapsible site confidence summary when data is available. List newest first with time, site, outcome, and independent Copy actions. Expanding a row reveals the summary, available confidence, and technical fields. Keep expanded rows open during refresh. |
| Settings → Static / Sliders | Lead with website access. Show the selected-site list and let Add site reveal its form. All sites shows permission status and an Allow action when access is missing. Keep exceptions and bindings in counted disclosures. Explain slider debugging permission beside the scope choice and group the demo and guide together. Stack override form controls on narrow screens. |
| Settings → About | Show the installed version and local data with links to manage site rules, permissions and logs. Use simple rows for history and support, with separate source, privacy and license links. |
| Star reminder | Use a quiet aside above the About links with a star icon, a short reason and one GitHub action. |
| Settings guidance | The sidebar’s book icon and “入门引导” / “Getting started” open the full welcome journey. Slider settings open a dedicated slider guide with a Back to settings action. Guides launched from Settings open in a new tab. The optional slider branch within first-install setup stays in that setup tab. Keep language and guide controls available at narrow widths. |
| Navigation | “新功能” / “What’s new” remains in the popup header. “版本记录” / “Release history” is available in the popup’s More menu, Settings → About, and each release introduction. |

Historical pages describe their own version. Opening them does not change site permissions, recognition preferences, or the installed version's reminder. All release content is bundled and available offline.

## Maintaining release introductions

1. Add a dated bilingual version section to `CHANGELOG.md` for every release, including patches. Use `### 中文`, `### English`, optional `####` categories, and one bullet per user-facing change. This file supplies both the full local notes and generated GitHub Release notes. Apply the release editorial rules in `AGENTS.md` to every item.
2. Add the same version to `introductions` in `src/releases/catalog.ts`, with a concise list title, headline, summary, and the benefits worth explaining. Match the length to the change; one highlight is enough for a focused fix. Keep existing version entries accurate to their original release. Only a version users can actually install keeps its own page: fold internal iterations into the next published version instead of giving each one a page the reader would scroll past.
3. Add real screenshots only when they help explain the feature. Keep original release visuals attached to their own version.
4. Set the package version and validate catalog coverage with `npm test`. Check the current introduction, history navigation, and once-per-update behavior using the headless extension tests.

The introduction and full-notes disclosure both explain changes that help users operate the extension. Browser support and required permissions belong beside the feature they affect. Append confirmed issue references to the relevant note or highlight as `[#N](https://github.com/hongshuo-wang/local-captcha-solver/issues/N)`; local pages open these links in a separate tab. Maintenance details belong in commits and developer documentation.

## Welcome and release motion

`src/ui/scroll-journey.ts` connects native scrolling, chapter links, and active navigation. CSS view timelines reveal scenes with opacity, a short blur, and a small scale overshoot; IntersectionObserver supplies an entrance animation where view timelines are unavailable. Scrolling previews content and never grants permissions or saves preferences.

Use translucent surfaces with subtle edge highlights for the header and chapter navigation. Settings sit directly on the page and enter with their chapter. Centered scroll links use a downward caret with a short vertical response to hover or keyboard focus. State changes such as opening optional slider setup use the View Transition API with a brief fade and elastic entrance. The standard document layout remains usable when an animation API is unavailable. Respect reduced motion by presenting stable scenes and immediate navigation; keep controls readable when forced colors are enabled.

## Accessibility and feedback

- Every keyboard target has a visible forest focus ring. Use semantic links for navigation and native disclosures for expandable content. A range control also reports its value as text, so assistive technology reads the percentage and not only the position.
- Preserve the same content and reading order in light, dark, and reduced-motion modes.
- Success and copy confirmation are brief. Decisions, permission failures, and recoverable errors stay available for action.
- When a field already holds an answer, a refreshed or uncertain non-arithmetic reading replaces it directly and relies on a one-line Undo status. An empty field with a low-confidence reading still asks before guessing, and arithmetic always asks. Existing input remains protected, and the user submits the form.
- Ordinary recognition UI and release notes explain outcomes in words; diagnostic details remain in diagnostics and developer documentation.
- Verify layout at desktop and narrow widths using headless browsers with isolated profiles.
