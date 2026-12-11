#!/usr/bin/env bash
# Pre-commit: chỉ chạy kiểm tra nhanh (oxlint + sổ nợ kỹ thuật, < 1s). Commit chỉ đụng docs/notes thì bỏ qua.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

code_changes=$(git diff --cached --name-only --diff-filter=ACMR -- '*.ts' '*.mts' '*.js' '*.mjs' '.oxlintrc.json')
# Sổ nợ còn đo cả schema, package.json, CI → xét thêm các file này (kể cả xóa)
debt_changes=$(git diff --cached --name-only --diff-filter=ACMRD -- \
  '*.ts' 'prisma/schema.prisma' 'package.json' '.tech-debt.json' '.gitlab-ci.yml' '.github/workflows')

if [[ -z "$code_changes" && -z "$debt_changes" ]]; then
  echo "↷ pre-commit: không có thay đổi code, bỏ qua kiểm tra nợ kỹ thuật."
  exit 0
fi

[[ -n "$code_changes" ]] && scripts/debt-check.sh --update
[[ -n "$debt_changes" ]] && scripts/tech-debt-check.sh --update
exit 0
