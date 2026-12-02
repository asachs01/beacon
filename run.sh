#!/usr/bin/with-contenv bashio
# Beacon -- Home Assistant Add-on entry point
#
# Add-on mode: SUPERVISOR_TOKEN is set, or bashio::supervisor.ping succeeds.
# Options come from the Supervisor. The browser talks to this server, which
# adds the Supervisor token. ha_url and the browser token stay empty.
#
# Standalone mode (Docker, k3s): no Supervisor. HA_URL, HA_TOKEN, and
# FAMILY_NAME come from the environment. HA_URL is not cleared. The browser
# never receives HA_TOKEN. server.js sends it on Home Assistant requests,
# and the page keeps calling this server so a browser that cannot reach
# HA_URL still works.

APP_DIR="${BEACON_APP_DIR:-/app}"

ADDON_MODE=0
if [ -n "${SUPERVISOR_TOKEN:-}" ]; then
  ADDON_MODE=1
elif bashio::supervisor.ping >/dev/null 2>&1; then
  ADDON_MODE=1
fi

if [ "${ADDON_MODE}" -eq 1 ]; then
  # Read options from /data/options.json (populated by HA Supervisor)
  FAMILY_NAME="$(bashio::config 'family_name' 2>/dev/null || echo 'My Family')"
  SAVE_CONFIG_IN_BROWSER="$(bashio::config 'save_config_in_browser' 2>/dev/null || echo 'true')"
  HA_TOKEN="$(bashio::config 'ha_token' 2>/dev/null || echo '')"
  THEME="$(bashio::config 'theme' 2>/dev/null || echo 'skylight')"
  AUTO_DARK_MODE="$(bashio::config 'auto_dark_mode' 2>/dev/null || echo 'true')"
  WEATHER_ENTITY="$(bashio::config 'weather_entity' 2>/dev/null || echo 'weather.home')"
  PHOTO_DIRECTORY="$(bashio::config 'photo_directory' 2>/dev/null || echo '/media/beacon/photos')"
  PHOTO_INTERVAL="$(bashio::config 'photo_interval' 2>/dev/null || echo '30')"
  SCREEN_SAVER_TIMEOUT="$(bashio::config 'screen_saver_timeout' 2>/dev/null || echo '5')"
  MCP_ENABLED="$(bashio::config 'mcp_enabled' 2>/dev/null || echo 'false')"
  MCP_API_KEY="$(bashio::config 'mcp_api_key' 2>/dev/null || echo '')"

  # Log token status
  if [ -n "${HA_TOKEN}" ]; then
    bashio::log.info "HA token configured (user-provided)."
  elif [ -n "${SUPERVISOR_TOKEN:-}" ]; then
    bashio::log.info "No user token — using API proxy with Supervisor token."
  else
    bashio::log.warning "No HA token and no Supervisor token. Calendar/list integrations will not work."
  fi

  # The proxy server handles /api/* requests — the browser always uses same-origin.
  # ha_url stays empty so the frontend uses window.location.origin (the proxy).
  # The Home Assistant token stays on the server. runtime-config.js has no token.
  HA_URL=""
else
  FAMILY_NAME="${FAMILY_NAME:-My Family}"
  SAVE_CONFIG_IN_BROWSER="${SAVE_CONFIG_IN_BROWSER:-true}"
  HA_TOKEN="${HA_TOKEN:-}"
  THEME="${THEME:-skylight}"
  AUTO_DARK_MODE="${AUTO_DARK_MODE:-true}"
  WEATHER_ENTITY="${WEATHER_ENTITY:-weather.home}"
  PHOTO_DIRECTORY="${PHOTO_DIRECTORY:-/media/beacon/photos}"
  PHOTO_INTERVAL="${PHOTO_INTERVAL:-30}"
  SCREEN_SAVER_TIMEOUT="${SCREEN_SAVER_TIMEOUT:-5}"
  MCP_ENABLED="${MCP_ENABLED:-false}"
  MCP_API_KEY="${MCP_API_KEY:-}"
  # Keep a provided HA_URL. Bind an empty value when it was never set: the
  # Supervisor shell runs with nounset, and an unbound HA_URL aborts startup
  # before the UI can be served.
  HA_URL="${HA_URL:-}"
fi

# The runtime-config writer and server.js are child processes. Export the
# values this script just resolved so they see the add-on options.
export HA_URL FAMILY_NAME SAVE_CONFIG_IN_BROWSER THEME AUTO_DARK_MODE \
  WEATHER_ENTITY PHOTO_DIRECTORY PHOTO_INTERVAL SCREEN_SAVER_TIMEOUT HA_TOKEN

# Generate runtime-config.js. lib/runtime-config.cjs never writes a token,
# the Home Assistant URL, or house settings. The script is family name,
# theme, and auto dark mode. The shell loads the rest from
# GET /beacon-api/runtime-config after a session or ingress.
# The Home Assistant token stays in the server environment.
CONFIG_JS="${APP_DIR}/dist/runtime-config.js"
node -e "
  const { renderRuntimeConfig } = require(process.argv[1]);
  require('fs').writeFileSync(process.argv[2], renderRuntimeConfig(process.env));
" "${APP_DIR}/lib/runtime-config.cjs" "${CONFIG_JS}"

