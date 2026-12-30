import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { I18nContext, createI18n } from '../i18n';
import { RecurrenceScopeDialog } from './RecurrenceScopeDialog';

describe('RecurrenceScopeDialog', () => {
  it('requires an explicit scope choice and never auto-selects all', () => {
    const onChoose = vi.fn();
    const onCancel = vi.fn();
    render(
      <I18nContext.Provider value={createI18n('en')}>
        <RecurrenceScopeDialog mode="edit" onChoose={onChoose} onCancel={onCancel} />
      </I18nContext.Provider>,
    );
    expect(screen.getByText('Edit recurring event')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Only this event' }));
    expect(onChoose).toHaveBeenCalledWith('this');
    fireEvent.click(screen.getByRole('button', { name: 'All events in the series' }));
    expect(onChoose).toHaveBeenCalledWith('all');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalled();
  });

  it('surfaces mutation errors and disables actions while busy', () => {
    const onChoose = vi.fn();
    const onCancel = vi.fn();
    render(
      <I18nContext.Provider value={createI18n('en')}>
        <RecurrenceScopeDialog
          mode="delete"
          busy
          error="Native calendar rejected the change."
          onChoose={onChoose}
          onCancel={onCancel}
        />
      </I18nContext.Provider>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Native calendar rejected the change.');
    expect(screen.getByRole('button', { name: 'Only this event' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Only this event' }));
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('hides All events when allowAll is false and explains why', () => {
    render(
      <I18nContext.Provider value={createI18n('en')}>
        <RecurrenceScopeDialog
          mode="edit"
          allowAll={false}
          onChoose={vi.fn()}
          onCancel={vi.fn()}
        />
      </I18nContext.Provider>,
    );
    expect(screen.queryByRole('button', { name: 'All events in the series' })).toBeNull();
    expect(screen.getByText(/All events in the series is unavailable/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Only this event' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'This and future events' })).toBeInTheDocument();
  });
});
