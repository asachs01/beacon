#!/usr/bin/env bash
# Test harness: define the bashio functions run.sh calls, then source it.
# Home Assistant provides these inside the add-on. This script does not ship
# in the image; the Dockerfile copies run.sh only.
set -u

bashio::log.info() { printf 'INFO: %s\n' "$*"; }
bashio::log.warning() { printf 'WARN: %s\n' "$*"; }
bashio::log.error() { printf 'ERROR: %s\n' "$*"; }
bashio::supervisor.ping() { return 1; }
bashio::config() {
  case "$1" in
    family_name) printf '%s\n' 'My Family' ;;
    save_config_in_browser) printf '%s\n' 'true' ;;
    ha_token) printf '%s\n' '' ;;
    theme) printf '%s\n' 'skylight' ;;
    auto_dark_mode) printf '%s\n' 'true' ;;
    weather_entity) printf '%s\n' 'weather.home' ;;
    photo_directory) printf '%s\n' '/media/beacon/photos' ;;
    photo_interval) printf '%s\n' '30' ;;
    screen_saver_timeout) printf '%s\n' '5' ;;
    screen_saver_mode) printf '%s\n' 'clock' ;;
    mcp_enabled) printf '%s\n' "${MOCK_MCP_ENABLED:-false}" ;;
    mcp_api_key) printf '%s\n' "${MOCK_MCP_API_KEY:-}" ;;
    mealie_url) printf '%s\n' "${MOCK_MEALIE_URL:-}" ;;
    mealie_token) printf '%s\n' "${MOCK_MEALIE_TOKEN:-}" ;;
    ssl) printf '%s\n' "${MOCK_SSL:-false}" ;;
    certfile) printf '%s\n' "${MOCK_CERTFILE:-fullchain.pem}" ;;
    keyfile) printf '%s\n' "${MOCK_KEYFILE:-privkey.pem}" ;;
    *) printf '%s\n' '' ;;
  esac
}

export SUPERVISOR_TOKEN="${SUPERVISOR_TOKEN:-test-supervisor-token}"
# shellcheck disable=SC1090
source "${BEACON_RUN_SH:?}"
