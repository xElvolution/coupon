#!/usr/bin/env bash
# Runs the Coupon Resolver keeper loop on the box (tick every 5 min) and restarts it if it dies.
#   scripts/predict-keeper-daemon.sh start | stop | status
# Env: COUPON_RESOLVER_KEY_FILE (default .keys/resolver.json), KEEPER_DIR for logs (default ../coupon-keeper-logs).
set -euo pipefail
cd "$(dirname "$0")/.."
DIR="${KEEPER_DIR:-$(cd .. && pwd)/coupon-keeper-logs}"
mkdir -p "$DIR"
PID="$DIR/keeper.pid"
case "${1:-status}" in
  start)
    if [ -f "$PID" ] && kill -0 "$(cat "$PID")" 2>/dev/null; then echo "already running pid $(cat "$PID")"; exit 0; fi
    export KEEPER_WRITE_REGISTRY=0 KEEPER_LOG="$DIR/predict.log" KEEPER_ALERTS="$DIR/predict-alerts.log" KEEPER_REPORT="$DIR/last-tick.json"
    nohup setsid bash -c 'while true; do bun scripts/predict-keeper.ts watch >>"$KEEPER_LOG.out" 2>&1; echo "$(date -u +%FT%TZ) ALERT keeper loop exited, restarting" >>"$KEEPER_ALERTS"; sleep 15; done' >/dev/null 2>&1 &
    echo $! >"$PID"
    echo "started pid $(cat "$PID"), logs in $DIR"
    ;;
  stop)
    [ -f "$PID" ] && kill -- -"$(cat "$PID")" 2>/dev/null || true
    rm -f "$PID"; echo stopped
    ;;
  status)
    if [ -f "$PID" ] && kill -0 "$(cat "$PID")" 2>/dev/null; then echo "running pid $(cat "$PID")"; else echo "not running"; fi
    tail -n 5 "$DIR/predict.log" 2>/dev/null || true
    ;;
esac
