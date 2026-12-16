import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { I18nContext, createI18n } from '../i18n';
import { setAddonBaseUrl } from '../api/addon-connection';
import { RemoteUiFallback } from './RemoteUiFallback';

describe('RemoteUiFallback', () => {
  it('offers retry, the built-in UI, and connection settings', () => {
    setAddonBaseUrl('http://homeassistant.local:3000');
    const onRetry = vi.fn();
    const onUseBundled = vi.fn();
    const onServerSettings = vi.fn();
    render(
      <I18nContext.Provider value={createI18n('en-US')}>
        <RemoteUiFallback
          reason="timeout"
          onRetry={onRetry}
          onUseBundled={onUseBundled}
          onServerSettings={onServerSettings}
        />
      </I18nContext.Provider>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('http://homeassistant.local:3000');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use built-in version' }));
    fireEvent.click(screen.getByRole('button', { name: 'Connection settings' }));
    expect(onRetry).toHaveBeenCalledOnce();
    expect(onUseBundled).toHaveBeenCalledOnce();
    expect(onServerSettings).toHaveBeenCalledOnce();
    setAddonBaseUrl(null);
  });

  it('explains an incompatible server without sending the user to another host', () => {
    setAddonBaseUrl('http://homeassistant.local:3000');
    render(
      <I18nContext.Provider value={createI18n('en-US')}>
        <RemoteUiFallback
          reason="too-new"
          onRetry={() => {}}
          onUseBundled={() => {}}
        />
      </I18nContext.Provider>,
    );
    expect(screen.getByRole('alert').textContent).toMatch(/newer than the app/i);
    expect(screen.queryByRole('link')).toBeNull();
    setAddonBaseUrl(null);
  });
});
