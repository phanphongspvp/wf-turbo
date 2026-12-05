# Phase 1 — Bài 1: Monolith, Modular Monolith, Microservices

## 1. Ba kiểu kiến trúc

| Kiểu | Đặc điểm | Ưu điểm | Nhược điểm |
|---|---|---|---|
| **Monolith** | 1 codebase, 1 lần deploy, chạy chung 1 process | Đơn giản: gọi hàm trực tiếp, transaction nằm trong 1 DB, debug dễ | Không có ranh giới rõ thì dễ thành "big ball of mud" |
| **Modular Monolith** | 1 lần deploy, nhưng chia module có ranh giới rõ; module khác chỉ gọi qua interface công khai | Vẫn đơn giản mà code có tổ chức; sau này dễ tách thành service | Cần giữ kỷ luật (có thể dùng lint rule để chặn import chéo) |
| **Microservices** | Mỗi service deploy riêng, có DB riêng, giao tiếp qua mạng | Scale độc lập từng phần, nhiều team deploy độc lập, cô lập lỗi | Phải xử lý latency, timeout, partial failure; không còn transaction chung; phải có tracing, service discovery; tốn công vận hành |

> **Quy tắc:** Microservices chủ yếu giải quyết **vấn đề tổ chức** (nhiều team) và **scale không đồng đều**.
> Dự án này có 1 developer và tải nhỏ, nên chọn **Modular Monolith**.

**Worker tách process nhưng dùng chung codebase** (2 entrypoint `api.ts` / `worker.ts`) thì **chưa phải** Microservices.

---

## 2. Giao tiếp giữa các module

- ❌ **Sai:** trong `execution/`, viết `prisma.workflowStep.findMany(...)`, tức là query thẳng vào bảng do module Workflow sở hữu.
- ✅ **Đúng:** gọi `workflowService.getDefinition(workflowId)`. Hàm này trả về DTO, không trả về model DB.
- Lợi ích: Workflow đổi cấu trúc lưu trữ thì Execution không phải sửa.

---

## 3. Khi nào cần tách Worker?

Nếu chạy job dài (ví dụ HTTP request mất 30 giây) ngay trong API Server thì:

1. **Timeout:** client hoặc proxy cắt kết nối sau 30–60 giây.
2. **Mất việc khi restart/crash:** không ai biết để chạy tiếp hay retry.
3. **Không kiểm soát được concurrency:** 1000 workflow sẽ thành 1000 request song song.
4. **Step tốn CPU chặn event loop**, làm API chậm với mọi người dùng.

> Lưu ý: chờ I/O (HTTP request) **không** tốn nhiều bộ nhớ và **không** chặn event loop trong Node.js.

**Mô hình đúng:** API chỉ ghi nhận (tạo Execution với trạng thái `PENDING`) rồi trả về ngay, sau đó Worker xử lý bất đồng bộ.
**Worker không nhận HTTP request.** Worker **chủ động lấy job** từ queue hoặc bảng DB. Số job chạy song song gọi là *concurrency*.

---

## 4. Khi nào tách Notification thành service riêng?

- Nhà cung cấp email/SMS chậm hoặc sập mà không được ảnh hưởng đến API (**cô lập lỗi**).
- Lượng thông báo tăng khác hẳn phần còn lại (**scale khác nhau**).
- Có team riêng phụ trách hoặc cần deploy theo nhịp riêng.

> Bước đầu tiên **chưa phải** tách service. Hãy gửi thông báo **bất đồng bộ qua queue ngay trong monolith**.

---

## 5. Chạy nhiều instance: vấn đề Duplicate Execution

Scheduler nằm trong API Server và có 2 instance:

```text
08:00  Instance A: "job X đến hạn" → chạy
08:00  Instance B: "job X đến hạn" → chạy
→ Workflow chạy 2 lần (gửi 2 email, gọi API 2 lần...)
```

**Hướng giải quyết:**
- Scheduler chạy thành **một process riêng, chỉ 1 instance** (đơn giản, nhưng là single point of failure).
- **Lock trong DB:** `SELECT ... FOR UPDATE SKIP LOCKED`.
- **Unique constraint** trên `(schedule_id, scheduled_at)`.
- **Leader election.**

---

## 6. Bài toán Dual Write

Ghi vào **2 hệ thống** (DB và queue) **không cùng transaction**:

```text
INSERT execution  ✅ (DB)
---- crash ----
PUSH job          ❌ (queue)
→ Execution kẹt ở PENDING mãi mãi (stuck/orphaned execution)
```

**Bài học về trạng thái:** trạng thái phải phản ánh đúng từng bước. Chỉ chuyển sang `SUCCEEDED` khi Worker thật sự chạy xong.

**Phát hiện:** hệ thống phải tự phát hiện, không trông vào việc người đọc log.

```sql
-- Reconciler / Sweeper chạy định kỳ
SELECT id FROM executions
WHERE status = 'PENDING' AND created_at < now() - interval '5 minutes';
```
Tìm thấy thì đẩy lại vào queue hoặc đánh dấu `FAILED` và gửi alert, đồng thời ghi metric "số execution bị kẹt".

**Giải pháp:**

| Cách | Ý tưởng | Phù hợp khi |
|---|---|---|
| **PostgreSQL làm queue** | Insert `PENDING` chính là enqueue; Worker lấy việc bằng `FOR UPDATE SKIP LOCKED`. Chỉ còn 1 hệ thống nên không có dual write | **V1** |
| **Transactional Outbox** | Ghi `execution` và `outbox_event` trong cùng transaction; process khác đẩy sang queue | V2 (BullMQ) |
| **Reconciler** | Quét định kỳ để sửa trạng thái kẹt | Luôn nên có (lưới an toàn) |

⚠️ Có retry hay re-enqueue thì job **có thể chạy 2 lần**, nên các step phải **idempotent** (học kỹ ở Phase 5).

---

## 7. Ghi nhớ nhanh

- [ ] Modular Monolith: 1 lần deploy, các module có ranh giới rõ, chỉ gọi nhau qua interface.
- [ ] Tách Worker vì: timeout, mất việc khi restart, không kiểm soát được concurrency, chặn event loop.
- [ ] Nhiều instance thì phải tính đến **duplicate execution**.
- [ ] Ghi 2 hệ thống thì phải tính đến **dual write**.
- [ ] Hệ thống tự phát hiện trạng thái kẹt (reconciler + metric).
- [ ] Retry thì step phải idempotent.

## Thuật ngữ

`Modular Monolith` · `Bounded module / public interface` · `DTO` · `Worker / Concurrency` · `Event loop blocking` · `Duplicate execution` · `SKIP LOCKED` · `Leader election` · `Dual write` · `Transactional Outbox` · `Reconciler` · `Idempotency`
