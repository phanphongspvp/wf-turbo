#!/usr/bin/env bash
# Sổ nợ kỹ thuật nghiệp vụ/kiến trúc (bổ sung cho debt-check.sh vốn chỉ đếm warning oxlint).
# Mỗi luật tự động đếm số vị trí vi phạm; baseline lưu ở .tech-debt.json theo TỪNG luật:
#   - Luật nào có số vi phạm > baseline → chặn (không được thêm nợ mới, không "đổi nợ" giữa các luật).
#   - --update: có luật giảm / có luật mới → ghi lại baseline và stage file (nợ chỉ được giảm).
#   - --init:   tạo .tech-debt.json lần đầu (từ chối nếu file đã tồn tại).
#   - --report: in toàn bộ vị trí vi phạm hiện tại.
# Mục "manual" trong JSON là nợ không đo tự động được: script giữ nguyên, sửa xong thì xóa tay.
# Fallback: dùng rg thay ast-grep (chưa cài) → luật đếm theo văn bản, có thể lệch ở ca hiếm.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
BASELINE_FILE=".tech-debt.json"
MODE="${1:-check}"

for tool in rg jq fd; do
  command -v "$tool" >/dev/null || { echo "✖ Thiếu $tool"; exit 1; }
done

# ---------- Tiện ích: mọi luật in ra các dòng "file:line" ----------
# Tìm trong src/**/*.ts, bỏ qua test; chỉ giữ "file:line"
src_rg() { rg -n --no-heading -g '*.ts' -g '!*.test.ts' "$@" src | cut -d: -f1,2 || true; }

# ---------- Các luật (số # khớp bảng đánh giá nợ kỹ thuật) ----------

# #1 Gọi fetch thô, chưa qua lớp chống SSRF. fetch-http-client.ts là client an toàn đã review
# (ADR-005: chặn IP nội bộ sau resolve DNS, giới hạn redirect/kích thước); vẫn bắt fetch ở file khác.
rule_ssrf_raw_fetch() {
  src_rg '\bfetch\(' | rg -v '^src/modules/execution/infrastructure/fetch-http-client\.ts:' || true
}

# #3 Ký JWT không có hạn (không có expiresIn ở đâu trong src)
rule_jwt_no_expiry() {
  rg -q -g '!*.test.ts' 'expiresIn' src || src_rg 'jwt\.sign\('
}

# #4 Đọc process.env kèm giá trị mặc định thay vì validate (Zod) và fail-fast
rule_env_fallback() { src_rg -P 'process\.env\.\w+\s*\?\?'; }

# #7 Ghi execution_steps theo id mà không chặn theo status (có thể ghi đè bước đã CANCELLED)
rule_step_write_no_guard() { src_rg 'executionStep\.update\('; }

# #9 Phát event in-process (không outbox, không đi qua ranh giới process API/Worker).
# shared/events/outbox.ts là dispatcher duy nhất được publish (ADR-008); nơi khác phải ghi outbox.
rule_in_process_event() {
  src_rg 'eventBus\.emit\(' | rg -v '^src/shared/events/outbox\.ts:' || true
}

# #12 Nuốt lỗi im lặng
rule_swallowed_error() { src_rg -P '\(\)\s*=>\s*(undefined|\{\s*\})|catch\s*(\(\w*\))?\s*\{\s*\}'; }

# #13 API không xử lý SIGTERM (không app.close / prisma.$disconnect)
rule_api_no_graceful_shutdown() {
  rg -q 'SIGTERM' src/entrypoints/server.ts || echo 'src/entrypoints/server.ts:1'
}

# #14 Không có rate limit cho API (login brute-force)
rule_no_rate_limit() {
  jq -e '.dependencies["@fastify/rate-limit"]' package.json >/dev/null || echo 'package.json:1'
}

# #15 Module truy cập model Prisma không thuộc sở hữu của mình (ADR-001)
declare -A MODEL_OWNER=(
  [user]=auth
  [workflow]=workflow [workflowStep]=workflow
  [execution]=execution [executionStep]=execution [executionLog]=execution
  [schedule]=schedule
  [secret]=secret
)
rule_cross_module_table() {
  rg -n --no-heading -o -P '\b(?:prisma|tx)\.(\w+)\.' -r '$1' -g '!*.test.ts' src/modules |
    while IFS=: read -r file line model; do
      module=$(cut -d/ -f3 <<<"$file")
      owner="${MODEL_OWNER[$model]:-}"
      [[ -n "$owner" && "$owner" != "$module" ]] && echo "$file:$line"
    done || true
}

# #16 Tầng HTTP của execution gọi thẳng service module khác, bỏ qua port đã inject
rule_http_bypass_port() {
  rg -n --no-heading -g '!*.test.ts' 'workflowService\.' src/modules/execution/http | cut -d: -f1,2 || true
}

