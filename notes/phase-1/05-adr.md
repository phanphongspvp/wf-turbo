# Phase 1 — Bài 5: Architecture Decision Record (ADR)

## 1. ADR là gì và giải quyết vấn đề gì?

- Code và sơ đồ chỉ cho biết **hệ thống đang làm gì (What)**, không cho biết **vì sao hồi đó chọn cách này (Why)**.
- **ADR** là tài liệu ngắn (~1 trang) ghi lại **một quyết định kiến trúc quan trọng** tại thời điểm ra quyết định: bối cảnh, các phương án đã cân nhắc, lý do chọn, đánh đổi và khi nào cần xem lại.
- Giúp tránh việc 6 tháng sau quay lại tự hỏi *"sao hồi đó không dùng Redis / Microservices?"* rồi vô tình lặp lại sai lầm cũ.

---

## 2. Hai quy tắc vàng

1. **Chỉ viết cho quyết định khó đảo ngược / ảnh hưởng rộng:** kiểu kiến trúc, chọn DB, cơ chế queue, chiến lược Auth, cách giao tiếp xuyên module. Không viết cho chuyện nhỏ dễ đổi (format ngày tháng, đặt tên biến).
2. **Bất biến (Append-only):** ADR đã `Accepted` thì **không xóa, không sửa quyết định cũ**. Khi sau này đổi hướng (vd: V2 chuyển queue sang Redis + BullMQ), ta viết ADR mới và đổi trạng thái ADR cũ thành `Superseded by ADR-xxx`. Nhờ vậy lịch sử tư duy kiến trúc còn nguyên vẹn.

---

## 3. Cấu trúc chuẩn một file ADR

| Mục | Nội dung |
|---|---|
| **Metadata** | Số thứ tự (`001`), ngày, trạng thái (`Proposed` / `Accepted` / `Superseded`) |
| **1. Context** | Ràng buộc thực tế tại thời điểm chọn (nhân lực, tải, hạ tầng, mục tiêu) |
| **2. Options Considered** | 2–3 phương án kèm ưu/nhược ngắn |
| **3. Decision** | Chọn phương án nào và lý do cốt lõi |
| **4. Consequences** | Tích cực (được gì), Tiêu cực / Rủi ro (cái giá phải trả) + biện pháp kiểm soát |
| **5. Revisit Trigger** | Dấu hiệu cụ thể khiến quyết định này không còn đúng và cần viết ADR mới |

---

## 4. Điểm rút ra khi thực hành `ADR-001`

| Nhầm lẫn thường gặp | Cách hiểu đúng |
|---|---|
| Ghi chủ đề chung chung ("kỹ thuật, nghiệp vụ, techstack") vào Context | Context phải là **ràng buộc thực tế cụ thể** (1 dev, tải nhỏ, máy chủ nhỏ, ưu tiên ra V1) |
| Chỉ nêu ưu điểm khi nói về Consequences | Phải nhìn thẳng **mặt trái & rủi ro** (dễ thành Big Ball of Mud, chung blast radius) và nêu biện pháp phòng ngừa (lint rule chặn import chéo, tách process Worker) |
| Cho rằng "nghiệp vụ phức tạp → cần tách Microservice" | Nghiệp vụ phức tạp giải quyết bằng **thiết kế code tốt bên trong module** (Clean Architecture). Chỉ tách service vì **scale khác nhau, cô lập lỗi, nhu cầu công nghệ/sandbox, hoặc nhiều team độc lập** |

- Ghi nhớ thêm thuật ngữ **Strangler Fig Pattern:** ưu điểm của Modular Monolith là khi cần tách service, có thể dựng service mới chạy song song với module cũ rồi chuyển dần lưu lượng và thay thế trực tiếp.

---

## 5. Ghi nhớ nhanh

- [ ] ADR ghi lại **Why** (bối cảnh, phương án bị từ chối, đánh đổi), không chỉ **What**.
- [ ] ADR là append-only: đổi quyết định thì viết ADR mới và đánh dấu bản cũ `Superseded`.
- [ ] Context phải nêu ràng buộc thực tế; Consequences phải nêu cả rủi ro lẫn cách giảm thiểu.
- [ ] Luôn có mục **Revisit Trigger** để biết khi nào cần đổi kiến trúc.

## Thuật ngữ

`ADR (Architecture Decision Record)` · `Append-only / Superseded` · `Trade-off` · `Blast radius` · `Revisit trigger` · `Strangler Fig Pattern`

## Deliverables
- `docs/adr/001-modular-monolith.md`
- `docs/adr/002-database-choice.md`
