#!/usr/bin/env bash
# Runs the iOS app using the tenant selected in active-client.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ACTIVE_FILE="$ROOT/active-client"

if [[ ! -f "$ACTIVE_FILE" ]]; then
  echo "Error: 'active-client' file not found."
  exit 1
fi

CLIENT=$(grep -vE '^[[:space:]]*#|^[[:space:]]*$' "$ACTIVE_FILE" | head -n1 | tr -d '[:space:]')
CLIENT_DIR="$ROOT/clients/$CLIENT"

if [[ -z "$CLIENT" || ! -d "$CLIENT_DIR" || "$CLIENT" == "_template" ]]; then
  echo "Error: client '$CLIENT' not found in clients/."
  exit 1
fi

BUNDLE_ID=$(node -e "process.stdout.write(require('$CLIENT_DIR/config.json').bundleId)")
APP_NAME=$(grep '^APP_NAME=' "$CLIENT_DIR/.env" | cut -d'=' -f2-)

"$ROOT/scripts/switch-client.sh" "$CLIENT"
export ENVFILE="$CLIENT_DIR/.env"

echo ""
echo "  Client   : $APP_NAME ($CLIENT)"
echo "  BundleId : $BUNDLE_ID"
echo "  Scheme   : StreamTVDepot"
echo ""

cd "$ROOT"
DEVICE_ID=$(node -e '
const { execFileSync } = require("child_process");
const args = process.argv.slice(1);
if (args.some(arg => ["--simulator", "--interactive", "--list-devices", "--help", "-h"].includes(arg))) process.exit(0);
const udidIndex = args.indexOf("--udid");
const nameIndex = args.indexOf("--device");
const requestedId = udidIndex >= 0 ? args[udidIndex + 1] : undefined;
const requestedName = nameIndex >= 0 && args[nameIndex + 1] && !args[nameIndex + 1].startsWith("--") ? args[nameIndex + 1] : undefined;
for (const timeout of [2, 5]) {
  const devices = JSON.parse(execFileSync("xcrun", ["xcdevice", "list", "--timeout", String(timeout)], { encoding: "utf8" }));
  if (requestedId && devices.some(device => device.simulator && device.identifier === requestedId)) break;
  const phones = devices.filter(device => !device.simulator && device.platform === "com.apple.platform.iphoneos" && (!requestedId || device.identifier === requestedId) && (!requestedName || device.name === requestedName));
  const device = phones.find(phone => phone.available && phone.interface === "usb") ?? phones.find(phone => phone.available);
  if (device) {
    process.stdout.write(device.identifier);
    break;
  }
  if (timeout === 5 && (nameIndex >= 0 || requestedId || phones.some(phone => phone.interface === "usb"))) {
    throw new Error("iPhone unavailable. Unlock it and check the connection in Xcode > Window > Devices and Simulators.");
  }
}
' -- "$@")

if [[ -z "$DEVICE_ID" ]]; then
  exec npx react-native run-ios \
    --scheme StreamTVDepot \
    --xcconfig "$CLIENT_DIR/ios.xcconfig" \
    --extra-params "ENVFILE=$CLIENT_DIR/.env TENANT_BUNDLE_IDENTIFIER=$BUNDLE_ID PRODUCT_BUNDLE_IDENTIFIER=$BUNDLE_ID APP_DISPLAY_NAME=$APP_NAME" \
    "$@"
fi

MODE=Debug
SCHEME=StreamTVDepot
XCCONFIG="$CLIENT_DIR/ios.xcconfig"
PORT="${RCT_METRO_PORT:-8081}"
TERMINAL="${REACT_TERMINAL:-${TERM_PROGRAM:-}}"
PACKAGER=true
VERBOSE=false
FORCE_PODS=false
BUILD_ARGS=(-workspace "$ROOT/ios/StreamTVDepot.xcworkspace")
APP_PATH=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --device)
      shift
      if [[ $# -gt 0 && "$1" != --* ]]; then shift; fi
      ;;
    --udid) shift 2 ;;
    --mode) MODE="$2"; shift 2 ;;
    --scheme) SCHEME="$2"; shift 2 ;;
    --xcconfig) XCCONFIG="$2"; shift 2 ;;
    --buildFolder) BUILD_ARGS+=(-derivedDataPath "$2"); shift 2 ;;
    --binary-path) APP_PATH="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    --terminal) TERMINAL="$2"; shift 2 ;;
    --no-packager) PACKAGER=false; shift ;;
    --verbose) VERBOSE=true; shift ;;
    --force-pods) FORCE_PODS=true; shift ;;
    *) echo "Error: unsupported physical-device option '$1'." >&2; exit 1 ;;
  esac
