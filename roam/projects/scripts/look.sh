#!/bin/sh
# The page on a real Pi Roam server with a made-up GitHub, in a browser (CHROMIUM_BIN), pictures in .tmp/shots. Runs on a
# copy whose node_modules sits beside it: Pi Roam refuses to build a plugin that it is installed in.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd); copy=$(mktemp -d); trap 'rm -rf "$copy"' EXIT
ln -s "$here/node_modules" "$copy/node_modules"; mkdir "$copy/projects"
(cd "$here" && tar --exclude=./node_modules --exclude=./.tmp -cf - .) | tar -xf - -C "$copy/projects"
mkdir -p "$here/.tmp/shots"; export BOARD_SHOTS="$here/.tmp/shots"
cd "$copy/projects"
node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=90000 --test-force-exit test/look.ts
