import { describe, expect, it } from 'vitest';
import pkg from '../../package.json';
import { releases, type Release } from '../../src/releases/catalog';
import { releaseIntroductionMarkup } from '../../src/releases/view';

function render(markup: string): HTMLElement {
  const root = document.createElement('div');
  root.append(...new DOMParser().parseFromString(markup, 'text/html').body.childNodes);
  return root;
}

describe('release issue links', () => {
  it('renders the issue references from both languages in introductions and full notes', () => {
    for (const locale of ['zh_CN', 'en'] as const) {
      for (const [version, issues] of [['1.4.1', [16, 16]], ['1.4.0', [15]], ['1.3.2', [14]], ['1.3.1', [11, 12]], ['1.3.0', [10]]] as const) {
        const release = releases.find((item) => item.version === version)!;
        const root = render(releaseIntroductionMarkup(release, '1.4.1', locale));
        for (const issue of issues) {
          for (const section of ['.release-details', '.release-notes-body']) {
            const link = root.querySelector<HTMLAnchorElement>(`${section} a[href="https://github.com/hongshuo-wang/local-captcha-solver/issues/${issue}"]`);
            expect(link?.textContent, `${release.version}/${locale}/${section}`).toBe(`#${issue}`);
            expect(link?.target).toBe('_blank');
            expect(link?.rel).toBe('noopener noreferrer');
          }
        }
      }
    }
  });

  it('renders the confidence slider on the introduction that ships it and reflects its saved state', () => {
    const release = releases.find((item) => item.version === '1.7.0')!;
    const fallback = render(releaseIntroductionMarkup(release, '1.7.0', 'zh_CN'));
    expect(fallback.querySelector<HTMLInputElement>('#release-auto-fill-confidence')?.value).toBe('95');
    expect(fallback.querySelector('.release-setting')?.textContent).toContain('设置 → 静态验证码 → 填写');
    const raised = render(releaseIntroductionMarkup(release, '1.7.0', 'zh_CN', { autoFillConfidence: 0.97 }));
    expect(raised.querySelector<HTMLInputElement>('#release-auto-fill-confidence')?.value).toBe('97');
    const older = render(releaseIntroductionMarkup(releases.find((item) => item.version === '1.4.1')!, '1.7.0', 'zh_CN'));
    expect(older.querySelector('#release-auto-fill-confidence')).toBeNull();
    const historical = render(releaseIntroductionMarkup(release, '9.9.9', 'zh_CN'));
    expect(historical.querySelector('#release-auto-fill-confidence')).toBeNull();
  });

  it('preserves both translations of the 1.7.0 introduction in the archive', () => {
    const release = releases.find((item) => item.version === '1.7.0')!;
    for (const locale of ['zh_CN', 'en'] as const) {
      const root = render(releaseIntroductionMarkup(release, pkg.version, locale));
      expect(root.textContent).toContain(locale === 'zh_CN' ? '一次更新，把这段时间的变化都补上。' : 'One update, catching up on everything.');
      expect(root.textContent).toContain(locale === 'zh_CN' ? '描边空心字，也认得出。' : 'Outlined glyphs included.');
      expect(root.textContent).toContain(locale === 'zh_CN' ? '设置页更整洁。' : 'Settings stop crowding.');
      expect(root.querySelector('#release-auto-fill-confidence')).toBeNull();
    }
  });

  it('shows the dark mode update in both languages and keeps the previous setting in its own release', () => {
    for (const locale of ['zh_CN', 'en'] as const) {
      const release = releases.find((item) => item.version === pkg.version)!;
      const root = render(releaseIntroductionMarkup(release, pkg.version, locale));
      expect(root.querySelector('[data-release-version]')?.getAttribute('data-release-version')).toBe(pkg.version);
      expect(root.querySelector('h1')?.textContent).toBe(locale === 'zh_CN' ? '暗色模式，柔和一点。' : 'A softer dark mode.');
      expect(root.querySelector('.release-details')?.textContent).toContain(locale === 'zh_CN' ? '一眼看清开关状态' : 'See what’s on');
      expect(root.querySelector('#release-auto-fill-confidence')).toBeNull();
      expect(root.querySelector('.release-notes-body')?.textContent).toContain(locale === 'zh_CN' ? '石板灰' : 'slate');
    }
  });

  it('keeps inline code literal and escapes HTML and unsupported link destinations', () => {
    const changes = [
      '<img src=x onerror=alert(1)> [#15](https://github.com/hongshuo-wang/local-captcha-solver/issues/15)',
      '`[#15](https://github.com/hongshuo-wang/local-captcha-solver/issues/15)`',
      '[#15](javascript:alert(1)) [#15](https://example.com/issues/15)',
      '[#15](https://github.com/hongshuo-wang/local-captcha-solver/issues/14)',
    ];
    const release: Release = { version: '0.0.1', date: '2026-07-01', notes: { zh_CN: [{ title: '', changes }], en: [] } };
    const root = render(releaseIntroductionMarkup(release, '1.4.0', 'zh_CN'));
    const notes = root.querySelector('.release-notes-body')!;
    expect(notes.querySelectorAll('a')).toHaveLength(1);
    expect(notes.querySelector('img, script')).toBeNull();
    expect(notes.querySelector('code')?.textContent).toBe(changes[1].slice(1, -1));
    expect(notes.textContent).toContain(changes[2]);
    expect(notes.textContent).toContain(changes[3]);
  });
});
