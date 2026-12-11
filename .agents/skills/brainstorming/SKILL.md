---
name: brainstorming
description: Dùng TRƯỚC mọi việc tạo mới hoặc đổi hành vi trong wf-turbo — thêm tính năng, endpoint, bảng, module, đổi luồng job/worker, hay bắt đầu một bài trong roadmap. Làm rõ "muốn gì, vì sao" và chốt design (hoặc ADR) trước khi viết code. Use before any feature, behavior change, or new design.
---

# Brainstorming — chốt thiết kế trước khi code

> Chuyển thể từ `superpowers:brainstorming` (obra/superpowers, MIT) cho wf-turbo.

Developer sở hữu Requirement, Architecture, Trade-offs và Acceptance Criteria (AGENTS.md §1).
Agent dễ build theo điều *mình tưởng* developer muốn. Skill này để tìm ra điều họ thực sự muốn và vì sao.

## Bước 0: Mình đã biết gì?

- **Yêu cầu đã đủ** (vd: "đổi message lỗi X thành Y"): làm luôn, nói rõ đã làm gì. Skill kết thúc.
- **Còn thiếu điều quan trọng**: bắt đầu hội thoại theo các bước dưới.

## Đọc trước khi hỏi

Đọc phần liên quan trước tin nhắn đầu tiên: `docs/roadmap/`, `docs/adr/`, `docs/api/`, `docs/database/`,
module bị ảnh hưởng trong `src/modules/`. Không hỏi điều repo đã trả lời. Không mở lại quyết định đã chốt trong ADR.

## Hội thoại

- **Một câu hỏi mỗi lần**, chỉ hỏi khi câu trả lời làm thay đổi thứ được build.
- Chưa biết *vì sao* → hỏi mở, không kèm đáp án gợi ý.
- Đã biết vì sao, còn quyết định có thể liệt kê → phác từng phương án, trade-off, và phương án mình chọn.
- Điều mình tự điền → nói ra như đề xuất kèm lý do, để developer có thể bác.
- Hỏi phản biện kiểu đồng nghiệp: dựa trên câu trả lời trước hoặc điều vừa tìm thấy
  (vd: "Worker bị SIGKILL giữa chừng thì job đang RUNNING sẽ thế nào — reaper hay retry?").
- Vùng cần phủ (không đọc như checklist): mục tiêu, non-goals, ràng buộc (ADR-001/002, error convention),
  tình trạng hiện tại, tiêu chí thành công có thể kiểm chứng.

## Đưa ra phương án

Khi đã hiểu muốn gì: một tin nhắn riêng, 2–3 phương án thật (đã loại phương án vi phạm ADR hoặc làm ngược mục tiêu),
mỗi phương án có trade-off, đề xuất một và nói vì sao. Chờ developer chọn.

## Kích thước & nơi ghi

| Loại | Ghi vào đâu |
|---|---|
| Thay đổi nhỏ | Design ngắn ngay trong hội thoại (vài dòng mỗi mục) |
| Tính năng / bài roadmap | `docs/plans/YYYY-MM-DD-<topic>-design.md` |
| Có quyết định kiến trúc (queue, lock, schema lớn, hạ tầng mới, đổi ranh giới module) | ADR mới `docs/adr/NNN-<topic>.md`, trạng thái `Proposed`, theo khuôn ADR hiện có (Context / Options Considered / Decision / Consequences). ADR là append-only: không sửa ADR cũ, viết ADR mới thay thế |

Design doc gồm: mục đích & lý do · goals / non-goals · ràng buộc · các phương án và phương án đã chọn ·
acceptance criteria kiểm chứng được · phần để lại cho người implement.

<HARD-GATE>
Không viết code, migration, cài dependency trước khi developer duyệt design (hoặc ADR chuyển sang Accepted).
Đọc và khám phá code thì được. Sau khi duyệt → dùng skill `writing-plans`.
Ngoại lệ: developer nói "làm luôn" / không muốn hỏi → nêu các lựa chọn kỹ thuật quan trọng trong một dòng rồi làm.
</HARD-GATE>

## Red flags

| Ý nghĩ | Thực tế |
|---|---|
| "Đưa menu đáp án cho nhanh" | Đáp án gợi ý dẫn dắt. Để họ mô tả trước. |
| "Điền mặc định hợp lý" | Được, nhưng phải nói ra. Mặc định không nói thì không ai bác được. |
| "Họ nói 'ok' với ý tưởng" | Chỉ là duyệt phần đã thấy. Design chưa viết thì chưa được duyệt. |
| "Thêm Redis cho chuẩn production" | Vi phạm ADR-002 khi chưa có ADR mới. |
