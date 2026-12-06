#!/usr/bin/env bash
# Builds coupon_perps at opt-level "z" so the order management upgrade fits the 200,000 byte program
# account already allocated on devnet (opt-level 3 builds to about 210 KB). The workspace profile in
# program/Cargo.toml is left as is; the override is passed on the command line.
set -euo pipefail
cd "$(dirname "$0")/../../program"
cargo build-sbf --manifest-path programs/coupon_perps/Cargo.toml -- --config 'profile.release.package.coupon_perps.opt-level="z"'
ls -l target/deploy/coupon_perps.so
