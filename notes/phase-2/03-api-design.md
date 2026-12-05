# Phase 2 — Bài 3: REST API Design

## 1. API cho tác vụ bất đồng bộ (Async Job)

- Khi tạo Execution (`POST /api/v1/workflows/:id/executions`), API **không chờ** Worker chạy xong.
- Trả về ngay **`202 Accepted`** (không phải `200 OK`) với trạng thái **`PENDING`** (chỉ Worker mới đổi sang `RUNNING`) và đường dẫn kiểm tra trạng thái (`statusUrl`).

---

## 2. Idempotency Key (Chống tạo trùng khi retry)

- **Vấn đề:** Mạng lag khiến client tự retry cùng request `POST /workflows/:id/executions`, dễ tạo ra 2 Execution cho 1 lần bấm.
- **Sai lầm hay gặp:** Chỉ chặn theo "body giống hệt trong X giây" → làm hỏng trường hợp user cố tình bấm chạy lại để test.
- **Cách chuẩn:** Client sinh UUID cho **mỗi hành động của user** và gửi qua header `Idempotency-Key: <uuid>`.
  - Retry cùng hành động → gửi lại cùng key → Server trả về đúng Execution đã tạo.
  - Hành động mới → client sinh key mới → Server tạo Execution mới.

---

## 3. Cursor Pagination vs Offset Pagination

| Tiêu chí | Offset (`?page=2&limit=20`) | Cursor (`?cursor=...&limit=20`) |
|---|---|---|
| Hiệu năng khi trang sâu | Chậm (`OFFSET 10000` phải quét bỏ 10.000 dòng) | Luôn nhanh (nhảy thẳng vào vị trí index) |
| Khi có dòng mới chèn vào | Dễ bị trùng hoặc sót dòng giữa các trang | Ổn định, không nhảy dòng |
| Phù hợp cho | Danh sách nhỏ, ít thay đổi | **Execution History, Logs** (ghi liên tục) |

- Cursor trong dự án này mã hóa Base64 cặp `(created_at, id)`, khớp thẳng với composite index `(workflow_id, created_at DESC, id DESC)`.

---

## 4. Phân biệt 3 nhóm lỗi & HTTP Status Code

Chỉ cần nắm chắc ~8 mã cốt lõi; mọi lỗi dùng chung 1 khuôn JSON `{ error: { code, message, details?, requestId } }`:

| Nhóm lỗi | HTTP Status | Cách xử lý |
|---|---|---|
| **Validation** (thiếu field, sai format) | `400 Bad Request` | Trả kèm `details` chỉ rõ field sai để FE hiển thị |
| **Auth / Not Found** | `401` / `403` / `404` | Chưa đăng nhập / Không có quyền / Không tồn tại |
| **Business Rule** (retry job đã `SUCCEEDED`, vượt giới hạn) | `409 Conflict` / `422 Unprocessable Entity` | Trả `code` rõ ràng (vd: `EXECUTION_ALREADY_SUCCEEDED`) |
| **Infrastructure** (mất kết nối DB, bug không lường trước) | `500` / `503` | **Không lộ stack trace / lỗi SQL** ra client; chỉ trả message chung + `requestId` |

---

## 5. API Versioning

- Chọn **URL Path Versioning** (`/api/v1/...`): rõ ràng, dễ test bằng `curl`/browser, dễ cấu hình reverse proxy và cache.
- Chỉ tăng major version (`/api/v2/...`) khi có **breaking change** (xóa/đổi tên field, đổi kiểu dữ liệu, đổi ngữ nghĩa). Thêm field mới tùy chọn là non-breaking.

---

## 6. Ghi nhớ nhanh

- [ ] Tác vụ bất đồng bộ trả `202 Accepted` + `status: "PENDING"` + `statusUrl`.
- [ ] Chống gửi trùng `POST` bằng header `Idempotency-Key`.
- [ ] Execution History dùng Cursor Pagination khớp composite index `(workflow_id, created_at DESC, id DESC)`.
- [ ] Mọi lỗi dùng chung khuôn JSON; lỗi `5xx` tuyệt đối không lộ chi tiết hạ tầng.

## Thuật ngữ

`REST API` · `202 Accepted` · `Idempotency-Key` · `Cursor Pagination` · `OpenAPI` · `Error Envelope` · `Breaking Change` · `URL Versioning`

## Deliverables
- `docs/api/openapi.yaml`
- `docs/api/examples.md`
- `docs/api/error-convention.md`
- `docs/api/versioning.md`
