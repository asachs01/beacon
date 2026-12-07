# Beacon — Claude Code Plugin

Control your [Beacon](https://github.com/asachs01/beacon) family dashboard from Claude Code.

## What you get

**Skills** — Domain knowledge for chores, calendars, meal plans, grocery lists, music, weather, dashboard layout, and the MCP server.

**Commands:**
- `/create-chore` — Create a family chore with assignments and payouts
- `/family-schedule` — Per-person calendar breakdown for today
- `/whats-for-dinner` — Today's meal plan
- `/chore-status` — Chore completion status and earnings

**MCP tools** for lists, calendar, media, weather, chores and payouts, family members, and meal plans. Ask the server for `tools/list` for the current set.

## Setup

1. Install the plugin:
   ```
   /plugin marketplace add asachs01/beacon
   /plugin install beacon@beacon
   ```

2. Set environment variables (or create `.env` from `.env.example`):
   ```bash
   export BEACON_HA_TOKEN="your-ha-long-lived-access-token"
   export BEACON_HA_URL="http://homeassistant.local:8123"
   export BEACON_DATA_DIR="/path/to/beacon/data"
   ```

3. Generate an HA token: **Profile > Security > Long-Lived Access Tokens > Create Token**

## Documentation

- [Dashboard](https://beaconfamily.app/docs/features/dashboard/)
- [Chores](https://beaconfamily.app/docs/features/chores/)
- [Calendar](https://beaconfamily.app/docs/features/calendar/)
- [Use Beacon with AI assistants](https://beaconfamily.app/docs/reference/ai-integration/#use-beacon-with-ai-assistants) (MCP route and plugin route)
- [AI Integration](https://beaconfamily.app/docs/reference/ai-integration/)
