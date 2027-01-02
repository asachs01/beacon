import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { I18nContext, createI18n } from '../i18n';
import { CalendarUnreachableNote } from './CalendarUnreachableNote';

afterEach(() => {
  cleanup();
});

describe('CalendarUnreachableNote', () => {
  it('renders the unreachable copy when show is true', () => {
    render(
      <I18nContext.Provider value={createI18n('en')}>
        <CalendarUnreachableNote show />
      </I18nContext.Provider>,
    );

    expect(screen.getByRole('status')).toHaveTextContent(
      "Can't reach Home Assistant. Showing the last calendar we loaded.",
    );
  });

  it('renders nothing when show is false', () => {
    const { container } = render(
      <I18nContext.Provider value={createI18n('en')}>
        <CalendarUnreachableNote show={false} />
      </I18nContext.Provider>,
    );

    expect(container).toBeEmptyDOMElement();
  });
});
