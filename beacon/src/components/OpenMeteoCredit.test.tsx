import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nContext, createI18n } from '../i18n';
import { OPEN_METEO_HOME_URL } from '../on-device/open-meteo';
import { OpenMeteoCredit } from './OpenMeteoCredit';

const openExternalUrl = vi.fn();

vi.mock('../native/open-external', () => ({
  openExternalUrl: (...args: unknown[]) => openExternalUrl(...args),
}));

afterEach(() => {
  cleanup();
  openExternalUrl.mockReset();
});

describe('OpenMeteoCredit', () => {
  it('links to Open-Meteo and opens externally instead of navigating the WebView', () => {
    render(
      <I18nContext.Provider value={createI18n('en')}>
        <OpenMeteoCredit />
      </I18nContext.Provider>,
    );
    const link = screen.getByRole('link', { name: 'Weather data by Open-Meteo.com' });
    expect(link).toHaveAttribute('href', OPEN_METEO_HOME_URL);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    fireEvent.click(link);
    expect(openExternalUrl).toHaveBeenCalledWith(OPEN_METEO_HOME_URL);
  });
});
