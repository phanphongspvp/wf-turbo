# Danh sách API & tính năng — V1

Base URL: `/api/v1`. Mọi endpoint đều yêu cầu `Authorization: Bearer <token>`, trừ Auth và Health. Chi tiết request/response sẽ được bổ sung bằng Swagger sau.

## Auth

| API | Tính năng |
|---|---|
| `POST /auth/register` | Đăng ký tài khoản, trả về JWT |
| `POST /auth/login` | Đăng nhập, trả về JWT |

## Workflow

| API | Tính năng |
|---|---|
| `POST /workflows` | Tạo workflow gồm các bước `http` / `condition` / `delay`, chọn concurrency policy (`FORBID` mặc định / `ALLOW` / `REPLACE`) |
| `GET /workflows` | Liệt kê workflow của mình |
| `GET /workflows/:id` | Xem chi tiết workflow và các bước |
| `PUT /workflows/:id` | Sửa workflow (thay toàn bộ các bước, tăng `version`); bật/tắt workflow |
| `DELETE /workflows/:id` | Xóa mềm workflow: tắt schedule liên quan, hủy các execution đang chạy |

## Execution

| API | Tính năng |
|---|---|
| `POST /workflows/:id/executions` | Chạy workflow (bất đồng bộ, trả `202`); chống tạo trùng bằng `Idempotency-Key`; áp dụng concurrency policy |
| `GET /workflows/:id/executions` | Lịch sử chạy của workflow: lọc theo trạng thái, phân trang bằng cursor |
| `GET /executions/:id` | Xem trạng thái execution và kết quả từng bước |
| `GET /executions/:id/logs` | Xem log thực thi |
| `POST /executions/:id/cancel` | Hủy execution đang `PENDING`/`RUNNING` |
| `POST /executions/:id/retry` | Chạy lại execution `FAILED` từ bước đầu, dùng snapshot gốc |

## Hệ thống

| API | Tính năng |
|---|---|
| `GET /health` | Kiểm tra API còn sống (nằm ngoài prefix `/api/v1`) |

## Tính năng xuyên suốt

- **Chỉ thấy dữ liệu của mình:** truy cập tài nguyên của người khác nhận `404`.
- **Snapshot:** mỗi lần chạy dùng bản chụp workflow tại thời điểm trigger, nên sửa workflow không ảnh hưởng execution đang chạy.
- **Tự phục hồi khi worker chết:** execution bị kẹt được đánh `FAILED` sau khoảng 30 giây (ADR-003).
- **Dừng worker an toàn:** khi deploy/stop, job chưa xong trong 3 giây được trả về hàng đợi và chạy lại ở lượt sau (ADR-004).
- **Lỗi thống nhất:** mọi lỗi theo khuôn trong `error-convention.md`.
