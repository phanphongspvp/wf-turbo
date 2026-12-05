# Phase 2 — Bài 1: Data Modeling & ERD

## 1. Tư duy mô hình hóa dữ liệu cho Workflow Platform

Khi thiết kế CSDL, không chỉ vẽ "bảng nào nối bảng nào", mà phải trả lời các câu hỏi về **vòng đời dữ liệu** khi hệ thống đang chạy thật:

| Bài toán thực tế | Thiết kế dữ liệu | Lý do |
|---|---|---|
| Workflow bị sửa trong lúc một Execution đang chạy | Lưu cột `workflow_snapshot JSONB` (kèm `workflow_version`) trong bảng `executions` | Execution đang chạy dùng bản chụp tại lúc khởi tạo; không bị lệch bước giữa chừng và tái hiện được lịch sử |
| Người dùng xóa Workflow | **Soft delete** (`deleted_at TIMESTAMP NULL`) trên `workflows` thay vì `ON DELETE CASCADE` | Giữ nguyên lịch sử `executions` và `execution_logs` để truy vết / kiểm tra |
| Mỗi loại Node (`http`, `condition`, `delay`...) có bộ cấu hình khác nhau | **Hybrid SQL + JSONB:** cột chung dùng SQL chuẩn, cấu hình riêng gộp vào `config JSONB` | Không phải `ALTER TABLE` hay tạo hàng chục cột nullable mỗi khi thêm loại Node mới |
| Chống dữ liệu rác trong cột `JSONB` | Validate chặt ở tầng Application/Domain bằng **Zod Discriminated Union** theo từng `type` | Giữ tính minh bạch như template node mà vẫn linh hoạt schema |
| Scheduler bị crash trước khi cập nhật `next_run_at` | `UNIQUE (schedule_id, scheduled_at)` trên `executions` + transaction | Chặn duplicate execution ngay ở tầng DB |

---

## 2. Quan hệ cốt lõi giữa 7 bảng

- `users` **1 — 0..N** `workflows`: một user tạo nhiều workflow.
- `workflows` **1 — 0..N** `workflow_steps`: một workflow gồm nhiều bước (mỗi bước có `step_key` duy nhất trong workflow).
- `workflows` **1 — 0..N** `schedules`: một workflow có thể có 0 hoặc nhiều lịch chạy.
- `workflows` **1 — 0..N** `executions`: mỗi lần chạy sinh ra 1 bản ghi execution mới.
- `schedules` **0..1 — 0..N** `executions`: execution chạy theo lịch thì gắn `schedule_id`; chạy thủ công thì `schedule_id = NULL`.
- `executions` **1 — 0..N** `execution_steps`: kết quả thực thi từng bước của lần chạy đó.
- `executions` **1 — 0..N** `execution_logs` (và tùy chọn gắn `execution_step_id`): nhật ký chi tiết phục vụ debug.

---

## 3. Khái niệm cần nhớ

- **Normalization vs Pragmatic Denormalization:**
  - Chuẩn hóa (tách `workflow_steps`, `execution_steps`, `execution_logs`) giúp tránh lặp dữ liệu và dễ truy vấn.
  - Lưu `workflow_snapshot` trong `executions` là **denormalization có chủ đích** để bảo vệ tính bất biến của lịch sử thực thi.
- **UUID vs Auto-increment ID:**
  - `UUID` (hoặc `UUIDv7` tăng dần theo thời gian) tránh lộ số lượng bản ghi qua URL (`/workflows/102`), dễ sinh ở ứng dụng; nhưng khóa lớn hơn `BIGINT`. Ở V1 có thể dùng `UUID` cho mọi thực thể nghiệp vụ, riêng `execution_logs` (ghi nhiều, cần sắp xếp nhanh theo thứ tự chèn) có thể dùng `BIGSERIAL` hoặc `UUIDv7`.

---

## 4. Ghi nhớ nhanh

- [ ] Luôn chụp `workflow_snapshot` khi tạo Execution để cách ly với các chỉnh sửa Workflow sau đó.
- [ ] Không `ON DELETE CASCADE` vào dữ liệu lịch sử (`executions`, `execution_logs`); dùng soft delete (`deleted_at`).
- [ ] Dùng **Hybrid SQL + JSONB + Zod** cho cấu hình đa hình (polymorphic config) của các Node.
- [ ] Quan hệ `schedules` → `executions` là `0..1 — 0..N` (vì còn trường hợp chạy thủ công).

## Thuật ngữ

`ERD` · `Normalization` · `Denormalization (Snapshot)` · `Soft Delete` · `Polymorphic Config (JSONB)` · `Unique Constraint` · `UUIDv7`

## Deliverables
- `docs/database/erd.md`
