#!/usr/bin/env bash
# Orchestrate the on-device Android emulator E2E against a real debug APK.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
E2E_DIR="$ROOT/scripts/android-on-device-e2e"
OUT_DIR="${E2E_ARTIFACT_DIR:-$E2E_DIR/artifacts}"
VENV="$OUT_DIR/.venv"
PKG="com.sachshaus.beacon"
SHARE_PKG="com.sachshaus.beacon.e2eshare"

mkdir -p "$OUT_DIR/logs" "$OUT_DIR/screenshots"
exec > >(tee -a "$OUT_DIR/run.log") 2>&1

echo "== Beacon on-device Android E2E =="
echo "root=$ROOT out=$OUT_DIR"
date -u +"start=%Y-%m-%dT%H:%M:%SZ"

need() { command -v "$1" >/dev/null || { echo "missing $1"; exit 1; }; }
need adb

# Prefer 3.12 (CI installs it); avoid system 3.14 where Pillow has no wheels.
PYTHON_BIN="${PYTHON_BIN:-}"
if [[ -z "$PYTHON_BIN" ]]; then
  for candidate in python3.12 python3; do
    if command -v "$candidate" >/dev/null; then
      PYTHON_BIN="$candidate"
      break
    fi
  done
fi
need "${PYTHON_BIN:?python3 not found}"
echo "PYTHON_BIN=$PYTHON_BIN ($("$PYTHON_BIN" -V 2>&1))"

echo "== ADB devices =="
adb devices -l
adb wait-for-device
for _ in $(seq 1 90); do
  boot="$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')"
  if [[ "$boot" == "1" ]]; then
    break
  fi
  sleep 2
done
adb shell settings put global window_animation_scale 0 || true
adb shell settings put global transition_animation_scale 0 || true
adb shell settings put global animator_duration_scale 0 || true

echo "== Emulator timezone =="
# Emulator -timezone wants a zoneinfo id. Android may report UTC or Etc/UTC.
adb shell setprop persist.sys.timezone Etc/UTC || true
EMU_TZ="$(adb shell getprop persist.sys.timezone | tr -d '\r')"
echo "persist.sys.timezone=$EMU_TZ"
case "$EMU_TZ" in
  UTC|Etc/UTC|GMT|Etc/GMT)
    ;;
  *)
    echo "Expected emulator timezone UTC/Etc/UTC (pin with emulator -timezone Etc/UTC), got: ${EMU_TZ:-<empty>}" >&2
    exit 1
    ;;
esac

echo "== WebView / Chrome versions (flex gap needs Chromium 84+) =="
for pkg in com.google.android.webview com.android.webview com.android.chrome; do
  ver="$(adb shell dumpsys package "$pkg" 2>/dev/null | awk -F= '/versionName=/{print $2; exit}' | tr -d '\r')"
  if [[ -n "$ver" ]]; then
    echo "$pkg versionName=$ver"
  fi
done
adb shell dumpsys webviewupdate 2>/dev/null | head -n 20 || true

# Public https ICS fixture from this commit (no secrets, no local CA).
REPO="${GITHUB_REPOSITORY:-asachs01/beacon}"
SHA="${GITHUB_SHA:-$(git -C "$ROOT" rev-parse HEAD)}"
ICS_URL="${ICS_URL:-https://raw.githubusercontent.com/${REPO}/${SHA}/scripts/android-on-device-e2e/fixtures/e2e-calendar.ics}"
echo "ICS_URL=$ICS_URL"
curl -fsSL "$ICS_URL" | head -n 5

echo "== Install APKs =="
BEACON_APK="${BEACON_APK:-$ROOT/android/app/build/outputs/apk/debug/app-debug.apk}"
SHARE_APK="${SHARE_APK:-$E2E_DIR/share-catcher/app/build/outputs/apk/debug/app-debug.apk}"
test -f "$BEACON_APK"
test -f "$SHARE_APK"
adb install -r "$BEACON_APK"
adb install -r "$SHARE_APK"
adb shell pm list packages | grep -E "sachshaus.beacon" || true

echo "== Device-event seed helper unit tests =="
"$PYTHON_BIN" -m unittest discover -s "$E2E_DIR" -p 'test_*.py'

echo "== Python uiautomator2 =="
"$PYTHON_BIN" -m venv "$VENV"
# shellcheck disable=SC1091
source "$VENV/bin/activate"
python -m pip install --upgrade pip
python -m pip install -r "$E2E_DIR/requirements.txt"
python -m uiautomator2 init || true

echo "== Drive UI =="
set +e
# Keep sibling helpers (device_event_seed) importable when drive.py is a path script.
PYTHONPATH="$E2E_DIR${PYTHONPATH:+:$PYTHONPATH}" \
  python "$E2E_DIR/drive.py" --out "$OUT_DIR" --ics-url "$ICS_URL" --only all
RC=$?
set -e

echo "== Collect logs =="
adb logcat -d -v time >"$OUT_DIR/logs/logcat.txt" || true
adb shell dumpsys package "$PKG" >"$OUT_DIR/logs/package-beacon.txt" || true
adb shell dumpsys package "$SHARE_PKG" >"$OUT_DIR/logs/package-share.txt" || true

echo "exit=$RC"
date -u +"end=%Y-%m-%dT%H:%M:%SZ"
exit "$RC"
