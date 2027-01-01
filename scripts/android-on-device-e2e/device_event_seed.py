"""Helpers for seeding the on-device E2E calendar event on the current day."""

from __future__ import annotations

from datetime import datetime, time, timedelta


def device_event_window(
    now: datetime,
    *,
    duration: timedelta = timedelta(hours=1),
    soon: timedelta = timedelta(minutes=5),
    min_remaining: timedelta = timedelta(minutes=20),
    early_fallback_hour: int = 15,
) -> tuple[datetime, datetime]:
    """Return a (start, end) window that stays on ``now``'s local calendar day.

    The Calendar "Today" sidebar only lists events whose start falls on today.
    Seeding at ``now + 1h`` fails after about 23:00 when that start lands on
    tomorrow. Prefer a start a few minutes ahead, clamp the end before 23:59,
    and when too little of the day remains, seed earlier today instead.
    """
    if now.tzinfo is None:
        raise ValueError("now must be timezone-aware")

    today = now.date()
    day_start = datetime.combine(today, time(0, 5), tzinfo=now.tzinfo)
    day_end = datetime.combine(today, time(23, 59), tzinfo=now.tzinfo)

    if day_end - now < min_remaining:
        start = datetime.combine(today, time(early_fallback_hour, 0), tzinfo=now.tzinfo)
        end = min(start + duration, day_end)
        if end <= start:
            end = day_end
        return start, end

    start = max(now + soon, day_start)
    if start.date() != today or start >= day_end:
        start = day_start
    end = start + duration
    if end > day_end:
        end = day_end
    if end <= start:
        start = max(day_start, day_end - duration)
        end = day_end
    return start, end
