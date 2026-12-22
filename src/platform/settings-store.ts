import type { BrowserAdapter } from './browser-adapter';
import { AUTO_FILL_CONFIDENCE_DEFAULT, normalizeAutoFillConfidence } from '../core/confidence-policy';
import { RECOGNITION_MODES, type RecognitionMode } from '../core/types';

export const SETTINGS_STORAGE_KEY = 'captcha-settings';

/** Bump together with a migration branch in `parseSettings` whenever the stored shape changes. */
export const SETTINGS_VERSION = 12;
const MIGRATABLE_SETTINGS_VERSIONS = new Set([3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);

export const RECOGNITION_SHORTCUTS = ['middle', 'ctrl-click', 'alt-click', 'shift-click'] as const;
export type RecognitionShortcut = typeof RECOGNITION_SHORTCUTS[number];

export const ACCESS_MODES = ['all', 'selected'] as const;
export type AccessMode = typeof ACCESS_MODES[number];

export type SliderOnboardingChoice = AccessMode | undefined;

export const INTERFACE_LOCALES = ['system', 'zh_CN', 'en'] as const;
export type InterfaceLocale = typeof INTERFACE_LOCALES[number];

export const SITE_RECOGNITION_MODES = ['auto', 'digits', 'letters', 'alphanumeric', 'arithmetic'] as const;
export type SiteRecognitionMode = typeof SITE_RECOGNITION_MODES[number];

export const SLIDER_ACTIVATION_POLICIES = ['known', 'all', 'never'] as const;
export type SliderActivationPolicy = typeof SLIDER_ACTIVATION_POLICIES[number];

export interface SliderActivationOverride {
  hostname: string;
  policy: SliderActivationPolicy;
}

export interface SliderActivationState {
  policy: SliderActivationPolicy;
  blocked: boolean;
}

export interface SelectedSiteRule {
  hostname: string;
  includeSubdomains: boolean;
}

export interface SiteRecognitionModeOverride {
  hostname: string;
  mode: Exclude<SiteRecognitionMode, 'auto'>;
}

export function isRecognitionShortcut(value: unknown): value is RecognitionShortcut {
  return typeof value === 'string' && (RECOGNITION_SHORTCUTS as readonly string[]).includes(value);
}

export interface CaptchaSettings {
  version: typeof SETTINGS_VERSION;
  accessMode: AccessMode;
  disabledHosts: string[];
  selectedSites: SelectedSiteRule[];
  siteRecognitionModes: SiteRecognitionModeOverride[];
  sliderEnabledHosts: string[];
  sliderDisabledHosts: string[];
  sliderAccessMode: AccessMode;
  sliderActivationPolicy: SliderActivationPolicy;
  sliderActivationOverrides: SliderActivationOverride[];
  sliderActivationBlockedHosts: string[];
  sliderOnboardingChoice?: SliderOnboardingChoice;
  lastSeenUpgradeGuide: string | null;
  /** Set once the user dismisses the repository Star reminder; it never returns on its own. */
  starPromptDismissed: boolean;
  copyOnNoField: boolean;
  autoFill: boolean;
  directFill: boolean;
  autoFillConfidence: number;
  recognitionShortcut: RecognitionShortcut;
  interfaceLocale: InterfaceLocale;
  onboardingComplete: boolean;
}

export interface SettingsStore {
  read(): Promise<CaptchaSettings>;
  isEnabled(pageUrl: string): Promise<boolean>;
  enable(hostname: string): Promise<void>;
  disable(hostname: string): Promise<void>;
  setCopyOnNoField(enabled: boolean): Promise<void>;
  setAutoFill(enabled: boolean): Promise<void>;
  setDirectFill(enabled: boolean): Promise<void>;
  setAutoFillConfidence(confidence: number): Promise<void>;
  setRecognitionShortcut(shortcut: RecognitionShortcut): Promise<void>;
  setAccessMode(mode: AccessMode, enabledHostname?: string): Promise<void>;
  addSelectedSite(rule: SelectedSiteRule): Promise<void>;
  removeSelectedSite(rule: SelectedSiteRule): Promise<void>;
  recognitionModeForPage(pageUrl: string): Promise<SiteRecognitionMode>;
  setSiteRecognitionMode(hostname: string, mode: SiteRecognitionMode): Promise<void>;
  isSliderEnabled(pageUrl: string): Promise<boolean>;
  setSliderAccessMode(mode: AccessMode): Promise<void>;
  setSliderEnabled(hostname: string, enabled: boolean): Promise<void>;
  sliderActivationForPage(pageUrl: string): Promise<SliderActivationState>;
  setSliderActivationPolicy(policy: SliderActivationPolicy): Promise<void>;
  setSliderActivationOverride(hostname: string, policy: SliderActivationPolicy | 'default'): Promise<void>;
  blockSliderActivation(hostname: string): Promise<void>;
  unblockSliderActivation(hostname: string): Promise<void>;
  setSliderOnboardingChoice(choice: SliderOnboardingChoice): Promise<void>;
  setLastSeenUpgradeGuide(version: string | null): Promise<void>;
  setStarPromptDismissed(dismissed: boolean): Promise<void>;
  setInterfaceLocale(locale: InterfaceLocale): Promise<void>;
  setOnboardingComplete(complete: boolean): Promise<void>;
}

export const DEFAULT_SETTINGS: CaptchaSettings = {
  version: SETTINGS_VERSION,
  accessMode: 'selected',
  disabledHosts: [],
  selectedSites: [],
  siteRecognitionModes: [],
  sliderEnabledHosts: [],
  sliderDisabledHosts: [],
  sliderAccessMode: 'selected',
  sliderActivationPolicy: 'known',
  sliderActivationOverrides: [],
  sliderActivationBlockedHosts: [],
  sliderOnboardingChoice: undefined,
  lastSeenUpgradeGuide: null,
  starPromptDismissed: false,
  copyOnNoField: false,
  autoFill: true,
  directFill: false,
  autoFillConfidence: AUTO_FILL_CONFIDENCE_DEFAULT,
  recognitionShortcut: 'middle',
  interfaceLocale: 'system',
  onboardingComplete: false,
};
const HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/;
const mutationQueues = new WeakMap<BrowserAdapter, Promise<void>>();

function isSupportedHostname(hostname: string): boolean {
  if (hostname === 'localhost') return true;
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    try { return new URL(`http://${hostname}/`).hostname === hostname; } catch { return false; }
  }
  if (/^[\d.]+$/.test(hostname)) {
    try { return new URL(`http://${hostname}/`).hostname === hostname && /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname); } catch { return false; }
  }
  return HOSTNAME.test(hostname);
}

