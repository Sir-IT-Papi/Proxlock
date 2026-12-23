#!/usr/bin/env bash
# Builds docs/ (the voice page and the mod file it hands out).
set -euo pipefail
cd "$(dirname "$0")"
node --check mod/proxlock.js
python3 mod/build.py mod/templates mod/hud_playerintents.xml docs/proxlock-mod.bin
npx esbuild src/voice.js --bundle --minify --target=es2022 --legal-comments=linked --outfile=docs/voice.js
npx esbuild src/test.js --bundle --minify --target=es2022 --legal-comments=linked --outfile=docs/test.js
npx esbuild src/bridge.js --bundle --minify --target=es2017 --legal-comments=linked --outfile=docs/bridge.js
