import { CalendarInfo } from '../types';

interface FamilyFilterProps {
  calendars: CalendarInfo[];
  /** Calendars toggled off in this view. The pill stays and shows the off state. */
  hiddenCalendars: Set<string>;
  /**
   * Settings → Calendar ids. Omitted from the pill bar.
   * A pill tap must not write this list.
   */
  permanentlyHiddenCalendars?: readonly string[];
  onToggle: (calendarId: string) => void;
}

const HIDDEN_DOT = '#d1d5db';

export function FamilyFilter({
  calendars,
  hiddenCalendars,
  permanentlyHiddenCalendars = [],
  onToggle,
}: FamilyFilterProps) {
  const removed = new Set(permanentlyHiddenCalendars);
  const pills = calendars.filter((cal) => !removed.has(cal.id));
  if (pills.length === 0) return null;

  return (
    <div className="family-filter">
      {pills.map((cal) => {
        const isHidden = hiddenCalendars.has(cal.id);
        return (
          <button
            key={cal.id}
            type="button"
            className={`filter-pill ${isHidden ? 'filter-pill--hidden' : 'filter-pill--active'}`}
            aria-pressed={!isHidden}
            onClick={() => onToggle(cal.id)}
          >
            <span
              className="filter-dot"
              style={{ backgroundColor: isHidden ? HIDDEN_DOT : cal.color }}
            />
            <span className="filter-name">{cal.name}</span>
          </button>
        );
      })}
    </div>
  );
}
