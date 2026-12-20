# ADR-011: Auth bằng cookie HttpOnly + CSRF double-submit

- **Trạng thái:** Accepted (2026-12-20)
- **Ngày:** 2026-12-20
- **Liên quan:** [001-modular-monolith.md](./001-modular-monolith.md), [010-realtime-execution-updates.md](./010-realtime-execution-updates.md)
- **Design chi tiết:** [docs/plans/2026-12-20-realtime-execution-updates-design.md](../plans/2026-12-20-realtime-execution-updates-design.md)

---

## 1. Context

Hiện tại API trả `accessToken` (JWT) trong body của `/auth/register` và `/auth/login`; web lưu token
trong `localStorage` (`wf.session`) và gửi header `Authorization: Bearer <token>`. Cách này có hai vấn đề:

1. **XSS:** JavaScript đọc được token trong `localStorage`, kẻ tấn công XSS lấy được phiên 1 giờ.
2. **SSE:** cần xác thực kết nối stream dài hạn; nếu giữ Bearer thì phải dùng `fetch` stream (không dùng
   được `EventSource`), hoặc nhét token vào query string (lộ trong log/proxy/lịch sử trình duyệt).

Cookie `HttpOnly` tự gửi cùng request same-origin, không lộ token cho JS hay URL. Đổi lại cookie tự động
gửi kèm mọi request nên phát sinh nguy cơ CSRF (request từ site khác có thể mang cookie của user).

Cần quyết định:
1. Chỉ SSE dùng cookie hay chuyển toàn bộ auth sang cookie.
2. Thuộc tính cookie và cách chống CSRF.
3. Cách web/client và test hiện tại thích ứng.

## 2. Options Considered

### 2.1. Phạm vi chuyển đổi

| Phương án | Đánh giá |
|---|---|
| Giữ Bearer/localStorage, SSE dùng token query | Lộ JWT trong URL/log; vẫn còn rủi ro XSS với localStorage |
| Cookie chỉ cho endpoint SSE, API còn lại vẫn Bearer | Hai cơ chế token song song, phải set cookie lúc login và giữ cả hai; không đồng bộ |
| **Chuyển toàn bộ auth sang cookie HttpOnly + CSRF (Chọn)** | Một nguồn phiên duy nhất, an toàn hơn với XSS, SSE dùng cookie tự nhiên; đổi lại phải sửa mọi client/test/docs và thêm CSRF |

### 2.2. Chống CSRF

| Phương án | Đánh giá |
|---|---|
| Chỉ dựa vào `SameSite` | Giảm phần lớn CSRF hiện đại nhưng phụ thuộc trình duyệt; không có lớp kiểm tra tường minh ở server |
| Kiểm tra `Origin`/`Referer` | Đơn giản nhưng có thể bị thiếu header ở một số proxy/client, cấu hình phức tạp |
| **Double-submit cookie + header `X-CSRF-Token` (Chọn)** | Stateless, không lưu token ở server; client đọc cookie CSRF và gửi header cho request đổi trạng thái; kết hợp `SameSite=Strict` làm lớp phòng thủ thứ hai |

### 2.3. Cách client đọc SSE sau khi có cookie

| Phương án | Đánh giá |
|---|---|
| `EventSource` | Dùng được với cookie, tự reconnect, nhưng không kiểm soát backoff/jitter và không đọc được `429/Retry-After` |
| **`fetch` stream + `credentials: 'include'` (Chọn)** | Kiểm soát backoff/jitter, đọc được status/header; phù hợp ADR-010 |

## 3. Decision

1. **Cookie phiên `wf_session`:** chứa JWT; `HttpOnly`, `SameSite=Strict`, `Secure` khi production
   (`COOKIE_SECURE=true`), `Path=/`, `Max-Age = JWT_EXPIRES_IN` (mặc định 1 giờ).
