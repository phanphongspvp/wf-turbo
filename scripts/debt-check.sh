#!/usr/bin/env bash
# Ngân sách nợ kỹ thuật (oxlint):
#   - Có lỗi mức error            → chặn.
#   - Số warning > baseline       → chặn (không được thêm nợ mới).
#   - Số warning < baseline       → với --update: hạ baseline và stage file (nợ chỉ được giảm).
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
BASELINE_FILE=".oxlint-baseline"
OXLINT="node_modules/.bin/oxlint" # gọi binary trực tiếp, tránh overhead của npx
UPDATE=false
[[ "${1:-}" == "--update" ]] && UPDATE=true

command -v jq >/dev/null || { echo "✖ Thiếu jq. Cài: sudo apt install jq (hoặc brew install jq)"; exit 1; }
[[ -x "$OXLINT" ]] || { echo "✖ Chưa cài oxlint. Chạy: npm install"; exit 1; }
[[ -f "$BASELINE_FILE" ]] || { echo "✖ Thiếu $BASELINE_FILE"; exit 1; }

report=$("$OXLINT" -f json || true) # oxlint trả exit 1 khi có error, ta tự đánh giá bên dưới
errors=$(jq '[.diagnostics[] | select(.severity == "error")] | length' <<<"$report")
warnings=$(jq '[.diagnostics[] | select(.severity == "warning")] | length' <<<"$report")
baseline=$(tr -d '[:space:]' <"$BASELINE_FILE")

if ((errors > 0)); then
  "$OXLINT" --quiet || true
  echo "✖ oxlint: $errors lỗi mức error. Sửa trước khi tiếp tục."
  exit 1
fi

if ((warnings > baseline)); then
  # Chỉ in warning của file đang thay đổi so với HEAD để nợ mới không bị chìm giữa nợ cũ
  mapfile -t changed < <(git diff --name-only --diff-filter=ACMR HEAD -- '*.ts' '*.mts' '*.js' '*.mjs')
  "$OXLINT" "${changed[@]}" || true
  echo "✖ Nợ kỹ thuật tăng: $warnings warning > baseline $baseline. Không được thêm nợ mới."
  exit 1
fi

if ((warnings < baseline)) && $UPDATE; then
  echo "$warnings" >"$BASELINE_FILE"
  git add "$BASELINE_FILE"
  echo "✔ Nợ kỹ thuật giảm: $baseline → $warnings warning. Đã hạ baseline."
  exit 0
fi

echo "✔ oxlint: 0 error, $warnings/$baseline warning (baseline)."
