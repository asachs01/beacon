#!/usr/bin/env python3
"""Unit tests for on-device E2E device-calendar event seeding times."""

from __future__ import annotations

import unittest
from datetime import datetime, timezone

from device_event_seed import device_event_window


UTC = timezone.utc


class DeviceEventWindowTests(unittest.TestCase):
    def assert_same_local_day(self, now: datetime, start: datetime, end: datetime) -> None:
        self.assertEqual(start.date(), now.date())
        self.assertEqual(end.date(), now.date())
        self.assertLess(start, end)

    def test_midday_starts_five_minutes_ahead(self) -> None:
        now = datetime(2027, 1, 1, 12, 0, tzinfo=UTC)
        start, end = device_event_window(now)
        self.assert_same_local_day(now, start, end)
        self.assertEqual(start, datetime(2027, 1, 1, 12, 5, tzinfo=UTC))
        self.assertEqual(end, datetime(2027, 1, 1, 13, 5, tzinfo=UTC))

    def test_near_midnight_clamps_end_to_today(self) -> None:
        now = datetime(2027, 1, 1, 23, 10, tzinfo=UTC)
        start, end = device_event_window(now)
        self.assert_same_local_day(now, start, end)
        self.assertEqual(start, datetime(2027, 1, 1, 23, 15, tzinfo=UTC))
        self.assertEqual(end, datetime(2027, 1, 1, 23, 59, tzinfo=UTC))

    def test_late_evening_seeds_earlier_today(self) -> None:
        now = datetime(2027, 1, 1, 23, 55, tzinfo=UTC)
        start, end = device_event_window(now)
        self.assert_same_local_day(now, start, end)
        self.assertEqual(start, datetime(2027, 1, 1, 15, 0, tzinfo=UTC))
        self.assertEqual(end, datetime(2027, 1, 1, 16, 0, tzinfo=UTC))

    def test_rejects_naive_datetime(self) -> None:
        with self.assertRaises(ValueError):
            device_event_window(datetime(2027, 1, 1, 12, 0))


if __name__ == "__main__":
    unittest.main()