2. **CSRF cookie `wf_csrf`:** random 32 byte base64url, **không** `HttpOnly`, `SameSite=Strict`,
   `Secure` khi production, `Path=/`, cùng `Max-Age`. Server set cả hai cookie khi register/login và
   xóa cả hai khi `POST /auth/logout`.
3. **Xác thực:** `requireAuth` đọc JWT từ cookie `wf_session` (`@fastify/jwt` cấu hình `cookie` +
   `@fastify/cookie`). Response register/login chỉ trả `{ user }`, **bỏ `accessToken`**; web bỏ
   `tokenStore`/`localStorage`.
4. **CSRF guard:** với mọi request `POST/PATCH/DELETE` có cookie phiên (trừ `/auth/login`,
   `/auth/register` vì chưa có phiên), server so header `X-CSRF-Token` với cookie `wf_csrf` bằng
   so sánh timing-safe; thiếu/sai → `403 CSRF_INVALID` theo khuôn lỗi chung. `GET`/SSE không cần.
5. **Web:** `apiFetch` dùng `credentials: 'include'` và tự gắn `X-CSRF-Token` cho method đổi trạng thái;
   401 vẫn đưa về `/login`; trạng thái đăng nhập xác minh bằng `GET /me` (không đọc được cookie HttpOnly).
6. **Tài liệu & test:** cập nhật OpenAPI/examples/error-convention; mọi test backend dùng cookie helper;
   test auth kiểm tra thuộc tính cookie, CSRF, logout; test web kiểm tra không còn token trong localStorage.

## 4. Consequences

### Tích cực
- Token không còn đọc được bằng JavaScript → giảm thiệt hại khi XSS.
- Token không nằm trong URL/log; SSE dùng cookie tự nhiên, không cần cơ chế ticket riêng.
- CSRF được kiểm tra tường minh ở server, không chỉ dựa vào hành vi trình duyệt.

### Tiêu cực & Biện pháp kiểm soát
- **Thay đổi auth toàn hệ thống:** mọi API client, web, test, OpenAPI đều phải sửa. *Kiểm soát:* làm thành task riêng có test helper cookie/CSRF, cập nhật docs cùng task.
- **Nguy cơ CSRF nếu quên gắn header hoặc quên kiểm tra ở route mới.** *Kiểm soát:* CSRF guard gắn tập trung ở scope `/api/v1`, không lặp ở từng route; test request thiếu header → 403.
- **`Secure` cản trở dev http nếu bật nhầm.** *Kiểm soát:* `COOKIE_SECURE` mặc định `false`, bật ở production.
- **Khác origin (web/API khác domain):** cookie cần `SameSite=None; Secure` + CORS `credentials`. *Kiểm soát:* hiện web gọi cùng origin qua proxy; nếu triển khai khác origin phải cấu hình lại và xem lại quyết định `SameSite=Strict`.
- **Không có refresh token/thu hồi:** phiên hết hạn sau `JWT_EXPIRES_IN`, logout chỉ xóa cookie phía client. Chấp nhận ở V1 (không đổi so với trước).
- **Cookie CSRF đọc được bằng JS:** nếu XSS thì đọc được cả CSRF token, nhưng khi đó XSS đã chiếm được phiên; CSRF token chỉ chống request từ site khác.

## 5. Revisit khi

- Cần refresh token, thu hồi phiên phía server, hoặc nhiều thiết bị/phiên quản lý riêng → xét session store/refresh token.
- Web và API tách domain khác nhau → xem lại `SameSite`/CORS credentials hoặc dùng cookie theo domain API.
- Cần hỗ trợ API client bên thứ ba (không dùng cookie) → thêm cơ chế token riêng có phạm vi hạn chế, không quay lại localStorage.

## 6. Verification

AC1–AC3, AC9 trong design: cookie đúng thuộc tính, response không còn token, `requireAuth` đọc cookie,
CSRF thiếu/sai → `403`, logout xóa cookie, web không lưu token và gửi đúng cookie + CSRF header.
