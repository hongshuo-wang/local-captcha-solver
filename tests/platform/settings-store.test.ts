import { describe, expect, it } from 'vitest';

import type { BrowserAdapter } from '../../src/platform/browser-adapter';
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY, SETTINGS_VERSION, autoFillConfidenceFromSettings, autoFillFromSettings, copyOnNoFieldFromSettings, createSettingsStore, directFillFromSettings, interfaceLocaleFromSettings, recognitionModesFromSettings, recognitionShortcutFromSettings } from '../../src/platform/settings-store';

function adapterWith(initialValue?: unknown): BrowserAdapter & { values: Map<string, unknown> } {
  const values = new Map<string, unknown>();
  if (initialValue !== undefined) values.set(SETTINGS_STORAGE_KEY, initialValue);
  return {
    values,
    async getLocal<T>(key: string): Promise<T | undefined> { return values.get(key) as T | undefined; },
    async setLocal<T>(key: string, value: T): Promise<void> { values.set(key, value); },
    async requestOrigins(): Promise<boolean> { return true; },
    async removeOrigins(): Promise<boolean> { return true; },
  };
}

function adapterWithGatedReads(): BrowserAdapter & { releaseReads(): void; values: Map<string, unknown> } {
  const values = new Map<string, unknown>();
  let getCalls = 0;
  let release!: () => void;
  const readsReady = new Promise<void>((resolve) => { release = resolve; });
  return {
    values,
    releaseReads: release,
    async getLocal<T>(key: string): Promise<T | undefined> { if (++getCalls <= 2) await readsReady; return values.get(key) as T | undefined; },
    async setLocal<T>(key: string, value: T): Promise<void> { values.set(key, value); },
    async requestOrigins(): Promise<boolean> { return true; },
    async removeOrigins(): Promise<boolean> { return true; },
  };
}

const defaults = DEFAULT_SETTINGS;

