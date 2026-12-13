# System Context Diagram (C4 — Level 1)

**Phạm vi:** Workflow Automation System và các tác nhân/hệ thống bên ngoài.
**Kịch bản minh họa:** sinh viên tạo workflow chạy lúc 8:00 hằng ngày, tải tài liệu từ website trường về Google Drive (mỗi ngày một thư mục), sau đó nhận thông báo kết quả.

```mermaid
flowchart TB
    User["👤 Người dùng<br/>(vd: sinh viên)<br/>Tạo và theo dõi workflow tự động"]

    System["Workflow Automation System<br/>Tạo, lên lịch, thực thi và<br/>theo dõi workflow"]

    Site["Website / HTTP API bên ngoài<br/>(vd: website trường)<br/>Nguồn dữ liệu, tài liệu"]
    Drive["Google Drive<br/>Lưu trữ file của người dùng"]
    Email["Email Service<br/>Gửi email"]
    Telegram["Telegram Bot API<br/>Gửi tin nhắn"]

    User -->|"Tạo workflow, cấu hình lịch,<br/>xem lịch sử thực thi"| System
    User -->|"Cấp quyền truy cập Drive (OAuth)"| Drive
    User -->|"Xem tài liệu đã tải về"| Drive

    System -->|"Lấy danh sách / tải tài liệu"| Site
    System -->|"Upload tài liệu (PDF, DOCX, XLSX...)"| Drive
    System -->|"Gửi thông báo kết quả"| Email
    System -->|"Gửi thông báo kết quả"| Telegram
```

## Ghi chú
- "Website trường" chỉ là **một ví dụ**. Nền tảng hỗ trợ gọi **bất kỳ HTTP endpoint nào** (có chống SSRF, ADR-005).
- Truy cập Google Drive cần OAuth token của người dùng, nên hệ thống phải **lưu credential an toàn** — đã có secret mã hóa AES-256-GCM (ADR-006); tích hợp Drive/Email/Telegram vẫn là **kế hoạch**, chưa có code.
