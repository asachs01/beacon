---
name: family-schedule
description: Show today's schedule for each family member
arguments:
  - name: days
    description: Number of days to show (default 1 = today only)
    required: false
---

# Family Schedule

Show a per-person breakdown of calendar events.

## Steps

1. Call `beacon_list_family_members` to get all members and their `calendar_entity` (and `additional_calendar_entities`, if set)
2. Call `beacon_get_calendar` with `days_ahead` set to the requested number of days minus one (it counts days after today, so the default of 1 day means `days_ahead: 0`)
3. The result groups events by calendar *name*. The keys are Home Assistant's calendar names, not entity IDs, so match them to each member's `calendar_entity` by comparing the name to the entity ID (for example `calendar.aaron_sachs` and "Aaron Sachs"). Show events from calendars you cannot match under "Other"
4. Present each member's schedule in a clear format

## Example Output

```
📅 Family Schedule — Wednesday, April 2

👨 Aaron:
  9:00 AM - Team standup
  2:00 PM - Dentist appointment

👩 Ashley:
  10:00 AM - PTA meeting
  4:00 PM - Soccer practice (Lennon)

🧒 Lennon:
  (nothing today)

🧒 Elliott:
  (nothing today)
```