describe('createSettingsStore', () => {
  it('saves a website scope and enables its hostname together while preserving other exclusions', async () => {
    const adapter = adapterWith({ ...defaults, accessMode: 'all', selectedSites: [{ hostname: 'existing.test', includeSubdomains: false }], disabledHosts: ['localhost', 'disabled.test'] });
    const store = createSettingsStore(adapter);
    await store.setAccessMode('selected', 'localhost');
    await expect(store.isEnabled('http://localhost:5173')).resolves.toBe(true);
    await expect(store.isEnabled('http://localhost:8080')).resolves.toBe(true);
    await expect(store.isEnabled('https://existing.test')).resolves.toBe(true);
    await expect(store.isEnabled('https://unselected.test')).resolves.toBe(false);
    await store.setAccessMode('all', 'localhost');
    await expect(store.isEnabled('https://unselected.test')).resolves.toBe(true);
    await expect(store.isEnabled('https://disabled.test')).resolves.toBe(false);
  });
  it('migrates, normalizes, sorts, and deduplicates the version 2 schema', async () => {
    const store = createSettingsStore(adapterWith({ version: 2, disabledHosts: ['z.example.test', 'A.example.test', 'a.example.test'], copyOnNoField: true, autoFill: false, recognitionShortcut: 'alt-click' }));
    await expect(store.read()).resolves.toEqual({ ...defaults, accessMode: 'all', onboardingComplete: true, disabledHosts: ['a.example.test', 'z.example.test'], copyOnNoField: true, autoFill: false, recognitionShortcut: 'alt-click' });
  });

  it('migrates version 1 allowlist settings without treating other sites as disabled', async () => {
    const store = createSettingsStore(adapterWith({ version: 1, allowlistedHosts: ['portal.example.test'], copyOnNoField: true, recognitionShortcut: 'shift-click' }));
    await expect(store.read()).resolves.toEqual({ ...defaults, accessMode: 'all', onboardingComplete: true, copyOnNoField: true, recognitionShortcut: 'shift-click' });
  });

  it('migrates version 3 settings with automatic recognition modes', async () => {
    const { version: _version, siteRecognitionModes: _modes, ...versionThree } = defaults;
    const store = createSettingsStore(adapterWith({ ...versionThree, version: 3, autoFill: false }));
    await expect(store.read()).resolves.toEqual({ ...defaults, autoFill: false });
  });

  it('recovers corrupt or absent storage with privacy-conscious defaults', async () => {
    await expect(createSettingsStore(adapterWith({ version: 2, disabledHosts: 'nope' })).read()).resolves.toEqual(defaults);
    await expect(createSettingsStore(adapterWith()).read()).resolves.toEqual(defaults);
  });

  it('keeps disabled hosts separate from subdomains in all-sites mode', async () => {
    const store = createSettingsStore(adapterWith({ ...defaults, accessMode: 'all' }));
    await store.disable('example.test');
    await expect(store.isEnabled('https://example.test/any/path')).resolves.toBe(false);
    await expect(store.isEnabled('https://sub.example.test/any/path')).resolves.toBe(true);
  });

  it('makes disabling and enabling a hostname idempotent', async () => {
    const adapter = adapterWith({ ...defaults, accessMode: 'all' });
    const store = createSettingsStore(adapter);
    await store.disable('example.test');
    await store.disable('example.test');
    await store.enable('example.test');
    await store.enable('example.test');
    await expect(store.read()).resolves.toEqual({ ...defaults, accessMode: 'all' });
  });

  it('serializes concurrent disables so neither hostname is lost', async () => {
    const adapter = adapterWithGatedReads();
    const store = createSettingsStore(adapter);
    const first = store.disable('a.example.test');
    const second = store.disable('b.example.test');
    adapter.releaseReads();
    await Promise.all([first, second]);
    await expect(store.read()).resolves.toEqual({ ...defaults, disabledHosts: ['a.example.test', 'b.example.test'] });
  });

  it('serializes disable then enable so the final site state wins', async () => {
    const adapter = adapterWithGatedReads();
    adapter.values.set(SETTINGS_STORAGE_KEY, { ...defaults, accessMode: 'all' });
    const store = createSettingsStore(adapter);
    const disable = store.disable('a.example.test');
    const enable = store.enable('a.example.test');
    adapter.releaseReads();
    await Promise.all([disable, enable]);
    await expect(store.read()).resolves.toEqual({ ...defaults, accessMode: 'all' });
  });

  it.each(['https://example.test', 'example.test/path', 'example.test:8443', '*.example.test', 'example test', 'example.test\n', '127.1', '127.0.0', '2130706433', ''])('rejects unsupported hostname input %j', async (host) => {
    await expect(createSettingsStore(adapterWith()).disable(host)).rejects.toThrow();
  });

  it('persists copy and auto-fill preferences independently', async () => {
    const store = createSettingsStore(adapterWith());
    await store.setCopyOnNoField(true);
    await store.setAutoFill(false);
    await expect(store.read()).resolves.toEqual({ ...defaults, copyOnNoField: true, autoFill: false });
  });

  it('persists the direct-fill preference independently of auto-fill', async () => {
    const store = createSettingsStore(adapterWith());
    await store.setDirectFill(true);
    await store.setAutoFill(false);
    await expect(store.read()).resolves.toEqual({ ...defaults, directFill: true, autoFill: false });
    await store.setDirectFill(false);
    await expect(store.read()).resolves.toEqual({ ...defaults, autoFill: false });
  });

  it('persists the auto-fill confidence independently of the fill switches', async () => {
    const store = createSettingsStore(adapterWith());
    await store.setAutoFillConfidence(.92);
    await expect(store.read()).resolves.toEqual({ ...defaults, autoFillConfidence: .92 });
    await store.setAutoFillConfidence(.999);
    await expect(store.read()).resolves.toEqual({ ...defaults, autoFillConfidence: .99 });
  });

  it('keeps a stored auto-fill confidence from a version that predates the setting', async () => {
    const { version: _version, autoFillConfidence: _confidence, ...versionTen } = defaults;
    const store = createSettingsStore(adapterWith({ ...versionTen, version: 10, autoFill: false }));
    await expect(store.read()).resolves.toEqual({ ...defaults, autoFill: false });
  });

  it('migrates version 8 settings without enabling direct fill', async () => {
    const { version: _version, directFill: _directFill, ...versionEight } = defaults;
    const store = createSettingsStore(adapterWith({ ...versionEight, version: 8, autoFill: false }));
    await expect(store.read()).resolves.toEqual({ ...defaults, autoFill: false });
  });

  it('never shows the Star reminder again after it is dismissed', async () => {
    const store = createSettingsStore(adapterWith());
    await expect(store.read()).resolves.toMatchObject({ starPromptDismissed: false });
    await store.setStarPromptDismissed(true);
    await expect(store.read()).resolves.toMatchObject({ starPromptDismissed: true });
    await expect(store.setStarPromptDismissed('yes' as never)).rejects.toThrow();
  });

  it('keeps the Star reminder for settings written before it existed', async () => {
    const { version: _version, starPromptDismissed: _dismissed, ...versionEleven } = defaults;
    const store = createSettingsStore(adapterWith({ ...versionEleven, version: 11, autoFill: false }));
    await expect(store.read()).resolves.toEqual({ ...defaults, autoFill: false });
  });

  it.each(['127.0.0.1', '[::1]', 'localhost'])('supports local and IP hosts: %s', async (host) => {
    const store = createSettingsStore(adapterWith());
    await store.disable(host);
    await expect(store.read()).resolves.toMatchObject({ disabledHosts: [host] });
  });

  it('keeps a DNS hostname beginning with a digit valid', async () => {
    const store = createSettingsStore(adapterWith());
    await store.disable('3captcha.example');
    await expect(store.read()).resolves.toMatchObject({ disabledHosts: ['3captcha.example'] });
  });

  it('persists a custom recognition shortcut without changing other settings', async () => {
    const store = createSettingsStore(adapterWith());
    await store.setRecognitionShortcut('shift-click');
    await expect(store.read()).resolves.toEqual({ ...defaults, recognitionShortcut: 'shift-click' });
  });

  it('stores exact-host recognition modes and removes an override when automatic is restored', async () => {
    const store = createSettingsStore(adapterWith());
    await store.setSiteRecognitionMode('Login.Example.test', 'letters');
    await expect(store.recognitionModeForPage('https://login.example.test/captcha')).resolves.toBe('letters');
    await expect(store.recognitionModeForPage('https://other.login.example.test/captcha')).resolves.toBe('auto');
    await store.setSiteRecognitionMode('login.example.test', 'auto');
    await expect(store.read()).resolves.toEqual(defaults);
  });

  it('normalizes and sorts persisted recognition mode overrides', async () => {
    const store = createSettingsStore(adapterWith({
      ...defaults,
      siteRecognitionModes: [
        { hostname: 'z.example.test', mode: 'digits' },
        { hostname: 'A.example.test', mode: 'letters' },
        { hostname: 'a.example.test', mode: 'alphanumeric' },
      ],
    }));
    await expect(store.read()).resolves.toMatchObject({
      siteRecognitionModes: [
        { hostname: 'a.example.test', mode: 'alphanumeric' },
        { hostname: 'z.example.test', mode: 'digits' },
      ],
    });
  });

  it('recovers malformed optional preferences with new-install defaults', async () => {
    const store = createSettingsStore(adapterWith({ version: 2, disabledHosts: [], copyOnNoField: 'yes', autoFill: 'no', recognitionShortcut: 'double-click' }));
    await expect(store.read()).resolves.toEqual({ ...defaults, accessMode: 'all', onboardingComplete: true });
  });

  it('supports selected-site access with explicit subdomain coverage', async () => {
    const store = createSettingsStore(adapterWith());
    await store.setAccessMode('selected');
    await store.addSelectedSite({ hostname: 'example.test', includeSubdomains: true });
    await expect(store.isEnabled('https://example.test/login')).resolves.toBe(true);
    await expect(store.isEnabled('https://account.example.test/login')).resolves.toBe(true);
    await expect(store.isEnabled('https://other.test/login')).resolves.toBe(false);
    await store.disable('account.example.test');
    await expect(store.isEnabled('https://account.example.test/login')).resolves.toBe(false);
    await expect(store.isEnabled('https://example.test/login')).resolves.toBe(true);
  });

  it('persists interface locale and onboarding completion independently', async () => {
    const store = createSettingsStore(adapterWith());
    await store.setInterfaceLocale('en');
    await store.setOnboardingComplete(true);
    await expect(store.read()).resolves.toMatchObject({ interfaceLocale: 'en', onboardingComplete: true });
  });

  it('migrates existing settings without enabling slider automation on any site', async () => {
    const store = createSettingsStore(adapterWith({ ...defaults, version: 4, sliderEnabledHosts: undefined }));
    await expect(store.read()).resolves.toMatchObject({ version: SETTINGS_VERSION, sliderEnabledHosts: [], sliderDisabledHosts: [], sliderAccessMode: 'selected', sliderOnboardingChoice: undefined, lastSeenUpgradeGuide: null, sliderActivationPolicy: 'known', sliderActivationOverrides: [], sliderActivationBlockedHosts: [] });
  });

  it('stores slider automation as an exact-host permission independent of OCR access', async () => {
    const store = createSettingsStore(adapterWith());
    await store.setSliderEnabled('Login.Example.test', true);
    await expect(store.isSliderEnabled('https://login.example.test/captcha')).resolves.toBe(true);
    await expect(store.isSliderEnabled('https://child.login.example.test/captcha')).resolves.toBe(false);
    await expect(store.read()).resolves.toMatchObject({ sliderEnabledHosts: ['login.example.test'] });
    await store.setSliderEnabled('login.example.test', false);
    await expect(store.isSliderEnabled('https://login.example.test/captcha')).resolves.toBe(false);
  });

  it('supports global slider automation without changing OCR access mode', async () => {
    const store = createSettingsStore(adapterWith({ ...defaults, accessMode: 'selected' }));
    await store.setSliderAccessMode('all');
    await expect(store.isSliderEnabled('https://any.example.test/captcha')).resolves.toBe(true);
    await expect(store.read()).resolves.toMatchObject({ accessMode: 'selected', sliderAccessMode: 'all' });
    await store.setSliderAccessMode('selected');
    await expect(store.isSliderEnabled('https://any.example.test/captcha')).resolves.toBe(false);
  });

  it.each([{ sliderEnabledHosts: [] }, { sliderEnabledHosts: ['login.example.test'] }])('keeps an exact site disabled in global slider mode with %j', async ({ sliderEnabledHosts }) => {
    const adapter = adapterWith({ ...defaults, accessMode: 'all', sliderAccessMode: 'all', sliderEnabledHosts });
    const store = createSettingsStore(adapter);
    await store.setSliderEnabled('Login.Example.test', false);
    await store.setSliderEnabled('login.example.test', false);

    const restored = createSettingsStore(adapter);
    await expect(restored.isSliderEnabled('https://login.example.test/captcha')).resolves.toBe(false);
    await expect(restored.isSliderEnabled('http://login.example.test/another-page')).resolves.toBe(false);
    await expect(restored.isSliderEnabled('https://child.login.example.test/captcha')).resolves.toBe(true);
    await expect(restored.isSliderEnabled('https://other.example.test/captcha')).resolves.toBe(true);
    await expect(restored.isEnabled('https://login.example.test/captcha')).resolves.toBe(true);
    await expect(restored.read()).resolves.toMatchObject({ sliderDisabledHosts: ['login.example.test'], sliderEnabledHosts: [] });

    await restored.setSliderAccessMode('selected');
    await restored.setSliderAccessMode('all');
    await expect(restored.isSliderEnabled('https://login.example.test/')).resolves.toBe(false);
    await restored.setSliderEnabled('login.example.test', true);
    await expect(createSettingsStore(adapter).isSliderEnabled('https://login.example.test/')).resolves.toBe(true);
    await expect(restored.read()).resolves.toMatchObject({ sliderDisabledHosts: [] });
  });

  it('keeps slider onboarding choice empty until the user explicitly chooses a scope', async () => {
    const store = createSettingsStore(adapterWith({ ...defaults, version: 6, sliderAccessMode: 'all' }));
    await expect(store.read()).resolves.toMatchObject({ version: SETTINGS_VERSION, sliderAccessMode: 'all', sliderOnboardingChoice: undefined, lastSeenUpgradeGuide: null });
    await store.setSliderOnboardingChoice('selected');
    await store.setLastSeenUpgradeGuide('1.2.0');
    await expect(store.read()).resolves.toMatchObject({ sliderOnboardingChoice: 'selected', lastSeenUpgradeGuide: '1.2.0' });
    await store.setSliderOnboardingChoice(undefined);
    await store.setLastSeenUpgradeGuide(null);
    await expect(store.read()).resolves.toMatchObject({ sliderOnboardingChoice: undefined, lastSeenUpgradeGuide: null });
  });

  it('migrates version 7 settings with an empty slider exclusion list', async () => {
    const settings = {
      ...defaults,
      sliderAccessMode: 'all' as const,
      sliderEnabledHosts: ['login.example.test'],
      sliderOnboardingChoice: 'all' as const,
      lastSeenUpgradeGuide: '1.3.0',
      autoFill: false,
    };
    const store = createSettingsStore(adapterWith({ ...settings, version: 7, sliderDisabledHosts: undefined }));
    await expect(store.read()).resolves.toEqual(settings);
    await store.setSliderEnabled('login.example.test', false);
    await expect(store.read()).resolves.toEqual({ ...settings, sliderEnabledHosts: [], sliderDisabledHosts: ['login.example.test'] });
  });

  it.each(['all', 'selected'] as const)('gives normalized slider exclusions priority in %s mode independently of OCR', async (sliderAccessMode) => {
    const store = createSettingsStore(adapterWith({
      ...defaults,
      accessMode: 'all',
      disabledHosts: ['other.example.test'],
      sliderAccessMode,
      sliderEnabledHosts: ['login.example.test', 'other.example.test'],
      sliderDisabledHosts: ['Login.Example.test', 'login.example.test'],
    }));
    await expect(store.read()).resolves.toMatchObject({ sliderDisabledHosts: ['login.example.test'] });
    await expect(store.isSliderEnabled('https://login.example.test/')).resolves.toBe(false);
    await expect(store.isSliderEnabled('https://other.example.test/')).resolves.toBe(true);
    await expect(store.isEnabled('https://login.example.test/')).resolves.toBe(true);
    await expect(store.isEnabled('https://other.example.test/')).resolves.toBe(false);
    await expect(store.isSliderEnabled('chrome://extensions/')).resolves.toBe(false);
  });

  it('disables automatic slider handling when stored exclusions are malformed', async () => {
    const store = createSettingsStore(adapterWith({ ...defaults, sliderAccessMode: 'all', sliderDisabledHosts: 'login.example.test' }));
    await expect(store.isSliderEnabled('https://login.example.test/')).resolves.toBe(false);
  });
});

