# Phase 2 — Bài 2: Indexing, Concurrency & Migration

## 1. Composite Index & Leftmost Prefix Rule

- B-Tree index trong PostgreSQL hoạt động giống **danh bạ điện thoại** sắp xếp từ trái sang phải.
- **Quy tắc Equality → Range / Sort:**
  - Đặt cột so sánh bằng (`=`) đứng **trước**.
  - Đặt cột so sánh khoảng (`>`, `<`, `BETWEEN`) hoặc `ORDER BY` đứng **sau**.
- Ví dụ với truy vấn:
  ```sql
  SELECT * FROM executions
  WHERE workflow_id = $1
  ORDER BY created_at DESC
  LIMIT 20;
  ```
  - ✅ `(workflow_id, created_at DESC)`: nhảy thẳng tới đúng `workflow_id`, đọc sẵn 20 dòng đầu tiên, không cần sort.
  - ❌ `(created_at DESC, workflow_id)`: phải duyệt lùi qua hàng loạt bản ghi của workflow khác.
- **Partial Index (`WHERE ...`):** Khi chỉ quan tâm một tập nhỏ bản ghi (vd: `status = 'PENDING'` cho Worker queue hoặc `is_active = true` cho Scheduler), đánh partial index giúp index nhỏ hơn nhiều lần và giảm chi phí ghi.
- **Cái giá của Index:** Đọc nhanh hơn, nhưng **ghi (`INSERT/UPDATE/DELETE`) chậm hơn** và tốn thêm dung lượng. Chỉ tạo index phục vụ các truy vấn thật sự tồn tại.

---

## 2. Concurrency Control (Chống cập nhật ghi đè)

### Optimistic Locking (Khóa lạc quan)
- **Ý tưởng:** Không khóa dòng khi đọc. Khi ghi, kiểm tra điều kiện bằng `WHERE` (Compare-And-Swap):
  ```sql
  UPDATE executions
  SET status = 'SUCCEEDED', lock_version = lock_version + 1
  WHERE id = $1 AND status = 'RUNNING' AND lock_version = $expectedVersion;
  ```
- Nếu `rowCount === 0` → dữ liệu đã bị tiến trình khác sửa trước (báo `409 Conflict` hoặc đọc lại trạng thái mới).
- **Phù hợp:** Xung đột thấp (cập nhật trạng thái Execution, sửa Workflow từ nhiều tab).

### Pessimistic Locking (Khóa bi quan)
- **Ý tưởng:** Khóa cứng dòng ngay lúc đọc cho tới khi `COMMIT`:
  ```sql
  SELECT id FROM executions
  WHERE status = 'PENDING' AND (next_retry_at IS NULL OR next_retry_at <= NOW())
  ORDER BY created_at ASC
  LIMIT 1
  FOR UPDATE SKIP LOCKED;
  ```
- **Phù hợp:** Xung đột cao — nhiều Worker cùng tranh nhau nhận job `PENDING` mà không xử lý trùng.

---

## 3. Database Migration an toàn

- Luôn quản lý thay đổi schema bằng **migration file có version** (Prisma Migrate), không sửa tay trực tiếp trên DB Production.
- Với thay đổi phá vỡ (đổi tên/xóa cột), áp dụng **Expand & Contract**:
  1. **Expand:** Thêm cột mới (nullable), code ghi cả cột cũ và mới.
  2. **Backfill:** Chuyển dữ liệu cũ sang cột mới theo từng batch.
  3. **Switch:** Code chuyển sang đọc từ cột mới.
  4. **Contract:** Xóa cột cũ ở lần deploy sau.

---

## 4. Ghi nhớ nhanh

- [ ] Composite Index: đặt cột `=` trước, cột range / `ORDER BY` sau (Leftmost Prefix).
- [ ] Partial Index cho tập nhỏ hay truy vấn (`PENDING`, `is_active = true`, `deleted_at IS NULL`).
- [ ] Optimistic Locking (`lock_version` + `WHERE status = ...`) cho ít xung đột; Pessimistic Locking (`FOR UPDATE SKIP LOCKED`) cho Worker lấy job.
- [ ] Không chạy migration destructive trực tiếp trên Production; dùng Expand & Contract.

## Thuật ngữ

`B-Tree Index` · `Composite Index` · `Leftmost Prefix` · `Partial Index` · `Optimistic Locking` · `Pessimistic Locking` · `Lost Update` · `MVCC` · `Expand & Contract Migration`

## Deliverables
- `docs/database/schema.md`
- `docs/database/indexing-strategy.md`
- `docs/database/migration-strategy.md`
