---
name: weather
description: >
  Use this skill when reading current weather through Beacon, or helping with
  the weather widget and the weather_entity setting.
triggers:
  - beacon weather
  - what's the weather
  - weather widget
  - weather_entity
  - temperature
---

# Beacon Weather

## Overview

Beacon shows weather from a Home Assistant weather entity (Met.no, OpenWeatherMap, AccuWeather, and so on). The MCP server has one read-only weather tool.

## Tool: `beacon_get_weather`

| Input | Required | Description |
|-------|----------|-------------|
| `entity_id` | No | The weather entity. Default is `weather.home` |

It returns `entity_id`, `state` (the condition, such as `sunny` or `partlycloudy`), `temperature`, `temperature_unit`, `humidity`, `wind_speed`, `wind_bearing`, `pressure`, and `forecast`. A value is missing when the integration does not report it.

`forecast` is whatever the entity exposes as a `forecast` attribute. Many weather integrations no longer provide one on the entity, so it can be an empty array. If the user wants a forecast and it is empty, say so rather than guessing, and point them to the Weather view in Beacon.

If the entity does not exist, the error is `Weather entity "<id>" not found`. Check **Developer Tools > States** in Home Assistant for entities that start with `weather.`, then retry with the right `entity_id`. Note that the tool's default is `weather.home` even if the family's Beacon `weather_entity` setting points elsewhere, so pass the entity when it is not `weather.home`.

## Conditions

`state` uses Home Assistant's condition names: `sunny`, `clear-night`, `cloudy`, `partlycloudy`, `rainy`, `pouring`, `snowy`, `snowy-rainy`, `fog`, `hail`, `lightning`, `lightning-rainy`, `windy`, and `exceptional`. Beacon shows an emoji icon for each one.

## Dashboard widget

The weather widget sits in the top bar of the Family layout and in the right column of the Classic layout. It shows an icon, the temperature, and the condition, and refreshes every 10 minutes. Clicking it opens the full Weather view.

It is controlled by the `weather_entity` setting (default `weather.home`). Leave it empty to hide weather. If the widget does not appear, check that the entity ID matches exactly and that Beacon is connected to Home Assistant.

## Docs

- [Dashboard](https://beaconfamily.app/docs/features/dashboard/)
- [Configuration](https://beaconfamily.app/docs/customization/configuration/)
