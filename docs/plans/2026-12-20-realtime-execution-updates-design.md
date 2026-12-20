# Thiết kế: Execution cập nhật theo thời gian thực

**Ngày:** 2026-12-20
**Trạng thái:** Đã chốt qua thảo luận, chờ developer duyệt để viết plan
**Bài roadmap:** Phase 4 — deliverable "Execution cập nhật theo thời gian thực"

## 1. Mục đích & lý do

Người dùng không phải bấm "Làm mới" hoặc chờ polling để thấy trạng thái execution, các bước và log mới nhất trên:

1. Trang chi tiết execution.
2. Bảng lịch sử execution của workflow.
3. Dashboard.

Yêu cầu đã thống nhất: dữ liệu trên màn hình không bị cũ, tự cập nhật trong **2–5 giây**; không cần độ trễ như chat.

## 2. Bài toán giả định

- ~500 user đăng ký, peak ~30 user online, mỗi người 1–2 tab → **~50 tab theo dõi đồng thời**.
- ~10 execution/phút, peak **60 execution/phút**; mỗi execution 1–10 bước, ~10 dòng log.
- Hạ tầng: 1 PostgreSQL 16, 1–2 API instance, 1–4 worker.
- Độ tươi dữ liệu mục tiêu: **≤ 5 giây**.
- Không cần xem lại lịch sử sự kiện realtime; chỉ cần trạng thái hiện tại đúng.

## 3. Hiện trạng

- Web đang poll: chi tiết execution (`GET /executions/:id` + `/logs`) mỗi 2s khi còn `PENDING/RUNNING`; dashboard mỗi 10s; lịch sử execution của workflow không tự cập nhật.
- Worker là process riêng; `eventBus` chỉ trong process. Chỉ có event kết thúc `execution.succeeded` / `execution.failed` được ghi vào `event_outbox` trong cùng transaction (ADR-008); API dispatch outbox mỗi 1s vào `eventBus` in-process.
- Auth hiện tại: JWT trả trong body, web lưu `localStorage`, gửi header `Authorization: Bearer`. Cookie chưa dùng.

## 4. Các phương án đã cân nhắc

### 4.1 Polling vs server push

- **Client polling:** 50 tab × 1 request/2s = 25 req/s cho một màn hình; nếu mở chi tiết (2 API) ~50 req/s; tăng tuyến tính theo số tab. Với quy mô giả định, 25–50 query/s trên Postgres là nhẹ — polling đủ dùng. Ở quy mô 5.000 tab, polling thành ~2.500 req/s, đánh cả API và connection pool của DB; timeout không chữa được quá tải, chỉ chuyển treo thành lỗi hàng loạt.
- **Server push (SSE):** giữ ~1 kết nối/tab; DB không bị query theo tab. Tải DB chủ yếu từ worker ghi thay đổi (~1 execution đổi/s) và dispatcher outbox poll 1 lần/giây/API instance → vài đến vài chục query/s. Đổi lại server phải giữ nhiều kết nối TCP, có heartbeat, giới hạn kết nối và xử lý reconnect.

**Chọn:** SSE (server push). Lý do: đáp ứng đúng yêu cầu ≤5s, giảm tải đọc DB khi số tab tăng, tận dụng `event_outbox` + dispatcher đã có (ADR-008), không thêm hạ tầng như Redis.

### 4.2 SSE vs WebSocket

- **SSE:** một chiều server → client, đi qua HTTP thường, đơn giản hơn, hợp với nhu cầu chỉ nhận thông báo.
- **WebSocket:** hai chiều, thêm dependency `@fastify/websocket`, auth phức tạp hơn (browser WS không gửi header tùy chỉnh), không cần thiết.

**Chọn:** SSE.

### 4.3 Event từ worker đến API

- **HTTP nội bộ worker → API (shared secret):** cần biết địa chỉ API, retry khi API chết, và API nhiều instance thì client đang nối instance khác sẽ không nhận được.
- **Outbox trong DB (đã có):** worker ghi event trong cùng transaction; mỗi API instance dispatch outbox rồi phát vào `eventBus` nội bộ. Không cần worker biết API ở đâu; chịu được API chết tạm thời.
- **Pub/Sub (Redis hoặc Postgres LISTEN/NOTIFY):** thêm hạ tầng/kết nối riêng; Redis Pub/Sub mất event nếu không có subscriber.

