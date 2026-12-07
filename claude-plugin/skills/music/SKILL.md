---
name: music
description: >
  Use this skill when listing Home Assistant media players or controlling
  playback (play, pause, skip, volume) through Beacon.
triggers:
  - beacon music
  - play music
  - pause music
  - skip song
  - set volume
  - media player
  - now playing
---

# Beacon Music

## Overview

Beacon controls any Home Assistant `media_player.*` entity: Music Assistant, Sonos, Google Cast, AirPlay, Plex, Kodi, VLC, and others. The MCP tools talk to Home Assistant directly. They control playback, but they do not search for music, pick a song, or manage queues.

## Tools

### `beacon_get_media_players`

No inputs. Returns `{ players }`, one per `media_player.*` entity, each with `entity_id`, `state`, `friendly_name`, `media_title`, `media_artist`, `volume_level`, and `source` (fields are `null` when the player does not report them).

Call this first to find the right `entity_id` and to see what is playing.

### `beacon_media_control`

| Input | Required | Description |
|-------|----------|-------------|
| `entity_id` | Yes | The `media_player.*` entity |
| `action` | Yes | `play`, `pause`, `next`, `previous`, or `volume` |
| `volume_level` | When `action` is `volume` | A number from 0.0 to 1.0 (0.5 is 50%) |

Each action maps to the matching Home Assistant service: `media_play`, `media_pause`, `media_next_track`, `media_previous_track`, `volume_set`. There is no stop, mute, or seek action.

### Example

```
beacon_get_media_players

beacon_media_control
  entity_id: "media_player.kitchen_speaker"
  action: "volume"
  volume_level: 0.4
```

## Tips

- There is no default player in the tool. Pass the `entity_id` every time. If several players are playing, ask which one.
- A success reply only means Home Assistant accepted the call. Some players do not support skip or previous.
- Some players only appear in Home Assistant when they are powered on.
- Beacon's own screen only controls the Default Player set in Settings → Integrations (Beacon 1.53.1 and later). That rule is for the Beacon app. These tools name the player in each call.
- To start music, use the player's own app, Music Assistant, or Home Assistant. These tools cannot choose a track or playlist.

## Docs

- [Music](https://beaconfamily.app/docs/features/music/)
- [Home Assistant calls Beacon allows](https://beaconfamily.app/docs/reference/ha-calls/)
