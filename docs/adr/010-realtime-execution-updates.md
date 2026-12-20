# ADR-010: Cập nhật execution theo thời gian thực bằng SSE + transactional outbox

- **Trạng thái:** Accepted (2026-12-20)
- **Ngày:** 2026-12-20
- **Liên quan:** [001-modular-monolith.md](./001-modular-monolith.md), [002-database-choice.md](./002-database-choice.md), [008-transactional-outbox-events.md](./008-transactional-outbox-events.md)
- **Design chi tiết:** [docs/plans/2026-12-20-realtime-execution-updates-design.md](../plans/2026-12-20-realtime-execution-updates-design.md)

---

## 1. Context

Phase 4 còn thiếu deliverable "Execution cập nhật theo thời gian thực". Hiện tại web poll:
chi tiết execution mỗi 2s (2 API detail + logs), dashboard mỗi 10s, lịch sử execution của workflow
không tự cập nhật. Worker là process riêng; `eventBus` chỉ trong process API; chỉ có event kết thúc
`execution.succeeded` / `execution.failed` ghi vào `event_outbox` (ADR-008).

Yêu cầu: dữ liệu trên 3 màn hình không bị cũ, tự cập nhật trong **2–5 giây**.
Bài toán giả định: peak ~50 tab theo dõi đồng thời, ~60 execution/phút, 1 PostgreSQL, 1–2 API instance,
1–4 worker. Ở quy mô 5.000 tab, polling 2s thành ~2.500 req/s, đánh cả API và connection pool DB.

Cần quyết định:
1. Polling hay server push; nếu push thì dùng giao thức nào.
2. Event từ worker (process riêng) đến API instance đang giữ kết nối của client bằng cách nào.
3. Event mang dữ liệu gì và client xử lý mất kết nối/reconnect thế nào.
4. Giới hạn tài nguyên khi giữ nhiều kết nối dài hạn.

## 2. Options Considered

### 2.1. Polling vs server push

| Phương án | Đánh giá |
|---|---|
| Giữ client polling, bổ sung màn hình thiếu | Đủ dùng ở ~50 tab (25–50 query/s); tăng tuyến tính theo tab; phần lớn poll trả "không có gì mới"; 5.000 tab → ~2.500 req/s, timeout không chữa được quá tải |
| **Server push bằng SSE + outbox (Chọn)** | DB không bị query theo tab; tận dụng outbox + dispatcher ADR-008; không thêm hạ tầng; đổi lại phải giữ kết nối, heartbeat, backpressure, reconnect |
| WebSocket | Hai chiều không cần thiết; thêm dependency `@fastify/websocket`; auth phức tạp hơn |
| Redis Pub/Sub hoặc Postgres LISTEN/NOTIFY | Thêm hạ tầng/kết nối riêng; Redis Pub/Sub mất event nếu không có subscriber (reconnect snapshot che được nhưng vẫn thừa so với outbox có sẵn) |

### 2.2. Truyền event từ worker tới API

| Phương án | Đánh giá |
|---|---|
| Worker gọi HTTP nội bộ tới API (shared secret) | Cần biết địa chỉ API, retry khi API chết; API nhiều instance thì client nối instance khác không nhận được |
| **Ghi `execution.updated` vào `event_outbox` trong cùng transaction (Chọn)** | Không cần worker biết API ở đâu; chịu được API chết tạm thời; mỗi API instance dispatch outbox rồi phát vào `eventBus` nội bộ. Trễ tối đa ~1s theo nhịp poll; event có thể dispatch trùng ở nhiều instance (at-least-once) — vô hại vì client refetch snapshot |

### 2.3. Nội dung event và reconnect

| Phương án | Đánh giá |
|---|---|
| Event mang snapshot/delta đầy đủ | Tránh refetch nhưng lặp logic format/che secret, dễ gửi dữ liệu cũ |
| **Tín hiệu nhẹ `{ executionId, workflowId, status }` (Chọn)** | DB là nguồn sự thật; client refetch. Mất event khi disconnect → reconnect refetch snapshot; event trùng/sai thứ tự vô hại; không cần replay/sequence number |
| Replay event có sequence | Phức tạp, cần lưu lịch sử event; không cần cho nhu cầu hiện tại |

### 2.4. Cách client đọc SSE

| Phương án | Đánh giá |
|---|---|
| `EventSource` có sẵn | Tự reconnect nhưng không kiểm soát backoff/jitter, không đọc được status `429/503` |
| **`fetch` stream + cookie (Chọn)** | Kiểm soát backoff + jitter, đọc được status/`Retry-After`; tự viết vòng reconnect; auth bằng cookie `HttpOnly` (ADR-011) |

## 3. Decision

1. **Server push bằng SSE**, một endpoint user-scoped `GET /api/v1/executions/events`, một kết nối/tab.
   `Content-Type: text/event-stream`, gửi `event: ready` khi mở, heartbeat comment `: ping\n\n` mỗi 15s.
