---
description: Quy tắc bảo vệ ranh giới module, quyền sở hữu bảng DB và Clean Architecture khi chỉnh sửa mã nguồn trong src/.
---

# Architecture & Boundary Rules

## Quyền sở hữu bảng PostgreSQL theo Module

- `auth`: `users`
- `workflow`: `workflows`, `workflow_steps`
- `schedule`: `schedules`
- `execution`: `executions`, `execution_steps`, `execution_logs`

Module A **không bao giờ** gọi `prisma.<bảng_của_B>` trực tiếp. Phải gọi qua service/interface export từ `src/modules/<B>/index.ts` và nhận DTO.

## Tổ chức tầng theo từng Module

- `auth`, `workflow`, `schedule`, `notification`: **Layered Architecture** (`routes` → `service` → `prisma`). Không tạo repository interface dư thừa cho CRUD đơn giản.
- `execution`: **Clean Architecture** (`domain/` → `application/` → `infrastructure/` & `http/`).
  - `domain/` không import `@prisma/client`, `fastify`, `node:http`, hay `fetch`.
  - Mọi phụ thuộc hạ tầng (DB, Queue, HTTP client, Clock) phải đi qua port interface trong `application/ports.ts`.

## Concurrency & Data Integrity

- Worker nhận job `PENDING`: bắt buộc dùng `SELECT ... FOR UPDATE SKIP LOCKED`.
- Cập nhật trạng thái `Execution`: bắt buộc kiểm tra điều kiện trạng thái hiện tại và `lock_version` (Optimistic Locking).
- Xóa `Workflow`: luôn dùng soft delete (`deleted_at`), tắt các `schedules` liên quan, và phát event `workflow.deleted`.
