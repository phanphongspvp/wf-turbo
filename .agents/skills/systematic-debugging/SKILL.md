---
name: systematic-debugging
description: Dùng khi gặp bất kỳ bug, test fail, lỗi build/lint, hay hành vi bất thường nào (job kẹt, worker không claim, migration lỗi...), TRƯỚC khi đề xuất cách sửa — tìm root cause trước. Use when encountering any bug, test failure, or unexpected behavior, before proposing fixes.
---

# Systematic Debugging

> Chuyển thể từ `superpowers:systematic-debugging` (obra/superpowers, MIT) cho wf-turbo.

**Luật sắt:** KHÔNG SỬA KHI CHƯA ĐIỀU TRA ROOT CAUSE. Sửa triệu chứng là thất bại.

## Phase 1 — Root cause

1. **Đọc kỹ lỗi**: stack trace đầy đủ, mã lỗi Prisma (`P2002`, `P2025`...), mã lỗi PostgreSQL, `requestId` trong log.
2. **Tái hiện ổn định**: các bước chính xác; không tái hiện được → thu thêm dữ liệu, không đoán.
3. **Xem thay đổi gần đây**: `git log -p -5`, `git diff`, migration mới, `.env`.
4. **Hệ nhiều thành phần** (API → outbox → dispatcher; API → `executions` PENDING → worker claim → runner → HTTP client):
   gắn log/kiểm tra ở **mỗi ranh giới**, chạy một lần để biết hỏng ở tầng nào, rồi mới đào tầng đó.
   Kiểm tra trực tiếp DB: `status`, `locked_by`, `lease_expires_at`, `attempts`, `next_retry_at`...
5. **Truy ngược dữ liệu**: giá trị sai sinh ra ở đâu? Ai gọi với giá trị đó? Sửa tại nguồn.

## Phase 2 — Pattern

Tìm code tương tự đang chạy đúng trong repo; so sánh từng khác biệt, kể cả nhỏ. Áp pattern thì đọc hết bản tham chiếu.

## Phase 3 — Giả thuyết

Một giả thuyết, viết rõ: "Mình nghĩ X là nguyên nhân vì Y". Thay đổi nhỏ nhất để kiểm, một biến mỗi lần.
Sai → giả thuyết mới, không chồng thêm fix. Không hiểu → nói "mình chưa hiểu X".

## Phase 4 — Sửa

1. Viết test fail tái hiện bug (skill `test-driven-development`) — bắt buộc trước khi sửa.
2. Một fix, đúng root cause. Không kèm refactor "tiện tay".
3. Kiểm chứng bằng `verification-before-completion`.
4. Fix không ăn: < 3 lần → quay lại Phase 1. **≥ 3 lần → dừng**, nghi ngờ thiết kế
   (mỗi fix lộ ra vấn đề ở chỗ khác = sai kiến trúc), thảo luận với developer — có thể cần ADR mới.

## Lỗi theo thời gian (race, lease, timeout)

Không dùng `sleep` cố định trong test; chờ theo điều kiện (poll tới khi `status` đổi, có timeout).
Race giữa worker: tái hiện bằng 2 claim song song trong integration test.

## Red flags → về Phase 1

"Sửa tạm, điều tra sau" · "thử đổi X xem sao" · sửa nhiều thứ rồi chạy test · "chắc là X" ·
liệt kê cách sửa khi chưa truy dữ liệu · "thêm một lần thử nữa" sau 2 lần hỏng.

Developer nói "đừng đoán nữa", "nó có thật xảy ra không?" → dấu hiệu đang đoán. Quay về Phase 1.
