#!/usr/bin/env bash
set -uo pipefail

node --import tsx src/api/main.ts &
node --import tsx src/workflow/main.ts &

trap 'kill -TERM $(jobs -p) 2>/dev/null' TERM INT
wait -n
status=$?
kill -TERM $(jobs -p) 2>/dev/null
wait
exit "$status"
