#!/bin/sh
# Every test, in six parts side by side: `npm ci && THERMOLOOP_SRC=<checkout> sh run-tests.sh`
cd "$(dirname "$0")" && node convert.mjs || exit
rm -f *.log
for file in a b; do for part in 0 1 2; do PART=$part/3 timeout 110 node --test --test-reporter=tap flow-$file.test.mjs > $file$part.log 2>&1 & done; done; wait
grep -h "^ok" *.log | wc -l | xargs echo passed; grep -h "^not ok" *.log | wc -l | xargs echo failed; ! grep "^not ok" *.log
