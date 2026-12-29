#!/bin/sh
# Runs tests on a copy of the plugin whose node_modules sits beside it: Pi Roam refuses to build a plugin that it is installed in.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd); copy=$(mktemp -d); trap 'rm -rf "$copy"' EXIT
ln -s "$here/node_modules" "$copy/node_modules"; mkdir "$copy/needs-you"
(cd "$here" && tar --exclude=./node_modules --exclude=./.git --exclude=./.tmp --exclude=./package-lock.json -cf - .) | tar -xf - -C "$copy/needs-you"
# The package that the plugin brings itself has to be its own.
mkdir -p "$copy/needs-you/node_modules/@earendil-works"; cp -R "$here/node_modules/@earendil-works/pi-schema" "$copy/needs-you/node_modules/@earendil-works/"
export NEEDS_YOU_SHOTS="$here/.tmp/shots"
cd "$copy/needs-you"
node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=110000 "$@"
