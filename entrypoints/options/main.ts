import { createExtensionBrowserAdapter, type ExtensionBrowserStoragePermissions } from '../../src/background/extension-browser';
import { isModelStatusSnapshot, MAX_DIAGNOSTIC_LOGS, MODEL_LOGS_STORAGE_KEY, workflowMessageKey, type ModelLog, type ModelStatusSnapshot } from '../../src/background/model-status';
import { GLOBAL_HTTP_ORIGINS, IMAGE_CAPTURE_ORIGINS, originsForPage, originsForSelectedSite } from '../../src/platform/permissions';
import {
  createSettingsStore,
  isRecognitionShortcut,
  isSliderActivationPolicy,
  normalizeHostname,
  type CaptchaSettings,
  type SiteRecognitionMode,
  type SelectedSiteRule,
  type SliderActivationPolicy,
  SETTINGS_STORAGE_KEY,
} from '../../src/platform/settings-store';
import { createTranslator, resolveUiLocale, type Translator, type UiLocale } from '../../src/platform/i18n';
import { bindingAttempts, siteConfidenceDigests } from '../../src/platform/diagnostic-summary';
import { AUTO_FILL_CONFIDENCE_MIN_PERCENT } from '../../src/core/confidence-policy';
import { isBindingKind, parseBindings, type CaptchaBinding } from '../../src/platform/binding-store';
import { sendRuntimeMessage } from '../../src/platform/runtime-messaging';
import { supportsPuzzleSliders } from '../../src/platform/extension-capabilities';
import { bindLanguageSwitch, languageSwitchMarkup } from '../../src/ui/language-switch';
import { escapeHtml, markupFragment, required } from '../../src/ui/dom';
import { bindConfidenceControl, bindConfidenceDependency, confidenceControlMarkup } from '../../src/ui/confidence-control';

/** Draw one view's markup into its container without going through innerHTML. */
function markupInto(element: Element, markup: string): void {
  element.replaceChildren(markupFragment(markup));
}
import { bindingDiagnosticMessage } from '../../src/platform/binding-diagnostics';

type ViewName = 'static' | 'slider' | 'diagnostics' | 'about';
const MODEL_STATUS_POLL_INTERVAL_MS = 250;
const MODEL_STATUS_POLL_LIMIT = 64;
const MODEL_STATUS_REFRESH_MS = 500;

interface SelectedSiteAccess {
  readonly rule: SelectedSiteRule;
  readonly granted: boolean;
}

export interface OptionsBrowser extends ExtensionBrowserStoragePermissions {
  storage: ExtensionBrowserStoragePermissions['storage'] & {
    onChanged?: {
      addListener(listener: (changes: Record<string, unknown>, areaName: string) => void): void;
    };
  };
  permissions: ExtensionBrowserStoragePermissions['permissions'] & {
    contains(details: { origins?: string[]; permissions?: string[] }): Promise<boolean>;
    remove(details: { origins?: string[]; permissions?: string[] }): Promise<boolean>;
    onAdded?: { addListener(listener: () => void): void };
    onRemoved?: { addListener(listener: () => void): void };
  };
  runtime: {
    sendMessage(message: unknown): Promise<unknown>;
    getManifest(): { version: string; permissions?: readonly string[] };
    getURL(path: string): string;
  };
  tabs?: { create(details: { url: string }): Promise<unknown> };
  i18n?: { getUILanguage(): string };
}



function diagnosticNumber(value: number | undefined): string | undefined {
  return value === undefined ? undefined : String(Math.round(value * 100) / 100);
}

function diagnosticPercent(value: number | undefined): string | undefined {
  return value === undefined ? undefined : `${Math.round(value * 100)}%`;
}

function diagnosticTone(log: ModelLog): 'success' | 'warning' | 'error' | 'neutral' {
  if (log.outcome === 'failure') return 'error';
  if (log.outcome === 'skipped' || workflowMessageKey(log) === 'workflowNoField') return 'warning';
  if (log.outcome === 'success') return 'success';
  return 'neutral';
}

function diagnosticOutcomeLabel(log: ModelLog, t: Translator): string {
  if (log.outcome === 'started') return t('diagnosticStarted');
  if (log.outcome === 'failure') return t('diagnosticFailed');
  if (log.outcome === 'skipped') return t('diagnosticSkipped');
  if (log.kind === 'recognition') return t('diagnosticRecognized');
  switch (workflowMessageKey(log)) {
    case 'workflowFilled': return t('diagnosticFilled');
    case 'workflowConfirmation': return t('diagnosticConfirmation');
    case 'workflowCopied': return t('copied');
    case 'workflowNoField': return t('diagnosticNoField');
    default: return t('diagnosticDone');
  }
}

function diagnosticSummaryLine(log: ModelLog, t: Translator): string {
  const parts: string[] = [];
  const confidence = diagnosticPercent(log.confidence);
  if (confidence !== undefined) {
    const key = log.reason === 'low_confidence' ? 'diagnosticBelowThreshold'
      : log.reason === 'ambiguous_reading' ? 'diagnosticAmbiguousReading' : 'diagnosticConfidence';
    parts.push(t(key, { confidence }));
  }
  if (log.width !== undefined && log.height !== undefined) parts.push(t('diagnosticImage', { width: Math.round(log.width), height: Math.round(log.height) }));
  if (log.gapX !== undefined) parts.push(t('diagnosticGap', { x: Math.round(log.gapX) }));
  if (log.plannedDragX !== undefined) parts.push(t('diagnosticDrag', { distance: Math.round(log.plannedDragX) }));
  if (log.source) parts.push(t('diagnosticSource', { source: log.source }));
  if (log.trigger !== undefined) parts.push(t('diagnosticTrigger', { trigger: log.trigger }));
  if (parts.length === 0 && log.error !== undefined) parts.push(log.error);
  return parts.join(' · ');
}

function diagnosticRow(log: ModelLog, id: string, t: Translator, locale: UiLocale): string {
  const tone = diagnosticTone(log);
  const confidence = log.confidence === undefined ? undefined : Math.max(0, Math.min(100, Math.round(log.confidence * 100)));
  const meter = confidence === undefined ? '' : `<div class="diagnostic-meter" data-tone="${tone}" aria-hidden="true"><span style="width:${confidence}%"></span></div>`;
  const summary = diagnosticSummaryLine(log, t);
  const date = new Date(log.at);
  const workflow = workflowMessageKey(log);
  const message = log.binding ? bindingDiagnosticMessage(log.binding, locale) : workflow ? t(workflow) : log.message;
  return `<li class="diagnostic-row">
    <details>
      <summary id="${id}">
        <span class="page-icon icon-scroll-down" aria-hidden="true"></span>
        <time title="${date.toLocaleString()}">${date.toTimeString().slice(0, 8)}</time>
        <span class="diagnostic-site">${escapeHtml(log.site || message)}</span>
        <span class="diagnostic-badge" data-tone="${tone}">${diagnosticOutcomeLabel(log, t)}</span>
      </summary>
      <div class="diagnostic-details">
        <strong>${escapeHtml(message)}</strong>
        ${summary ? `<p>${escapeHtml(summary)}</p>` : ''}
        ${meter}
        <p class="diagnostic-raw">${t('diagnosticDetails')} · ${date.toLocaleString()} · ${diagnosticDetails(log)}</p>
      </div>
    </details>
    <button type="button" class="text-button" id="copy-${id}" data-copy-record aria-describedby="${id}" aria-live="polite"><span class="page-icon icon-copy" aria-hidden="true"></span>${t('copyOneDiagnostic')}</button>
  </li>`;
}

