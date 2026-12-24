#!/usr/bin/with-contenv bashio
# Beacon -- Home Assistant Add-on entry point
#
# Add-on mode: SUPERVISOR_TOKEN is set, or bashio::supervisor.ping succeeds.
# Options come from the Supervisor. The browser talks to this server, which
# adds the Supervisor token. ha_url and the browser token stay empty.
#
# Standalone mode (Docker, k3s): no Supervisor. HA_URL, HA_TOKEN, and
# FAMILY_NAME come from the environment. HA_URL is not cleared. The browser
# never receives HA_TOKEN. server.cjs sends it on Home Assistant requests,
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
  SCREEN_SAVER_MODE="$(bashio::config 'screen_saver_mode' 2>/dev/null || echo 'clock')"
  MCP_ENABLED="$(bashio::config 'mcp_enabled' 2>/dev/null || echo 'false')"
  MCP_API_KEY="$(bashio::config 'mcp_api_key' 2>/dev/null || echo '')"
  BEACON_INTERCOM_STUN="$(bashio::config 'intercom_stun' 2>/dev/null || echo '')"
  MEALIE_URL="$(bashio::config 'mealie_url' 2>/dev/null || echo '')"
  MEALIE_TOKEN="$(bashio::config 'mealie_token' 2>/dev/null || echo '')"
  SSL="$(bashio::config 'ssl' 2>/dev/null || echo 'false')"
  if [ "${SSL}" = "true" ]; then
    CERTFILE="$(bashio::config 'certfile' 2>/dev/null || echo 'fullchain.pem')"
    KEYFILE="$(bashio::config 'keyfile' 2>/dev/null || echo 'privkey.pem')"
    # Same mapping as tlsEnvFromAddonOptions in lib/tls-listen.cjs.
    TLS_OUT="$(node -e '
      const { tlsEnvFromAddonOptions } = require(process.argv[1]);
      const result = tlsEnvFromAddonOptions({
        ssl: process.argv[2],
        certfile: process.argv[3],
        keyfile: process.argv[4],
      });
      if (result.error) {
        console.error(result.error);
        process.exit(1);
      }
      process.stdout.write(result.BEACON_SSL + "\n" + result.BEACON_SSL_CERT + "\n" + result.BEACON_SSL_KEY);
    ' "${APP_DIR}/lib/tls-listen.cjs" "${SSL}" "${CERTFILE}" "${KEYFILE}")" || exit $?
    BEACON_SSL="${TLS_OUT%%$'\n'*}"
    TLS_REST="${TLS_OUT#*$'\n'}"
    BEACON_SSL_CERT="${TLS_REST%%$'\n'*}"
    BEACON_SSL_KEY="${TLS_REST#*$'\n'}"
  else
    BEACON_SSL=false
    BEACON_SSL_CERT=
    BEACON_SSL_KEY=
  fi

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
  SCREEN_SAVER_MODE="${SCREEN_SAVER_MODE:-clock}"
  MCP_ENABLED="${MCP_ENABLED:-false}"
  MCP_API_KEY="${MCP_API_KEY:-}"
  BEACON_INTERCOM_STUN="${BEACON_INTERCOM_STUN:-}"
  MEALIE_URL="${MEALIE_URL:-}"
  MEALIE_TOKEN="${MEALIE_TOKEN:-}"
  # Standalone TLS: set BEACON_SSL_CERT and BEACON_SSL_KEY to PEM paths.
  # BEACON_SSL=false forces plain HTTP. Unset BEACON_SSL with both paths
  # turns HTTPS on. Port 3000 stays HTTP either way.
  BEACON_SSL="${BEACON_SSL:-}"
  BEACON_SSL_CERT="${BEACON_SSL_CERT:-}"
  BEACON_SSL_KEY="${BEACON_SSL_KEY:-}"
  # Keep a provided HA_URL. Bind an empty value when it was never set: the
  # Supervisor shell runs with nounset, and an unbound HA_URL aborts startup
  # before the UI can be served.
  HA_URL="${HA_URL:-}"
fi

# The runtime-config writer and server.cjs are child processes. Export the
# values this script just resolved so they see the add-on options.
export HA_URL FAMILY_NAME SAVE_CONFIG_IN_BROWSER THEME AUTO_DARK_MODE \
  WEATHER_ENTITY PHOTO_DIRECTORY PHOTO_INTERVAL SCREEN_SAVER_TIMEOUT SCREEN_SAVER_MODE HA_TOKEN \
  BEACON_INTERCOM_STUN MEALIE_URL MEALIE_TOKEN \
  BEACON_SSL BEACON_SSL_CERT BEACON_SSL_KEY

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

if [ "${ADDON_MODE}" -eq 1 ]; then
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

# Say whether Mealie is configured. Never print the URL or the token.
if [ -n "${MEALIE_URL}" ] && [ -n "${MEALIE_TOKEN}" ]; then
  log_info "Mealie meal plan sync is configured."
elif [ -n "${MEALIE_URL}" ] || [ -n "${MEALIE_TOKEN}" ]; then
  log_info "Mealie meal plan sync needs both a URL and a token. It is off."
fi

if [ "${BEACON_SSL}" = "true" ]; then
  log_info "HTTPS is on (${BEACON_SSL_CERT}). TLS listens on port ${BEACON_SSL_PORT:-3443}. Port 3000 stays plain HTTP for Home Assistant ingress."
fi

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
exec node "${APP_DIR}/server.cjs"
