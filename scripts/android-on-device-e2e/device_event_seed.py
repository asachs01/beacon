"""Helpers for seeding the on-device E2E calendar event on the current day."""

from __future__ import annotations

from datetime import datetime, time, timedelta, tzinfo
from zoneinfo import ZoneInfo


def timezone_from_prop(name: str | None) -> tzinfo:
    """Resolve an Android ``persist.sys.timezone`` value to a tzinfo."""
    cleaned = (name or "").strip() or "UTC"
    aliases = {
        "UTC": "UTC",
        "GMT": "UTC",
        "Etc/UTC": "UTC",
        "Etc/GMT": "UTC",
    }
    cleaned = aliases.get(cleaned, cleaned)
    try:
        return ZoneInfo(cleaned)
    except Exception:
        return ZoneInfo("UTC")


def device_event_window(
    now: datetime,
    *,
    duration: timedelta = timedelta(hours=1),
    soon: timedelta = timedelta(minutes=5),
    min_remaining: timedelta = timedelta(minutes=20),
    late_window: timedelta = timedelta(minutes=10),
) -> tuple[datetime, datetime]:
    """Return a (start, end) window that stays on ``now``'s local calendar day.

    ``now`` must be timezone-aware in the *emulator's* local zone (not assumed
    UTC). The Calendar "Today" sidebar lists same-day starts and does not hide
    past events, but a 15:00 fallback near midnight is easy to miss in the
    evening-scrolled week grid. Prefer a start a few minutes ahead, clamp the
    end before 23:59, and when too little of the day remains, seed a short
    event that ends at 23:59 today.
    """
    if now.tzinfo is None:
        raise ValueError("now must be timezone-aware")

    today = now.date()
    day_start = datetime.combine(today, time(0, 5), tzinfo=now.tzinfo)
    day_end = datetime.combine(today, time(23, 59), tzinfo=now.tzinfo)

    if day_end - now < min_remaining:
        end = day_end
        candidate = now + soon
        if candidate.date() == today and candidate < end:
            start = candidate
        else:
            start = max(day_start, end - late_window)
        if start >= end:
            start = max(day_start, end - timedelta(minutes=1))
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
