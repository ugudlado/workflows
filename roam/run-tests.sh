#!/bin/sh
# Every test, in nine parts side by side: `npm ci && THERMOLOOP_SRC=<checkout> sh run-tests.sh`
cd "$(dirname "$0")" && node convert.mjs || exit
command -v timeout >/dev/null || timeout() { perl -e 'alarm shift; exec @ARGV' "$@"; } # a Mac has none
rm -f *.log
for file in a b c; do for part in 0 1 2; do PART=$part/3 timeout 110 node --test --test-reporter=tap flow-$file.test.mjs > $file$part.log 2>&1 & done; done; wait
passed=$(cat *.log | grep -c "^ok"); ended=$(grep -l "^1\.\.[1-9]" *.log | wc -l) # a part that was stopped has no such line
echo "passed $passed, failed $(cat *.log | grep -c "^not ok"), parts that ran to their end $((ended)) of 9"
! grep "^not ok" *.log && [ "$ended" -eq 9 ] && [ "$passed" -gt 0 ]
