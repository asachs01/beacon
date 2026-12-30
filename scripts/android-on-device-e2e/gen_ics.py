#!/usr/bin/env python3
"""Generate a deterministic https-served ICS feed with events around today."""

from __future__ import annotations

import argparse
from datetime import date, datetime, timedelta, timezone
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--title", default="E2E Soccer Practice")
    args = parser.parse_args()

    today = date.today()
    # All-day events for today and tomorrow so week/month views always show one.
    days = [today, today + timedelta(days=1), today + timedelta(days=2)]
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Beacon E2E//ONDEVICE//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "X-WR-CALNAME:Beacon E2E Feed",
    ]
    for index, day in enumerate(days):
        uid = f"beacon-e2e-{day.isoformat()}-{index}@beaconfamily.app"
        end = day + timedelta(days=1)
        title = args.title if index == 0 else f"{args.title} (day {index + 1})"
        lines.extend(
            [
                "BEGIN:VEVENT",
                f"UID:{uid}",
                f"DTSTAMP:{stamp}",
                f"DTSTART;VALUE=DATE:{day.strftime('%Y%m%d')}",
                f"DTEND;VALUE=DATE:{end.strftime('%Y%m%d')}",
                f"SUMMARY:{title}",
                "DESCRIPTION:Generated for Beacon on-device Android E2E",
                "END:VEVENT",
            ]
        )
    lines.append("END:VCALENDAR")
    Path(args.out).write_text("\r\n".join(lines) + "\r\n", encoding="utf-8")
    print(args.out)


if __name__ == "__main__":
    main()
