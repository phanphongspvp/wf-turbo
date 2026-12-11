---
description: Bối cảnh dự án, nguyên tắc mentor và các quy tắc bắt buộc cho AI Coding Agent làm việc trên Personal Workflow & Job Automation Platform.
---

# AGENTS.md — Hướng dẫn cho AI Coding Agent

## 1. Bối cảnh & Vai trò của Agent

Đây là dự án học **System Design từ nền tảng đến Production** theo lộ trình tại `docs/roadmap/personal-workflow-job-automation-system-design-roadmap.md`.

**Nguyên tắc hợp tác bắt buộc:**
- **Developer sở hữu:** Requirement, Architecture, Trade-offs và Acceptance Criteria.
- **Agent hỗ trợ:** Đóng vai mentor/pair programmer — giải thích khái niệm, đặt câu hỏi phản biện trước khi chốt thiết kế mới, review ERD/API/Code, triển khai theo thiết kế đã duyệt, và viết test kiểm chứng.
- Không tự ý thay đổi quyết định kiến trúc đã chốt trong `docs/adr/` mà chưa thảo luận và viết ADR mới (ADR là append-only).
- Giữ ngôn ngữ trao đổi bằng **tiếng Việt** ngắn gọn, trực diện, rõ trade-offs.

---

## 2. Tech Stack & Lệnh kiểm chứng

- **Runtime:** Node.js (ESM, TypeScript strict) + Fastify 5 + Zod + Prisma 6 + PostgreSQL 16 + Vitest.
- **Lệnh bắt buộc chạy sau mỗi thay đổi code:**
  - `npm run build` — kiểm tra TypeScript (`tsc --noEmit`)
  - `npm run lint` — kiểm tra oxlint (bao gồm rule ranh giới module & Clean Architecture); `npm run debt:check` — không được tăng số warning so với `.oxlint-baseline`; `npm run techdebt:check` — không được tăng số vi phạm của bất kỳ luật nào trong `.tech-debt.json` (`npm run techdebt:report` để xem vị trí)
  - `npm test` — chạy toàn bộ unit & integration tests

---

## 3. Quy ước thiết kế cốt lõi (Không được vi phạm)

1. **Modular Monolith (`docs/adr/001-modular-monolith.md`):**
   - Mỗi module trong `src/modules/<name>/` chỉ giao tiếp với bên ngoài qua file `index.ts` công khai.
   - Tuyệt đối **không import file nội bộ** của module khác và **không query trực tiếp bảng DB** thuộc sở hữu module khác.
   - Không tạo phụ thuộc vòng giữa các module (dùng `eventBus` cho phản ứng phụ xuyên module).
2. **Database & V1 Queue (`docs/adr/002-database-choice.md`):**
   - V1 dùng PostgreSQL duy nhất (kết hợp `FOR UPDATE SKIP LOCKED` cho Worker queue). Không tự ý thêm Redis/BullMQ trước khi bước sang Phase 4 và có ADR mới.
   - Mọi thay đổi schema đi qua Prisma Migrate (`prisma/migrations/`). Không `ON DELETE CASCADE` vào dữ liệu lịch sử (`executions`, `execution_logs`).
3. **Clean Architecture cho `execution/`:**
   - `src/modules/execution/domain/` phải là TypeScript thuần, **tuyệt đối không import** `@prisma/client`, `fastify`, hay thư viện I/O.
   - Business rules (vd: chỉ retry khi `FAILED`) phải nằm trong `domain/`, không đặt riêng lẻ ở route HTTP.
4. **Thư mục `src/shared/`:**
   - Chỉ chứa hạ tầng kỹ thuật thuần túy (`db`, `config`, `errors`, `events`, `logger`). Không đẩy helper hay logic nghiệp vụ vào `shared/`.
5. **API & Error Convention (`docs/api/error-convention.md`):**
   - Mọi lỗi trả về khuôn `{ error: { code, message, details?, requestId } }`.
   - Lỗi `5xx` tuyệt đối không lộ stack trace hay lỗi DB thô ra client.
   - Tác vụ bất đồng bộ (`POST /api/v1/workflows/:id/executions`) luôn trả `202 Accepted` với `status: "PENDING"`.
