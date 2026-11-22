#!/usr/bin/env bash
# Local validator for coupon_perps: the real program plus a local stand-in for the Pyth receiver.
set -euo pipefail
cd "$(dirname "$0")/.."
LEDGER=${LEDGER:-/tmp/coupon-perps-ledger}
exec solana-test-validator --reset --quiet --ledger "$LEDGER" \
  --rpc-port ${RPC_PORT:-8899} \
  --bpf-program FBwcLHjTVrhZZkyntCqDAEqe4mq6RrRBhYY3xuWbaLNg program/target/deploy/coupon_perps.so \
  --bpf-program rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ program/local-price-feed/target/deploy/local_price_feed.so
