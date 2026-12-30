import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { de } from '../i18n/translations/de';
import { en } from '../i18n/translations/en';
import { es } from '../i18n/translations/es';
import { fr } from '../i18n/translations/fr';
import { it as itIT } from '../i18n/translations/it';
import { ja } from '../i18n/translations/ja';
import { ko } from '../i18n/translations/ko';
import { nl } from '../i18n/translations/nl';
import { pt } from '../i18n/translations/pt';

/**
 * Regression guards for phone calendar chrome:
 * sentence-case day / all-day labels, single-line time gutter at 360–440px.
 */

const SRC = path.resolve(__dirname, '..');
const CSS = readFileSync(path.join(SRC, 'styles', 'beacon.css'), 'utf8');

function block(selector: string): string {
  const match = CSS.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{[^}]+\\}`, 'm'));
  expect(match, selector).toBeTruthy();
  return match![0];
}

function phoneTimeAxisWidth(): number {
  const phone = CSS.match(/@media\s*\(\s*max-width:\s*480px\s*\)\s*\{[\s\S]*?--time-axis-width:\s*(\d+)px/);
  expect(phone, 'phone --time-axis-width').toBeTruthy();
  return Number(phone![1]);
}

const LOCALES = { en, de, nl, es, pt, fr, it: itIT, ja, ko } as const;

describe('phone calendar labels', () => {
  it('drops uppercase on week day names, all-day gutter, and month weekdays', () => {
    for (const selector of ['.week-header-day-name', '.week-allday-label', '.month-weekday']) {
      expect(block(selector), selector).not.toMatch(/text-transform:\s*uppercase/);
    }
  });

  it('keeps week time and all-day gutter labels on one line', () => {
    expect(block('.week-time-label')).toMatch(/white-space:\s*nowrap/);
    expect(block('.week-allday-label')).toMatch(/white-space:\s*nowrap/);
  });

  it('sizes the phone time axis wide enough for two-digit hours at 360–440px', () => {
    expect(phoneTimeAxisWidth()).toBeGreaterThanOrEqual(52);
  });

  it('keeps all-day gutter copy compact across the 9 locales', () => {
    // Empirically fits in a 56px gutter at ~0.55rem with 4px padding.
    const maxChars = 12;
    for (const [locale, table] of Object.entries(LOCALES)) {
      const label = table['weekCalendar.allDayGutter'];
      expect(label, locale).toBeTruthy();
      expect(label.length, `${locale}: ${label}`).toBeLessThanOrEqual(maxChars);
      // Cased scripts must stay sentence case (ja/ko have no case).
      if (/[A-Za-zÀ-ÿ]/.test(label)) {
        expect(label, locale).not.toBe(label.toUpperCase());
      }
    }
  });
});
