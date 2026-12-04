#!/usr/bin/env bash
# Full local check: build both programs, start a fresh validator, create a test vault market,
# set up lend and desk, run the end to end check.
set -euo pipefail
cd "$(dirname "$0")/../.."
for p in coupon_lend coupon_desk; do cargo-build-sbf --manifest-path program/pro/$p/Cargo.toml --sbf-out-dir program/pro/target/deploy >/dev/null 2>&1; done
pkill -f "solana-test-validator.*coupon-pro-ledger" || true
sleep 2
./scripts/pro-local.sh > /tmp/pro-validator.log 2>&1 &
for i in $(seq 1 30); do solana -u http://127.0.0.1:8899 cluster-version >/dev/null 2>&1 && break; sleep 1; done
rm -f src/lib/pro/deployment.localnet.json
bun scripts/pro/local-vault.ts
PRO_CLUSTER=localnet bun scripts/pro-setup.ts
PRO_CLUSTER=localnet bun scripts/pro-e2e.ts
