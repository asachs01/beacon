---
name: calendar
description: >
  Use this skill when working with Beacon calendar events — viewing schedules,
  creating events, or understanding how calendars map to family members.
triggers:
  - beacon calendar
  - beacon schedule
  - beacon event
  - create event beacon
  - family schedule
  - what's on today
---

# Beacon Calendar

## Overview

Beacon reads calendars from Home Assistant (Google Calendar, CalDAV, local calendars). Each family member can be linked to their own calendar for per-person schedule views.

## Viewing Events

Use `beacon_get_calendar` with optional `days_ahead` (default: 0 = today only). It reads every calendar Home Assistant lists. There is no way to pick one calendar or a start date.

The result is `{ start, end, calendars }`. `calendars` maps each calendar's name to its events, and calendars with no events in the window are left out. Calendars that error are skipped without a message. Events are returned as Home Assistant gives them: `summary`, `start`, `end`, and `description` or `location` when set. Timed events carry `start.dateTime` and `end.dateTime`. All-day events carry `start.date` and `end.date`. There is no `all_day` field.

The window runs from local midnight today through the end of day `days_ahead`.

## Creating Events

Use `beacon_create_event` with:
- `calendar` — calendar name or entity_id (e.g., "Aaron" or "calendar.aaron_sachs")
- `summary` — event title
- `start` / `end` — ISO 8601 datetime or YYYY-MM-DD for all-day
- `all_day` — boolean (optional). When `true`, `start` and `end` are sent as dates; otherwise they are sent as date-times

`calendar` is matched against Home Assistant calendars: an exact entity ID first, then a case-insensitive match on the calendar name or entity ID. If nothing matches, the error lists the available calendars.

For all-day events Home Assistant treats `end` as exclusive, so use the day after the last day.

### Examples

Timed event:
```
calendar: "calendar.aaron_sachs"
summary: "Doctor appointment"
start: "2026-04-05T14:00:00"
end: "2026-04-05T15:00:00"
```

All-day event:
```
calendar: "calendar.family"
summary: "Spring Break"
start: "2026-04-07"
end: "2026-04-12"   # exclusive: covers April 7 through 11
all_day: true
```

## Calendar-to-Person Mapping

Family members have an optional `calendar_entity` field that links to their primary HA calendar, and an optional `additional_calendar_entities` list for more (for example a sports team calendar). This enables per-member columns on the dashboard. Assign via Beacon Settings > Family Members > Edit > Calendar dropdown. `beacon_list_family_members` returns these fields. Events from calendars no member owns appear in an "Other" column.

Common entity patterns:
- Google Calendar: `calendar.aaron_sachs`, `calendar.ashley_sachs`
- Local Calendar: `calendar.lennon`, `calendar.elliott`
- CalDAV: `calendar.caldav_work`