# #17 Ép kiểu bằng `as` (thiếu nguồn kiểu duy nhất / mapper an toàn); bỏ qua `as const` và import/export
rule_unsafe_cast() {
  rg -n --no-heading -P '\bas\s+(?!const\b)[A-Za-z{(\[]' -g '*.ts' -g '!*.test.ts' src |
    rg -v -P '^[^:]+:\d+:\s*(import|export)\b' | cut -d: -f1,2 || true
}

# #19 Export function/const/class không được dùng ở đâu ngoài file khai báo (bỏ qua test).
# Bỏ qua src/entrypoints: entrypoint export (vd: buildApp) cho integration test.
rule_unused_export() {
  rg -n --no-heading -o -P '^export (?:async )?(?:function|const|class) (\w+)' -r '$1' \
    -g '*.ts' -g '!*.test.ts' -g '!src/entrypoints/**' src |
    while IFS=: read -r file line name; do
      rg -q -w -g '*.ts' -g '!*.test.ts' -g "!$file" "$name" src || echo "$file:$line"
    done || true
}

# #20 Âm thầm kẹp limit thay vì trả 400 theo error convention
rule_silent_clamp() { src_rg 'Math\.min\(Math\.max\('; }

# #22 Hack phát hiện "chạy trực tiếp" trong entrypoint
rule_direct_run_hack() { src_rg 'isDirectRun ='; }

# #25 ON DELETE CASCADE từ executions vào dữ liệu lịch sử
rule_history_cascade() {
  rg -n --no-heading -P 'Execution\s+@relation\(.*onDelete:\s*Cascade' prisma/schema.prisma |
    sed 's#^#prisma/schema.prisma:#' | cut -d: -f1,2 || true
}

# #27 Không có CI (chỉ có husky, bỏ qua được bằng --no-verify)
rule_no_ci() {
  [[ -f .gitlab-ci.yml || -d .github/workflows ]] || echo '.gitlab-ci.yml:0'
}

# #28 File nghiệp vụ không có test nào import trực tiếp
rule_untested_source() {
  fd -e ts --exclude '*.test.ts' --exclude index.ts --exclude '*.dto.ts' \
    --exclude '*-types.ts' --exclude ports.ts --exclude '*.routes.ts' . src/modules |
    while read -r file; do
      base=$(basename "$file" .ts)
      rg -q -F -g '*.test.ts' "/$base.js'" src || echo "$file:1"
    done || true
}

# #29 Không có lệnh build/start cho production
rule_no_production_start() {
  jq -e '.scripts.start' package.json >/dev/null || echo 'package.json:1'
}

# id | hàm | mức | ref | mô tả
RULES=(
  "ssrf-raw-fetch|rule_ssrf_raw_fetch|P0|#1|Gọi fetch thô, chưa qua lớp chống SSRF"
  "jwt-no-expiry|rule_jwt_no_expiry|P0|#3|Ký JWT không có hạn (expiresIn)"
  "env-fallback-no-validation|rule_env_fallback|P0|#4|Đọc process.env kèm giá trị mặc định, không validate"
  "step-write-no-status-guard|rule_step_write_no_guard|P1|#7|Ghi execution_steps không chặn theo status"
  "in-process-event-emit|rule_in_process_event|P1|#9|Phát event in-process, không outbox"
  "swallowed-error|rule_swallowed_error|P1|#12|Nuốt lỗi im lặng"
  "api-no-graceful-shutdown|rule_api_no_graceful_shutdown|P1|#13|API không xử lý SIGTERM"
  "no-rate-limit|rule_no_rate_limit|P1|#14|Không có rate limit"
  "cross-module-table-access|rule_cross_module_table|P2|#15|Module truy cập bảng của module khác"
  "http-bypass-port|rule_http_bypass_port|P2|#16|Tầng HTTP gọi thẳng service module khác"
  "unsafe-type-cast|rule_unsafe_cast|P2|#17|Ép kiểu bằng as"
  "unused-export|rule_unused_export|P2|#19|Export không được dùng (dead code)"
  "silent-limit-clamp|rule_silent_clamp|P2|#20|Âm thầm kẹp limit thay vì trả 400"
  "direct-run-hack|rule_direct_run_hack|P2|#22|Hack isDirectRun trong entrypoint"
  "history-cascade|rule_history_cascade|P3|#25|ON DELETE CASCADE vào dữ liệu lịch sử"
  "no-ci|rule_no_ci|P3|#27|Không có CI"
  "untested-source|rule_untested_source|P3|#28|File nghiệp vụ không có test import trực tiếp"
  "no-production-start|rule_no_production_start|P3|#29|Không có lệnh start production"
)

