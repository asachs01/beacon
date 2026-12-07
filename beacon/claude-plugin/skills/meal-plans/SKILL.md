---
name: meal-plans
description: >
  Use this skill when working with meal plans in Beacon — viewing today's menu,
  syncing from AnyList, or managing meal plan data via MCP tools.
triggers:
  - beacon meal
  - meal plan
  - what's for dinner
  - menu today
  - anylist meal
  - sync meals
---

# Beacon Meal Plans

## Overview

Beacon displays today's meals (Breakfast, Lunch, Dinner, Snack) in the dashboard Menu widget and plans the week in the Meals view. Meal plan data is stored in `beacon_meal_plans.json` and can be filled from the Beacon app, an assistant using these tools, or the AnyList sync script.

## Viewing Meals

Use `beacon_get_meal_plan` with optional:
- `date` — YYYY-MM-DD (default: today)
- `days` — number of days to include (default: 1)

## Writing Meal Data

`beacon_set_meal_plan` **merges by default**. It does not replace the whole plan unless you pass `replace: true`.

Default merge, applied to each entry in order:

- An entry is matched to an existing meal by `id` when you pass one that exists, otherwise by `date` and `meal_type`. A match is updated and a miss is added with a new ID.
- Only the fields you send change. Fields you leave out keep their stored values. Send `null` for `notes` or `recipe_id` to remove it.
- A slot always ends up with one meal. After an upsert, any other entry for the same `date` and `meal_type` is dropped.
- A `null` or empty `name` clears the slot and removes every entry for that date and meal type. A `name` that is not a string is skipped.
- Meals on other dates and meal types are left untouched.
- The result is `{ success: true, count }`, where `count` is the number of meals in the whole plan afterwards.
- If `beacon_meal_plans.json` is not a valid JSON array, a merge returns an error and leaves the file unchanged.

```json
{
  "entries": [
    { "date": "2026-04-02", "meal_type": "Dinner", "name": "Instant Pot Spaghetti" },
    { "date": "2026-04-03", "meal_type": "Dinner", "name": "Easy Crockpot Carnitas" }
  ]
}
```

Clear one slot:

```json
{ "entries": [{ "date": "2026-04-02", "meal_type": "Dinner", "name": "" }] }
```

`replace: true` writes `entries` as the entire plan (the previous replace-all behavior). Every meal not in `entries` is gone, and entries are written as given, with no merge. The first rewrite is backed up to `beacon_meal_plans.bak.json`. Use it only when the user wants to replace the whole plan.

```json
{
  "replace": true,
  "entries": [
    { "date": "2026-04-02", "meal_type": "Dinner", "name": "Instant Pot Spaghetti" }
  ]
}
```

### MealPlanEntry Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `date` | string | Yes | YYYY-MM-DD, a local calendar day |
| `meal_type` | string | Yes | Breakfast, Lunch, Dinner, or Snack |
| `name` | string | Yes, to keep the meal | Meal name. Null or empty clears the slot |
| `id` | string | No | Entry ID. Filled in when missing |
| `recipe_id` | string | No | A Beacon recipe ID, or an older stored value such as an AnyList recipe ID |
| `notes` | string | No | Free text |

## Syncing from AnyList

A sync script at `scripts/sync-meals.mjs` in the Beacon repo parses AnyList MCP output into meal entries and prints them as JSON on stdout:

```bash
# Run the AnyList MCP meal_plan list_events tool, save output
# Then parse it into Beacon format:
node scripts/sync-meals.mjs anylist-output.txt --from 2026-04-01 --to 2026-04-15 > meal-plans.json
```

The script picks the meal type from `[Breakfast]`, `[Lunch]`, `[Dinner]` or `[Snack]` in the entry and defaults to Dinner. To load the result with `beacon_set_meal_plan`, pass the array as `entries` (merge mode keeps the rest of the plan).

## Dashboard Display

Meals appear in the dashboard sidebar with icons:
- 🌅 Breakfast
- ☀️ Lunch
- 🌙 Dinner
- 🍎 Snack
