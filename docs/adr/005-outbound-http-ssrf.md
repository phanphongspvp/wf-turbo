# ADR-005: An toàn HTTP ra ngoài — chống SSRF cho bước HTTP

- **Trạng thái:** Proposed (chờ developer duyệt)
- **Ngày:** 2026-12-11
- **Liên quan:** [003-job-lifecycle.md](./003-job-lifecycle.md), [001-modular-monolith.md](./001-modular-monolith.md)

---

## 1. Context (Bối cảnh)

Bước `http` của workflow nhận `config.url` do user nhập và Worker gọi thẳng bằng `fetch`.
Người dùng có thể nhập `http://localhost:5432`, `http://169.254.169.254/...` (metadata cloud),
`http://10.0.0.5/` (mạng nội bộ) hoặc một URL redirect sang các địa chỉ đó. Đây là SSRF:
kẻ tấn công dùng server làm bàn đạp quét/gọi dịch vụ nội bộ và metadata cloud.

Ngoài SSRF, client hiện tại còn:
- Follow redirect không giới hạn (có thể bị dẫn tới đích nội bộ).
- Không giới hạn kích thước response (một response rất lớn làm tràn bộ nhớ Worker).
- Chỉ có timeout, chưa chặn scheme lạ.

## 2. Options Considered

| Phương án | Đánh giá |
|---|---|
| A. Giữ nguyên, chỉ validate URL bằng Zod | Không chặn được IP nội bộ sau khi resolve DNS, redirect, metadata |
| B. Chặn theo denylist chuỗi host (`localhost`, `169.254.169.254`) | Dễ bypass: DNS trỏ về IP nội bộ, IP thập phân, redirect, IPv6 |
| **C. Resolve DNS rồi kiểm tra mọi IP + giới hạn redirect/kích thước (Chọn)** | Chặn đúng lớp IP; chi phí thấp; còn dư địa DNS rebinding (xem §4) |
| D. IP pinning bằng dispatcher (connect tới đúng IP đã kiểm) | Triệt để hơn nhưng cần thêm dependency/agent; có thể làm ở bước sau |

## 3. Decision

Tạo lớp `FetchHttpClient` an toàn với các luật:

1. **Scheme allowlist:** chỉ `http:` và `https:`.
2. **Kiểm tra IP sau khi resolve DNS:** resolve tất cả bản ghi A/AAAA; từ chối nếu bất kỳ
   địa chỉ nào thuộc dải không công khai:
   - IPv4: `0.0.0.0/8`, `10/8`, `100.64/10`, `127/8`, `169.254/16` (gồm metadata),
     `172.16/12`, `192.168/16`, `192.0.0/24`, `192.0.2/24`, `198.18/15`, `198.51.100/24`,
     `203.0.113/24`, `224/4`, `240/4`.
   - IPv6: `::`, `::1`, `fc00::/7`, `fe80::/10`, `ff00::/8`, `2001:db8::/32`,
     `64:ff9b::/96` (NAT64), và IPv4-mapped `::ffff:x.x.x.x` (kiểm tra phần IPv4).
3. **Giới hạn redirect:** tự xử lý `3xx` (`redirect: 'manual'`), tối đa **3** lần; mỗi
   `Location` được kiểm tra lại qua bước 1–2. `303` (và `301/302`) chuyển thành `GET`
   không body; `307/308` giữ nguyên method/body.
4. **Giới hạn kích thước body:** đọc stream, tối đa **1 MiB**; vượt thì hủy request và báo lỗi.
5. **Timeout:** giữ `timeoutMs` của bước (mặc định 5 giây, tối đa 30 giây theo Zod).
6. Chỉ `FetchHttpClient` được gọi `fetch`; phần còn lại dùng port `RunnerHttpClient`.

Cấu hình `allowPrivateHosts` (mặc định `false`) chỉ dùng cho test cục bộ với server
`127.0.0.1`; production không bật.

## 4. Consequences

### Tích cực
- Chặn SSRF tới localhost, mạng nội bộ và metadata cloud ở lớp IP, không phụ thuộc chuỗi host.
- Chặn redirect dẫn tới đích nội bộ và response quá lớn.
- Domain/Application vẫn thuần: luật nằm ở infrastructure sau port `RunnerHttpClient`.

### Tiêu cực & Biện pháp kiểm soát
- **DNS rebinding (TOCTOU):** kiểm tra IP lúc resolve nhưng `fetch` resolve lại khi kết nối.
  Kẻ tấn công kiểm soát DNS có thể trả IP công khai lần đầu rồi IP nội bộ lần sau.
  *Kiểm soát:* chấp nhận ở V1 (tấn công cần kiểm soát DNS và cửa sổ hẹp); bước tiếp theo
  là IP pinning bằng `undici` dispatcher hoặc proxy egress có allowlist.
- **Chặn nhầm dịch vụ nội bộ hợp lệ** nếu sau này cần gọi mạng nội bộ: phải mở bằng
  allowlist tường minh/egress proxy, không tắt kiểm tra.
- **Giới hạn 1 MiB** có thể quá nhỏ cho vài API; có thể nâng thành cấu hình của bước
  (thêm trường Zod) khi có nhu cầu thực tế.
- Sổ nợ `ssrf-raw-fetch` là heuristic đếm mọi `fetch(`. Sau ADR này, luật được thu hẹp:
  bỏ qua đúng file client an toàn đã được review, vẫn bắt `fetch(` ở file khác.

## 5. Revisit Trigger

1. Cần gọi dịch vụ trong mạng nội bộ/VPC: chuyển sang egress proxy + allowlist.
2. Xuất hiện yêu cầu chống DNS rebinding nghiêm ngặt: thêm IP pinning (undici Agent).
3. Cần response lớn hơn 1 MiB hoặc streaming: thiết kế lại giới hạn theo bước.
