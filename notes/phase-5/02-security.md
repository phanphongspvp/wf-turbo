# Phase 5 — Bài 2: Security

Bối cảnh đặc thù: user tự nhập URL cho bước HTTP, nên ngoài auth/authorization còn phải chặn **SSRF** và bảo vệ credential.

## 1. Authentication (JWT)

- `POST /auth/register`, `POST /auth/login` trả `accessToken`; mật khẩu hash bằng `bcrypt` (cost 10) trong `src/modules/auth/auth.service.ts`.
- Email không tồn tại vẫn `bcrypt.compare` với hash giả để thời gian phản hồi không tiết lộ email có tồn tại.
- JWT ký bằng `JWT_SECRET` (Zod yêu cầu ≥ 32 ký tự), hạn `JWT_EXPIRES_IN` mặc định **1 giờ**; chưa có refresh token/revocation.
- `requireAuth` xác thực ở `preHandler`; route nào quên gắn hook sẽ không được bảo vệ — hiện các module đều gắn.

## 2. Authorization: owner-scope, 404 thay vì 403

- Không có RBAC. Quyền duy nhất: **chủ sở hữu** workflow/execution/secret.
- Mọi truy vấn đều lọc `userId`; truy cập tài nguyên người khác trả **404** để không xác nhận tài nguyên tồn tại.
- Execution không query chéo bảng Workflow: gọi `workflowProvider.getDefinition(id, userId)` hoặc `assertOwnership` qua port (`application/ports.ts`).

## 3. Rate limiting

- Bật theo route (`global: false`); hiện chỉ Auth: **10 request/phút/IP** (`auth.routes.ts`), chống brute-force mật khẩu.
- Vượt hạn → `429 RATE_LIMITED` theo khuôn lỗi chung nhờ `errorResponseBuilder` trong `api.ts`.
- Chưa rate limit endpoint tạo execution hay gọi HTTP — một user có thể tạo nhiều execution liên tục (bị chặn một phần bởi concurrency policy).

## 4. SSRF — rủi ro lớn nhất của dự án (ADR-005)

`src/modules/execution/infrastructure/fetch-http-client.ts`:

1. **Scheme allowlist:** chỉ `http:`/`https:`.
2. **Resolve DNS rồi kiểm tra mọi IP** (A/AAAA): chặn loopback, private (`10/8`, `172.16/12`, `192.168/16`), link-local/metadata (`169.254/16`), CGNAT, multicast, IPv6 `::1`, `fc00::/7`, `fe80::/10`, IPv4-mapped…
3. **Redirect thủ công**, tối đa 3 lần; mỗi `Location` được kiểm tra lại từ đầu. `301/302/303` → GET không body; `307/308` giữ method/body.
4. **Giới hạn body 1 MiB**, đọc stream và hủy khi vượt.
5. **Timeout** theo bước (mặc định 5s, tối đa 30s), kết hợp `AbortSignal` hủy job.
6. Chỉ `FetchHttpClient` được gọi `fetch`; phần còn lại dùng port `RunnerHttpClient`.

- `allowPrivateHosts` chỉ dùng test với `127.0.0.1`, production để `false`.
- **Còn hở DNS rebinding (TOCTOU):** kiểm tra IP lúc resolve nhưng `fetch` resolve lại khi kết nối. Giảm thiểu bằng IP pinning/egress proxy là việc tiếp theo.

## 5. Secret management (ADR-006)

- Bảng `secrets` lưu `ciphertext`, `iv`, `tag`, `key_version`; mã hóa **AES-256-GCM** với master key `SECRETS_MASTER_KEY` (base64 đúng 32 byte, validate fail-fast trong `src/shared/config/env.ts`).
- API secret chỉ trả `name`/`createdAt`; **không bao giờ** trả ciphertext hay plaintext.
- Workflow header dùng tham chiếu `${secret:<name>}`; `WorkflowRunner` resolve lúc chạy qua port `RunnerSecretResolver`, snapshot và `execution_steps.input` chỉ chứa tham chiếu.
- Secret thiếu/hỏng → bước fail với lỗi **non-retryable** (lỗi cấu hình, retry không giúp).
- Chưa làm: rotate master key nhiều `keyVersion`, CLI chuyển header plaintext cũ, audit secret nào được dùng.

## 6. Không rò rỉ qua response và log

- `execution.response.ts` bỏ `workflowSnapshot` và che **toàn bộ value header** thành `[REDACTED]`, giữ tên header để debug.
- Error handler (`api.ts`): mọi lỗi về `{ error: { code, message, details?, requestId } }`; lỗi 5xx chỉ trả message chung, stack/SQL chỉ ghi log server.
- Zod validate ở biên: body, params, query; `config` của step là `.strict()`; `limit` bị chặn 1–100.
- Log dùng pino; không log body/header của bước HTTP.

## 7. Chưa làm

| Việc | Trạng thái |
|---|---|
| RBAC / multi-tenancy / tenant isolation | ❌ Chỉ có mô hình một chủ sở hữu |
| Audit logging (ai làm gì, khi nào) | ❌ Chỉ có log kỹ thuật |
| Refresh token / thu hồi token | ❌ Access token 1 giờ, không revocation |
| IP pinning chống DNS rebinding | ❌ ADR-005 ghi nhận là bước sau |
| Rotate secret key / mã hóa nhiều phiên bản | ❌ `keyVersion` mới ở mức 1 |
| Rate limit cho execution/outbound HTTP | ❌ Chỉ auth |
| TLS/reverse proxy, secret trong CI/CD | ❌ Thuộc Phase 6 |

## 8. Câu hỏi mở

- Có cần secret cấp theo workflow/team thay vì theo user?
- Có nên chặn luôn domain nội bộ bằng allowlist thay vì denylist IP?
- Khi thêm multi-tenant, 404 hay 403 là lựa chọn đúng cho tài nguyên của tenant khác?

## Ghi nhớ nhanh

- [ ] JWT 1 giờ + bcrypt + dummy hash; owner-scope trả 404, chưa có RBAC; rate limit chỉ ở Auth (10/phút/IP).
- [ ] SSRF: resolve DNS, chặn private IP, giới hạn redirect/1 MiB/timeout.
- [ ] Secret AES-256-GCM + `${secret:name}`; response che header và bỏ snapshot.
- [ ] 5xx không lộ stack/SQL; mọi input đi qua Zod.

## Thuật ngữ

`Authentication` · `Authorization` · `Owner-scope` · `RBAC` · `Multi-tenancy` · `Rate Limiting` · `SSRF` · `DNS Rebinding` · `AES-256-GCM` · `Audit Logging`