# Nợ không đo tự động được: chỉ dùng khi --init, sau đó được giữ nguyên từ file baseline
DEFAULT_MANUAL='[
  {"ref":"#2","severity":"P0","title":"@fastify/jwt 9 kéo fast-jwt có lỗ hổng critical (kiểm bằng npm audit)"},
  {"ref":"#5","severity":"P0","title":"Header/secret của bước HTTP lưu plaintext và trả về qua GET /executions/:id"},
  {"ref":"#6","severity":"P0","title":"Bước HTTP trả 4xx/5xx vẫn tính SUCCEEDED"},
  {"ref":"#8","severity":"P1","title":"max_attempts không được kiểm tra, next_retry_at không được set"},
  {"ref":"#10","severity":"P1","title":"Update workflow bị lost update, check tồn tại nằm ngoài transaction"},
  {"ref":"#11","severity":"P1","title":"Tra Idempotency-Key trước khi kiểm tra quyền sở hữu"},
  {"ref":"#18","severity":"P2","title":"API trả model Prisma thô (lộ deletedAt, lockVersion...)"},
  {"ref":"#21","severity":"P2","title":"Validate đồ thị chỉ chặn self-loop, không chặn vòng A→B→A"},
  {"ref":"#23","severity":"P3","title":"Cột status/type/policy VARCHAR không có CHECK constraint"},
  {"ref":"#24","severity":"P3","title":"Index trùng idx_workflows_user_created và idx_workflows_user_active"},
  {"ref":"#26","severity":"P3","title":"Reaper chạy ở mọi vòng poll của mọi worker"}
]'

# ---------- Đo hiện trạng → JSON ----------
measure() {
  local entry id fn severity ref title
  for entry in "${RULES[@]}"; do
    IFS='|' read -r id fn severity ref title <<<"$entry"
    "$fn" | sort -u | jq -R . | jq -s \
      --arg id "$id" --arg severity "$severity" --arg ref "$ref" --arg title "$title" \
      '{($id): {ref: $ref, severity: $severity, title: $title, count: length, locations: .}}'
  done | jq -s 'add'
}

current=$(measure)

write_baseline() {
  local manual="$1"
  jq -n --argjson rules "$current" --argjson manual "$manual" '{version: 1, rules: $rules, manual: $manual}' \
    >"$BASELINE_FILE"
}

case "$MODE" in
  --report)
    jq -r 'to_entries[] | "[\(.value.severity)] \(.value.ref) \(.key): \(.value.count)",
      (.value.locations[] | "    \(.)")' <<<"$current"
    exit 0
    ;;
  --init)
    [[ -f "$BASELINE_FILE" ]] && { echo "✖ $BASELINE_FILE đã tồn tại. Không được nâng baseline bằng --init."; exit 1; }
    write_baseline "$DEFAULT_MANUAL"
    echo "✔ Đã tạo $BASELINE_FILE: $(jq '[.[].count] | add' <<<"$current") vi phạm tự động."
    exit 0
    ;;
  check | --update) ;;
  *) echo "Dùng: $0 [--update | --init | --report]"; exit 1 ;;
esac

[[ -f "$BASELINE_FILE" ]] || { echo "✖ Thiếu $BASELINE_FILE. Chạy: $0 --init"; exit 1; }
baseline=$(jq '.rules' "$BASELINE_FILE")

# So sánh từng luật: luật mới chưa có trong baseline thì lấy số hiện tại làm mốc
diff=$(jq -n --argjson cur "$current" --argjson base "$baseline" '
  $cur | to_entries | map({
    id: .key,
    now: .value.count,
    was: ($base[.key].count // .value.count),
    isNew: ($base[.key] == null),
    added: (.value.locations - ($base[.key].locations // []))
  })')

increased=$(jq '[.[] | select(.now > .was)]' <<<"$diff")
if [[ $(jq 'length' <<<"$increased") -gt 0 ]]; then
  jq -r '.[] | "✖ \(.id): \(.was) → \(.now)", (.added[] | "    + \(.)")' <<<"$increased"
  echo "✖ Nợ kỹ thuật tăng (xem $BASELINE_FILE). Không được thêm nợ mới."
  exit 1
fi

changed=$(jq '[.[] | select(.now < .was or .isNew)] | length' <<<"$diff")
total_now=$(jq '[.[].now] | add' <<<"$diff")
total_was=$(jq '[.[].was] | add' <<<"$diff")

if ((changed > 0)) && [[ "$MODE" == "--update" ]]; then
  write_baseline "$(jq '.manual' "$BASELINE_FILE")"
  git add "$BASELINE_FILE"
  jq -r '.[] | select(.now < .was) | "✔ \(.id): \(.was) → \(.now)"' <<<"$diff"
  jq -r '.[] | select(.isNew) | "✔ luật mới \(.id): \(.now)"' <<<"$diff"
  echo "✔ Đã cập nhật $BASELINE_FILE."
  exit 0
fi

echo "✔ tech-debt: $total_now/$total_was vi phạm tự động, $(jq '.manual | length' "$BASELINE_FILE") mục manual."