2. **Event `execution.updated`** ghi vào `event_outbox` trong cùng transaction với thay đổi trạng thái,
   payload `{ executionId, workflowId, userId, status }`. Các mốc bắn:
   - (a) API tạo execution / retry / cancel / schedule tạo `PENDING` hoặc `SKIPPED`;
   - (b) worker nhận job `PENDING → RUNNING`;
   - (c) step bắt đầu / kết thúc (`SUCCEEDED`/`FAILED`/`CANCELLED`);
   - (d) execution kết thúc (`SUCCEEDED`/`FAILED`) hoặc trở về `PENDING` (retry hoặc worker release);
   - (f) reaper thu hồi job (`FAILED`).
   Không bắn event cho từng dòng log (e). Giữ nguyên các event `execution.succeeded` / `execution.failed`
   hiện có cho consumer khác; SSE hub chỉ nghe `execution.updated`.
3. **Fan-out:** mỗi API instance chạy dispatcher outbox hiện có (1s) → `eventBus` in-process →
   SSE hub giữ `Map<userId, Set<connection>>`. Hub lọc theo `userId`, gửi cho mọi tab của user
   `{ executionId, workflowId, status }` (không gửi `userId` ra client). Không cần sticky session.
4. **Phía client:** nhận tín hiệu → debounce ~200ms → invalidate React Query
   (`['execution', id]` cho trang chi tiết, `['executions']` cho danh sách + dashboard).
   Mở/reconnect thành công → refetch snapshot để bù event lỡ. Bỏ polling 2s/10s.
5. **Phòng thủ tài nguyên:** tối đa 5 kết nối/user và 5.000 kết nối toàn cục (cấu hình env);
   vượt → `429 CONNECTION_LIMIT` kèm `Retry-After`; client backoff 1s → 30s + jitter.
   Buffer socket vượt 256 KiB → cắt kết nối, xóa khỏi Set; client reconnect + refetch snapshot.
6. **Không thêm hạ tầng:** không Redis/BullMQ/broker (ADR-002); không transaction xuyên module (ADR-001);
   SSE hub và route thuộc module `execution`; `shared/events` chỉ giữ outbox/eventBus.

## 4. Consequences

### Tích cực
- Đáp ứng độ tươi ≤5s mà không tăng tải đọc DB theo số tab; giảm request lãng phí khi dữ liệu không đổi.
- Tận dụng ADR-008: event không mất khi process chết giữa transaction; worker không cần biết API.
- DB là nguồn sự thật; mất event/trùng event/reconnect đều xử lý đơn giản bằng snapshot.
- Chạy được nhiều API instance mà không cần sticky session hay broker.

### Tiêu cực & Biện pháp kiểm soát
- **Trễ ~1–2s** do outbox poll 1s + debounce + refetch. *Kiểm soát:* đạt ngưỡng ≤5s; có thể giảm chu kỳ poll nếu cần.
- **Giữ kết nối dài hạn tốn file descriptor/bộ nhớ.** *Kiểm soát:* giới hạn/user + toàn cục, heartbeat, đóng kết nối khi `onClose`; tune `ulimit`/proxy khi triển khai.
- **Client chậm làm phình buffer server.** *Kiểm soát:* cắt kết nối khi `writableLength` vượt 256 KiB; client reconnect + snapshot.
- **Reconnect storm khi API restart.** *Kiểm soát:* client backoff + jitter; server trả `429` + `Retry-After` khi đầy.
- **Thêm dòng outbox cho mỗi thay đổi bước/trạng thái.** *Kiểm soát:* không bắn cho log; chấp nhận vài dòng/execution; cần dọn outbox cũ về sau.
- **Event có thể dispatch trùng giữa các API instance.** *Kiểm soát:* client refetch nên vô hại; handler eventBus khác phải idempotent (đã là quy ước ADR-008).

## 5. Revisit khi

- Cần độ trễ <1s hoặc số execution thay đổi/giây đủ lớn để poll outbox 1s thành điểm nghẽn → xét Postgres `LISTEN/NOTIFY` hoặc broker.
- Số kết nối đồng thời vượt xa giả định → xét tách SSE gateway hoặc broker fan-out.
- Cần replay lịch sử sự kiện hoặc cộng tác realtime hai chiều → xét WebSocket/stream có sequence.
- Bảng `event_outbox` phình do event tần suất cao → thêm job dọn dòng đã xử lý.

## 6. Verification

Các acceptance criteria AC4–AC10 trong design: SSE endpoint chỉ đẩy event của đúng user, các mốc
(a)(b)(c)(d)(f) ghi outbox trong cùng transaction, nhiều tab/nhiều user/nhiều API instance, web tự cập nhật
≤5s và bỏ polling, reconnect refetch snapshot, giới hạn kết nối `429`, heartbeat/backpressure/cleanup.