function diagnosticDetails(log: ModelLog): string {
  const common = [
    log.site,
    log.frameSite === undefined ? undefined : `frame=${log.frameSite}`,
    log.trigger,
    `result=${log.outcome}`,
    log.reason === undefined ? undefined : `reason=${log.reason}`,
    log.error === undefined ? undefined : `error=${log.error}`,
    log.confidence === undefined ? undefined : `confidence=${diagnosticPercent(log.confidence)}`,
    log.confidenceThreshold === undefined ? undefined : `threshold=${diagnosticPercent(log.confidenceThreshold)}`,
    log.match === undefined ? undefined : `match=${log.match}`,
    log.source,
    log.sourceHost,
    log.width === undefined || log.height === undefined ? undefined : `${Math.round(log.width)}×${Math.round(log.height)}`,
    log.score === undefined ? undefined : `score=${Math.round(log.score)}`,
    log.attrMatch === undefined ? undefined : `attr=${log.attrMatch}`,
    log.attrText === undefined ? undefined : `attrs=${log.attrText.slice(0, 80)}`,
    log.nearbyMatch === undefined ? undefined : `nearby=${log.nearbyMatch}`,
    log.recognizedText,
    log.fillValue,
    log.durationMs === undefined ? undefined : `${Math.round(log.durationMs)} ms`,
  ];
  if (log.kind === 'binding' && log.binding) {
    const binding = log.binding;
    const fields = [
      `attempt=${binding.attemptId}`, `kind=${binding.kind}`, `step=${binding.step}`, `event=${binding.event}`,
      binding.reason && `reason=${binding.reason}`, binding.tag && `tag=${binding.tag}`,
      binding.inputType && `type=${binding.inputType}`, binding.attributes && `attributes=${binding.attributes.join(',') || 'none'}`,
      binding.strategy && `strategy=${binding.strategy}`,
      binding.selectorAttempts === undefined ? undefined : `attempts=${binding.selectorAttempts}`,
      binding.closestMatchCount === undefined ? undefined : `matches=${binding.closestMatchCount}`,
    ];
    return [...common, ...fields].filter((value): value is string => typeof value === 'string' && value !== '').map(escapeHtml).join(' · ');
  }
  if (log.kind !== 'slider') return common.filter((value): value is string => value !== undefined && value !== '').map(escapeHtml).join(' · ');
  const fields: Array<[string, string | undefined]> = [
    ['provider', log.provider],
    ['frameSite', log.frameSite],
    ['frameId', diagnosticNumber(log.frameId)],
    ['trigger', log.trigger],
    ['attempt', log.attemptId],
    ['challenge', log.challengeId],
    ['phase', log.phase],
    ['interruptedAt', log.interruptedAt],
    ['interruptedBy', log.interruptedBy],
    ['interruptedMsAgo', diagnosticNumber(log.interruptedMsAgo)],
    ['result', log.sliderState],
    ['imageSource', log.imageSource],
    ['method', log.localizationMethod],
    ['confidence', diagnosticPercent(log.confidence)],
    ['threshold', diagnosticPercent(log.confidenceThreshold)],
    ['score', diagnosticNumber(log.localizationScore)],
    ['alternativeSource', log.alternativeImageSource],
    ['alternativeConfidence', diagnosticPercent(log.alternativeConfidence)],
    ['gapX', diagnosticNumber(log.gapX)],
    ['gapY', diagnosticNumber(log.gapY)],
    ['pressedTarget', log.pressedTarget],
    ['pressTargetEvent', log.pressTargetEvent],
    ['pressDeltaX', diagnosticNumber(log.pressDeltaX)],
    ['pressDeltaY', diagnosticNumber(log.pressDeltaY)],
    ['midPieceOffsetX', diagnosticNumber(log.midPieceOffsetX)],
    ['midHandleX', diagnosticNumber(log.midHandleX)],
    ['actualHandleX', diagnosticNumber(log.actualHandleX)],
    ['handleMovedX', diagnosticNumber(log.handleMovedX)],
    ['pieceOffsetX', diagnosticNumber(log.pieceOffsetX)],
    ['pieceOffsetY', diagnosticNumber(log.pieceOffsetY)],
    ['desiredPieceOffsetX', diagnosticNumber(log.desiredPieceOffsetX)],
    ['actualPieceOffsetX', diagnosticNumber(log.actualPieceOffsetX)],
    ['pieceErrorX', diagnosticNumber(log.pieceErrorX)],
    ['correctionX', diagnosticNumber(log.correctionX)],
    ['imageWidth', diagnosticNumber(log.imageWidth)],
    ['imageHeight', diagnosticNumber(log.imageHeight)],
    ['trackWidth', diagnosticNumber(log.trackWidth)],
    ['handleWidth', diagnosticNumber(log.handleWidth)],
    ['scaleX', diagnosticNumber(log.scaleX)],
    ['scaleY', diagnosticNumber(log.scaleY)],
    ['startX', diagnosticNumber(log.startX)],
    ['requestedEndX', diagnosticNumber(log.requestedEndX)],
    ['endX', diagnosticNumber(log.endX)],
    ['releaseX', diagnosticNumber(log.releaseX)],
    ['plannedDragX', diagnosticNumber(log.plannedDragX)],
    ['finalDragX', diagnosticNumber(log.finalDragX)],
    ['observations', log.outcomeSequence],
    ['outcomeText', log.outcomeText],
    ['reason', log.reason],
  ];
  return [...common, ...fields.map(([name, value]) => value === undefined ? undefined : `${name}=${value}`)]
    .filter((value): value is string => value !== undefined && value !== '')
    .map(escapeHtml)
    .join(' · ');
}

