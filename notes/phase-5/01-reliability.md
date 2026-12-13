# Phase 5 — Bài 1: Reliability

Mục tiêu: hệ thống vẫn đúng khi mạng lỗi, worker chết, request bị gửi lặp — không chỉ khi mọi thứ lý tưởng.

## 1. Ba mức giao nhận

| Mức | Đảm bảo | Rủi ro |
|---|---|---|
| At-most-once | Không chạy lặp | Có thể mất job |
| **At-least-once** | Không mất job | Có thể chạy lặp |
| Exactly-once | Không mất, không lặp | Gần như không đạt được end-to-end |

Dự án chọn **at-least-once** ở cả job queue lẫn event. Hệ quả: mọi hiệu ứng phụ phải chịu được việc chạy lặp; engine không tự biết bước nào an toàn để chạy lại.

## 2. Idempotency-Key

- Client gửi `Idempotency-Key: <uuid>` cho `POST /workflows/:id/executions` và `POST /executions/:id/retry`.
- DB có unique `(workflow_id, idempotency_key)`. Cùng key → trả lại đúng execution cũ, vẫn `202` cùng `executionId`.
- Hai request **song song** cùng key: một insert thắng, request kia dính `P2002`; repository tra lại theo key và trả execution đã có (`resolveUniqueViolation` trong `prisma-execution.repository.ts`).
- Giới hạn: key không tự hết hạn; client phải sinh key mới cho hành động mới.

## 3. Transactional Outbox (ADR-008)

- Vấn đề: ghi DB xong rồi `emit` event; process chết giữa hai bước → event mất. Worker và API lại là hai process nên `EventEmitter` không với tới nhau.
- Giải: bảng `event_outbox`; `enqueueEvent(tx, topic, payload)` ghi **trong cùng transaction** với thay đổi trạng thái (`src/shared/events/outbox.ts`).
- Dispatcher chạy trong process API mỗi 1 giây (`src/entrypoints/server.ts`): đọc row `processed_at IS NULL`, publish qua `EventBus`, đánh `processed_at`.
- Publish lỗi → tăng `attempts`; quá 10 lần thì thôi (DLQ đơn giản bằng điều kiện `attempts < 10`).
- Vì at-least-once, handler phải idempotent — ví dụ hủy execution chỉ khi còn `PENDING/RUNNING`.
- Hiện trạng dispatcher dùng `findMany` + cờ `dispatching` trong một process, **không** có `locked_at`/`SKIP LOCKED`: nhiều API instance có thể publish trùng. Chấp nhận được nhờ handler idempotent, nhưng là điểm cần siết khi scale API.

## 4. Timeout

- Bước HTTP: `timeoutMs` mặc định 5s, Zod giới hạn 100–30.000ms; `AbortSignal.timeout` kết hợp với signal hủy job.
- Bước delay: tối đa 60s mỗi bước.
- **Chưa có timeout toàn execution.** Job chạy lâu vẫn sống nhờ heartbeat; nếu worker chết, lease hết hạn và reaper thu hồi.

## 5. Retry / backoff và phục hồi

- Retry chỉ cho lỗi retryable; `failure_count` tách khỏi `attempts`; backoff 1s/2s/4s… trần 60s, tối đa 3 lần.
- Reaper: worker chết → sau lease 30s job bị đánh `FAILED`, tăng `failure_count`, đóng step dở, ghi event. Hiện **không** tự retry job bị reaper thu hồi.
- Graceful shutdown: deploy không làm job fail oan; job dài được trả `PENDING` cho worker khác.

## 6. Race condition và cách chặn

| Tình huống | Cơ chế |
|---|---|
| Hai worker nhận cùng job | `FOR UPDATE SKIP LOCKED` |
| Worker cũ ghi đè kết quả sau khi bị thu hồi | `WHERE status='RUNNING' AND lock_version=$x` |
| API hủy đúng lúc worker đang chạy | Cancel tăng `lock_version`; heartbeat 0 dòng → abort |
| Hai request tạo execution cùng workflow với `FORBID` | Partial unique index `uq_executions_active_per_workflow` |
| Hai request cùng `Idempotency-Key` | Unique `(workflow_id, idempotency_key)` + xử lý `P2002` |
| Hai tab sửa workflow | Optimistic lock theo `workflows.version` → `409` |
| Hai scheduler tạo cùng slot | *Dự kiến* unique `(schedule_id, scheduled_at)`; scheduler chưa có |

## 7. Các tình huống failure (đối chiếu roadmap)

| Tình huống | Hiện trạng |
|---|---|
| Worker bị kill | ✅ Reaper đánh `FAILED` sau ~30s; user retry thủ công |
| Worker xong nhưng chưa kịp ghi DB | ⚠️ Có thể lặp hiệu ứng phụ khi retry; cần idempotency ở server đích |
| Hai worker nhận cùng job | ✅ `SKIP LOCKED` |
| Retry liên tục | ✅ Giới hạn 3 lần + backoff có trần |
| Hai scheduler chạy | ❌ Chưa có scheduler; thiết kế dựa vào unique slot + lock |

## 8. Chưa làm

- ❌ **DLQ cho job**: job `FAILED` nằm lại, không có hàng đợi chết riêng; outbox chỉ có ngưỡng `attempts`.
- ❌ **Circuit breaker**: không có cầu dao khi API đích lỗi liên tục.
- ❌ **Failure Injection Report**: chưa có báo cáo thực nghiệm kill worker/ngắt DB; chưa retry tự động job bị reaper thu hồi, chưa có `retrySafe`/jitter.

## Ghi nhớ nhanh

- [ ] At-least-once là lựa chọn thực tế; idempotency là trách nhiệm của từng hiệu ứng phụ.
- [ ] Idempotency-Key + unique index biến retry thành "trả lại kết quả cũ".
- [ ] Outbox ghi event cùng transaction; dispatcher at-least-once, handler phải idempotent.
- [ ] Mọi ghi trạng thái quan trọng đều có `status` guard + `lock_version`; timeout hiện chỉ ở bước HTTP.

## Thuật ngữ

`At-least-once` · `Idempotency` · `Transactional Outbox` · `Timeout` · `Exponential Backoff` · `Reaper` · `Race Condition` · `Optimistic Lock` · `DLQ` · `Circuit Breaker`
