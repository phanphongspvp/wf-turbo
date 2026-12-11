#!/usr/bin/env bash
# Pre-push: kiểm tra chậm (oxlint + tsc + toàn bộ test gồm integration).
# Tối ưu: bỏ qua nếu push không đụng code; chạy 3 kiểm tra song song.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
ZERO_SHA="0000000000000000000000000000000000000000"
CODE_PATHS=(src prisma scripts package.json package-lock.json tsconfig.json vitest.config.ts .oxlintrc.json .oxlint-baseline .tech-debt.json)

# 1. Có commit nào đụng code không? (stdin: <local ref> <local sha> <remote ref> <remote sha>)
run_checks=false
while read -r _local_ref local_sha _remote_ref remote_sha; do
  [[ "$local_sha" == "$ZERO_SHA" ]] && continue                              # xóa nhánh remote
  if [[ "$remote_sha" == "$ZERO_SHA" ]]; then run_checks=true; continue; fi # nhánh mới: chạy đủ
  git diff --quiet "$remote_sha" "$local_sha" -- "${CODE_PATHS[@]}" || run_checks=true
done

if ! $run_checks; then
  echo "↷ pre-push: không có thay đổi code, bỏ qua kiểm tra."
  exit 0
fi

if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
  echo "⚠ Working tree có thay đổi chưa commit: kết quả phản ánh working tree, không chỉ commit được push."
fi

# 2. DB bắt buộc cho integration test
if [[ -z "${DATABASE_URL:-}" && -f .env ]]; then
  set -a; source .env; set +a
fi
if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "✖ Thiếu DATABASE_URL. Chạy: cp .env.example .env"
  exit 1
fi
db_host=$(sed -E 's#^[^@]+@([^:/?]+).*#\1#' <<<"$DATABASE_URL")
db_port=$(sed -nE 's#^[^@]+@[^:/?]+:([0-9]+).*#\1#p' <<<"$DATABASE_URL")
if ! timeout 2 bash -c "</dev/tcp/$db_host/${db_port:-5432}" 2>/dev/null; then
  echo "✖ Không kết nối được PostgreSQL tại $db_host:${db_port:-5432}. Chạy: docker compose up -d postgres"
  exit 1
fi

# 3. Chạy song song, gom log từng bước
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
start=$(date +%s)

names=(oxlint tech-debt tsc vitest)
scripts/debt-check.sh >"$tmp/oxlint.log" 2>&1 & pids=($!)
scripts/tech-debt-check.sh >"$tmp/tech-debt.log" 2>&1 & pids+=($!)
node_modules/.bin/tsc --noEmit >"$tmp/tsc.log" 2>&1 & pids+=($!)
LOG_LEVEL=silent node_modules/.bin/vitest run >"$tmp/vitest.log" 2>&1 & pids+=($!)

failed=0
for i in "${!names[@]}"; do
  if wait "${pids[$i]}"; then
    echo "✔ ${names[$i]}"
  else
    echo "✖ ${names[$i]}"
    sed 's/^/    /' "$tmp/${names[$i]}.log"
    failed=1
  fi
done

echo "pre-push: $(($(date +%s) - start))s"
exit "$failed"
