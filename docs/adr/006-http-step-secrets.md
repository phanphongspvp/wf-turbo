# ADR-006: Quản lý secret cho bước HTTP

- **Trạng thái:** Proposed (chờ developer duyệt)
- **Ngày:** 2026-12-11
- **Liên quan:** [005-outbound-http-ssrf.md](./005-outbound-http-ssrf.md), [003-job-lifecycle.md](./003-job-lifecycle.md)

---

## 1. Context

`config.headers` của bước HTTP hiện được lưu nguyên văn trong `workflow_steps.config`,
được chụp vào `executions.workflow_snapshot` và `execution_steps.input`. Nhiều header là
secret (`Authorization`, `X-Api-Key`, cookie). Hệ quả:

- Secret nằm plaintext trong DB và backup.
- Trước ADR này, `GET /executions/:id` trả cả snapshot và `step.input`, làm lộ secret.
- Không có cách xoay vòng (rotate) secret mà không sửa từng workflow.

**Đã làm ngay (không cần ADR):** API không trả `workflowSnapshot`, và che value của mọi
header trong `step.input` (`[REDACTED]`) — xem `execution.response.ts`.

## 2. Options Considered

| Phương án | Đánh giá |
|---|---|
| A. Giữ plaintext, chỉ redact khi trả API | Đơn giản, nhưng secret vẫn nằm trong DB/backup; không rotate được |
| B. Mã hóa đối xứng ở tầng ứng dụng (AES-256-GCM, master key từ env/KMS) | Che dữ liệu at-rest; rotate master key độc lập; không thêm hệ thống ngoài |
| **C. Bảng secret + tham chiếu trong header, giải mã lúc chạy (Chọn)** | Tách secret khỏi definition/snapshot; rotate/disable theo secret; phù hợp modular monolith |
| D. Secret manager ngoài (Vault/KMS API) | Mạnh nhất nhưng thêm hạ tầng vận hành; để dành khi có nhu cầu |

## 3. Decision (đề xuất)

1. Thêm module/bảng `secrets` (`id`, `userId`, `name`, `ciphertext`, `iv`, `tag`, `keyVersion`,
   `createdAt`, `rotatedAt`). Không bao giờ trả `ciphertext` qua API.
2. Mã hóa bằng AES-256-GCM; master key lấy từ `SECRETS_MASTER_KEY` (32 byte, base64) qua
   env Zod; hỗ trợ `keyVersion` để rotate.
3. Trong `config.headers`, secret được tham chiếu dạng `${secret:<name>}` thay vì giá trị thật.
   Lúc thực thi, `WorkflowRunner`/`FetchHttpClient` resolve tham chiếu → giá trị giải mã.
4. `workflow_snapshot` chỉ chứa tham chiếu, không chứa giá trị đã giải mã.
5. API che toàn bộ header (như hiện tại) và không trả snapshot.
6. Migration dữ liệu: không tự động chuyển header plaintext cũ sang secret (tránh đoán sai);
   cung cấp script/CLI chuyển đổi do người dùng chạy.

## 4. Consequences

### Tích cực
- Secret không còn plaintext trong definition/snapshot/step input.
- Rotate/disable secret độc lập; audit được secret nào được dùng.
- Không thêm hệ thống ngoài; vẫn một PostgreSQL.

### Tiêu cực & Biện pháp kiểm soát
- **Quản lý master key:** mất key = mất secret. *Kiểm soát:* env bắt buộc, không default;
  backup key ngoài DB; ghi rõ quy trình rotate.
- **Độ phức tạp resolve:** header tham chiếu phải resolve trước khi gọi HTTP; lỗi resolve
  phải fail bước rõ ràng (không gửi literal `${secret:...}`).
- **Migration dữ liệu cũ:** chuyển đổi thủ công để tránh che nhầm header không phải secret.

## 5. Revisit Trigger

1. Cần phân quyền secret theo workflow/team hoặc audit trail chi tiết → xem xét Vault.
2. Cần secret dùng chung nhiều user → thiết kế scope/owner riêng.
3. Cần rotate tự động định kỳ → thêm job scheduler cho keyVersion.

## 6. Ghi chú triển khai (2026-12-11)

Đã triển khai phần lõi của quyết định:

- Module `secret` (bảng `secrets`) mã hóa AES-256-GCM, khóa `SECRETS_MASTER_KEY` (base64 32 byte,
  validate bằng Zod, fail-fast). Ciphertext/IV/tag lưu DB; API chỉ trả `name`/`createdAt`.
- API: `POST/GET/DELETE /api/v1/secrets` (yêu cầu đăng nhập). Value không bao giờ trả lại.
- Header bước HTTP dùng tham chiếu `${secret:<name>}`; `WorkflowRunner` resolve lúc chạy qua port
  `RunnerSecretResolver` (implementation là `secretService`). Snapshot và `execution_steps.input`
  chỉ chứa tham chiếu, không chứa plaintext.
- Secret thiếu/hỏng → bước thất bại **không retry** (lỗi cấu hình).
- API execution vẫn che toàn bộ header (đã làm trước đó).
- Chưa làm: rotate master key/`keyVersion` theo nhiều khóa, CLI migrate header plaintext cũ,
  audit secret nào được dùng.
