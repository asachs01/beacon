---
name: chores
description: >
  Use this skill when creating, managing, or querying family chores in Beacon.
  Covers chore creation with assignments, frequencies, completion limits,
  payouts, balances, and completion tracking.
triggers:
  - beacon chore
  - create chore
  - family chore
  - chore assignment
  - allowance
  - chore payout
  - leaderboard
---

# Beacon Chores

## Overview

Chores are tasks assigned to family members with optional dollar payouts. Each completion earns the chore's `value_cents`, and a child's balance is what they have earned minus what has been paid out. Streaks and the leaderboard are shown in the Beacon app; the MCP tools do not return them.

## Creating a Chore

Use `beacon_create_chore` with:
- `name` (required) — e.g., "Make bed", "Feed the dog". A chore with the same name (any case) already existing is rejected
- `assigned_to` — array of family member names (case-insensitive exact match; an unknown name returns an error that lists the available members)
- `frequency` — `daily` (default), `weekly`, or `once`. Weekly stays done until the next week. One-time leaves the chart after the chore day it was completed. A chore with no completion is still due. The week follows Settings → General → Week Starts On (Sunday by default) and rolls at Daily Reset Time in the household time zone, not UTC.
- `days_of_week` — the weekdays the chore runs on, as names (`"Tue"`, `"Saturday"`) or numbers 0 (Sunday) to 6 (Saturday). Omit, `[]`, or all seven for every day. On other days the chore is off the chart, is not due, and does not break a streak
- `max_completions` — how many times a member can complete it per period (daily or weekly). Omit for unlimited
- `value_cents` — payout in cents (e.g., 100 = $1.00; default 0)
- `icon` — emoji (default: 🧹)

### Example

```
Create a chore:
  name: "Walk the dog"
  assigned_to: ["Lennon", "Elliott"]
  frequency: daily
  value_cents: 100
  icon: 🐕
```

## Completing and Uncompleting

Use `beacon_manage_chore` with `action` (`complete` or `uncomplete`), `chore_name`, and `member_name`. Names are matched case-insensitively and exactly.

- `complete` adds a timestamped completion for that member. Each member completes independently. If that member has already covered the current period (today, this week, or any earlier day for a one-time chore), the call does not add another completion unless `max_completions` allows more.
- If the chore has `max_completions`, the call fails once the member reaches it for the current period. A daily period is the chore day. A weekly period is the week that contains the chore day, starting on Settings → General → Week Starts On (Sunday by default) and using Daily Reset Time in the local time zone, not UTC. The limit is not checked for `once` chores.
- `uncomplete` removes **every** completion of that chore by that member, not only today's, and reports how many it removed.

## Updating and Deleting

- `beacon_update_chore` — pass `chore_name` (the name or the ID) plus any of `name`, `assigned_to`, `frequency`, `days_of_week` (`[]` back to every day), `max_completions` (0 or null removes the limit), `value_cents`, `icon`. `assigned_to` replaces the whole list
- `beacon_delete_chore` — by name or ID. This also deletes all of that chore's completions

## Balances and Payouts

- `beacon_get_balances` — each child's balance in cents and as `$` text
- `beacon_process_payout` — takes `member_name` (a child) and `parent_name` (a parent). It pays out the full balance and records the payout. It fails if the balance is zero or less. Confirm with the user before paying out. It always pays the full balance

## Chore Fields

| Field | Type | Description |
|-------|------|-------------|
| `id` | string | Auto-generated unique ID |
| `name` | string | Display name |
| `assigned_to` | string[] | Member IDs |
| `frequency` | string | daily, weekly, or once |
| `daysOfWeek` | number[] | Optional weekdays, 0 Sunday–6 Saturday. Missing means every day |
| `max_completions` | number | Optional limit per period |
| `value_cents` | number | Payout value in cents |
| `icon` | string | Emoji icon |

## Querying

- `beacon_list_chores` — Returns all chore definitions with `assigned_to_names`, `completed_today_by` (done for the current period), and `due_for` (still needs doing, including chores with no completions). A finished one-time chore stays in the list but is in neither of those name lists. Each chore also has `days_of_week` (for example `"Mon, Wed, Fri"` or `"Every day"`) and `scheduled_today`. A chore that is not scheduled today is in neither name list. Chores with `max_completions` also get `period_completions` (for example `"1/3"` per member). The result also has `member_balances` for children with a balance above zero
- Call `beacon_list_family_members` first if you need to resolve member names or roles

## Tips

- Member names are case-insensitive — "lennon", "Lennon", "LENNON" all work, but they must otherwise match exactly
- The `value_cents` field is in cents, not dollars (50 = $0.50, 100 = $1.00)