describe('slider activation policy', () => {
  it('defaults to known widgets and reports per-site overrides and remembered sites', async () => {
    const store = createSettingsStore(adapterWith());
    await expect(store.sliderActivationForPage('https://portal.example.test/sign-up')).resolves.toEqual({ policy: 'known', blocked: false });
    await store.setSliderActivationOverride('portal.example.test', 'all');
    await expect(store.sliderActivationForPage('https://portal.example.test/sign-up')).resolves.toEqual({ policy: 'all', blocked: false });
    await expect(store.sliderActivationForPage('https://other.example.test/')).resolves.toEqual({ policy: 'known', blocked: false });
    await store.blockSliderActivation('portal.example.test');
    await expect(store.sliderActivationForPage('https://portal.example.test/sign-up')).resolves.toEqual({ policy: 'all', blocked: true });
  });

  it('changing an override clears the remembered site and default restores the global policy', async () => {
    const store = createSettingsStore(adapterWith({ ...defaults, sliderActivationPolicy: 'never' }));
    await store.blockSliderActivation('portal.example.test');
    await store.setSliderActivationOverride('portal.example.test', 'all');
    await expect(store.read()).resolves.toMatchObject({ sliderActivationBlockedHosts: [], sliderActivationOverrides: [{ hostname: 'portal.example.test', policy: 'all' }] });
    await store.setSliderActivationOverride('portal.example.test', 'default');
    await expect(store.sliderActivationForPage('https://portal.example.test/')).resolves.toEqual({ policy: 'never', blocked: false });
    await expect(store.read()).resolves.toMatchObject({ sliderActivationOverrides: [] });
  });

  it('unblocks a remembered site on demand and rejects unknown policies', async () => {
    const store = createSettingsStore(adapterWith());
    await store.blockSliderActivation('portal.example.test');
    await store.unblockSliderActivation('portal.example.test');
    await expect(store.read()).resolves.toMatchObject({ sliderActivationBlockedHosts: [] });
    await store.setSliderActivationPolicy('all');
    await expect(store.read()).resolves.toMatchObject({ sliderActivationPolicy: 'all' });
    await expect(store.setSliderActivationPolicy('nope' as never)).rejects.toThrow();
    await expect(store.setSliderActivationOverride('portal.example.test', 'nope' as never)).rejects.toThrow();
  });
});

