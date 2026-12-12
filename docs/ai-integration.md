# AI and Voice Control Integration

Beacon supports three approaches for voice and AI control, ranging from a simple built-in keyword API to full LLM agent tooling. Choose the one that fits your setup.

| Approach | Best for | Requires LLM? | Setup |
|----------|----------|----------------|-------|
| [Voice API](#voice-api) | Quick automations, custom UIs | No | None (built-in) |
| [MCP Server](#mcp-server) | Claude Code, LLM agents | Yes | Config file |
| [HA Custom Sentences](#ha-custom-sentences) | Home Assistant Assist voice | No | Script install |

---

## Voice API

Beacon's server exposes a built-in REST endpoint for natural-language commands. It uses simple keyword matching (no LLM required) and runs entirely on the add-on container.

### Endpoint

```
POST /beacon-action/voice
Content-Type: application/json

{ "text": "add milk to the grocery list" }
```

### Response format

```json
{
  "response": "Added milk to grocery",
  "action": "add_item",
  "entity_id": "todo.grocery",
  "success": true
}
```

### Supported commands

#### List management

| Say | What happens |
|-----|-------------|
| `add <item> to <list>` / `put <item> on <list>` | Adds an item to a todo list (fuzzy name match) |
| `mark <chore> as done` / `I finished <chore>` / `<name> finished <chore>` | Completes a Beacon chore in FamilyStore |
| `check off <item>` / `complete <item>` / `finish <item>` | Marks a todo item as completed |

The header Beacon receives is `Authorization: Bearer <token>`. From Beacon 1.54.10, copy the `beacon_token` line from Settings → Voice into `secrets.yaml` before you restart Home Assistant. Beacon does not write that file.

```bash
# Add an item
curl -X POST http://<beacon-host>:8099/beacon-action/voice \
  -H 'Authorization: Bearer <token>' \
  -H 'Content-Type: application/json' \
  -d '{"text": "add eggs to the grocery list"}'

# Complete a chore
curl -X POST http://<beacon-host>:8099/beacon-action/voice \
  -H 'Authorization: Bearer <token>' \
  -H 'Content-Type: application/json' \
  -d '{"text": "mark dishes as done"}'
```

#### Media control

| Say | What happens |
|-----|-------------|
| `play` / `play music` / `resume music` | Plays the active media player |
| `pause` / `stop music` / `pause music` | Pauses the active media player |
| `next song` / `skip` / `next track` | Skips to the next track |
| `set volume to 50` / `volume 75` | Sets volume (0-100) |

The voice API automatically finds the best media player: it prefers one that is currently playing, then paused, then falls back to the first available.

```bash
curl -X POST http://<beacon-host>:8099/beacon-action/voice \
  -H 'Authorization: Bearer <token>' \
  -H 'Content-Type: application/json' \
  -d '{"text": "set volume to 40"}'
```

#### Navigation

| Say | What happens |
|-----|-------------|
| `show <view>` / `open <view>` / `go to <view>` | Navigates the Beacon UI |

Valid views: `dashboard`, `calendar`, `grocery`, `chores`, `music`, `photos`, `settings`.

```bash
curl -X POST http://<beacon-host>:8099/beacon-action/voice \
  -H 'Authorization: Bearer <token>' \
  -H 'Content-Type: application/json' \
  -d '{"text": "show the calendar"}'
```

#### Information queries

| Say | What happens |
|-----|-------------|
| `what's on today` / `today's schedule` | Fetches today's calendar events |
| `what's the weather` / `weather today` | Returns current weather |

```bash
curl -X POST http://<beacon-host>:8099/beacon-action/voice \
  -H 'Authorization: Bearer <token>' \
  -H 'Content-Type: application/json' \
  -d '{"text": "what'\''s on my calendar"}'
```

### How it works

The voice API uses regex-based intent matching against the input text. No LLM, no cloud service, and no latency beyond the HA API call. The matching is case-insensitive and handles common phrasings for each intent.

When a list or media player command is recognized, Beacon resolves the entity by fuzzy-matching the friendly name or entity ID against all available HA entities.

---

## MCP Server

The MCP (Model Context Protocol) server exposes Beacon's features as structured tools that LLM agents (Claude Code, Claude Desktop, etc.) can call directly. This is the best approach for AI-powered automation where the LLM decides which actions to take.

The published setup guide is [AI and Voice Control](https://beaconfamily.app/docs/reference/ai-integration/#mcp-server-for-llm-agents).

**Security.** Turning MCP on gives whoever holds the key control of Home Assistant through Beacon. The process uses the Supervisor token. Treat the key like a long-lived access token.

### Home Assistant add-on

MCP is off by default. It starts only when `mcp_enabled` is on, `mcp_api_key` is at least 32 characters, and you map host port `3001/tcp` (the add-on ships that port as `null`). If the option is on and the key is missing or too short, the add-on logs an error and does not listen. Every HTTP request needs `Authorization: Bearer <key>` or `X-API-Key: <key>`.

### stdio (local process)

stdio does not open a port and does not check the API key. For Claude Code:

```bash
claude mcp add beacon -- node /path/to/beacon/mcp-server.cjs
```

Or add it to your MCP config file (`mcp-config.json`):

```json
{
  "mcpServers": {
    "beacon": {
      "command": "node",
      "args": ["beacon/mcp-server.cjs"],
      "env": {
        "SUPERVISOR_TOKEN": "your-long-lived-access-token",
        "HA_URL": "http://supervisor/core"
      }
    }
  }
}
```

### Standalone HTTP

`MCP_TRANSPORT=http` or `--http` refuses to listen unless `MCP_API_KEY` is at least 32 characters. An empty key is not an open server.

### Environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `SUPERVISOR_TOKEN` | (none) | **Required.** A Home Assistant long-lived access token |
| `HA_URL` | `http://supervisor/core` | HA base URL. Change this if running outside the add-on container |
| `DATA_DIR` | `/data` | Path to Beacon's persistent data directory (for chore data) |
| `MCP_TRANSPORT` | `stdio` | `http` for the HTTP transport |
| `MCP_PORT` | `3001` | HTTP port |
| `MCP_API_KEY` | (none) | **Required for HTTP.** At least 32 characters, or the process does not listen |
| `BEACON_PLUGIN_ROOT` | `claude-plugin/` next to `mcp-server.cjs` | Optional. Directory of plugin skills and slash commands. Leave unset for the add-on image and a normal checkout. |

To create a long-lived access token: open your HA profile page (click your name in the sidebar), scroll to "Long-lived access tokens", and create one.

### Available tools

The MCP server exposes 10 tools. All tool names are prefixed with `beacon_`.

#### List tools

**`beacon_add_list_item`** -- Add an item to a todo list.

```json
{ "list_name": "grocery", "item": "milk" }
```

**`beacon_get_list_items`** -- Get all items from a todo list.

```json
{ "list_name": "grocery" }
```

**`beacon_check_item`** -- Mark a list item as completed.

```json
{ "list_name": "grocery", "item": "milk" }
```

**`beacon_uncheck_item`** -- Mark a list item as needs_action (uncomplete it).

```json
{ "list_name": "grocery", "item": "milk" }
```

List names are resolved by fuzzy match. You can pass a friendly name (`"grocery"`) or an entity ID (`"todo.shopping_list"`).

#### Calendar tools

**`beacon_get_calendar`** -- Get events for today and optionally upcoming days.

```json
{ "days_ahead": 3 }
```

`days_ahead` defaults to 0 (today only). Events from all calendars are returned.

**`beacon_create_event`** -- Create a calendar event.

```json
{
  "calendar": "family",
  "summary": "Dentist appointment",
  "start": "2026-04-01T10:00:00",
  "end": "2026-04-01T11:00:00"
}
```

For all-day events, use date strings and set `all_day: true`:

```json
{
  "calendar": "family",
  "summary": "School holiday",
  "start": "2026-04-07",
  "end": "2026-04-08",
  "all_day": true
}
```

#### Media tools

**`beacon_get_media_players`** -- List all media players and their current state.

```json
{}
```

Returns entity IDs, playback state, current track info, volume level, and source for each player.

**`beacon_media_control`** -- Control a media player.

```json
{ "entity_id": "media_player.living_room", "action": "play" }
```

Supported actions: `play`, `pause`, `next`, `previous`, `volume`. For volume, include `volume_level` (0.0 to 1.0):

```json
{ "entity_id": "media_player.living_room", "action": "volume", "volume_level": 0.5 }
```

#### Weather tools

**`beacon_get_weather`** -- Get current weather conditions.

```json
{ "entity_id": "weather.home" }
```

`entity_id` defaults to `weather.home`. Returns temperature, humidity, wind speed, pressure, and forecast.

#### Chore tools

**`beacon_manage_chore`** -- Complete or uncomplete a chore for a family member.

```json
{ "action": "complete", "chore_name": "dishes", "member_name": "Alex" }
```

Reads/writes Beacon's local chore data files (`beacon_chores.json`, `beacon_family_members.json`, `beacon_completions.json` in the data directory).

#### Meal plan tools

**`beacon_get_meal_plan`** -- Read meals for a local calendar day (default today) or a range.

```json
{ "date": "2026-11-20", "days": 7 }
```

The response shape is unchanged: `{ "date", "days", "entries" }`.

**`beacon_set_meal_plan`** -- Update the meal plan. The default mode is **merge**:

**Changed in 1.48.0.** `beacon_set_meal_plan` now adds or updates only the meals you send instead of replacing the whole plan. Pass `replace: true` for the old behavior. A null or empty name clears that one date and meal slot.

- Each entry upserts the one slot for its `date` and `meal_type`.
- An entry with no `id` still matches on `date` and `meal_type`.
- A `null` or empty `name` clears that slot and removes every entry for that date and meal type.
- Meals on other dates are left untouched.

```json
{ "entries": [{ "date": "2026-11-20", "meal_type": "Dinner", "name": "Tacos" }] }
```

Clear Tuesday dinner without touching the rest of the plan:

```json
{ "entries": [{ "date": "2026-11-20", "meal_type": "Dinner", "name": "" }] }
```

Pass `replace: true` to replace the whole plan with `entries`. That is the previous replace-all behavior.

```json
{ "replace": true, "entries": [{ "date": "2026-11-20", "meal_type": "Dinner", "name": "Tacos" }] }
```

### Skills and prompts

Clients that call the resources and prompts methods can read the Claude Code plugin through this server. Home Assistant's MCP client does not call those methods, so it only sees tools. `claude-plugin/` is the only source of that markdown. The process reads it from the `claude-plugin` directory next to `mcp-server.cjs` (in the add-on image, `/app/claude-plugin`). Set `BEACON_PLUGIN_ROOT` only when that directory lives somewhere else.

The Claude Code plugin itself does not spawn this process. `claude-plugin/.mcp.json` is an `http` server entry. Set `BEACON_URL` to the full endpoint (`http://<host>:<mapped-port>/mcp`) and `BEACON_MCP_KEY` to the add-on `mcp_api_key`. The plugin sends that key as `Authorization: Bearer`.

`resources/list` returns one resource per `claude-plugin/skills/<name>/SKILL.md`:

| Field | Value |
|-------|--------|
| URI | `beacon://skills/<name>` (`<name>` is the skill directory) |
| `mimeType` | `text/markdown` |
| `name` | Frontmatter `name`, or the directory name when the skill has none |
| `description` | Frontmatter `description` |

`resources/read` with that URI returns the `SKILL.md` file. Any other URI is an error. The server opens only the file it enumerated for that directory name.

`prompts/list` returns one prompt per `claude-plugin/commands/*.md`: `chore-status`, `create-chore`, `family-schedule`, and `whats-for-dinner`. Arguments come from the command frontmatter. `prompts/get` returns the command body (frontmatter removed) as a single user message. Arguments you pass are appended after that body, one `name: value` line each.

A new directory under `claude-plugin/skills/` appears on the next `resources/list` with no server code change. It is in the add-on image after `beacon/claude-plugin/` is synced and the image is rebuilt.

### Protocol details

The MCP server communicates over stdio or HTTP using JSON-RPC 2.0. It implements the MCP `2024-11-05` protocol version and supports `initialize`, `tools/list`, `tools/call`, `resources/list`, `resources/read`, `prompts/list`, `prompts/get`, and `ping`. `initialize` advertises `tools`, `resources`, and `prompts`. Tool calls are unchanged.

---

## HA Custom Sentences

Beacon ships with custom sentence and intent handler files for [Home Assistant Assist](https://www.home-assistant.io/voice_control/). Once installed, you can use natural voice commands through any HA Assist-enabled device (smart speakers, the HA app, etc.).

### Available intents

| Intent | Example phrases |
|--------|----------------|
| **BeaconAddItem** | "Add milk to the grocery list", "Put eggs on the shopping list" |
| **BeaconCompleteChore** | "Mark dishes as done", "I finished vacuuming" |
| **BeaconCompleteChoreByPerson** | "Alex finished vacuuming", "Sam did the laundry" |
| **BeaconCalendarToday** | "What's on the calendar today", "Any events today" |
| **BeaconCalendarTomorrow** | "What's on the calendar tomorrow" |
| **BeaconShowView** | "Show the dashboard", "Switch to the grocery view" |
| **BeaconSetTimer** | "Set a timer for 5 minutes", "Start a 10 minute timer" |
| **BeaconGroceryList** | "What's on the grocery list", "What do we need from the store" |
| **BeaconChoreStatus** | "What chores are left", "What needs to be done" |
| **BeaconChoreStatusByPerson** | "What chores does Ada have left", "What's left for Ada" |

### Installation

Run the included install script on your HA machine:

```bash
# Auto-detect HA config directory
beacon/scripts/install-voice-intents.sh

# Or specify it explicitly
beacon/scripts/install-voice-intents.sh /config

# Print the plan without writing files
beacon/scripts/install-voice-intents.sh --dry-run /config
```

The add-on does not mount or edit Home Assistant's config. In Beacon, open Settings → Voice and download the English sentences, the German sentences, and the intent handlers. Copy each one into the same path inside your Home Assistant config folder (the folder that holds `configuration.yaml`):

- `custom_sentences/en/beacon.yaml`
- `custom_sentences/de/beacon.yaml`
- `custom_intents/beacon.yaml`

Paste the secrets line from that same screen into `secrets.yaml`. Restart Home Assistant, or reload conversation, after the sentence files are in place. A new `rest_command` still needs a full restart.

Replace `custom_intents/beacon.yaml` when that file is already in the config folder. Calendar, grocery, and chore replies speak from `action_response`, which Home Assistant sets when the script stops and returns the service response. Reload **Intent Script** under **Developer Tools → YAML** after replacing it. The sentence files and `beacon_rest_command.yaml` can stay.

You can also run the included install script on your HA machine. The script copies these files into your HA config:
- `custom_sentences/en/beacon.yaml` and `custom_sentences/de/beacon.yaml` -- sentence patterns that HA Assist will recognize
- `custom_intents/beacon.yaml` -- intent handlers that call HA services in response
- `beacon_rest_command.yaml` -- the `rest_command` used to complete Beacon chores and read what's left

When `configuration.yaml` has no top-level `rest_command:` key, the script appends `rest_command: !include beacon_rest_command.yaml`. When it has no top-level `intent_script:` key, the same run appends `intent_script: !include_dir_merge_named custom_intents`. If it appends either line, it first makes one timestamped backup of `configuration.yaml`. If a top-level `rest_command:` key or the Beacon rest include is already there, or if a top-level `intent_script:` key is already there, that part of the file is left unchanged and the script prints the lines to merge by hand.

`--dry-run` prints the plan without copying files, editing `configuration.yaml`, or running `ha core check`.

After a real run, merge any lines the script prints, then restart Home Assistant. Reloading Conversation is not enough for a new `rest_command`. Sentence-only changes can reload under **Developer Tools > YAML configuration reloading > Conversation**.

Full upgrade and setup steps are in `docs-site/src/content/docs/features/press-to-talk.mdx`.

### Prerequisites

The intent handlers reference these entities by default:

| Entity | Purpose | How to create |
|--------|---------|---------------|
| `todo.grocery` | Grocery list | Any HA todo integration (Shopping List, Todoist, etc.) |
| Beacon chore chart | "What chores are left" and completing a chore. Not `todo.chores`. | Stored in the add-on. Voice uses `GET /beacon-action/chores-left` and `POST /beacon-action/complete-chore`. |
| `calendar.family` | Family calendar | Google Calendar, CalDAV, or Local Calendar integration |
| `timer.beacon_voice` | Voice timer | **Settings > Helpers > + Create Helper > Timer**, name it "Beacon Voice" |

If your entities have different names, edit the installed files in your HA config directory.

### Customizing sentence patterns

The sentence files use HA's [custom sentence syntax](https://www.home-assistant.io/voice_control/custom_sentences/). Key features:

- `[the]` -- optional word (matches with or without "the")
- `{item}` -- captures a text slot
- Multiple sentence patterns per intent

To add your own phrasings, edit `custom_sentences/en/beacon.yaml` (or `custom_sentences/de/beacon.yaml`) inside your Home Assistant config folder. For example, to add a Spanish translation, create `custom_sentences/es/beacon.yaml` in the same folder with the same intent names but Spanish sentence patterns.

### How intent handlers work

Each intent in `custom_intents/beacon.yaml` maps to a Home Assistant service call. `BeaconAddItem` calls `todo.add_item` with the captured `item` and `list_name` slots. `BeaconShowView` fires a `beacon_navigate` event that the Beacon SPA listens for on the Home Assistant websocket.

Calendar intents call `calendar.get_events`, the grocery intent calls `todo.get_items`, and the chore intents call Beacon's rest commands. Each of those scripts stores the service reply and ends with `stop` plus that `response_variable`. The spoken text reads `action_response`:

```yaml
BeaconCalendarToday:
  action:
    - service: calendar.get_events
      target:
        entity_id: calendar.family
      response_variable: result
    - stop: ""
      response_variable: result
  speech:
    text: >-
      {% set events = action_response['calendar.family']['events'] %}
```

The service call in `custom_intents/beacon.yaml` still sets that day's start and end. Grocery speech reads `action_response['todo.grocery']['items']`. Chore speech reads `action_response.content`. Home Assistant renders intent speech with the sentence slots and `action_response`.
