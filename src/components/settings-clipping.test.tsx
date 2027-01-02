import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { cleanup, fireEvent, render, renderHook, waitFor } from '@testing-library/react';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { findClippedControls } from '../../bombadil/clipped-controls';
import { useSettings } from '../hooks/useSettings';
import { createI18n, I18nContext } from '../i18n';
import { SettingsView } from './SettingsView';

/**
 * Settings rows at tablet widths (#368, #369, #374, #423). A row that could
 * not wrap clipped its control or crushed its description into a thin column.
 * Renders the real Settings markup, lays it out in Chromium with the real
 * stylesheets, and runs the same detector as the nightly Bombadil property.
 */

const ROOT = path.resolve(__dirname, '../..');
const css = ['tokens.css', 'beacon.css', 'family.css', 'dashboard.css', 'settings.css']
  .map((name) => readFileSync(path.join(ROOT, 'src/styles', name), 'utf-8'))
  .join('\n');
// The app's own font, so text widths do not depend on the machine's fonts.
const inter = readFileSync(
  path.join(ROOT, 'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'),
).toString('base64');

const SECTIONS = [
  'general', 'appearance', 'family', 'calendar', 'integrations', 'display',
  'voice', 'devices', 'chores', 'meals', 'about',
] as const;
type Section = typeof SECTIONS[number];

const now = '2027-01-02T12:00:00.000Z';
const RESPONSES: Record<string, unknown> = {
  '/beacon-api/voice-setup': {
    token: 'voice-token',
    secretsLine: 'beacon_token: "Bearer voice-token"',
    includeLine: 'intent_script: !include_dir_merge_named custom_intents',
    files: [
      { id: 'sentences-en', filename: 'beacon-en.yaml', destination: 'config/custom_sentences/en/beacon.yaml' },
      { id: 'sentences-de', filename: 'beacon-de.yaml', destination: 'config/custom_sentences/de/beacon.yaml' },
      { id: 'intents', filename: 'beacon-intents.yaml', destination: 'config/custom_intents/beacon.yaml' },
    ],
  },
  '/beacon-auth/devices': {
    pairingCode: '123456',
    devices: [{ id: 'd1', label: 'Kitchen tablet', kind: 'device', createdAt: now, lastSeenAt: now, current: true }],
  },
};

/** Marker that the section's async content has rendered. */
const READY: Partial<Record<Section, string>> = {
  voice: 'a.settings-btn',
  devices: '.pair-device-code',
};

async function sectionHtml(section: Section, locale: string): Promise<string> {
  const defaults = renderHook(() => useSettings()).result.current.settings;
  const { container } = render(
    <I18nContext.Provider value={createI18n(locale)}>
      <SettingsView
        settings={{ ...defaults, locale, nightModeEnabled: true }}
        onUpdateSettings={() => {}}
        onResetSettings={() => {}}
        onExportSettings={() => ''}
        onImportSettings={() => {}}
        onClearLocalStorage={() => {}}
        fontStatus={{ headingFellBack: false, bodyFellBack: false }}
        members={[]}
        onAddMember={() => {}}
        onUpdateMember={() => {}}
        onRemoveMember={() => {}}
        connected={false}
        haUrl=""
        calendars={[]}
        onEnterFocusMode={() => {}}
      />
    </I18nContext.Provider>,
  );
  fireEvent.click(container.querySelectorAll('.settings-nav-item')[SECTIONS.indexOf(section)]);
  const ready = READY[section];
  if (ready) await waitFor(() => expect(container.querySelector(ready)).toBeInTheDocument());
  const html = container.innerHTML;
  cleanup();
  return html;
}

function pageHtml(settings: string): string {
  return `<!doctype html>
    <html>
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <style>
          @font-face { font-family: "Inter"; font-weight: 100 900; src: url(data:font/woff2;base64,${inter}); }
          ${css}
        </style>
      </head>
      <body style="margin:0;height:100vh">
        <div class="beacon beacon--sidebar-left" style="height:100%">
          <aside class="sidebar sidebar--desktop"></aside>
          <div class="beacon-main" style="height:100%;min-height:0">${settings}</div>
        </div>
      </body>
    </html>`;
}

