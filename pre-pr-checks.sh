#!/usr/bin/env bash

set -Eeuo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$REPO_ROOT"

install_dependencies=true
if [[ $# -eq 1 && "${1:-}" == "--skip-install" ]]; then
    install_dependencies=false
elif [[ $# -gt 0 ]]; then
    echo "Usage: $0 [--skip-install]" >&2
    exit 2
fi

run_step() {
    echo
    echo "==> $*"
    "$@"
}

if [[ "$install_dependencies" == true ]]; then
    run_step pnpm install --frozen-lockfile
fi

run_step pnpm run typecheck
run_step pnpm run lint
run_step pnpm run format:check
run_step pnpm run test
run_step pnpm run test:coverage

echo
echo "==> Build PR package"
ENABLE_MAC_SIGNING=false pnpm run package

echo
echo "==> Build main release artifacts"
ENABLE_MAC_SIGNING=false pnpm run make

echo
echo "Local equivalents of build_pr.yml and build_main.yml checks passed."