done

if [[ "$FORCE_PODS" == true ]]; then
  pushd "$ROOT/ios" >/dev/null
  pod install
  popd >/dev/null
fi

if [[ "$PACKAGER" == true ]]; then
  node - "$ROOT" "$PORT" "$TERMINAL" <<'NODE'
const { findDevServerPort, startServerInNewWindow } = require("@react-native-community/cli-tools");
const [root, requestedPort, terminal] = process.argv.slice(2);
(async () => {
  const { port, startPackager } = await findDevServerPort(Number(requestedPort), root);
  if (port !== Number(requestedPort)) throw new Error(`Rerun with --port ${port} to use the selected Metro port`);
  if (startPackager) await startServerInNewWindow(port, root, require("path").dirname(require.resolve("react-native/package.json")), terminal);
})().catch(error => { console.error(error.message); process.exitCode = 1; });
NODE
fi

export RCT_METRO_PORT="$PORT"
export RCT_NO_LAUNCH_PACKAGER=1
BUILD_ARGS+=(-scheme "$SCHEME" -configuration "$MODE" -destination "id=$DEVICE_ID"
  -xcconfig "$XCCONFIG" "ENVFILE=$ENVFILE" "TENANT_BUNDLE_IDENTIFIER=$BUNDLE_ID"
  "PRODUCT_BUNDLE_IDENTIFIER=$BUNDLE_ID" "APP_DISPLAY_NAME=$APP_NAME" "RCT_METRO_PORT=$PORT")

if [[ -z "$APP_PATH" ]]; then
  echo "Building $APP_NAME for iPhone $DEVICE_ID..."
  BUILD_EXIT=0
  BUILD_LOG=""
  if [[ "$VERBOSE" == true ]]; then
    xcodebuild "${BUILD_ARGS[@]}" build || BUILD_EXIT=$?
  else
    BUILD_LOG=$(mktemp "${TMPDIR:-/tmp}/streamtv-ios-build.XXXXXX")
    xcodebuild "${BUILD_ARGS[@]}" build >"$BUILD_LOG" 2>&1 || BUILD_EXIT=$?
  fi
  if [[ "$BUILD_EXIT" -ne 0 ]]; then
    if [[ -n "$BUILD_LOG" ]]; then
      cat "$BUILD_LOG" >&2
      echo "Full build log: $BUILD_LOG" >&2
    fi
    echo "Error: iPhone build failed; installation was not attempted." >&2
    exit "$BUILD_EXIT"
  fi
  echo "Build succeeded."
  if [[ -n "$BUILD_LOG" ]]; then echo "Full build log: $BUILD_LOG"; fi
  APP_PATH=$(xcodebuild "${BUILD_ARGS[@]}" -quiet -showBuildSettings -json | node -e '
const fs = require("fs");
const path = require("path");
const targets = JSON.parse(fs.readFileSync(0, "utf8"));
const target = targets.find(target => target.buildSettings.FULL_PRODUCT_NAME.endsWith(".app"));
if (!target) throw new Error("App build settings not found");
process.stdout.write(path.join(target.buildSettings.TARGET_BUILD_DIR, target.buildSettings.FULL_PRODUCT_NAME));
')
fi

echo "Installing $APP_NAME with Apple devicectl..."
if ! xcrun devicectl device install app --device "$DEVICE_ID" "$APP_PATH"; then
  echo "Error: iPhone installation failed; launch was not attempted." >&2
  exit 1
fi
if ! xcrun devicectl device process launch --device "$DEVICE_ID" "$BUNDLE_ID"; then
  echo "Error: app installed, but iPhone launch failed." >&2
  exit 1
fi