**Chọn:** outbox trong DB. Nhược điểm chấp nhận: trễ tối đa ~1s theo nhịp poll; event có thể được dispatch trùng ở nhiều API instance (at-least-once) — OK vì client refetch snapshot; outbox cần dọn dòng cũ về sau.

### 4.4 Nội dung event

- Mang snapshot/delta đầy đủ: tránh refetch nhưng phải lặp logic format/che secret, dễ gửi dữ liệu cũ.
- **Tín hiệu nhẹ:** chỉ `{ executionId, workflowId, userId, status }`; client refetch từ DB.

**Chọn:** tín hiệu nhẹ, một loại `execution.updated`. DB là nguồn sự thật; SSE chỉ là tín hiệu "có gì đó vừa đổi".

### 4.5 Auth cho SSE

- Token trên query string: lộ JWT trong access log/proxy log/lịch sử trình duyệt.
- Cookie `HttpOnly`: `EventSource`/fetch tự gửi cookie cùng origin; không lộ token trong URL.
- **Chọn:** chuyển toàn bộ auth sang cookie `HttpOnly` + CSRF token (double-submit). Đây là thay đổi auth toàn hệ thống, không chỉ riêng SSE.

### 4.6 Cách client đọc SSE

- `EventSource` có sẵn: tự reconnect nhưng không kiểm soát backoff/jitter, không đọc được status `429/503`.
- **`fetch` stream:** kiểm soát backoff + jitter, đọc được status/`Retry-After`, tự viết vòng reconnect.

**Chọn:** `fetch` stream với `credentials: 'include'`.

## 5. Thiết kế chi tiết

### 5.1 Luồng tổng thể

```text
Worker / API (trong transaction ghi DB)
        │  enqueueEvent(tx, 'execution.updated', payload)
        ▼
   event_outbox (PostgreSQL)
        │  dispatcher mỗi API instance poll 1s
        ▼
   eventBus (in-process)
        │  'execution.updated'
        ▼
   SSE hub (Map<userId, Set<connection>>)
        │  lọc theo userId, ghi text/event-stream
        ▼
   Browser (fetch stream) → invalidate React Query → refetch snapshot từ DB
```

- Nhiều API instance: mỗi instance tự dispatch outbox và chỉ đẩy cho các kết nối đang mở ở instance đó. Không cần sticky session.
- Client reconnect: refetch snapshot để bù mọi event lỡ; không replay event, không cần sequence number.

### 5.2 Event `execution.updated`

Payload: `{ executionId, workflowId, userId, status }` (status là trạng thái execution tại thời điểm phát).

Các mốc bắn event (trong cùng transaction với thay đổi trạng thái):

| Mốc | Nơi ghi |
|---|---|
| (a) API tạo execution / retry / cancel / schedule tạo `PENDING` hoặc `SKIPPED` | module execution (repository/use-case) |
| (b) Worker nhận job `PENDING → RUNNING` | `PostgresJobQueue.claimNextPendingJob` |
| (c) Step bắt đầu / kết thúc (`SUCCEEDED`/`FAILED`/`CANCELLED`) | `createStepRecord`, `completeStepRecord`, `failStepRecord`, `abortStepRecord` |
| (d) Execution kết thúc (`SUCCEEDED`/`FAILED`) hoặc trả về `PENDING` (retry hoặc worker release) | `finishExecution`, `PostgresJobQueue.release` |
| (f) Reaper thu hồi job (`FAILED`) | `PostgresJobQueue.reapExpiredLeases` |

Khi hủy/replace đóng nhiều execution cùng lúc (`cancel`, `cancelActiveByWorkflow`, `replaceActiveAndCreatePending`): bắn 1 event `CANCELLED` cho mỗi execution bị hủy (không bắn riêng cho từng step bị đóng).

**Không bắn** event cho từng dòng log mới (e). Log được refetch cùng event step/trạng thái; đánh đổi: bước chạy lâu không đổi trạng thái thì log mới chỉ hiện ở lần refetch kế tiếp.

Lưu ý dữ liệu: bảng `executions` không có cột `userId`; lấy từ `workflow_snapshot->>'userId'` hoặc truyền từ use-case/worker record khi enqueue. Giữ nguyên các event `execution.succeeded` / `execution.failed` hiện có cho consumer khác; SSE hub chỉ nghe `execution.updated`.

### 5.3 Endpoint SSE

`GET /api/v1/executions/events` (user-scoped, `requireAuth`).

