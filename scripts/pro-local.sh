#!/usr/bin/env bash
# Local validator for coupon_lend and coupon_desk with the devnet builds of coupon_vault,
# coupon_market and coupon_faucet loaded at their real ids (dump them first with
# `solana program dump -u devnet <id> program/target/devnet/<name>.so`).
set -euo pipefail
cd "$(dirname "$0")/.."
LEDGER=${LEDGER:-/tmp/coupon-pro-ledger}
LEND=$(solana-keygen pubkey .keys/lend.json)
DESK=$(solana-keygen pubkey .keys/desk.json)
exec solana-test-validator --reset --quiet --ledger "$LEDGER" \
  --rpc-port ${RPC_PORT:-8899} --faucet-port ${FAUCET_PORT:-9900} \
  --bpf-program 9Q2QA1TmocSh7rDZWn8kxWGpoJHrxjDRV8NLxw2tVoVe program/target/devnet/coupon_vault.so \
  --bpf-program EPCXp2gEtwa6c28x19XgM2oV9k3T5pLsUiAzEaJUc3WN program/target/devnet/coupon_market.so \
  --bpf-program 5SYQ5Pp1AfR2QRLQy4WFyqbHdrVtECJ1GdkwwPepEDRE program/target/devnet/coupon_faucet.so \
  --bpf-program "$LEND" program/pro/target/deploy/coupon_lend.so \
  --bpf-program "$DESK" program/pro/target/deploy/coupon_desk.so