describe('preference readers', () => {
  it('falls back to the stored default when a field is missing or unreadable', () => {
    for (const value of [undefined, null, 'settings', 42, []]) {
      expect(autoFillFromSettings(value)).toBe(true);
      expect(autoFillConfidenceFromSettings(value)).toBe(DEFAULT_SETTINGS.autoFillConfidence);
      expect(directFillFromSettings(value)).toBe(false);
      expect(copyOnNoFieldFromSettings(value)).toBe(false);
      expect(recognitionShortcutFromSettings(value)).toBe('middle');
      expect(interfaceLocaleFromSettings(value)).toBe('system');
    }
    expect(recognitionShortcutFromSettings({ recognitionShortcut: 'nope' })).toBe('middle');
    expect(interfaceLocaleFromSettings({ interfaceLocale: 'de' })).toBe('system');
  });

  it('honors a preference stored by a version this build cannot parse', () => {
    const future = { ...DEFAULT_SETTINGS, version: 99, autoFill: false, directFill: true, copyOnNoField: true, autoFillConfidence: .8 };
    expect(autoFillFromSettings(future)).toBe(false);
    expect(directFillFromSettings(future)).toBe(true);
    expect(copyOnNoFieldFromSettings(future)).toBe(true);
    expect(autoFillConfidenceFromSettings(future)).toBe(.8);
  });

  it('narrows recognition modes to the site override and keeps every mode without one', () => {
    const settings = { ...DEFAULT_SETTINGS, siteRecognitionModes: [{ hostname: 'portal.example.test', mode: 'digits' }] };
    expect(recognitionModesFromSettings(settings, 'https://portal.example.test/login')).toEqual(['digits']);
    expect(recognitionModesFromSettings(settings, 'https://other.example.test/login')).toEqual(['digits', 'letters', 'alphanumeric', 'arithmetic']);
    expect(recognitionModesFromSettings(settings, 'about:blank')).toEqual(['digits', 'letters', 'alphanumeric', 'arithmetic']);
  });
});
