import { useTranslation } from '../i18n';

/**
 * Inline calendar banner when Home Assistant stops answering calendar
 * fetches. Kept out of App so the message can be unit-tested without
 * mounting the full dashboard.
 */
export function CalendarUnreachableNote({ show }: { show: boolean }) {
  const { t } = useTranslation();
  if (!show) return null;

  return (
    <div className="calendar-unreachable-note" role="status">
      {t('calendar.unreachableHa')}
    </div>
  );
}
