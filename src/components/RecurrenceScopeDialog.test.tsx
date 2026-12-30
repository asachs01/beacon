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
});
