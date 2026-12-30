import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EventModal, EventFormData } from './EventModal';
import { CalendarEvent, CalendarInfo } from '../types';

const calendars: CalendarInfo[] = [
  { id: 'cal-1', name: 'Family Calendar', color: '#10b981' },
];

function makeEvent(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: 'evt-1',
    title: 'Soccer Practice',
    start: '2026-08-02T16:00:00',
    end: '2026-08-02T17:30:00', // 1.5hr duration
    allDay: false,
    calendarId: 'cal-1',
    calendarName: 'Family Calendar',
    color: '#10b981',
    ...overrides,
  };
}

describe('EventModal', () => {
  it('hides delete while guest mode blocks it', () => {
    render(
      <EventModal
        event={makeEvent()}
        calendars={calendars}
        onSave={vi.fn()}
        onDelete={vi.fn()}
        allowDelete={false}
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('auto-shifts the end time to preserve duration when start time changes', () => {
    const onSave = vi.fn();
    render(
      <EventModal
        event={makeEvent()}
        calendars={calendars}
        onSave={onSave}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />
    );

    const startTime = document.getElementById('event-start-time') as HTMLInputElement;
    expect(startTime.value).toBe('16:00');

    fireEvent.change(startTime, { target: { value: '18:00' } });

    const endTime = document.getElementById('event-end-time') as HTMLInputElement;
    // Original duration was 1.5hr (16:00 -> 17:30); shifting start to 18:00
    // should preserve that duration, landing end at 19:30.
    expect(endTime.value).toBe('19:30');
  });

  it('blocks submission and shows an inline error when end <= start', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(
      <EventModal
        event={makeEvent()}
        calendars={calendars}
        onSave={onSave}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />
    );

    // Manually set an invalid end time (touches end field, disabling auto-shift)
    const endTime = document.getElementById('event-end-time') as HTMLInputElement;
    await user.clear(endTime);
    await user.type(endTime, '15:00'); // before the 16:00 start

    const submitBtn = screen.getByRole('button', { name: 'Save' });
    await user.click(submitBtn);

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/end time must be after/i);
  });

  it('calls onSave for a valid edit (App.tsx is responsible for routing create vs update)', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(
      <EventModal
        event={makeEvent()}
        calendars={calendars}
        onSave={onSave}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />
    );

    const submitBtn = screen.getByRole('button', { name: 'Save' });
    await user.click(submitBtn);

    expect(onSave).toHaveBeenCalledTimes(1);
    const [calendarId, data] = onSave.mock.calls[0] as [string, EventFormData];
    expect(calendarId).toBe('cal-1');
    expect(data.summary).toBe('Soccer Practice');
  });

  it('blocks edit/delete and shows an error for events without a stable provider id', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    const onDelete = vi.fn();
    render(
      <EventModal
        event={makeEvent({ hasStableId: false })}
        calendars={calendars}
        onSave={onSave}
        onDelete={onDelete}
        onClose={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/no stable ID/i);

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('surfaces an error from a rejected onSave instead of failing silently', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockRejectedValue(new Error('HA rejected the update'));
    render(
      <EventModal
        event={makeEvent()}
        calendars={calendars}
        onSave={onSave}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('HA rejected the update');
  });

  it('surfaces an error from a rejected onDelete instead of failing silently', async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn().mockRejectedValue(new Error('HA rejected the delete'));
    render(
      <EventModal
        event={makeEvent()}
        calendars={calendars}
        onSave={vi.fn()}
        onDelete={onDelete}
        onClose={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('HA rejected the delete');
  });

  it('requires a second tap before deleting a one-time device event', async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    render(
      <EventModal
        event={makeEvent({
          sourceKind: 'device',
          isPartOfSeries: false,
          calendarId: 'device:a',
          calendarName: 'Personal',
        })}
        calendars={[{ id: 'device:a', name: 'Personal', color: '#3b82f6', sourceKind: 'device' }]}
        onSave={vi.fn()}
        onDelete={onDelete}
        onClose={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Confirm delete' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(onDelete).toHaveBeenCalledWith('device:a', 'evt-1');
  });

  it('requires a second tap before deleting a one-time signed-in event', async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    render(
      <EventModal
        event={makeEvent({
          sourceKind: 'google',
          isPartOfSeries: false,
          calendarId: 'google:primary',
          calendarName: 'Personal',
        })}
        calendars={[{ id: 'google:primary', name: 'Personal', color: '#3b82f6', sourceKind: 'google' }]}
        onSave={vi.fn()}
        onDelete={onDelete}
        onClose={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Confirm delete' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(onDelete).toHaveBeenCalledWith('google:primary', 'evt-1');
  });

  it('deletes a non-device event on the first tap', async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    render(
      <EventModal
        event={makeEvent()}
        calendars={calendars}
        onSave={vi.fn()}
        onDelete={onDelete}
        onClose={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onDelete).toHaveBeenCalledWith('cal-1', 'evt-1');
  });

  it('stays mounted and ignores overlay dismiss while inert under the scope dialog', () => {
    const onClose = vi.fn();
    const { container, rerender } = render(
      <EventModal
        event={makeEvent()}
        calendars={calendars}
        onSave={vi.fn()}
        onDelete={vi.fn()}
        onClose={onClose}
        inert
      />,
    );
    // inert removes the dialog from the a11y tree (expected while the scope
    // picker is above it); assert via DOM that the form is still mounted.
    expect(container.querySelector('.modal-title')).toHaveTextContent('Event Details');
    fireEvent.click(container.querySelector('.modal-overlay')!);
    expect(onClose).not.toHaveBeenCalled();
    expect(container.querySelector('.modal-close')).toBeDisabled();

    rerender(
      <EventModal
        event={makeEvent()}
        calendars={calendars}
        onSave={vi.fn()}
        onDelete={vi.fn()}
        onClose={onClose}
        inert={false}
      />,
    );
    fireEvent.click(container.querySelector('.modal-overlay')!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('lists only writable calendars plus the event current calendar when editing', () => {
    const mixed: CalendarInfo[] = [
      { id: 'cal-1', name: 'Personal', color: '#3b82f6', readOnly: false },
      { id: 'cal-ro', name: 'Holidays', color: '#ef4444', readOnly: true },
      { id: 'ics-1', name: 'School', color: '#10b981', readOnly: true, sourceKind: 'ics' },
    ];
    render(
      <EventModal
        event={makeEvent({ calendarId: 'cal-1' })}
        calendars={mixed.filter((c) => !c.readOnly || c.id === 'cal-1')}
        onSave={vi.fn()}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const options = screen.getAllByRole('option').map((o) => o.textContent);
    expect(options.some((t) => t?.includes('Personal'))).toBe(true);
    expect(options.some((t) => t?.includes('Holidays'))).toBe(false);
    expect(options.some((t) => t?.includes('School'))).toBe(false);
  });
});
