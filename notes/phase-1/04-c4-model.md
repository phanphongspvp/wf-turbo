# Phase 1 — Bài 4: C4 Model

## 1. Bốn mức zoom

| Level | Tên | Trả lời câu hỏi | Người đọc |
|---|---|---|---|
| 1 | System Context | Hệ thống nói chuyện với **ai** và **hệ thống nào** bên ngoài? | Mọi người |
| 2 | Container | Gồm những **thứ chạy/lưu trữ độc lập** nào, giao tiếp ra sao? | Dev, DevOps |
| 3 | Component | Bên trong **một container** có những module nào? | Dev |
| 4 | Code | Class, interface | Hiếm khi vẽ |

- **"Container" trong C4 ≠ Docker container.** Nó là web app, API server, worker process, database, queue...
- Thực tế: đa số dự án chỉ cần **Level 1 và Level 2**.

## 2. Quy tắc vẽ
1. Hộp gồm: **tên + công nghệ + một câu mô tả trách nhiệm**.
2. Mũi tên gồm: **động từ + giao thức**, ví dụ "đọc/ghi execution [SQL]".
3. Mũi tên một chiều, đi theo hướng **bên khởi xướng → bên nhận**.
4. Có tiêu đề nói rõ **level và phạm vi**; có legend nếu dùng màu.

## 3. Lỗi thường gặp (rút ra từ bài làm)

| Lỗi | Sửa |
|---|---|
| `Drive → Student` ("truy cập tài liệu") | Người dùng là bên khởi xướng, nên vẽ `Student → Drive` |
| `Queue → Worker` ("deliver jobs") | Worker **chủ động lấy** job, nên vẽ `Worker → Queue/DB` |
| Worker chỉ có mũi tên "update" vào DB | Worker còn **đọc definition** và **lấy job** từ DB |
| Scheduler chỉ "đọc" DB rồi đẩy vào Redis | Ai tạo bản ghi Execution? Thiếu, và đây là chỗ sinh **dual write** |
| Dùng Redis ở V1 | Mâu thuẫn với kết luận Bài 1: V1 dùng Postgres làm queue |
| Gọi "Web" vừa là Web App vừa là website trường | Đặt tên rõ: `Web App` ≠ `Website bên ngoài` |
| Hộp thiếu câu mô tả trách nhiệm | Thêm một dòng mô tả cho mỗi hộp |

## 4. Scheduler: container riêng hay component?
- **Container riêng (1 instance):** tách biệt với API, scale API không gây chạy trùng; nhưng là single point of failure.
- **Component trong Worker:** ít process hơn; nhưng scale Worker lên N instance thì phải có lock.
- Scheduler **không điều phối Worker**. Nó chỉ phát hiện lịch đến hạn và tạo Execution; việc phân phối job là của queue.

## 5. Worker là gì về mặt kỹ thuật?
- Chỉ là **một process Node.js + TypeScript** dùng chung codebase, entrypoint `worker.ts`.
- V1: vòng lặp poll PostgreSQL bằng `SELECT ... FOR UPDATE SKIP LOCKED`, chạy từng step, cập nhật trạng thái.
- V2: dùng class `Worker` của BullMQ để lấy job từ Redis.

## Deliverables
- `docs/system-context.md`
- `docs/container-diagram.md`