describe('Settings rows are not clipped', () => {
  let browser: Browser;

  beforeAll(async () => {
    browser = await chromium.launch({ headless: true });
  }, 30_000);

  afterAll(async () => {
    await browser?.close();
  });

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async (input: unknown) => {
      const match = Object.entries(RESPONSES).find(([url]) => String(input).includes(url));
      return match
        ? { ok: true, status: 200, json: async () => match[1] }
        : { ok: false, status: 404, json: async () => ({}) };
    }));
  });

  async function withPage<T>(
    html: string,
    viewport: { width: number; height: number },
    run: (page: Awaited<ReturnType<Browser['newPage']>>) => Promise<T>,
  ): Promise<T> {
    const page = await browser.newPage({ viewport });
    try {
      await page.setContent(html);
      await page.evaluate(() => document.fonts.ready);
      return await run(page);
    } finally {
      await page.close();
    }
  }

  const clipped = (html: string, viewport: { width: number; height: number }) => withPage(
    html,
    viewport,
    (page) => page.evaluate<string[]>(`(${findClippedControls.toString()})(document, window)`),
  );

  describe.each(['en-US', 'de'])('%s', (locale) => {
    it.each(SECTIONS)('%s shows full text at every supported size', async (section) => {
      const html = pageHtml(await sectionHtml(section, locale));
      for (const viewport of [
        { width: 800, height: 531 },
        { width: 1024, height: 600 },
        { width: 1280, height: 800 },
        { width: 390, height: 844 },
      ]) {
        expect(await clipped(html, viewport), `${section} at ${viewport.width}x${viewport.height}`).toEqual([]);
      }
    }, 30_000);
  });

  it('keeps the pairing code description readable at 800x531 (#369)', async () => {
    const html = pageHtml(await sectionHtml('devices', 'en-US'));
    const box = await withPage(html, { width: 800, height: 531 }, (page) => page
      .locator('.settings-row', { has: page.locator('.pair-device-code') })
      .evaluate((row) => ({
        text: row.querySelector('.settings-row-sublabel')!.getBoundingClientRect().width,
        height: row.getBoundingClientRect().height,
      })));
    expect(box.text).toBeGreaterThanOrEqual(180);
    expect(box.height).toBeLessThan(160);
  }, 30_000);

  it('keeps a short control beside its text at 800x531 (#368)', async () => {
    const html = pageHtml(await sectionHtml('calendar', 'en-US'));
    const sameLine = await withPage(html, { width: 800, height: 531 }, (page) => page
      .locator('.settings-row', { hasText: 'Default Calendar View' })
      .evaluate((row) => {
        const [text, control] = [...row.children].map((el) => el.getBoundingClientRect());
        return control.left >= text.right && control.right <= row.getBoundingClientRect().right;
      }));
    expect(sameLine).toBe(true);
  }, 30_000);

  it('breaks a sentence file path after a slash at 800x531 (#423)', async () => {
    const html = pageHtml(await sectionHtml('voice', 'en-US'));
    const lines = await withPage(html, { width: 800, height: 531 }, (page) => page
      .locator('.settings-row', { hasText: 'English sentences' })
      .locator('.settings-row-sublabel')
      .evaluate((el) => [...el.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE && node.textContent !== '/')
        .map((node) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          return { text: node.textContent, rects: range.getClientRects().length };
        })));
    expect(lines).toContainEqual({ text: 'beacon.yaml', rects: 1 });
  }, 30_000);

  it('detects each kind of clipping', async () => {
    const hits = await clipped(pageHtml(`<div>
      <div style="width:60px">
        <button class="settings-btn" style="width:60px">Download</button>
        <input placeholder="Search entities" style="width:60px" />
        <select style="width:60px"><option value="">All domains</option></select>
      </div>
      <div class="settings-segment" style="width:40px;flex-wrap:nowrap">
        <button class="settings-segment-btn">Week</button><button class="settings-segment-btn">Month</button>
      </div>
      <div class="settings-row"><div class="settings-row-sublabel" style="width:65px">Also in the Beacon startup log.</div></div>
    </div>`), { width: 800, height: 531 });
    for (const expected of [
      /^clipped button.*Download/,
      /^clipped input.*Search entities/,
      /^clipped select.*All domains/,
      /^clipped div\.settings-segment.*WeekMonth/,
      /^squeezed .*Also in the Beacon startup log/,
    ]) {
      expect(hits).toContainEqual(expect.stringMatching(expected));
    }
  }, 30_000);

  it('ignores the intentional cases listed in FALSE_ALARMS.md', async () => {
    const hits = await clipped(pageHtml(`<div>
      <button class="sidebar-icon sidebar-icon--active">Chores</button>
      <select style="width:60px"><option value="light.kitchen">Kitchen ceiling light</option></select>
      <div class="settings-row">
        <div class="settings-row-sublabel settings-status-lines" style="width:80px">Ready<br />Synced</div>
      </div>
      <div aria-hidden="true"><button class="settings-btn" style="width:40px">Download</button></div>
    </div>`), { width: 800, height: 531 });
    expect(hits).toEqual([]);
  }, 30_000);
});
