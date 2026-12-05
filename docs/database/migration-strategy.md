# Database Migration Strategy — V1

**Công cụ:** Prisma Migrate (sinh SQL migration có phiên bản, lưu trong Git tại `prisma/migrations/`).

---

## 1. Nguyên tắc bắt buộc

1. **Source of Truth trong Git:** Mọi thay đổi schema phải đi qua file migration trong `prisma/migrations/`, tuyệt đối không chạy `ALTER TABLE` thủ công trên môi trường Staging/Production.
2. **Không sửa migration đã phát hành:** Một file migration đã chạy trên Production là bất biến; muốn sửa phải tạo migration mới.
3. **Tách bước Migration khỏi bước Start App:** Trong CI/CD và Docker Compose, chạy `prisma migrate deploy` trước khi khởi động `API`, `Scheduler`, `Worker`.
4. **Backup trước khi migrate Production:** Tự động chụp `pg_dump` trước mỗi lần chạy migration có thay đổi lớn.

---

## 2. Quy trình cho môi trường

| Môi trường | Lệnh dùng | Ghi chú |
|---|---|---|
| **Local (Dev)** | `npx prisma migrate dev --name <mô-tả>` | Sinh file SQL mới, review kỹ SQL trước khi commit |
| **Test (CI)** | `npx prisma migrate deploy` | Chạy trên DB sạch trong container để kiểm tra migration từ đầu |
| **Production** | `npx prisma migrate deploy` | Chỉ áp dụng các migration chưa chạy, không bao giờ tự reset DB |

---

## 3. Chiến lược tránh Downtime (Expand & Contract)

Các thao tác **an toàn** (thêm bảng mới, thêm cột `NULL`, thêm cột có `DEFAULT` hằng số trên PostgreSQL 11+, tạo index với `CONCURRENTLY`) có thể chạy trực tiếp.

Các thao tác **phá vỡ** (đổi tên cột, đổi kiểu dữ liệu, xóa cột đang dùng, thêm `NOT NULL` cho cột cũ) **không được làm trong 1 bước** khi ứng dụng đang chạy, mà chia làm 4 bước (**Expand & Contract**):

1. **Expand:** Tạo cột mới (cho phép `NULL`). Deploy code mới ghi đồng thời cả cột cũ và cột mới.
2. **Backfill:** Chạy script cập nhật dữ liệu từ cột cũ sang cột mới theo từng batch nhỏ (tránh khóa bảng dài).
3. **Switch:** Deploy code đọc hoàn toàn từ cột mới; thêm ràng buộc `NOT NULL` (dùng `NOT VALID` rồi `VALIDATE CONSTRAINT` để tránh lock dài).
4. **Contract:** Ở lần deploy kế tiếp, chạy migration xóa cột cũ.

---

## 4. Chiến lược Rollback

- **Ưu tiên Roll-forward:** Khi migration lỗi nhẹ hoặc logic sai, ưu tiên tạo migration mới để khắc phục thay vì cố hoàn tác bảng dữ liệu đã có giao dịch mới.
- **Trường hợp lỗi nghiêm trọng:** Khôi phục từ bản backup `pg_dump` chụp ngay trước thời điểm deploy.
- **Tạo Index lớn không khóa bảng:** Với bảng `executions` hoặc `execution_logs` lớn ở Production, viết SQL thủ công `CREATE INDEX CONCURRENTLY` trong file migration (chú ý tắt transaction wrapper bằng `-- Prisma Migrate: non-transactional` nếu cần).
