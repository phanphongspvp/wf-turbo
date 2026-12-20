# Web quản lý lịch cron & timezone tài khoản — Design

**Ngày:** 2026-12-20
**Trạng thái:** Đã duyệt (yêu cầu trực tiếp của developer)
**Liên quan:** [Scheduler design](./2026-12-15-scheduler-design.md), ADR-009, `docs/api/features.md`, `web/`

## 1. Mục đích & lý do

Backend Phase 4C đã có đủ API lịch cron và timezone tài khoản, nhưng scheduler design cũ để
"giao diện quản lý lịch trên web" ngoài phạm vi. Người dùng hiện chỉ tạo được lịch bằng curl.
Bổ sung UI để tạo/liệt kê/sửa/bật-tắt/xoá lịch ngay trong trang chi tiết workflow.

## 2. Goals

1. Trang chi tiết workflow có mục **Lịch chạy (cron)** hiển thị lịch của workflow: cron, timezone,
   `misfirePolicy`, trạng thái bật/tắt, lần chạy kế tiếp, lần chạy gần nhất.
2. Tạo lịch mới (`cronExpr`, `misfirePolicy` mặc định `RUN_ONCE`) qua `POST /workflows/:id/schedules`.
3. Sửa cron/misfire policy, bật/tắt `isActive`, xoá mềm lịch qua API tương ứng.
4. Xem và đổi timezone tài khoản qua `GET/PATCH /me`; ghi rõ lịch mới chép timezone lúc tạo,
   lịch đã tạo không tự đổi.
5. Lỗi backend (`400` cron sai, `422` quá 10 lịch, lỗi mạng) hiển thị nguyên `message` theo
   `ApiError`; không lặp lại validate nghiệp vụ ở FE.

## 3. Non-goals

- Sửa timezone của từng lịch đã tạo (backend không hỗ trợ).
- Màn hình lịch sử theo lịch, realtime, thông báo misfire.
- Kéo-thả/chỉnh cron bằng widget; dùng ô nhập cron 5 trường.
- E2E browser test; chỉ test Vitest + Testing Library.

## 4. Ràng buộc

- Không đổi schema DB, không đổi API backend.
- Backend là source of truth; FE chỉ hiển thị lỗi từ `ApiError`.
- Thao tác lịch phải qua các endpoint hiện có, không gọi DB trực tiếp.
- Không thêm dependency mới; dùng Ant Design, TanStack Query, React Router hiện có.
- Giữ cấu trúc `web/src/api`, `web/src/components`, `web/src/pages`; không đưa secret/plaintext vào log.

## 5. Quyết định

| Chủ đề | Quyết định | Lý do |
|---|---|---|
| Vị trí | Card `Lịch chạy (cron)` trong `WorkflowDetailPage`, component `ScheduleSection` | Cùng ngữ cảnh workflow, không thêm route mới |
| API client | `web/src/api/schedules.ts` + `web/src/api/me.ts` dùng `apiFetch` | Theo mẫu `workflows.ts`/`secrets.ts`; 401 do client chung xử lý |
| Form tạo/sửa | Một Modal dùng chung; fields `cronExpr` (bắt buộc), `misfirePolicy` (`RUN_ONCE`/`SKIP`) | Backend validate cron; FE chỉ chặn rỗng |
| Bật/tắt | Switch ở cột trạng thái gọi `PATCH /schedules/:id { isActive }` | Không cần mở modal sửa |
| Xoá | Popconfirm rồi `DELETE /schedules/:id` | Tránh xoá nhầm; backend xoá mềm |
| Timezone | Select IANA lấy từ `Intl.supportedValuesOf('timeZone')` trong card lịch, có nút Lưu | Không thêm trang mới; người dùng hiểu ngay vì sao lịch chạy theo giờ nào |
| Cache | Query keys `['schedules', workflowId]`, `['me']`; invalidate sau mutation | Dữ liệu luôn khớp backend |

## 6. Acceptance criteria

1. `GET /workflows/:id/schedules` trả dữ liệu → card hiển thị đúng cron, timezone, policy, trạng thái,
   `nextRunAt`, `lastRunAt`; danh sách rỗng hiển thị trạng thái rỗng của Table.
2. Tạo lịch gửi `POST` đúng body; thành công làm mới danh sách; lỗi hiển thị `message` backend.
3. Sửa gửi `PATCH` chỉ các trường đổi; bật/tắt gửi `PATCH { isActive }`; xoá gọi `DELETE` và làm mới.
4. Timezone hiển thị từ `GET /me`; đổi gửi `PATCH /me { timezone }` và làm mới; lỗi backend hiển thị.
5. `npm run build`, `npm run lint`, `npm run debt:check`, `npm run techdebt:check`, `npm test`,
   `npm run test:web` đều pass.

## Bổ sung 2026-12-20: Form chọn tần suất (cron builder)

Người dùng không biết cú pháp `*` của cron. Thay ô nhập cron tay bằng form chọn tần suất;
backend/API/schema giữ nguyên, FE vẫn gửi `cronExpr` 5 trường.

- **Kiểu lặp:** Mỗi N phút, Mỗi giờ, Mỗi N giờ, Hằng ngày, Hằng tuần, Hằng tháng, Nâng cao (nhập cron).
- **Trường theo kiểu:** số phút/giờ, giờ:phút, các thứ trong tuần, ngày trong tháng; kiểu Nâng cao giữ ô cron tay.
- **Xem trước:** câu mô tả dễ hiểu + mã cron sẽ lưu (vd `Hằng ngày lúc 08:00 — 0 8 * * *`).
- **Sửa lịch:** cron đơn giản dịch ngược về form; cron phức tạp tự mở Nâng cao với cron cũ.
- **Kiểm chứng:** unit test build/parse/describe; component test tạo bằng form, sửa, Nâng cao, cron phức tạp; toàn bộ kiểm chứng web + root pass.
