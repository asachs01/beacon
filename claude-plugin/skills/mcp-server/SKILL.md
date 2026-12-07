---
name: mcp-server
description: >
  Use this skill when connecting to or configuring the Beacon MCP server,
  troubleshooting connection issues, or understanding what tools are available.
  Covers setup, authentication, environment variables, and the tool list.
triggers:
  - beacon mcp
  - beacon server
  - beacon tools
  - beacon setup
  - connect beacon
---

# Beacon MCP Server

## Overview

The Beacon MCP server exposes tools for lists, calendars, media players, weather, chores, family members, and meal plans on a family dashboard that runs as a Home Assistant add-on. It talks to Home Assistant over its REST API and reads and writes local JSON data files for chores, family members, payouts, and meal plans.

Ask the server for `tools/list` to get the current tool names and parameters. They are the source of truth, and this skill does not hardcode a count.

The server also shares the skills and slash commands in `claude-plugin/` as MCP resources (`resources/list`, `resources/read`, URIs `beacon://skills/<name>`) and prompts (`prompts/list`, `prompts/get`). Home Assistant's own MCP client asks for tools only.

## Transports

- **stdio** (default) — a local process the MCP client starts. It opens no port. The Claude Code plugin does not use stdio.
- **Streamable HTTP** — for remote clients. Set `MCP_TRANSPORT=http` (or pass `--http`). It never listens unless `MCP_API_KEY` is at least 32 characters. Every request, including `/health`, needs `Authorization: Bearer <key>` or `X-API-Key: <key>`. Endpoints: `POST /mcp`, `GET /mcp` (SSE), `GET /health`.
- In the add-on, HTTP is off by default. It starts only when `mcp_enabled` is on and `mcp_api_key` is set, and port 3001/tcp is mapped on the add-on's Network page.

## Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `SUPERVISOR_TOKEN` | Yes | — | Home Assistant token. Inside the add-on this is the Supervisor token; elsewhere use a long-lived access token |
| `HA_URL` | No | `http://supervisor/core` | Home Assistant URL |
| `DATA_DIR` | No | `/data` | Directory for chore, member, payout, and meal JSON files |
| `MCP_TRANSPORT` | No | `stdio` | `http` selects the HTTP transport |
| `MCP_API_KEY` | HTTP only | — | At least 32 characters |
| `MCP_PORT` | No | `3001` | HTTP port |

The Claude Code plugin does not start the server and does not use the variables above. It connects over HTTP to a server that is already running, using two variables of its own:

| Variable | Description |
|----------|-------------|
| `BEACON_URL` | Full MCP endpoint, including `/mcp`, for example `http://homeassistant.local:3001/mcp` (the host port mapped to 3001/tcp) |
| `BEACON_MCP_KEY` | The add-on `mcp_api_key` (or `MCP_API_KEY`). At least 32 characters. Sent as `Authorization: Bearer` |

## Tools by area

### Lists
- `beacon_add_list_item` — Add an item to a Home Assistant todo list
- `beacon_get_list_items` — Get all items from a list
- `beacon_check_item` — Mark an item completed
- `beacon_uncheck_item` — Mark an item as needs_action

List names are matched against `todo.*` entities: an exact entity ID first, then a case-insensitive match on the friendly name or entity ID.

### Calendar
- `beacon_get_calendar` — Events from every calendar for today plus `days_ahead` days
- `beacon_create_event` — Create a calendar event

### Media
- `beacon_get_media_players` — List all players and states
- `beacon_media_control` — `play`, `pause`, `next`, `previous`, or `volume`

### Weather
- `beacon_get_weather` — Current conditions from a weather entity

### Chores and payouts
- `beacon_manage_chore` — Complete or uncomplete a chore for a member
- `beacon_create_chore` — Create a chore with assignments
- `beacon_update_chore` — Update a chore by name or ID
- `beacon_delete_chore` — Delete a chore and its completions
- `beacon_list_chores` — List chores with today's completion status and child balances
- `beacon_get_balances` — Each child's earnings balance
- `beacon_process_payout` — Pay out a child's balance (needs a parent name)

### Family
- `beacon_list_family_members` — List all members (PIN hashes are not returned; each member has a `hasPin` flag)

### Meal Plans
- `beacon_get_meal_plan` — Meal plan entries for a date range. Returns `{ date, days, entries }`
- `beacon_set_meal_plan` — Merges meals by `date` and `meal_type`. An empty or null `name` clears that slot. `replace: true` replaces the whole plan

## Data Files

Stored in `DATA_DIR`:
- `beacon_chores.json` — Chore definitions
- `beacon_family_members.json` — Family member profiles
- `beacon_completions.json` — Chore completion records
- `beacon_payouts.json` — Payout records
- `beacon_meal_plans.json` — Meal plan entries (the first rewrite is backed up to `beacon_meal_plans.bak.json`)
- `beacon_recipes.json` — Recipes, touched only by the meal-plan migration

## Troubleshooting

- **"Cannot connect" / `HA API 401`**: Verify `HA_URL` is reachable and `SUPERVISOR_TOKEN` is valid
- **"No todo list matching…" / "No calendar matching…"**: The error lists the names that are available. Check Home Assistant Developer Tools > States for the entity ID
- **"Weather entity … not found"**: Pass `entity_id`; the default is `weather.home`
- **Empty chore/member lists**: `DATA_DIR` may point at the wrong folder, or the files do not exist yet. Create a chore or member in the Beacon UI first
- **HTTP `401`**: The API key is missing or wrong. For the Claude Code plugin, check that `BEACON_MCP_KEY` matches `mcp_api_key`
- **Plugin cannot connect**: Check that MCP over HTTP is on (`mcp_enabled` and a 32+ character `mcp_api_key`), that 3001/tcp is mapped, and that `BEACON_URL` ends in `/mcp`
