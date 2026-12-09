#!/usr/bin/env bash
# Pre-commit: chỉ chạy kiểm tra nhanh (oxlint, < 1s). Commit chỉ đụng docs/notes thì bỏ qua.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

code_changes=$(git diff --cached --name-only --diff-filter=ACMR -- '*.ts' '*.mts' '*.js' '*.mjs' '.oxlintrc.json')
if [[ -z "$code_changes" ]]; then
  echo "↷ pre-commit: không có thay đổi code, bỏ qua oxlint."
  exit 0
fi

exec scripts/debt-check.sh --update
