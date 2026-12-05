#!/usr/bin/env bash
# Air Dispatcher - start the booth server (macOS). Double-click in Finder.
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Install Node.js 20 or newer from https://nodejs.org and try again."
  read -r -p "Press Enter to close." _
  exit 1
fi
if ! node -e "process.exit(+process.versions.node.split('.')[0] >= 20 ? 0 : 1)"; then
  echo "Node.js is too old. Install Node.js 20 or newer from https://nodejs.org and try again."
  read -r -p "Press Enter to close." _
  exit 1
fi
if [ ! -d node_modules ]; then
  echo "Installing dependencies - first run only, please wait..."
  npm install || { echo "Installing dependencies failed."; read -r -p "Press Enter to close." _; exit 1; }
fi
npm start
