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

The plugin connects to a Beacon MCP server that is already running. It does not launch `mcp-server.cjs`. On the Home Assistant add-on, turn on `mcp_enabled`, set `mcp_api_key` to at least 32 characters, map port `3001/tcp`, and restart Beacon. The same URL and key work for a standalone process started with `MCP_TRANSPORT=http`.

1. Install the plugin:
   ```
   /plugin marketplace add asachs01/beacon
   /plugin install beacon@beacon
   ```

2. Set environment variables (or create `.env` from `.env.example`):
   ```bash
   export BEACON_URL="http://homeassistant.local:3001/mcp"
   export BEACON_MCP_KEY="your-mcp-api-key"
   ```

   `BEACON_URL` is the full endpoint, including `/mcp`. `BEACON_MCP_KEY` is the add-on `mcp_api_key`. The plugin sends it as `Authorization: Bearer`.

3. Restart Claude Code.

We've tested this plugin with Claude Code. Beacon's MCP server also shares these skills and commands as MCP resources and prompts with other clients that ask for them. Home Assistant's own MCP client sees tools only.

The plugin is MIT licensed, version 1.1.0, and needs Beacon 1.58.0 or later.

## Documentation

- [Dashboard](https://beaconfamily.app/docs/features/dashboard/)
- [Chores](https://beaconfamily.app/docs/features/chores/)
- [Calendar](https://beaconfamily.app/docs/features/calendar/)
- [Use Beacon with AI assistants](https://beaconfamily.app/docs/reference/ai-integration/#use-beacon-with-ai-assistants) (MCP route and plugin route)
- [AI Integration](https://beaconfamily.app/docs/reference/ai-integration/)