- Trả `Content-Type: text/event-stream`, `Cache-Control: no-cache`, `Connection: keep-alive`, `X-Accel-Buffering: no`.
- Ngay khi mở: gửi `event: ready` để client biết đã kết nối.
- Heartbeat comment `: ping\n\n` mỗi 15 giây để giữ kết nối qua proxy và phát hiện client chết.
- Sự kiện: `event: execution.updated` + `data: { executionId, workflowId, status }` (không gửi `userId` ra client).
- Giới hạn: tối đa **5 kết nối/user**, **5.000 kết nối toàn cục** (cấu hình env); vượt → `429` mã lỗi mới `CONNECTION_LIMIT` kèm `Retry-After` (cập nhật `docs/api/error-convention.md`).
- Backpressure: nếu `socket.writableLength` vượt **256 KiB** → hủy kết nối, xóa khỏi Set; client reconnect + refetch snapshot.
- Đóng kết nối (`close`/`error`) → xóa khỏi Set, dọn heartbeat.

### 5.4 Auth cookie + CSRF

- Cookie phiên `wf_session`: JWT, `HttpOnly`, `SameSite=Strict`, `Secure` ở production, `Path=/`, `Max-Age = JWT_EXPIRES_IN` (mặc định 1 giờ).
- Login/register set cả `wf_session` và `wf_csrf` (random, **không** `HttpOnly`, `SameSite=Strict`). `POST /auth/logout` xóa cả hai.
- `requireAuth` đọc JWT từ cookie thay vì header `Authorization`; bỏ `accessToken` khỏi response login/register (hoặc giữ tương thích trong giai đoạn chuyển? — chốt: bỏ để tránh hai nguồn token).
- CSRF double-submit: client đọc `wf_csrf` và gửi header `X-CSRF-Token` cho mọi `POST/PATCH/DELETE` (trừ `POST /auth/login`, `POST /auth/register` vì chưa có phiên); server so header với cookie, thiếu/sai → `403 FORBIDDEN` (hoặc mã `CSRF_INVALID`, cập nhật error-convention). `GET` và SSE không cần CSRF.
- Web: bỏ `tokenStore`/localStorage; `apiFetch` dùng cookie (`credentials: 'same-origin'` hoặc `include` nếu khác origin) và gắn CSRF header; 401 vẫn đưa về trang đăng nhập.
- Cần cập nhật toàn bộ test API hiện dùng Bearer header sang cookie + CSRF helper; cập nhật OpenAPI/docs.

### 5.5 Phía Web

- Một kết nối SSE mỗi tab, mở trong layout sau khi đăng nhập, dùng `fetch` stream + `credentials: 'include'`.
- Nhận `execution.updated` → debounce ~200ms → `queryClient.invalidateQueries`:
  - `['execution', executionId]` (cả logs) nếu trang chi tiết đang mở đúng id.
  - `['executions']` để làm mới danh sách workflow + dashboard.
- Khi mở kết nối thành công (lần đầu hoặc reconnect): invalidate toàn bộ query execution để bù snapshot.
- Bỏ `refetchInterval` 2s ở chi tiết execution và 10s ở dashboard; giữ nút "Làm mới" thủ công.
- Lỗi kết nối: backoff lũy thừa có trần (1s → 30s) + jitter; hiển thị trạng thái "Đang kết nối lại..." (không chặn UI).
- Dùng `crypto.randomUUID()`/state hiện có; không lưu token.

### 5.6 Ranh giới module

- `auth`: set/clear cookie, CSRF token, `requireAuth` đọc cookie, `POST /auth/logout`.
- `execution`: enqueue `execution.updated`, SSE hub + route `/executions/events`.
- `shared/events`: outbox/eventBus hiện có (không thêm nghiệp vụ).
- Không query chéo bảng module khác; lấy `userId` qua payload/port hiện có.

## 6. Trade-offs & rủi ro

- **Trễ:** SSE + outbox poll 1s + debounce 200ms + refetch → thực tế ~1–2s, đạt ≤5s.
- **At-least-once:** event có thể trùng khi nhiều API instance; client refetch nên vô hại.
- **Mất event khi disconnect:** không replay; reconnect refetch snapshot. Nếu user không mở trang thì không có gì để cập nhật.
- **Cookie auth là thay đổi lớn:** ảnh hưởng mọi client/test/docs; rủi ro CSRF nếu quên gắn header hoặc quên kiểm tra ở route mới. Giảm thiểu bằng hook kiểm tra CSRF tập trung cho mọi route mutating.
- **Không có event cho log:** log mới trong bước dài có thể hiện trễ đến event kế tiếp; chấp nhận ở phạm vi này.
- **Giới hạn kết nối:** 5.000 kết nối là giả định quy mô lớn; cần cấu hình `ulimit`, tune proxy, và theo dõi số kết nối (thuộc Phase 6 metrics).
- **Nhiều tab:** mỗi tab một kết nối; vượt 5/user nhận 429 và tự backoff.

