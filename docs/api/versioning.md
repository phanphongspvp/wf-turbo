# API Versioning Decision — V1

## 1. Quyết định

Áp dụng **URL Path Versioning** với tiền tố `/api/v1/...` cho toàn bộ REST API (ví dụ: `POST /api/v1/workflows`, `GET /api/v1/executions/:id`).

## 2. Lý do chọn URL Path Versioning

| Phương án | Đánh giá |
|---|---|
| **URL Path (`/api/v1/...`)** *(Chọn)* | Rõ ràng ngay trên URL, dễ test với `curl`/trình duyệt, dễ định tuyến trên Nginx/reverse proxy và hiển thị rõ trong log/metrics |
| Header Versioning (`Accept: application/vnd.wf.v1+json`) | Sạch URL nhưng khó test nhanh, dễ quên cấu hình cache (`Vary` header) |
| Query Param (`?version=1`) | Dễ lẫn với tham số lọc/phân trang, kém chuẩn REST |

## 3. Quy tắc phân biệt Non-breaking vs Breaking Change

- **Không tăng version (giữ `/api/v1`):**
  - Thêm endpoint mới.
  - Thêm trường mới (optional) vào request hoặc thêm trường mới vào response.
  - Thêm giá trị `type` mới cho Node (vd: thêm `email`, `telegram` bên cạnh `http`, `condition`, `delay`).
- **Bắt buộc tạo `/api/v2` (Breaking Change):**
  - Xóa hoặc đổi tên một trường trong request/response đang có.
  - Đổi kiểu dữ liệu của trường (vd: từ `string` sang `object`).
  - Thay đổi ngữ nghĩa HTTP Status Code hoặc cấu trúc `ErrorResponse`.

## 4. Chính sách ngừng hỗ trợ (Deprecation)

Khi có `/api/v2`, phiên bản `/api/v1` vẫn chạy song song trong giai đoạn chuyển tiếp và trả thêm header `Deprecation: true` kèm `Sunset` để client chủ động nâng cấp.
