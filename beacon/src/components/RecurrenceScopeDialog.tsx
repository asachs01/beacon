import type { RecurrenceEditScope } from '../calendar-sources/types';
import { useTranslation } from '../i18n';

interface RecurrenceScopeDialogProps {
  mode: 'edit' | 'delete';
  onChoose: (scope: RecurrenceEditScope) => void;
  onCancel: () => void;
  /** True while a scoped mutation is in flight. */
  busy?: boolean;
  /** Inline error from a failed scoped mutation (dialog stays open). */
  error?: string | null;
  /**
   * When false, hide "All events in the series" (e.g. a time change without a
   * known series start, which would silently drop the new times).
   */
  allowAll?: boolean;
}

/**
 * Explicit scope picker for recurring device-calendar mutations.
 * Never defaults to "all" — the user must choose.
 */
export function RecurrenceScopeDialog({
  mode,
  onChoose,
  onCancel,
  busy = false,
  error = null,
  allowAll = true,
}: RecurrenceScopeDialogProps) {
  const { t } = useTranslation();
  const title = mode === 'delete'
    ? t('eventModal.recurrenceScopeDeleteTitle')
    : t('eventModal.recurrenceScopeEditTitle');
  const body = mode === 'delete'
    ? t('eventModal.recurrenceScopeDeleteBody')
    : t('eventModal.recurrenceScopeEditBody');

  return (
    <div className="modal-overlay" onClick={busy ? undefined : onCancel} role="presentation">
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="recurrence-scope-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="recurrence-scope-title" className="modal-title">{title}</h2>
          <button
            type="button"
            className="modal-close"
            onClick={onCancel}
            aria-label={t('common.close')}
            disabled={busy}
          >
            &#x2715;
          </button>
        </div>
        <div className="modal-body">
          <p className="settings-row-sublabel" style={{ marginTop: 0 }}>{body}</p>
          {!allowAll && mode === 'edit' && (
            <p className="settings-row-sublabel" style={{ marginTop: 8 }}>
              {t('eventModal.recurrenceScopeAllUnavailable')}
            </p>
          )}
          {error && (
            <div className="modal-error" role="alert">
              {error}
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button
              type="button"
              className="settings-btn settings-btn--primary"
              disabled={busy}
              onClick={() => onChoose('this')}
            >
              {t('eventModal.recurrenceScopeThis')}
            </button>
            <button
              type="button"
              className="settings-btn"
              disabled={busy}
              onClick={() => onChoose('thisAndFuture')}
            >
              {t('eventModal.recurrenceScopeThisAndFuture')}
            </button>
            {allowAll && (
              <button
                type="button"
                className="settings-btn"
                disabled={busy}
                onClick={() => onChoose('all')}
              >
                {t('eventModal.recurrenceScopeAll')}
              </button>
            )}
            <button type="button" className="settings-btn" disabled={busy} onClick={onCancel}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