function parseHostname(value: string): string {
  const input = value.trim();
  if (input === '') throw new Error('empty hostname');
  const withScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(input) ? input : `https://${input}`;
  let url: URL;
  try { url = new URL(withScheme); } catch { throw new Error('invalid hostname'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('unsupported scheme');
  return normalizeHostname(url.hostname);
}

function diagnosticEnvironment() {
  const userAgent = navigator.userAgent;
  const edge = /Edg\/([\d.]+)/.exec(userAgent);
  const chrome = /Chrome\/([\d.]+)/.exec(userAgent);
  const firefox = /Firefox\/([\d.]+)/.exec(userAgent);
  const gecko = /rv:([\d.]+).*Gecko\//.exec(userAgent);
  const browser = edge ? { name: 'Microsoft Edge', version: edge[1] }
    : firefox ? { name: 'Firefox', version: firefox[1] }
      : chrome ? { name: 'Chrome', version: chrome[1] }
        : { name: 'Unknown', version: undefined };
  const engine = firefox
    ? { name: 'Gecko', version: gecko?.[1] ?? firefox[1] }
    : chrome ? { name: 'Blink', version: chrome[1] } : { name: 'Unknown', version: undefined };
  return {
    browser,
    engine,
    platform: navigator.platform,
    language: navigator.language,
    userAgent,
  };
}

function canIncludeSubdomains(hostname: string): boolean {
  return hostname.includes('.') && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) && !hostname.startsWith('[');
}

function uniqueOrigins(rules: readonly SelectedSiteRule[]): string[] {
  return [...new Set(rules.flatMap((rule) => originsForSelectedSite(rule)))];
}

function shell(locale: UiLocale, sliderSupported: boolean, t: Translator): string {
  return `<div class="settings-shell">
    <aside class="settings-sidebar">
      <a class="brand" href="#static" data-nav="static" aria-label="Captcha Helper">
        <img src="/icons/icon-48.png" width="26" height="26" alt="" />
        <strong>Captcha Helper</strong>
      </a>
      <nav class="settings-nav" aria-label="${t('navSettings')}">
        <button type="button" data-nav="static"><span class="page-icon icon-text" aria-hidden="true"></span>${t('navAccess')}</button>
        ${sliderSupported ? `<button type="button" data-nav="slider"><span class="page-icon icon-adjust" aria-hidden="true"></span>${t('navBehavior')}</button>` : ''}
        <button type="button" data-nav="diagnostics"><span class="page-icon icon-pulse" aria-hidden="true"></span>${t('navDiagnostics')}</button>
        <button type="button" data-nav="about"><span class="page-icon icon-info" aria-hidden="true"></span>${t('navAbout')}</button>
      </nav>
      <div class="sidebar-footer">
        <button type="button" class="sidebar-guide" data-open-guide="welcome" title="${t('gettingStarted')}" aria-label="${t('gettingStarted')}"><span class="page-icon icon-book" aria-hidden="true"></span><span>${t('gettingStarted')}</span></button>
        <div class="sidebar-language"><span>${t('languageHeading')}</span>${languageSwitchMarkup(locale, t)}</div>
      </div>
    </aside>
    <main class="settings-content" id="content">
      <section class="view" data-view="static"></section>
      <section class="view" data-view="slider" hidden></section>
      <section class="view" data-view="diagnostics" hidden></section>
      <section class="view" data-view="about" hidden></section>
    </main>
  </div>`;
}

function pageHeading(label: string, title: string, body: string): string {
  return `<header class="page-heading" aria-label="${label}"><h1>${title}</h1><span>${body}</span></header>`;
}

function siteList(sites: readonly SelectedSiteAccess[], t: Translator): string {
  return `<ul class="site-list">${sites.map(({ rule, granted }) => `<li><div><strong>${rule.includeSubdomains ? `*.${rule.hostname}` : rule.hostname}</strong><small data-permission="${granted ? 'granted' : 'missing'}">${granted ? t('sitePermissionGranted') : t('sitePermissionMissing')} · ${rule.includeSubdomains ? t('includesSubdomains') : t('exactHostname')}</small></div><button type="button" class="text-button" data-remove-site="${rule.hostname}" data-subdomains="${rule.includeSubdomains}" aria-label="${t('remove')} ${rule.hostname}">${t('remove')}</button></li>`).join('')}</ul>`;
}

function siteManager(scope: 'static' | 'slider', sites: string, t: Translator): string {
  return `<div class="site-manager" role="group" aria-label="${t('settingsAllowedSites')}">
    ${sites}
    <details class="settings-disclosure add-site" id="${scope}-add-site">
      <summary>${t('addSite')}</summary>
      <form class="site-form" ${scope === 'static' ? 'data-site-form' : 'data-slider-site-form'}>
        <input id="${scope}-hostname" name="hostname" aria-label="${t('addSite')}" type="text" inputmode="url" autocomplete="off" placeholder="${t('hostnamePlaceholder')}" />
        ${scope === 'static' ? `<label class="check-row"><input name="subdomains" type="checkbox" /><span>${t('includeSubdomains')}</span></label>` : ''}
        <button type="submit" class="primary-button">${t('settingsAddAndAllow')}</button>
      </form>
    </details>
  </div>`;
}

function disabledList(hosts: readonly string[], t: Translator, scope: 'site' | 'slider' = 'site'): string {
  if (hosts.length === 0) return `<p class="empty-state">${t('noDisabledSites')}</p>`;
  return `<ul class="site-list">${hosts.map((host) => `<li><strong>${host}</strong><button type="button" class="text-button" data-restore-${scope}="${host}">${t('restore')}</button></li>`).join('')}</ul>`;
}

function accessChoices(scope: 'static' | 'slider', mode: 'all' | 'selected', t: Translator, sites: readonly SelectedSiteAccess[] = []): string {
  const attribute = scope === 'static' ? 'data-mode' : 'data-slider-mode';
  const selectedStatus = sites.length ? t('selectedAccessStatus', { granted: sites.filter(site => site.granted).length, total: sites.length }) : t('settingsSelectedScope');
  return `<div class="access-choices" role="group" aria-labelledby="${scope}-access-title" ${scope === 'static' ? 'data-access-mode' : 'data-slider-access-mode'}>
    <button type="button" ${attribute}="selected" aria-pressed="${mode === 'selected'}" title="${t('settingsSelectedScope')}">${t('selectedSites')}</button>
    <button type="button" ${attribute}="all" aria-pressed="${mode === 'all'}" title="${t('settingsAllScope')}">${t('allSites')}</button>
    <small>${mode === 'selected' ? selectedStatus : t('settingsAllScope')}</small>
  </div>`;
}

function globalAccessState(scope: 'static' | 'slider', granted: boolean | undefined, t: Translator, selected = false): string {
  if (granted === undefined) return `<p class="permission-note">${t('globalPermission')} · ${t('unavailableData')}</p>`;
  if (selected && !granted) return '';
  return `<div class="access-state" data-granted="${granted}"><p><i class="status-dot" data-granted="${granted}" aria-hidden="true"></i>${selected ? t('accessRetained') : granted ? t('settingsAllGranted') : t('settingsAllMissing')}</p>
    ${granted ? (scope === 'static' ? `<button type="button" class="text-button" data-revoke-global>${t('revokeGlobal')}</button>` : '') : `<button type="button" class="primary-button" data-grant-${scope}>${t('grantAll')}</button>`}
  </div>`;
}

function siteDisclosure(id: string, title: string, count: number, body: string, content: string): string {
  return `<details class="settings-disclosure" id="${id}"><summary><span id="${id}-title">${title}</span><span class="count">${count}</span></summary><div class="disclosure-content"><p class="group-description">${body}</p>${content}</div></details>`;
}

type BindingList = readonly CaptchaBinding[] | undefined;

function bindingReplyOk(value: unknown): value is { ok: true; bindings?: unknown } {
  return typeof value === 'object' && value !== null && 'ok' in value && value.ok === true;
}

function bindingsMarkup(kind: CaptchaBinding['kind'], bindings: BindingList, t: Translator): string {
  if (!bindings) return `<p class="site-empty">${t('savedBindings')} · ${t('unavailableData')}</p>`;
  const scoped = bindings.filter((binding) => binding.kind === kind);
  const list = scoped.length === 0
    ? `<p class="site-empty">${t('noSavedBindings')}</p>`
    : `<ul class="site-list">${scoped.map((binding) => `<li><div><strong>${escapeHtml(binding.scope)}</strong><p class="inline-status error" role="status"></p></div><button type="button" class="text-button danger" data-remove-binding="${kind}" data-binding-scope="${escapeHtml(binding.scope)}">${t('remove')}</button></li>`).join('')}</ul>`;
  return siteDisclosure(`${kind}-bindings`, t('savedBindings'), scoped.length, t('savedBindingsBody'), list);
}

interface GlobalAccess { granted: boolean | undefined; capture: boolean }

function staticMarkup(settings: CaptchaSettings, access: GlobalAccess, selectedAccess: readonly SelectedSiteAccess[], bindings: BindingList, t: Translator, sliderSupported: boolean): string {
  const sites = selectedAccess.length === 0 ? `<p class="site-empty">${t('settingsAddFirstSite')}</p>` : siteList(selectedAccess, t);
  return `${pageHeading(t('navSettings'), t('navAccess'), t('settingsStaticIntro'))}
    <section class="settings-section" aria-labelledby="static-access-title">
      <h2 id="static-access-title">${t('accessHeading')}</h2>
      <div class="settings-group">
        <div class="access-controls">${accessChoices('static', settings.accessMode, t, selectedAccess)}
          ${globalAccessState('static', access.granted, t, settings.accessMode === 'selected')}
          ${access.granted && sliderSupported && settings.sliderAccessMode === 'all' ? `<p class="permission-note">${t('sharedAccess')}</p>` : ''}
          ${access.capture ? `<p class="permission-note">${t('sharedCapture')}</p>` : ''}
          <p class="inline-status" data-static-status role="status"></p>
        </div>
        ${settings.accessMode === 'selected' ? siteManager('static', sites, t) : selectedAccess.length > 0 ? siteDisclosure('static-saved', t('settingsSavedSites'), selectedAccess.length, t('settingsSavedSitesBody'), sites) : ''}
        ${siteDisclosure('static-disabled', t('disabledSites'), settings.disabledHosts.length, t('settingsDisabledStaticBody'), disabledList(settings.disabledHosts, t))}
        ${bindingsMarkup('text', bindings, t)}
      </div>
    </section>
    <section class="settings-section" aria-labelledby="static-filling-title">
      <h2 id="static-filling-title">${t('settingsFillingTitle')}</h2>
      <div class="settings-group">
        <div class="setting-list">
          ${switchControl('settings-auto-fill', settings.autoFill, t('autoFill'), t('autoFillBody'))}
          ${confidenceControl('settings-auto-fill-confidence', Math.round(settings.autoFillConfidence * 100), t)}
          ${switchControl('settings-direct-fill', settings.directFill, t('directFill'), t('directFillBody'))}
          ${switchControl('settings-copy', settings.copyOnNoField, t('copyOnNoField'), t('copyOnNoFieldBody'))}
          <label class="setting-row select-row" for="settings-shortcut"><strong>${t('shortcut')}</strong><select id="settings-shortcut" title="${t('settingsShortcutBody')}">${shortcutOptions(settings.recognitionShortcut, t)}</select></label>
        </div>
        ${siteDisclosure('static-types', t('settingsSiteTypes'), settings.siteRecognitionModes.length, t('settingsSiteTypesBody'), siteModeOverrides(settings.siteRecognitionModes, t))}
      </div>
      <p class="group-description">${t('settingsFillNote')}</p>
    </section>`;
}

function switchControl(id: string, checked: boolean, label: string, body: string): string {
  return `<label class="setting-row" title="${body}"><strong>${label}</strong><span class="switch"><input id="${id}" type="checkbox" ${checked ? 'checked' : ''} /><span aria-hidden="true"></span></span></label>`;
}

function confidenceControl(id: string, percent: number, t: Translator): string {
  return `<label class="setting-row range-row" for="${id}" title="${t('autoFillConfidenceBody')}"><strong>${t('autoFillConfidence')}</strong>${confidenceControlMarkup(id, percent)}</label>`;
}

function shortcutOptions(value: string, t: Translator): string {
  const options = [['middle', t('shortcutMiddle')], ['ctrl-click', t('shortcutCtrl')], ['alt-click', t('shortcutAlt')], ['shift-click', t('shortcutShift')]];
  return options.map(([key, label]) => `<option value="${key}" ${value === key ? 'selected' : ''}>${label}</option>`).join('');
}

function recognitionModeLabel(mode: SiteRecognitionMode, t: Translator): string {
  return mode === 'auto' ? t('modeAuto')
    : mode === 'digits' ? t('modeDigits')
      : mode === 'letters' ? t('modeLetters')
        : mode === 'alphanumeric' ? t('modeAlphanumeric')
          : t('modeArithmetic');
}

function activationPolicyLabel(policy: SliderActivationPolicy, t: Translator): string {
  return policy === 'known' ? t('activationPolicyKnown')
    : policy === 'all' ? t('activationPolicyAll')
      : t('activationPolicyNever');
}

function activationPolicyBody(policy: SliderActivationPolicy, t: Translator): string {
  return policy === 'known' ? t('activationPolicyKnownBody')
    : policy === 'all' ? t('activationPolicyAllBody')
      : t('activationPolicyNeverBody');
}

function activationOverrides(settings: CaptchaSettings, t: Translator): string {
  if (settings.sliderActivationOverrides.length === 0) return `<p class="empty-state">${t('noActivationOverrides')}</p>`;
  return `<ul class="site-list">${settings.sliderActivationOverrides.map((entry) => `<li><div><strong>${entry.hostname}</strong><small>${activationPolicyLabel(entry.policy, t)}</small></div><button type="button" class="text-button" data-remove-activation-override="${entry.hostname}">${t('restore')}</button></li>`).join('')}</ul>`;
}

function activationBlockedHosts(settings: CaptchaSettings, t: Translator): string {
  if (settings.sliderActivationBlockedHosts.length === 0) return `<p class="empty-state">${t('noDisabledSites')}</p>`;
  return `<ul class="site-list">${settings.sliderActivationBlockedHosts.map((host) => `<li><div><strong>${host}</strong></div><button type="button" class="text-button" data-unblock-activation="${host}">${t('activationUnblock')}</button></li>`).join('')}</ul>`;
}

function siteModeOverrides(overrides: CaptchaSettings['siteRecognitionModes'], t: Translator): string {
  if (overrides.length === 0) return `<p class="empty-state">${t('noSiteModeOverrides')}</p>`;
  return `<ul class="site-list">${overrides.map((entry) => `<li><div><strong>${entry.hostname}</strong><small>${recognitionModeLabel(entry.mode, t)}</small></div><button type="button" class="text-button" data-restore-mode="${entry.hostname}">${t('restoreAutomatic')}</button></li>`).join('')}</ul>`;
}

function sliderMarkup(settings: CaptchaSettings, globalGranted: boolean | undefined, debuggerGranted: boolean, bindings: BindingList, t: Translator): string {
  const sliderSites = settings.sliderEnabledHosts.length === 0
    ? `<p class="site-empty">${t('settingsAddFirstSite')}</p>`
    : `<ul class="site-list">${settings.sliderEnabledHosts.map((host) => `<li><div><strong>${host}</strong><small>${t('sliderSiteEnabled')}</small></div><button type="button" class="text-button danger" data-remove-slider="${host}">${t('remove')}</button></li>`).join('')}</ul>`;
  return `${pageHeading(t('navSettings'), `${t('navBehavior')} <span class="feature-label">Beta</span>`, t('settingsSliderIntro'))}
    <section class="settings-section" aria-labelledby="slider-access-title">
      <h2 id="slider-access-title">${t('accessHeading')}</h2>
      <div class="settings-group">
        <div class="access-controls">${accessChoices('slider', settings.sliderAccessMode, t)}
          <p class="permission-note${debuggerGranted ? '' : ' permission-missing'}"><span class="page-icon icon-shield" aria-hidden="true"></span>${debuggerGranted ? t('settingsSliderPermission') : t('sliderPermissionRequired')}</p>
          ${settings.sliderAccessMode === 'all' ? globalAccessState('slider', globalGranted, t) : ''}
          <p class="inline-status" data-slider-settings-status role="status"></p>
        </div>
        ${settings.sliderAccessMode === 'selected' ? siteManager('slider', sliderSites, t) : ''}
        ${siteDisclosure('slider-disabled', t('disabledSites'), settings.sliderDisabledHosts.length, t('settingsDisabledSliderBody'), disabledList(settings.sliderDisabledHosts, t, 'slider'))}
        ${bindingsMarkup('slider', bindings, t)}
      </div>
    </section>
    <section class="settings-section" aria-labelledby="slider-activation-title">
      <h2 id="slider-activation-title">${t('activationHeading')}</h2>
      <div class="settings-group">
        <div class="setting-list activation-policy">
          <p class="group-description">${t('activationBody')}</p>
          <label class="setting-row select-row" for="settings-slider-activation"><span><strong>${t('activationPolicyLabel')}</strong><small>${activationPolicyBody(settings.sliderActivationPolicy, t)}</small></span><select id="settings-slider-activation">${(['known', 'all', 'never'] as const).map((policy) => `<option value="${policy}" ${settings.sliderActivationPolicy === policy ? 'selected' : ''}>${activationPolicyLabel(policy, t)}</option>`).join('')}</select></label>
        </div>
        ${siteDisclosure('slider-activation-overrides', t('activationOverridesTitle'), settings.sliderActivationOverrides.length, t('activationOverridesBody'), `<form class="site-form override-form" data-activation-override-form><label><span>${t('addSite')}</span><input id="activation-hostname" name="hostname" type="text" inputmode="url" autocomplete="off" placeholder="${t('hostnamePlaceholder')}" /></label><label><span>${t('activationPolicyLabel')}</span><select name="policy">${(['known', 'all', 'never'] as const).map((policy) => `<option value="${policy}">${activationPolicyLabel(policy, t)}</option>`).join('')}</select></label><button type="submit" class="primary-button">${t('activationSetOverride')}</button></form>${activationOverrides(settings, t)}`)}
        ${siteDisclosure('slider-activation-blocked', t('activationBlockedTitle'), settings.sliderActivationBlockedHosts.length, t('activationBlockedBody'), activationBlockedHosts(settings, t))}
      </div>
    </section>
    <section class="settings-section" aria-labelledby="slider-try-title">
      <h2 id="slider-try-title">${t('settingsSliderTry')}</h2>
      <div class="settings-group settings-help">
        <h3>${t('settingsSliderDemoTitle')}</h3><p>${t('settingsSliderDemoBody')}</p><div class="help-actions"><button type="button" class="secondary-button" data-open-geetest>${t('openGeeTestDemo')}<span class="page-icon icon-arrow-up-right" aria-hidden="true"></span></button><button type="button" class="text-button" data-open-guide="slider"><span class="page-icon icon-book" aria-hidden="true"></span>${t('sliderGuide')}</button></div>
      </div>
    </section>`;
}

function diagnosticsMarkup(snapshot: ModelStatusSnapshot | undefined, autoFillConfidence: number, t: Translator, locale: UiLocale): string {
  const logs = snapshot?.logs ?? [];
  const digests = siteConfidenceDigests(logs, autoFillConfidence);
  const modelMessage = !snapshot ? t('modelStatusUnavailable') : t(({
    ready: 'modelReady', loading: 'modelStarting', error: 'modelUnavailable',
  } as const)[snapshot.status]);
  const percent = (value: number): string => `${Math.round(value * 100)}%`;
  // Number simultaneous events oldest first so new arrivals don't change the existing row IDs.
  const occurrences = new Map<number, number>();
  const rows = logs.map(log => {
    const occurrence = (occurrences.get(log.at) ?? 0) + 1;
    occurrences.set(log.at, occurrence);
    return diagnosticRow(log, `diagnostic-${log.at}-${occurrence}`, t, locale);
  }).reverse().join('');
  const digestsMarkup = digests.length === 0 ? '' : `<details class="diagnostic-digest">
    <summary id="diagnostic-digest-title"><span class="page-icon icon-scroll-down" aria-hidden="true"></span>${t('diagnosticDigestTitle')}</summary>
    <ul>${digests.map((digest) => `<li><strong>${escapeHtml(digest.site)}</strong><small>${t('diagnosticDigestLine', {
      lowest: percent(digest.minimum), highest: percent(digest.maximum), latest: percent(digest.latest),
      below: digest.belowThreshold, total: digest.samples,
    })}</small></li>`).join('')}</ul>
    <p>${t('diagnosticDigestHint')} ${t('diagnosticDigestFloor', { minimum: percent(AUTO_FILL_CONFIDENCE_MIN_PERCENT / 100) })}</p>
  </details>`;
  const empty = `<div class="diagnostics-empty">
    <span class="empty-mark" aria-hidden="true"><span class="page-icon icon-info"></span></span>
    <div><strong>${t('noDiagnostics')}</strong><p>${t('diagnosticEmpty', { limit: MAX_DIAGNOSTIC_LOGS })}</p><a class="text-button" href="#static">${t('diagnosticAccess')}</a></div>
  </div>`;
  return `<header class="page-heading diagnostics-heading">
      <h1>${t('diagnosticsHeading')}</h1>
      <div class="diagnostic-actions">
        <button type="button" class="secondary-button" data-copy-diagnostics aria-describedby="diagnostic-count diagnostic-scope" aria-live="polite"><span class="page-icon icon-copy" aria-hidden="true"></span>${t('copyDiagnostics')}</button>
        <button type="button" class="secondary-button" data-clear-diagnostics aria-live="polite">${t('clearDiagnostics')}</button>
      </div>
    </header>
    <p data-diagnostic-storage role="status">${snapshot?.diagnosticStorage === 'error' ? t('diagnosticStorageFailed') : snapshot?.diagnosticStorage === 'pending' ? t('diagnosticStoragePending') : ''}</p>
    <div class="diagnostics-summary">
      <div role="status"><span class="model-state" data-state="${snapshot?.status ?? 'error'}"></span><div><strong id="diagnostic-model">${modelMessage}</strong>${snapshot?.status === 'loading' ? `<progress aria-labelledby="diagnostic-model" value="${snapshot.progress}" max="100"></progress>` : ''}</div></div>
      <button type="button" class="text-button" data-retry-model>${t('retryModel')}</button>
      <span id="diagnostic-count">${snapshot ? t('diagnosticCount', { count: logs.length }) : ''}</span>
    </div>
    <p id="diagnostic-scope">${t('diagnosticScope')}</p>
    <div data-diagnostic-records>
      ${digestsMarkup}
      <section class="diagnostic-stream">${!snapshot ? '' : logs.length === 0 ? empty : `<ol>${rows}</ol>`}</section>
    </div>
    `;
}

function localDataMarkup(settings: CaptchaSettings, bindings: BindingList, logCount: number | undefined, sliderSupported: boolean, t: Translator): string {
  const row = (view: ViewName, label: string, detail: string, action: string) => `<div class="setting-row"><div><strong>${label}</strong><p>${detail}</p></div><a class="text-button" href="#${view}">${action}</a></div>`;
  const sites = (kind: CaptchaBinding['kind'], rules: number) => t('localSites', {
    sites: rules, bindings: bindings?.filter(binding => binding.kind === kind).length ?? t('unavailableData'),
  });
  return `<section class="settings-section" aria-labelledby="local-data"><h2 id="local-data">${t('localData')}</h2>
    <div class="settings-group setting-list">
      ${row('static', t('navAccess'), sites('text', settings.selectedSites.length + settings.disabledHosts.length + settings.siteRecognitionModes.length), t('navSettings'))}
      ${sliderSupported ? row('slider', t('navBehavior'), sites('slider', settings.sliderEnabledHosts.length + settings.sliderDisabledHosts.length + settings.sliderActivationOverrides.length + settings.sliderActivationBlockedHosts.length), t('navSettings')) : ''}
      <p class="group-description">${t('localRules')}</p>
      ${row('diagnostics', logCount === undefined ? `${t('navDiagnostics')} · ${t('unavailableData')}` : t('localLogs', { count: logCount }), t('localLogsBody'), t('navDiagnostics'))}
      ${row('static', t('globalPermission'), t('localPermissions'), t('diagnosticAccess'))}
    </div></section>`;
}

function aboutMarkup(version: string, t: Translator, locale: UiLocale, localData: string): string {
  const words = (cn: string, en: string) => locale === 'zh_CN' ? cn : en;
  const starPrompt = `<aside class="star-prompt" data-star-prompt>
        <span class="star-prompt-mark" aria-hidden="true"><span class="page-icon icon-star"></span></span>
        <div class="star-prompt-copy"><strong>${t('starHeading')}</strong><p>${t('starBody')}</p><small>${t('starThanks')}</small></div>
        <div class="star-prompt-actions"><a class="star-prompt-link" href="https://github.com/hongshuo-wang/local-captcha-solver" target="_blank" rel="noopener noreferrer">${t('starAction')}<span class="page-icon icon-arrow-up-right" aria-hidden="true"></span></a></div>
      </aside>`;
  return `${pageHeading(t('navAbout'), t('aboutHeading'), t('aboutBody'))}
    <section class="content-section about-section">
      <div class="about-brand"><img src="/brand/captcha-helper.svg" alt="Captcha Helper" /><div><strong>Captcha Helper</strong><span>${t('localBadge')}</span></div></div>
      <dl><div><dt>${t('version')}</dt><dd>${version}</dd></div><div><dt>${t('developer')}</dt><dd>Hongshuo Wang</dd></div></dl>
      ${localData}
      ${starPrompt}
      <nav class="about-actions" aria-label="${words('版本与支持', 'Releases and support')}">
        <a class="about-resource" href="onboarding.html?flow=history" target="_blank" rel="noopener noreferrer"><span class="resource-icon"><span class="page-icon icon-history" aria-hidden="true"></span></span><span class="resource-copy"><strong>${words('版本记录', 'Release history')}</strong><small>${words('回看每个版本的介绍与更新', 'Explore every release and its changes.')}</small></span><span class="page-icon icon-arrow-up-right" aria-hidden="true"></span></a>
        <a class="about-resource" href="support.html" target="_blank" rel="noopener noreferrer"><span class="resource-icon"><span class="page-icon icon-coffee" aria-hidden="true"></span></span><span class="resource-copy"><strong>${words('请我喝杯咖啡', 'Buy me a coffee')}</strong><small>${words('通过微信或 Ko-fi 支持开发', 'Support the project with WeChat or Ko-fi.')}</small></span><span class="page-icon icon-arrow-up-right" aria-hidden="true"></span></a>
      </nav>
      <nav class="about-project-links" aria-label="${words('项目资料', 'Project information')}">
        <a href="https://github.com/hongshuo-wang/local-captcha-solver" target="_blank" rel="noopener noreferrer"><span class="page-icon icon-github" aria-hidden="true"></span>${t('sourceCode')}</a>
        <a href="https://github.com/hongshuo-wang/local-captcha-solver/blob/main/PRIVACY.md" target="_blank" rel="noopener noreferrer"><span class="page-icon icon-shield" aria-hidden="true"></span>${t('privacy')}</a>
        <a href="https://github.com/hongshuo-wang/local-captcha-solver/blob/main/LICENSE" target="_blank" rel="noopener noreferrer"><span class="page-icon icon-file" aria-hidden="true"></span>${t('license')}</a>
      </nav>
    </section>`;
}

export async function startOptions(
  root: HTMLElement,
  extension: OptionsBrowser,
  navigate: (url: string) => void = (url) => window.location.assign(url),
): Promise<void> {
  const settingsStore = createSettingsStore(createExtensionBrowserAdapter(extension));
  const sliderSupported = supportsPuzzleSliders(extension.runtime.getManifest());
  let settings = await settingsStore.read();
  let locale: UiLocale = resolveUiLocale(settings.interfaceLocale, extension.i18n?.getUILanguage() ?? navigator.language);
  let t = createTranslator(locale);
  let snapshot: ModelStatusSnapshot | undefined;
  let renderGeneration = 0;
  const disclosureState = new Map<string, boolean>();
  let modelRefreshTimer: ReturnType<typeof setTimeout> | undefined;
  const readModelStatus = async (): Promise<ModelStatusSnapshot | undefined> => {
    const response = await extension.runtime.sendMessage({ type: 'captcha:get-model-status' }).catch(() => undefined);
    return isModelStatusSnapshot(response) ? response : undefined;
  };

  const reconcile = async (): Promise<void> => { await extension.runtime.sendMessage({ type: 'captcha:reconcile-access' }); };
  const readGlobal = async (): Promise<GlobalAccess> => {
    const [web, capture] = await Promise.all([GLOBAL_HTTP_ORIGINS, IMAGE_CAPTURE_ORIGINS].map(origins =>
      extension.permissions.contains({ origins: [...origins] }).catch(() => undefined)));
    return { granted: web || capture ? true : web === false && capture === false ? false : undefined, capture: capture === true };
  };
  const readBindings = async (): Promise<BindingList> => {
    const response = await extension.runtime.sendMessage({ type: 'captcha:list-bindings' }).catch(() => undefined);
    return bindingReplyOk(response) && Array.isArray(response.bindings) ? parseBindings(response.bindings) : undefined;
  };
  const currentView = (): ViewName => {
    const hash = location.hash.replace('#', '');
    if (sliderSupported && (hash === 'behavior' || hash === 'slider')) return 'slider';
    if (hash === 'diagnostics' || hash === 'about') return hash;
    return 'static';
  };
  const setInlineStatus = (selector: string, message: string, error = false): void => {
    const element = root.querySelector<HTMLElement>(selector);
    if (element === null) return;
    element.textContent = message;
    element.classList.toggle('error', error);
  };

  const diagnosticsFragment = (): DocumentFragment => {
    const fragment = markupFragment(diagnosticsMarkup(snapshot, settings.autoFillConfidence, t, locale));
    root.querySelectorAll('[data-diagnostic-records] details[open] > summary').forEach(summary => {
      fragment.getElementById(summary.id)?.closest('details')?.setAttribute('open', '');
    });
    return fragment;
  };

  const show = async (view: ViewName): Promise<void> => {
    const generation = ++renderGeneration;
    if (modelRefreshTimer !== undefined) clearTimeout(modelRefreshTimer);
    settings = await settingsStore.read();
    locale = resolveUiLocale(settings.interfaceLocale, extension.i18n?.getUILanguage() ?? navigator.language);
    t = createTranslator(locale);
    document.documentElement.lang = locale === 'zh_CN' ? 'zh-CN' : 'en';
    if (view === 'diagnostics' || view === 'about') snapshot = await readModelStatus();
    const access = await readGlobal();
    const debuggerGranted = sliderSupported && await extension.permissions.contains({ permissions: ['debugger'] }).catch(() => false);
    const selectedAccess = await Promise.all(settings.selectedSites.map(async (rule): Promise<SelectedSiteAccess> => ({
      rule,
      granted: await extension.permissions.contains({ origins: [...originsForSelectedSite(rule)] }).catch(() => false),
    })));
    const bindings = await readBindings();
    if (generation !== renderGeneration) return;
    root.querySelectorAll<HTMLDetailsElement>('.settings-disclosure').forEach((details) => disclosureState.set(details.id, details.open));
    const focused = document.activeElement as HTMLElement | null;
    let focusSelector: string | undefined;
    if (focused && root.contains(focused)) {
      if (focused.id) focusSelector = `#${CSS.escape(focused.id)}`;
      else if (focused.matches('.settings-disclosure > summary')) focusSelector = `#${focused.parentElement!.id} > summary`;
      else {
        const attribute = ['data-language', 'data-mode', 'data-slider-mode'].find((name) => focused.hasAttribute(name));
        if (attribute) focusSelector = `[${attribute}="${focused.getAttribute(attribute)}"]`;
      }
    }
    const diagnostics = diagnosticsFragment();
    root.replaceChildren(markupFragment(shell(locale, sliderSupported, t)));
    markupInto(required<HTMLElement>(root, '[data-view="static"]'), staticMarkup(settings, access, selectedAccess, bindings, t, sliderSupported));
    markupInto(required<HTMLElement>(root, '[data-view="slider"]'), sliderSupported ? sliderMarkup(settings, access.granted, debuggerGranted, bindings, t) : '');
    required(root, '[data-view="diagnostics"]').replaceChildren(diagnostics);
    const localData = localDataMarkup(settings, bindings, snapshot?.logs.length, sliderSupported, t);
    markupInto(required<HTMLElement>(root, '[data-view="about"]'), aboutMarkup(extension.runtime.getManifest().version, t, locale, localData));
    root.querySelectorAll<HTMLElement>('[data-view]').forEach((element) => { element.hidden = element.dataset.view !== view; });
    root.querySelectorAll<HTMLElement>('[data-nav]').forEach((control) => control.setAttribute('aria-current', control.dataset.nav === view ? 'page' : 'false'));
    wire(view, access);
    root.querySelectorAll<HTMLDetailsElement>('.settings-disclosure').forEach((details) => { details.open = disclosureState.get(details.id) ?? false; });
    if (focusSelector) {
      const control = root.querySelector<HTMLElement>(focusSelector);
      if (control?.closest('[hidden]') === null) control.focus({ preventScroll: true });
    }
    if (view === 'diagnostics') {
      modelRefreshTimer = setTimeout(() => { void refreshDiagnostics(); }, MODEL_STATUS_REFRESH_MS);
    }
  };

  const selectMode = async (mode: 'all' | 'selected'): Promise<void> => {
    if (mode === 'all') {
      const granted = await extension.permissions.request({ origins: [...GLOBAL_HTTP_ORIGINS] });
      if (!granted) { setInlineStatus('[data-static-status]', t('settingsAllDenied'), true); return; }
      await settingsStore.setAccessMode('all');
    } else {
      await settingsStore.setAccessMode('selected');
      const current = await settingsStore.read();
      if (!sliderSupported || current.sliderAccessMode !== 'all') {
        await extension.permissions.remove({ origins: [...GLOBAL_HTTP_ORIGINS] }).catch(() => false);
        const origins = uniqueOrigins(current.selectedSites);
        if (origins.length > 0) await extension.permissions.request({ origins }).catch(() => false);
      }
    }
    await reconcile();
    await show('static');
  };

  const enableSliderSite = async (hostname: string): Promise<void> => {
    const granted = await extension.permissions.request({ origins: [`http://${hostname}/*`, `https://${hostname}/*`] });
    if (!granted) { setInlineStatus('[data-slider-settings-status]', t('permissionRequestFailed'), true); return; }
    await settingsStore.setSliderEnabled(hostname, true);
    await reconcile();
    await show('slider');
  };

  const wireRecordCopies = (logs: readonly ModelLog[]): void => {
    root.querySelectorAll<HTMLButtonElement>('[data-copy-record]').forEach((button, index) => {
      const record = logs.at(-1 - index);
      if (!record) return;
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          await navigator.clipboard.writeText(JSON.stringify(record, null, 2));
          button.textContent = t('copied');
        } catch { button.textContent = t('copyFailed'); }
        finally { button.disabled = false; }
      });
    });
  };

  const wire = (view: ViewName, access: GlobalAccess): void => {
    wireRecordCopies(snapshot?.logs ?? []);
    root.querySelectorAll<HTMLButtonElement>('[data-remove-binding]').forEach((button) => button.addEventListener('click', async () => {
      const kind = button.dataset.removeBinding;
      if (!isBindingKind(kind)) return;
      const scope = button.dataset.bindingScope ?? '';
      const status = required(button.closest('li')!, '[role="status"]');
      status.textContent = '';
      button.disabled = true;
      const reply = await extension.runtime.sendMessage({ type: 'captcha:remove-binding', kind, scope }).catch(() => undefined);
      if (!root.contains(button)) return;
      if (bindingReplyOk(reply)) return show(view);
      status.textContent = t('bindingRemoveFailed');
      button.textContent = t('retryRemove');
      button.disabled = false;
    }));
    root.querySelectorAll<HTMLElement>('[data-nav]').forEach((control) => control.addEventListener('click', (event) => {
      event.preventDefault();
      const next = control.dataset.nav as ViewName;
      location.hash = next;
      void show(next);
    }));
    root.querySelectorAll<HTMLButtonElement>('[data-open-guide]').forEach((button) => button.addEventListener('click', () => {
      const url = extension.runtime.getURL(button.dataset.openGuide === 'slider'
        ? 'onboarding.html?flow=slider'
        : 'onboarding.html?flow=welcome');
      if (extension.tabs) void extension.tabs.create({ url });
      else navigate(url);
    }));
    root.querySelector<HTMLButtonElement>('[data-open-geetest]')?.addEventListener('click', () => {
      const url = 'https://2captcha.com/demo/geetest';
      if (extension.tabs) void extension.tabs.create({ url });
      else navigate(url);
    });
    root.querySelectorAll<HTMLButtonElement>('[data-mode], [data-grant-static]').forEach((button) => button.addEventListener('click', () => { void selectMode((button.dataset.mode ?? 'all') as 'all' | 'selected'); }));
    root.querySelector<HTMLInputElement>('#settings-auto-fill')?.addEventListener('change', (event) => { void settingsStore.setAutoFill((event.currentTarget as HTMLInputElement).checked); });
    bindConfidenceControl(root, 'settings-auto-fill-confidence', (percent) => { void settingsStore.setAutoFillConfidence(percent / 100); });
    bindConfidenceDependency(root, 'settings-auto-fill', 'settings-auto-fill-confidence');
    root.querySelector<HTMLInputElement>('#settings-direct-fill')?.addEventListener('change', (event) => { void settingsStore.setDirectFill((event.currentTarget as HTMLInputElement).checked); });
    root.querySelector<HTMLInputElement>('#settings-copy')?.addEventListener('change', (event) => { void settingsStore.setCopyOnNoField((event.currentTarget as HTMLInputElement).checked); });
    root.querySelector<HTMLSelectElement>('#settings-shortcut')?.addEventListener('change', (event) => {
      const value = (event.currentTarget as HTMLSelectElement).value;
      if (isRecognitionShortcut(value)) void settingsStore.setRecognitionShortcut(value);
    });
    root.querySelectorAll<HTMLButtonElement>('[data-restore-mode]').forEach((button) => button.addEventListener('click', () => {
      void settingsStore.setSiteRecognitionMode(button.dataset.restoreMode!, 'auto').then(() => show(view));
    }));
    root.querySelectorAll<HTMLButtonElement>('[data-remove-slider]').forEach((button) => button.addEventListener('click', () => {
      void settingsStore.setSliderEnabled(button.dataset.removeSlider!, false).then(() => show(view));
    }));
    root.querySelectorAll<HTMLButtonElement>('[data-restore-slider]').forEach((button) => button.addEventListener('click', () => {
      void enableSliderSite(button.dataset.restoreSlider!);
    }));
    root.querySelectorAll<HTMLButtonElement>('[data-slider-mode], [data-grant-slider]').forEach((button) => button.addEventListener('click', () => {
      void (async () => {
        const mode = (button.dataset.sliderMode ?? 'all') as 'all' | 'selected';
        if (mode === 'all') {
          const granted = await extension.permissions.request({ origins: [...GLOBAL_HTTP_ORIGINS] });
          if (!granted) { setInlineStatus('[data-slider-settings-status]', t('settingsAllDenied'), true); return; }
        } else {
          const current = await settingsStore.read();
          if (current.accessMode !== 'all') await extension.permissions.remove({ origins: [...GLOBAL_HTTP_ORIGINS] }).catch(() => false);
        }
        await settingsStore.setSliderAccessMode(mode);
        await reconcile();
        await show('slider');
      })();
    }));
    root.querySelector<HTMLFormElement>('[data-slider-site-form]')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const form = event.currentTarget as HTMLFormElement;
      const input = required<HTMLInputElement>(form, 'input[name="hostname"]');
      void (async () => {
        let hostname: string;
        try { hostname = parseHostname(input.value); } catch { setInlineStatus('[data-slider-settings-status]', t('invalidHostname'), true); return; }
        await enableSliderSite(hostname);
      })();
    });
    root.querySelector<HTMLSelectElement>('#settings-slider-activation')?.addEventListener('change', (event) => {
      const value = (event.currentTarget as HTMLSelectElement).value;
      if (isSliderActivationPolicy(value)) void settingsStore.setSliderActivationPolicy(value).then(() => show(view));
    });
    root.querySelector<HTMLFormElement>('[data-activation-override-form]')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const form = event.currentTarget as HTMLFormElement;
      const input = required<HTMLInputElement>(form, 'input[name="hostname"]');
      const policyInput = required<HTMLSelectElement>(form, 'select[name="policy"]');
      void (async () => {
        let hostname: string;
        try { hostname = parseHostname(input.value); } catch { setInlineStatus('[data-slider-settings-status]', t('invalidHostname'), true); return; }
        if (!isSliderActivationPolicy(policyInput.value)) return;
        await settingsStore.setSliderActivationOverride(hostname, policyInput.value);
        await show(view);
      })();
    });
    root.querySelectorAll<HTMLButtonElement>('[data-remove-activation-override]').forEach((button) => button.addEventListener('click', () => {
      void settingsStore.setSliderActivationOverride(button.dataset.removeActivationOverride!, 'default').then(() => show(view));
    }));
    root.querySelectorAll<HTMLButtonElement>('[data-unblock-activation]').forEach((button) => button.addEventListener('click', () => {
      void settingsStore.unblockSliderActivation(button.dataset.unblockActivation!).then(() => show(view));
    }));
    bindLanguageSwitch(root, async (value) => {
      await settingsStore.setInterfaceLocale(value);
      await show(currentView());
    });
    const revoke = root.querySelector<HTMLButtonElement>('[data-revoke-global]');
    revoke?.addEventListener('click', async () => {
      revoke.disabled = true;
      const origins = access.capture ? [...GLOBAL_HTTP_ORIGINS, ...IMAGE_CAPTURE_ORIGINS] : [...GLOBAL_HTTP_ORIGINS];
      await extension.permissions.remove({ origins }).catch(() => false);
      await reconcile().catch(() => undefined);
      if (currentView() !== 'static') return;
      await show('static');
      if (root.querySelector('[data-revoke-global]')) setInlineStatus('[data-static-status]', t('revokeFailed'), true);
    });
    root.querySelector<HTMLFormElement>('[data-site-form]')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const form = event.currentTarget as HTMLFormElement;
      const input = required<HTMLInputElement>(form, 'input[name="hostname"]');
      const include = required<HTMLInputElement>(form, 'input[name="subdomains"]');
      void (async () => {
        let hostname: string;
        try { hostname = parseHostname(input.value); } catch { setInlineStatus('[data-static-status]', t('invalidHostname'), true); return; }
        const rule = { hostname, includeSubdomains: include.checked && canIncludeSubdomains(hostname) };
        const granted = await extension.permissions.request({ origins: [...originsForSelectedSite(rule)] });
        if (!granted) { setInlineStatus('[data-static-status]', t('permissionRequestFailed'), true); return; }
        await settingsStore.addSelectedSite(rule);
        await reconcile();
        await show('static');
      })();
    });
    root.querySelectorAll<HTMLButtonElement>('[data-remove-site]').forEach((button) => button.addEventListener('click', () => {
      const rule = { hostname: button.dataset.removeSite!, includeSubdomains: button.dataset.subdomains === 'true' };
      void settingsStore.removeSelectedSite(rule).then(() => extension.permissions.remove({ origins: [...originsForSelectedSite(rule)] })).then(reconcile).then(() => show('static'));
    }));
    root.querySelectorAll<HTMLButtonElement>('[data-restore-site]').forEach((button) => button.addEventListener('click', () => {
      void (async () => {
        const pageUrl = `https://${button.dataset.restoreSite}/`;
        const current = await settingsStore.read();
        if (current.accessMode === 'selected' && !await extension.permissions.request({ origins: [...originsForPage(pageUrl)] })) return;
        await settingsStore.enable(button.dataset.restoreSite!);
        await reconcile();
        await show('static');
      })();
    }));
    root.querySelector<HTMLButtonElement>('[data-dismiss-star-prompt]')?.addEventListener('click', (event) => {
      const button = event.currentTarget as HTMLButtonElement;
      button.disabled = true;
      void settingsStore.setStarPromptDismissed(true).then(() => show('about')).catch(() => { button.disabled = false; });
    });
    root.querySelector<HTMLButtonElement>('[data-retry-model]')?.addEventListener('click', (event) => {
      const button = event.currentTarget as HTMLButtonElement;
      void (async () => {
        button.disabled = true;
        button.textContent = t('retryingModel');
        const state = root.querySelector<HTMLElement>('.model-state');
        const message = root.querySelector<HTMLElement>('.diagnostics-summary strong');
        if (state !== null) state.dataset.state = 'loading';
        if (message !== null) message.textContent = t('modelLoading');
        try {
          const reply = await extension.runtime.sendMessage({ type: 'captcha:retry-model-warmup' });
          snapshot = isModelStatusSnapshot(reply) ? reply : undefined;
          for (let attempt = 0; snapshot?.status === 'loading' && attempt < MODEL_STATUS_POLL_LIMIT; attempt += 1) {
            await new Promise((resolve) => setTimeout(resolve, MODEL_STATUS_POLL_INTERVAL_MS));
            snapshot = await readModelStatus();
          }
          if (snapshot === undefined) {
            snapshot = { status: 'error', progress: 0, message: t('modelStatusUnavailable'), logs: [] };
          }
        } catch {
          snapshot = { status: 'error', progress: 0, message: t('modelStatusUnavailable'), logs: snapshot?.logs ?? [] };
        }
        await show('diagnostics');
      })();
    });
    root.querySelector<HTMLButtonElement>('[data-clear-diagnostics]')?.addEventListener('click', (event) => {
      const button = event.currentTarget as HTMLButtonElement;
      void (async () => {
        button.disabled = true;
        try {
          const response = await extension.runtime.sendMessage({ type: 'captcha:clear-diagnostics' });
          if (typeof response !== 'object' || response === null || !('cleared' in response) || response.cleared !== true || !('snapshot' in response) || !isModelStatusSnapshot(response.snapshot)) throw new Error('clear rejected');
          snapshot = response.snapshot;
          await show('diagnostics');
        } catch {
          button.disabled = false;
          button.textContent = t('clearDiagnosticsFailed');
        }
      })();
    });
    root.querySelector<HTMLButtonElement>('[data-copy-diagnostics]')?.addEventListener('click', (event) => {
      const button = event.currentTarget as HTMLButtonElement;
      button.disabled = true;
      void (async () => {
        try {
          const latest = await readModelStatus();
          if (!latest) throw new Error('Diagnostic snapshot unavailable');
          const report = {
            formatVersion: 1,
            retention: { limit: MAX_DIAGNOSTIC_LOGS, count: latest.logs.length, oldestAt: latest.logs[0]?.at, newestAt: latest.logs.at(-1)?.at },
            extension: { name: 'Captcha Helper', version: extension.runtime.getManifest().version },
            environment: diagnosticEnvironment(),
            interfaceLocale: locale,
            generatedAt: new Date().toISOString(),
            ...latest,
            bindingAttempts: bindingAttempts(latest.logs),
          };
          await navigator.clipboard.writeText(`\`\`\`json\n${JSON.stringify(report, null, 2)}\n\`\`\``);
          button.textContent = t('copied');
        } catch { button.textContent = t('copyFailed'); }
        finally { button.disabled = false; }
      })();
    });
  };

  const refreshDiagnostics = async (): Promise<void> => {
    if (currentView() !== 'diagnostics' || !root.isConnected) return;
    if (modelRefreshTimer !== undefined) clearTimeout(modelRefreshTimer);
    const generation = renderGeneration;
    const latest = await readModelStatus();
    if (generation !== renderGeneration || currentView() !== 'diagnostics' || !root.isConnected) return;
    if (latest) {
      const changed = JSON.stringify(snapshot) !== JSON.stringify(latest);
      snapshot = latest;
      if (changed) {
        const template = diagnosticsFragment();
        const focused = document.activeElement;
        const focusId = focused?.closest('[data-diagnostic-records]') && root.contains(focused) ? focused.id : undefined;
        const scrollTop = required(root, '.diagnostic-stream').scrollTop;
        for (const selector of ['[data-diagnostic-records]', '.diagnostics-summary > div:first-child', '#diagnostic-count', '[data-diagnostic-storage]']) {
          required(root, selector).replaceWith(required(template, selector));
        }
        required(root, '.diagnostic-stream').scrollTop = scrollTop;
        wireRecordCopies(latest.logs);
        if (focusId) document.getElementById(focusId)?.focus({ preventScroll: true });
      }
    }
    modelRefreshTimer = setTimeout(() => { void refreshDiagnostics(); }, MODEL_STATUS_REFRESH_MS);
  };

  window.addEventListener('hashchange', () => { void show(currentView()); });
  window.addEventListener('focus', () => { void show(currentView()); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void show(currentView()); });
  extension.storage.onChanged?.addListener((changes, areaName) => {
    if (areaName !== 'local' || !root.isConnected) return;
    if (Object.hasOwn(changes, SETTINGS_STORAGE_KEY)) void show(currentView());
    else if (Object.hasOwn(changes, MODEL_LOGS_STORAGE_KEY)) {
      if (currentView() === 'about') void show('about');
      else void refreshDiagnostics();
    }
  });
  extension.permissions.onAdded?.addListener(() => { void show(currentView()); });
  extension.permissions.onRemoved?.addListener(() => { void show(currentView()); });
  await show(currentView());
}

const root = document.querySelector<HTMLElement>('#app');
if (root !== null && typeof browser !== 'undefined') {
  void startOptions(root, {
    storage: browser.storage,
    permissions: browser.permissions,
    tabs: browser.tabs,
    runtime: {
      sendMessage: (message) => sendRuntimeMessage(browser.runtime, message),
      getManifest: () => browser.runtime.getManifest(),
      getURL: (path) => (browser.runtime.getURL as (value: string) => string)(path),
    },
    i18n: browser.i18n,
  });
}