export function normalizeHostname(hostname: string): string {
  if (typeof hostname !== 'string' || hostname.trim() !== hostname || /[\s\u0000-\u001f\u007f]/.test(hostname)) {
    throw new Error('Hostname must not contain whitespace or control characters');
  }

  const normalized = hostname.toLowerCase();
  if (!isSupportedHostname(normalized)) throw new Error('Hostname must be a supported DNS hostname');
  if (new URL(`https://${normalized}`).hostname !== normalized) throw new Error('Hostname must be canonical');
  return normalized;
}

export function hostnameForPage(pageUrl: string): string {
  if (pageUrl.trim() !== pageUrl || /[\u0000-\u001f\u007f]/.test(pageUrl) || !/^https?:\/\//i.test(pageUrl)) {
    throw new Error('Page URL must begin with an unmodified HTTP or HTTPS authority');
  }

  let url: URL;
  try {
    url = new URL(pageUrl);
  } catch {
    throw new Error('Page URL must be a valid URL');
  }

  const rawAuthority = /^https?:\/\/([^/?#]*)/i.exec(pageUrl)?.[1];
  const hasUserinfo = rawAuthority?.includes('@') ?? false;
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || hasUserinfo || url.username || url.password) {
    throw new Error('Page URL must be a normal HTTP or HTTPS page URL');
  }
  return normalizeHostname(url.hostname);
}

export function isAccessMode(value: unknown): value is AccessMode {
  return typeof value === 'string' && (ACCESS_MODES as readonly string[]).includes(value);
}

export function isInterfaceLocale(value: unknown): value is InterfaceLocale {
  return typeof value === 'string' && (INTERFACE_LOCALES as readonly string[]).includes(value);
}

export function isSiteRecognitionMode(value: unknown): value is SiteRecognitionMode {
  return typeof value === 'string' && (SITE_RECOGNITION_MODES as readonly string[]).includes(value);
}

export function isSliderActivationPolicy(value: unknown): value is SliderActivationPolicy {
  return typeof value === 'string' && (SLIDER_ACTIVATION_POLICIES as readonly string[]).includes(value);
}

function normalizeSliderActivationOverrides(values: readonly unknown[]): SliderActivationOverride[] {
  const overrides = new Map<string, SliderActivationOverride>();
  for (const value of values) {
    if (typeof value !== 'object' || value === null) throw new Error('Slider activation override must be an object');
    const candidate = value as { hostname?: unknown; policy?: unknown };
    if (typeof candidate.hostname !== 'string' || !isSliderActivationPolicy(candidate.policy)) throw new Error('Slider activation override is invalid');
    const hostname = normalizeHostname(candidate.hostname);
    overrides.set(hostname, { hostname, policy: candidate.policy });
  }
  return [...overrides.values()].sort((left, right) => left.hostname.localeCompare(right.hostname));
}

export function selectedSiteMatches(rule: SelectedSiteRule, hostname: string): boolean {
  const normalized = normalizeHostname(hostname);
  return normalized === rule.hostname || (rule.includeSubdomains && normalized.endsWith(`.${rule.hostname}`));
}

function normalizeSelectedSite(value: unknown): SelectedSiteRule {
  if (typeof value !== 'object' || value === null) throw new Error('Selected site must be an object');
  const candidate = value as { hostname?: unknown; includeSubdomains?: unknown };
  if (typeof candidate.hostname !== 'string' || typeof candidate.includeSubdomains !== 'boolean') throw new Error('Selected site is invalid');
  return { hostname: normalizeHostname(candidate.hostname), includeSubdomains: candidate.includeSubdomains };
}

function normalizeSelectedSites(values: readonly unknown[]): SelectedSiteRule[] {
  const sites = new Map<string, SelectedSiteRule>();
  for (const value of values) {
    const rule = normalizeSelectedSite(value);
    const key = `${rule.hostname}:${rule.includeSubdomains ? 'subdomains' : 'exact'}`;
    sites.set(key, rule);
  }
  return [...sites.values()].sort((left, right) => left.hostname.localeCompare(right.hostname) || Number(left.includeSubdomains) - Number(right.includeSubdomains));
}

function normalizeSiteRecognitionModes(values: readonly unknown[]): SiteRecognitionModeOverride[] {
  const overrides = new Map<string, SiteRecognitionModeOverride>();
  for (const value of values) {
    if (typeof value !== 'object' || value === null) throw new Error('Site recognition mode must be an object');
    const candidate = value as { hostname?: unknown; mode?: unknown };
    if (typeof candidate.hostname !== 'string' || !isSiteRecognitionMode(candidate.mode) || candidate.mode === 'auto') {
      throw new Error('Site recognition mode is invalid');
    }
    const hostname = normalizeHostname(candidate.hostname);
    overrides.set(hostname, { hostname, mode: candidate.mode });
  }
  return [...overrides.values()].sort((left, right) => left.hostname.localeCompare(right.hostname));
}

export function recognitionModeFromSettings(value: unknown, pageUrl: string): SiteRecognitionMode {
  const settings = parseSettings(value);
  const hostname = hostnameForPage(pageUrl);
  return settings.siteRecognitionModes.find((entry) => entry.hostname === hostname)?.mode ?? 'auto';
}

/** Modes worth attempting on a page, honoring the per-site override. A page URL that has no host
 *  (an extension page or a blank tab) is not an error here: every mode simply stays available. */
export function recognitionModesFromSettings(value: unknown, pageUrl: string): readonly RecognitionMode[] {
  try {
    const mode = recognitionModeFromSettings(value, pageUrl);
    return mode === 'auto' ? RECOGNITION_MODES : [mode];
  } catch { return RECOGNITION_MODES; }
}

/**
 * Preference readers are lenient by design. They run against a stored object or a message payload
 * that a newer version may have written, and a field they cannot read falls back to its default
 * instead of discarding every other preference. Reading the named field, rather than revalidating
 * the whole object, is also what keeps an unknown stored version from silently switching a
 * preference back on after the user turned it off.
 */
function booleanPreference(value: unknown, key: string, fallback: boolean): boolean {
  const candidate = typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined;
  return typeof candidate === 'boolean' ? candidate : fallback;
}

export function autoFillFromSettings(value: unknown): boolean {
  return booleanPreference(value, 'autoFill', DEFAULT_SETTINGS.autoFill);
}

export function directFillFromSettings(value: unknown): boolean {
  return booleanPreference(value, 'directFill', DEFAULT_SETTINGS.directFill);
}

/** Falls back to the shipped default for anything a newer version might have written. */
export function autoFillConfidenceFromSettings(value: unknown): number {
  const candidate = typeof value === 'object' && value !== null ? (value as Record<string, unknown>).autoFillConfidence : undefined;
  return normalizeAutoFillConfidence(candidate);
}

export function copyOnNoFieldFromSettings(value: unknown): boolean {
  return booleanPreference(value, 'copyOnNoField', DEFAULT_SETTINGS.copyOnNoField);
}

export function recognitionShortcutFromSettings(value: unknown): RecognitionShortcut {
  const candidate = typeof value === 'object' && value !== null ? (value as Record<string, unknown>).recognitionShortcut : undefined;
  return isRecognitionShortcut(candidate) ? candidate : DEFAULT_SETTINGS.recognitionShortcut;
}

export function interfaceLocaleFromSettings(value: unknown): InterfaceLocale {
  const locale = typeof value === 'object' && value !== null ? (value as Record<string, unknown>).interfaceLocale : undefined;
  return isInterfaceLocale(locale) ? locale : DEFAULT_SETTINGS.interfaceLocale;
}

export function sliderEnabledFromSettings(value: unknown, pageUrl: string): boolean {
  try {
    const settings = parseSettings(value);
    const hostname = hostnameForPage(pageUrl);
    return !settings.sliderDisabledHosts.includes(hostname)
      && (settings.sliderAccessMode === 'all' || settings.sliderEnabledHosts.includes(hostname));
  } catch { return false; }
}

export function sliderActivationFromSettings(value: unknown, pageUrl: string): SliderActivationState {
  try {
    const settings = parseSettings(value);
    const hostname = hostnameForPage(pageUrl);
    const policy = settings.sliderActivationOverrides.find((entry) => entry.hostname === hostname)?.policy ?? settings.sliderActivationPolicy;
    return { policy, blocked: settings.sliderActivationBlockedHosts.includes(hostname) };
  } catch { return { policy: DEFAULT_SETTINGS.sliderActivationPolicy, blocked: false }; }
}

function freshSettings(): CaptchaSettings {
  return { ...DEFAULT_SETTINGS, selectedSites: [], disabledHosts: [], siteRecognitionModes: [], sliderEnabledHosts: [], sliderDisabledHosts: [], sliderActivationOverrides: [], sliderActivationBlockedHosts: [] };
}

function parseSettings(value: unknown): CaptchaSettings {
  if (typeof value !== 'object' || value === null) return freshSettings();
  const legacy = value as { version?: unknown; allowlistedHosts?: unknown; disabledHosts?: unknown; copyOnNoField?: unknown; autoFill?: unknown; recognitionShortcut?: unknown };
  if (legacy.version === 1 && Array.isArray(legacy.allowlistedHosts)) {
    return {
      ...DEFAULT_SETTINGS,
      accessMode: 'all',
      onboardingComplete: true,
      copyOnNoField: legacy.copyOnNoField === true,
      recognitionShortcut: isRecognitionShortcut(legacy.recognitionShortcut) ? legacy.recognitionShortcut : 'middle',
    };
  }
  if (legacy.version === 2 && Array.isArray(legacy.disabledHosts)) {
    try {
      return {
        ...DEFAULT_SETTINGS,
        accessMode: 'all',
        onboardingComplete: true,
        disabledHosts: [...new Set(legacy.disabledHosts.map(normalizeHostname))].sort(),
        copyOnNoField: legacy.copyOnNoField === true,
        autoFill: legacy.autoFill !== false,
        recognitionShortcut: isRecognitionShortcut(legacy.recognitionShortcut) ? legacy.recognitionShortcut : 'middle',
      };
    } catch {
      return { ...freshSettings(), accessMode: 'all', onboardingComplete: true };
    }
  }
  const candidate = value as Partial<Omit<CaptchaSettings, 'version'>> & { version?: unknown };
  const version = typeof candidate.version === 'number' ? candidate.version : Number.NaN;
  if (!MIGRATABLE_SETTINGS_VERSIONS.has(version) || !Array.isArray(candidate.disabledHosts) || !Array.isArray(candidate.selectedSites)) {
    return freshSettings();
  }

  try {
    return canonicalSettings({
      version: SETTINGS_VERSION,
      accessMode: isAccessMode(candidate.accessMode) ? candidate.accessMode : DEFAULT_SETTINGS.accessMode,
      disabledHosts: [...new Set(candidate.disabledHosts.map(normalizeHostname))].sort(),
      selectedSites: normalizeSelectedSites(candidate.selectedSites),
      siteRecognitionModes: version >= 4 && Array.isArray(candidate.siteRecognitionModes)
        ? normalizeSiteRecognitionModes(candidate.siteRecognitionModes)
        : [],
      sliderEnabledHosts: version >= 5 && Array.isArray(candidate.sliderEnabledHosts)
        ? [...new Set(candidate.sliderEnabledHosts.map(normalizeHostname))].sort()
        : [],
      sliderDisabledHosts: version >= 8 && candidate.sliderDisabledHosts !== undefined
        ? [...new Set(candidate.sliderDisabledHosts.map(normalizeHostname))].sort()
        : [],
      sliderAccessMode: version >= 6 && isAccessMode(candidate.sliderAccessMode) ? candidate.sliderAccessMode : 'selected',
      sliderActivationPolicy: version >= 10 && isSliderActivationPolicy(candidate.sliderActivationPolicy) ? candidate.sliderActivationPolicy : 'known',
      sliderActivationOverrides: version >= 10 && Array.isArray(candidate.sliderActivationOverrides)
        ? normalizeSliderActivationOverrides(candidate.sliderActivationOverrides)
        : [],
      sliderActivationBlockedHosts: version >= 10 && candidate.sliderActivationBlockedHosts !== undefined
        ? [...new Set(candidate.sliderActivationBlockedHosts.map(normalizeHostname))].sort()
        : [],
      sliderOnboardingChoice: version >= 7 && isAccessMode(candidate.sliderOnboardingChoice) ? candidate.sliderOnboardingChoice : undefined,
      lastSeenUpgradeGuide: version >= 7 && (candidate.lastSeenUpgradeGuide === null || typeof candidate.lastSeenUpgradeGuide === 'string') ? candidate.lastSeenUpgradeGuide : null,
      starPromptDismissed: version >= 12 && candidate.starPromptDismissed === true,
      copyOnNoField: candidate.copyOnNoField === true,
      autoFill: candidate.autoFill !== false,
      directFill: version >= 9 && candidate.directFill === true,
      autoFillConfidence: normalizeAutoFillConfidence(candidate.autoFillConfidence),
      recognitionShortcut: isRecognitionShortcut(candidate.recognitionShortcut) ? candidate.recognitionShortcut : 'middle',
      interfaceLocale: isInterfaceLocale(candidate.interfaceLocale) ? candidate.interfaceLocale : 'system',
      onboardingComplete: candidate.onboardingComplete === true,
    });
  } catch {
    return freshSettings();
  }
}

/**
 * The single definition of the stored settings shape. `parseSettings` and every write route
 * through here, so a stored object can never disagree with what a page reads back.
 */
function canonicalSettings(settings: CaptchaSettings): CaptchaSettings {
  const hosts = (values: readonly string[]): string[] => [...new Set(values.map(normalizeHostname))].sort();
  return {
    version: SETTINGS_VERSION,
    accessMode: settings.accessMode,
    disabledHosts: hosts(settings.disabledHosts),
    selectedSites: normalizeSelectedSites(settings.selectedSites),
    siteRecognitionModes: normalizeSiteRecognitionModes(settings.siteRecognitionModes),
    sliderEnabledHosts: hosts(settings.sliderEnabledHosts),
    sliderDisabledHosts: hosts(settings.sliderDisabledHosts),
    sliderAccessMode: settings.sliderAccessMode,
    sliderActivationPolicy: settings.sliderActivationPolicy,
    sliderActivationOverrides: normalizeSliderActivationOverrides(settings.sliderActivationOverrides),
    sliderActivationBlockedHosts: hosts(settings.sliderActivationBlockedHosts),
    sliderOnboardingChoice: settings.sliderOnboardingChoice,
    lastSeenUpgradeGuide: settings.lastSeenUpgradeGuide,
    starPromptDismissed: settings.starPromptDismissed,
    copyOnNoField: settings.copyOnNoField,
    autoFill: settings.autoFill,
    directFill: settings.directFill,
    autoFillConfidence: normalizeAutoFillConfidence(settings.autoFillConfidence),
    recognitionShortcut: settings.recognitionShortcut,
    interfaceLocale: settings.interfaceLocale,
    onboardingComplete: settings.onboardingComplete,
  };
}

export function createSettingsStore(adapter: BrowserAdapter): SettingsStore {
  const read = async (): Promise<CaptchaSettings> => parseSettings(await adapter.getLocal<unknown>(SETTINGS_STORAGE_KEY));
  const write = async (settings: CaptchaSettings): Promise<void> => {
    await adapter.setLocal<CaptchaSettings>(SETTINGS_STORAGE_KEY, canonicalSettings(settings));
  };
  const mutate = (operation: () => Promise<void>): Promise<void> => {
    const previous = mutationQueues.get(adapter) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(operation);
    mutationQueues.set(adapter, next.catch(() => undefined));
    return next;
  };
  /** Applies a change and writes only when the canonical result differs from what was stored. */
  const update = (change: (settings: CaptchaSettings) => CaptchaSettings): Promise<void> => mutate(async () => {
    const settings = await read();
    const next = change(settings);
    if (JSON.stringify(next) !== JSON.stringify(settings)) await write(next);
  });
  const updateHost = (hostname: string, change: (settings: CaptchaSettings, hostname: string) => CaptchaSettings): Promise<void> => {
    const normalized = normalizeHostname(hostname);
    return update((settings) => change(settings, normalized));
  };

  return {
    read,
    async isEnabled(pageUrl: string): Promise<boolean> {
      const settings = await read();
      const hostname = hostnameForPage(pageUrl);
      if (settings.disabledHosts.includes(hostname)) return false;
      return settings.accessMode === 'all' || settings.selectedSites.some((rule) => selectedSiteMatches(rule, hostname));
    },
    enable: async (hostname) => updateHost(hostname, (settings, host) => ({
      ...settings,
      selectedSites: settings.accessMode === 'selected' && !settings.selectedSites.some((rule) => selectedSiteMatches(rule, host))
        ? [...settings.selectedSites, { hostname: host, includeSubdomains: false }]
        : settings.selectedSites,
      disabledHosts: settings.disabledHosts.filter((disabled) => disabled !== host),
    })),
    disable: async (hostname) => updateHost(hostname, (settings, host) => ({
      ...settings,
      selectedSites: settings.accessMode === 'selected'
        ? settings.selectedSites.filter((rule) => rule.hostname !== host || rule.includeSubdomains)
        : settings.selectedSites,
      disabledHosts: [...settings.disabledHosts, host],
    })),
    async setCopyOnNoField(enabled: boolean): Promise<void> {
      if (typeof enabled !== 'boolean') throw new Error('copyOnNoField must be a boolean');
      return update((settings) => ({ ...settings, copyOnNoField: enabled }));
    },
    async setAutoFill(enabled: boolean): Promise<void> {
      if (typeof enabled !== 'boolean') throw new Error('autoFill must be a boolean');
      return update((settings) => ({ ...settings, autoFill: enabled }));
    },
    async setDirectFill(enabled: boolean): Promise<void> {
      if (typeof enabled !== 'boolean') throw new Error('directFill must be a boolean');
      return update((settings) => ({ ...settings, directFill: enabled }));
    },
    async setAutoFillConfidence(confidence: number): Promise<void> {
      if (typeof confidence !== 'number' || !Number.isFinite(confidence)) throw new Error('autoFillConfidence must be a number');
      return update((settings) => ({ ...settings, autoFillConfidence: normalizeAutoFillConfidence(confidence) }));
    },
    async setRecognitionShortcut(shortcut: RecognitionShortcut): Promise<void> {
      if (!isRecognitionShortcut(shortcut)) throw new Error('recognitionShortcut must be supported');
      return update((settings) => ({ ...settings, recognitionShortcut: shortcut }));
    },
    async setAccessMode(mode: AccessMode, enabledHostname?: string): Promise<void> {
      if (!isAccessMode(mode)) throw new Error('accessMode must be supported');
      const hostname = enabledHostname === undefined ? undefined : normalizeHostname(enabledHostname);
      return update((settings) => hostname === undefined
        ? { ...settings, accessMode: mode }
        : {
          ...settings,
          accessMode: mode,
          selectedSites: mode === 'selected' && !settings.selectedSites.some((rule) => selectedSiteMatches(rule, hostname))
            ? [...settings.selectedSites, { hostname, includeSubdomains: false }]
            : settings.selectedSites,
          disabledHosts: settings.disabledHosts.filter((disabled) => disabled !== hostname),
        });
    },
    async addSelectedSite(value: SelectedSiteRule): Promise<void> {
      const rule = normalizeSelectedSite(value);
      return update((settings) => ({
        ...settings,
        selectedSites: [...settings.selectedSites.filter((site) => site.hostname !== rule.hostname || site.includeSubdomains !== rule.includeSubdomains), rule],
        disabledHosts: settings.disabledHosts.filter((hostname) => hostname !== rule.hostname),
      }));
    },
    async removeSelectedSite(value: SelectedSiteRule): Promise<void> {
      const rule = normalizeSelectedSite(value);
      return update((settings) => ({
        ...settings,
        selectedSites: settings.selectedSites.filter((site) => site.hostname !== rule.hostname || site.includeSubdomains !== rule.includeSubdomains),
      }));
    },
    async recognitionModeForPage(pageUrl: string): Promise<SiteRecognitionMode> {
      return recognitionModeFromSettings(await adapter.getLocal<unknown>(SETTINGS_STORAGE_KEY), pageUrl);
    },
    async setSiteRecognitionMode(hostname: string, mode: SiteRecognitionMode): Promise<void> {
      const normalized = normalizeHostname(hostname);
      if (!isSiteRecognitionMode(mode)) throw new Error('Site recognition mode must be supported');
      return update((settings) => ({
        ...settings,
        siteRecognitionModes: [
          ...settings.siteRecognitionModes.filter((entry) => entry.hostname !== normalized),
          ...(mode === 'auto' ? [] : [{ hostname: normalized, mode }]),
        ],
      }));
    },
    async isSliderEnabled(pageUrl: string): Promise<boolean> {
      return sliderEnabledFromSettings(await adapter.getLocal<unknown>(SETTINGS_STORAGE_KEY), pageUrl);
    },
    async setSliderAccessMode(mode: AccessMode): Promise<void> {
      if (!isAccessMode(mode)) throw new Error('Slider access mode must be supported');
      return update((settings) => ({ ...settings, sliderAccessMode: mode }));
    },
    async setSliderEnabled(hostname: string, enabled: boolean): Promise<void> {
      const normalized = normalizeHostname(hostname);
      if (typeof enabled !== 'boolean') throw new Error('Slider enabled state must be a boolean');
      return update((settings) => ({
        ...settings,
        sliderEnabledHosts: enabled ? [...settings.sliderEnabledHosts, normalized] : settings.sliderEnabledHosts.filter((host) => host !== normalized),
        sliderDisabledHosts: enabled ? settings.sliderDisabledHosts.filter((host) => host !== normalized) : [...settings.sliderDisabledHosts, normalized],
      }));
    },
    async sliderActivationForPage(pageUrl: string): Promise<SliderActivationState> {
      return sliderActivationFromSettings(await adapter.getLocal<unknown>(SETTINGS_STORAGE_KEY), pageUrl);
    },
    async setSliderActivationPolicy(policy: SliderActivationPolicy): Promise<void> {
      if (!isSliderActivationPolicy(policy)) throw new Error('Slider activation policy must be supported');
      return update((settings) => ({ ...settings, sliderActivationPolicy: policy }));
    },
    async setSliderActivationOverride(hostname: string, policy: SliderActivationPolicy | 'default'): Promise<void> {
      const normalized = normalizeHostname(hostname);
      if (policy !== 'default' && !isSliderActivationPolicy(policy)) throw new Error('Slider activation override must be supported');
      return update((settings) => ({
        ...settings,
        sliderActivationOverrides: policy === 'default'
          ? settings.sliderActivationOverrides.filter((entry) => entry.hostname !== normalized)
          : [...settings.sliderActivationOverrides.filter((entry) => entry.hostname !== normalized), { hostname: normalized, policy }],
        sliderActivationBlockedHosts: policy === 'default'
          ? settings.sliderActivationBlockedHosts
          : settings.sliderActivationBlockedHosts.filter((host) => host !== normalized),
      }));
    },
    async blockSliderActivation(hostname: string): Promise<void> {
      return updateHost(hostname, (settings, host) => ({
        ...settings,
        sliderActivationBlockedHosts: [...settings.sliderActivationBlockedHosts, host],
      }));
    },
    async unblockSliderActivation(hostname: string): Promise<void> {
      return updateHost(hostname, (settings, host) => ({
        ...settings,
        sliderActivationBlockedHosts: settings.sliderActivationBlockedHosts.filter((blocked) => blocked !== host),
      }));
    },
    async setSliderOnboardingChoice(choice: SliderOnboardingChoice): Promise<void> {
      if (choice !== undefined && !isAccessMode(choice)) throw new Error('sliderOnboardingChoice must be supported');
      return update((settings) => ({ ...settings, sliderOnboardingChoice: choice }));
    },
    async setLastSeenUpgradeGuide(version: string | null): Promise<void> {
      if (version !== null && (typeof version !== 'string' || version.trim() === '')) throw new Error('lastSeenUpgradeGuide must be a non-empty version or null');
      return update((settings) => ({ ...settings, lastSeenUpgradeGuide: version }));
    },
    async setStarPromptDismissed(dismissed: boolean): Promise<void> {
      if (typeof dismissed !== 'boolean') throw new Error('starPromptDismissed must be a boolean');
      return update((settings) => ({ ...settings, starPromptDismissed: dismissed }));
    },
    async setInterfaceLocale(locale: InterfaceLocale): Promise<void> {
      if (!isInterfaceLocale(locale)) throw new Error('interfaceLocale must be supported');
      return update((settings) => ({ ...settings, interfaceLocale: locale }));
    },
    async setOnboardingComplete(complete: boolean): Promise<void> {
      if (typeof complete !== 'boolean') throw new Error('onboardingComplete must be a boolean');
      return update((settings) => ({ ...settings, onboardingComplete: complete }));
    },
  };
}