## 7. Non-goals

- Không thêm Redis/BullMQ hay message broker (giữ ADR-002).
- Không replay event/sequence number, không lưu lịch sử SSE.
- Không đẩy từng dòng log realtime.
- Không làm RBAC, refresh token, multi-tenant trong bài này.
- Không thêm WebSocket.
- Không làm metrics/monitoring (Phase 6).

## 8. Acceptance criteria

- **AC1:** Login/register set cookie `wf_session` (`HttpOnly`, `SameSite=Strict`, `Secure` ở prod) và `wf_csrf`; response không còn token trong body; `requireAuth` từ chối request không có cookie hợp lệ (401) và chấp nhận cookie hợp lệ.
- **AC2:** Mọi request `POST/PATCH/DELETE` có phiên (trừ login/register) thiếu hoặc sai `X-CSRF-Token` trả `403` theo khuôn lỗi chung; có header đúng thì thành công. Logout xóa cookie.
- **AC3:** Web không còn lưu JWT trong localStorage; `apiFetch` gửi cookie + CSRF header; 401 đưa về trang đăng nhập.
- **AC4:** `GET /api/v1/executions/events` trả `text/event-stream`, gửi `ready`, giữ kết nối; chỉ đẩy event của execution thuộc user đang đăng nhập (không lộ event user khác).
- **AC5:** Các mốc (a), (b), (c), (d), (f) tạo dòng `event_outbox` topic `execution.updated` trong cùng transaction với thay đổi trạng thái; không tạo event cho log (e).
- **AC6:** Hai tab cùng user nhận event; hai user khác nhau chỉ nhận event của mình; nhiều API instance không làm mất event cho client đang nối instance bất kỳ.
- **AC7:** Trang chi tiết execution tự cập nhật trạng thái, bước, log; danh sách execution của workflow và dashboard tự cập nhật trong ≤5s mà không cần bấm làm mới; không còn polling 2s/10s.
- **AC8:** Client mất kết nối rồi reconnect sẽ refetch snapshot và hiển thị đúng trạng thái mới nhất; có backoff + jitter; không spam reconnect.
- **AC9:** Vượt giới hạn kết nối/user hoặc toàn cục trả `429 CONNECTION_LIMIT` kèm `Retry-After`; client backoff.
- **AC10:** Heartbeat gửi định kỳ; kết nối đóng được dọn khỏi registry; client chậm (buffer vượt ngưỡng) bị cắt và reconnect sạch.
- **AC11:** `npm run build`, `npm run lint`, `npm run debt:check`, `npm run techdebt:check`, `npm test`, `npm run build:web`, `npm run test:web` đều pass; cập nhật docs/OpenAPI/error-convention/README/notes.

## 9. Quyết định kiến trúc cần ghi ADR

- **ADR-010:** Realtime execution updates bằng SSE + transactional outbox (thay cho polling).
- **ADR-011:** Chuyển auth từ Bearer/localStorage sang cookie `HttpOnly` + CSRF double-submit (thay thế quyết định auth cũ nếu có trong docs).

## 10. Ghi chú học tập

- Push vs pull: quyết định dựa trên số liệu (số tab, tần suất đổi, tải DB), không dựa vào cảm giác "realtime cho oai".
- Push không miễn phí: đổi tải query DB lấy chi phí giữ kết nối, heartbeat, backpressure, reconnect storm.
- DB là nguồn sự thật; event chỉ là tín hiệu → at-least-once/mất event/reconnect đều xử lý bằng snapshot.
- Outbox giải bài toán dual-write và fan-out xuyên process mà không thêm broker.
- Cookie auth kéo theo CSRF; SameSite là lớp giảm nhẹ, CSRF token là lớp kiểm tra tường minh.

## 11. Phần để lại cho implementation plan

- Chia task theo TDD: auth cookie/CSRF → outbox events → SSE hub/route → web stream client → bỏ polling → docs/notes.
- Liệt kê file/test cụ thể, thứ tự migration (nếu cần), helper test cookie/CSRF, cập nhật toàn bộ test cũ.
