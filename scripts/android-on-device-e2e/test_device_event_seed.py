#!/usr/bin/env python3
"""Unit tests for on-device E2E device-calendar event seeding times."""

from __future__ import annotations

import unittest
from datetime import datetime, time, timezone
from zoneinfo import ZoneInfo

from device_event_seed import device_event_window, timezone_from_prop


UTC = timezone.utc
ETC_UTC = timezone_from_prop("Etc/UTC")


class DeviceEventWindowTests(unittest.TestCase):
    def assert_visible_today_event(self, now: datetime, start: datetime, end: datetime) -> None:
        """Calendar Today lists same-day starts and does not hide past ones."""
        self.assertEqual(start.tzinfo, now.tzinfo)
        self.assertEqual(end.tzinfo, now.tzinfo)
        self.assertEqual(start.date(), now.date(), "seeded start must stay on emulator today")
        self.assertEqual(end.date(), now.date(), "seeded end must stay on emulator today")
        self.assertLess(start, end)
        day_end = datetime.combine(now.date(), time(23, 59), tzinfo=now.tzinfo)
        self.assertLessEqual(end, day_end)
        # A tomorrow start would vanish from Today's sidebar; reject that explicitly.
        self.assertNotEqual(start.date().toordinal(), now.date().toordinal() + 1)

    def test_midday_starts_five_minutes_ahead(self) -> None:
        now = datetime(2027, 1, 1, 12, 0, tzinfo=ETC_UTC)
        start, end = device_event_window(now)
        self.assert_visible_today_event(now, start, end)
        self.assertEqual(start, datetime(2027, 1, 1, 12, 5, tzinfo=ETC_UTC))
        self.assertEqual(end, datetime(2027, 1, 1, 13, 5, tzinfo=ETC_UTC))

    def test_etc_utc_2300_stays_on_today_and_visible(self) -> None:
        now = datetime(2027, 1, 1, 23, 0, tzinfo=ETC_UTC)
        start, end = device_event_window(now)
        self.assert_visible_today_event(now, start, end)
        self.assertEqual(start, datetime(2027, 1, 1, 23, 5, tzinfo=ETC_UTC))
        self.assertEqual(end, datetime(2027, 1, 1, 23, 59, tzinfo=ETC_UTC))

    def test_etc_utc_2330_stays_on_today_and_visible(self) -> None:
        now = datetime(2027, 1, 1, 23, 30, tzinfo=ETC_UTC)
        start, end = device_event_window(now)
        self.assert_visible_today_event(now, start, end)
        self.assertEqual(start, datetime(2027, 1, 1, 23, 35, tzinfo=ETC_UTC))
        self.assertEqual(end, datetime(2027, 1, 1, 23, 59, tzinfo=ETC_UTC))

    def test_etc_utc_2359_stays_on_today_and_visible(self) -> None:
        now = datetime(2027, 1, 1, 23, 59, tzinfo=ETC_UTC)
        start, end = device_event_window(now)
        self.assert_visible_today_event(now, start, end)
        self.assertEqual(start, datetime(2027, 1, 1, 23, 49, tzinfo=ETC_UTC))
        self.assertEqual(end, datetime(2027, 1, 1, 23, 59, tzinfo=ETC_UTC))

    def test_near_midnight_clamps_end_to_today(self) -> None:
        now = datetime(2027, 1, 1, 23, 10, tzinfo=ETC_UTC)
        start, end = device_event_window(now)
        self.assert_visible_today_event(now, start, end)
        self.assertEqual(start, datetime(2027, 1, 1, 23, 15, tzinfo=ETC_UTC))
        self.assertEqual(end, datetime(2027, 1, 1, 23, 59, tzinfo=ETC_UTC))

    def test_late_evening_prefers_short_window_ending_at_2359(self) -> None:
        now = datetime(2027, 1, 1, 23, 45, tzinfo=ETC_UTC)
        start, end = device_event_window(now)
        self.assert_visible_today_event(now, start, end)
        self.assertEqual(start, datetime(2027, 1, 1, 23, 50, tzinfo=ETC_UTC))
        self.assertEqual(end, datetime(2027, 1, 1, 23, 59, tzinfo=ETC_UTC))

    def test_almost_midnight_keeps_short_same_day_window(self) -> None:
        now = datetime(2027, 1, 1, 23, 58, tzinfo=ETC_UTC)
        start, end = device_event_window(now)
        self.assert_visible_today_event(now, start, end)
        self.assertEqual(start, datetime(2027, 1, 1, 23, 49, tzinfo=ETC_UTC))
        self.assertEqual(end, datetime(2027, 1, 1, 23, 59, tzinfo=ETC_UTC))

    def test_uses_emulator_local_timezone_for_day_boundary(self) -> None:
        # 22:50 in America/New_York is already 03:50 UTC next calendar day.
        now = datetime(2027, 1, 2, 3, 50, tzinfo=UTC).astimezone(ZoneInfo("America/New_York"))
        self.assertEqual(now.date().isoformat(), "2027-01-01")
        start, end = device_event_window(now)
        self.assert_visible_today_event(now, start, end)
        self.assertEqual(start, datetime(2027, 1, 1, 22, 55, tzinfo=ZoneInfo("America/New_York")))

    def test_timezone_from_prop_defaults_and_parses(self) -> None:
        self.assertEqual(timezone_from_prop(None).key, "UTC")
        self.assertEqual(timezone_from_prop("").key, "UTC")
        self.assertEqual(timezone_from_prop("Etc/UTC").key, "UTC")
        self.assertEqual(timezone_from_prop("GMT").key, "UTC")
        self.assertEqual(timezone_from_prop("America/New_York").key, "America/New_York")
        self.assertEqual(timezone_from_prop("Not/AZone").key, "UTC")

    def test_rejects_naive_datetime(self) -> None:
        with self.assertRaises(ValueError):
            device_event_window(datetime(2027, 1, 1, 12, 0))


if __name__ == "__main__":
    unittest.main()