# Inject the runtime-config script tag into index.html if not already present
INDEX_HTML="${APP_DIR}/dist/index.html"
if ! grep -q 'runtime-config.js' "${INDEX_HTML}"; then
  sed -i 's|</head>|<script src="./runtime-config.js"></script></head>|' "${INDEX_HTML}"
fi

# beacon-voice-install:begin
# Copy shipped voice files into the Home Assistant config directory.
# homeassistant_config is mounted at /homeassistant. /config is only used
# when that directory is itself a Home Assistant config (configuration.yaml),
# which is what the deprecated `config` map did. Overrides exist so tests
# can point the same checks at temporary directories.
ha_path_is_mounted() {
  local path="$1"
  local mounts="${BEACON_PROC_MOUNTS:-/proc/mounts}"
  [ -r "${mounts}" ] || return 1
  awk -v target="${path}" '$2 == target { found=1 } END { exit !found }' "${mounts}"
}

ha_config_dir() {
  local homeassistant="${BEACON_HA_CONFIG_HOMEASSISTANT:-/homeassistant}"
  local legacy="${BEACON_HA_CONFIG_LEGACY:-/config}"
  if ha_path_is_mounted "${homeassistant}" || [ -f "${homeassistant}/configuration.yaml" ]; then
    printf '%s\n' "${homeassistant}"
    return 0
  fi
  if [ -f "${legacy}/configuration.yaml" ]; then
    printf '%s\n' "${legacy}"
    return 0
  fi
  return 1
}

install_beacon_voice_files() {
  local dest_root="$1"
  local sentences_root="${BEACON_SENTENCES_ROOT:-/app/custom_sentences}"
  local intents_src="${BEACON_INTENTS_SRC:-/app/custom_intents/beacon.yaml}"
  local lang src installed=0

  for src in "${sentences_root}"/*; do
    [ -d "${src}" ] || continue
    [ -f "${src}/beacon.yaml" ] || continue
    lang="$(basename "${src}")"
    mkdir -p "${dest_root}/custom_sentences/${lang}"
    cp "${src}/beacon.yaml" "${dest_root}/custom_sentences/${lang}/beacon.yaml"
    bashio::log.info "Installed Beacon voice sentences to ${dest_root}/custom_sentences/${lang}/"
    installed=1
  done

  if [ -f "${intents_src}" ]; then
    mkdir -p "${dest_root}/custom_intents"
    cp "${intents_src}" "${dest_root}/custom_intents/beacon.yaml"
    bashio::log.info "Installed Beacon voice intents to ${dest_root}/custom_intents/"
    installed=1
  fi

  if [ "${installed}" -eq 0 ]; then
    bashio::log.warning "No Beacon voice files were found to install into ${dest_root}."
  fi
}

install_beacon_voice_config() {
  local dest
  if dest="$(ha_config_dir)"; then
    bashio::log.info "Installing Beacon voice files into ${dest}"
    install_beacon_voice_files "${dest}"
  else
    bashio::log.warning "Home Assistant config is not mounted, so Beacon voice sentences were not installed. Expected the homeassistant_config mount at /homeassistant, or /config/configuration.yaml when that directory is the Home Assistant config."
  fi
}
# beacon-voice-install:end

# Install Beacon voice files only in add-on mode. Skip the copy when this
# container is standalone and has no Home Assistant config mounted.
if [ "${ADDON_MODE}" -eq 1 ]; then
  install_beacon_voice_config

  bashio::log.info "Starting Beacon server on port 3000 (API proxy enabled)..."
else
  echo "Starting Beacon server on port 3000 (standalone)..."
fi

# disabled | refused | start
mcp_gate() {
  local enabled="$1"
  local key="$2"
  if [ "$enabled" != "true" ]; then
    echo disabled
    return 0
  fi
  if [ "${#key}" -lt 32 ]; then
    echo refused
    return 0
  fi
  echo start
}

log_info() {
  if [ "${ADDON_MODE}" -eq 1 ]; then
    bashio::log.info "$1"
  else
    echo "$1"
  fi
}

log_error() {
  if [ "${ADDON_MODE}" -eq 1 ]; then
    bashio::log.error "$1"
  else
    echo "$1" >&2
  fi
}

# Start MCP only when the option is on and the key is long enough.
# A crash restarts after 2s. Exit 78 is a configuration refusal: do not loop.
MCP_DECISION="$(mcp_gate "${MCP_ENABLED}" "${MCP_API_KEY}")"
case "${MCP_DECISION}" in
  disabled)
    log_info "MCP server is disabled."
    ;;
  refused)
    log_error "MCP is enabled but mcp_api_key is missing or shorter than 32 characters. The MCP server will not start."
    ;;
  start)
    log_info "Starting MCP HTTP server on port ${MCP_PORT:-3001}."
    (
      while true; do
        code=0
        MCP_TRANSPORT=http \
        MCP_PORT="${MCP_PORT:-3001}" \
        MCP_API_KEY="${MCP_API_KEY}" \
          node "${APP_DIR}/mcp-server.cjs" || code=$?
        if [ "$code" -eq 78 ]; then
          echo "[beacon] MCP server refused to start (exit 78). Not restarting." >&2
          exit 0
        fi
        echo "[beacon] MCP server exited with status ${code}. Restarting in 2s." >&2
        sleep 2
      done
    ) &
    ;;
esac

# The key is for the MCP process. The main server does not need it.
unset MCP_API_KEY
exec node "${APP_DIR}/server.js"
