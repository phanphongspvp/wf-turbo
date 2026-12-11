---
name: requesting-code-review
description: Dùng sau khi hoàn thành một plan/tính năng lớn hoặc sửa bug phức tạp, trước khi bàn giao — nhờ reviewer độc lập soát dải commit theo AGENTS.md; và khi NHẬN feedback review — kiểm chứng trước khi sửa, không đồng ý cho có. Use when completing major work, and when receiving review feedback.
---

# Code Review — yêu cầu và tiếp nhận

> Chuyển thể từ `superpowers:requesting-code-review` + `receiving-code-review` (obra/superpowers, MIT) cho wf-turbo.

## Yêu cầu review

**Bắt buộc:** cuối mỗi plan; sau tính năng lớn; sau bug phức tạp. **Nên:** khi bế tắc, trước refactor lớn.

1. Lấy dải commit: `BASE=$(git rev-parse <commit trước plan>)`, `HEAD=$(git rev-parse HEAD)`.
2. Dispatch một subagent reviewer mới (không đưa lịch sử phiên — chỉ ngữ cảnh cần thiết):
   - Mô tả ngắn đã build gì; đường dẫn design/ADR/plan; `BASE..HEAD`.
   - Yêu cầu soát theo AGENTS.md §3: ranh giới module (`index.ts`, không query bảng module khác, không vòng);
     `execution/domain/` TS thuần; business rule nằm trong domain; error shape & không lộ lỗi 5xx;
     202 + `PENDING` cho execution; migration không `ON DELETE CASCADE` vào lịch sử; test có phủ Review Focus.
   - Kết quả phân loại: **Critical / Important / Minor**, mỗi mục có `file:line` và kịch bản lỗi cụ thể.
3. Xử lý: Critical sửa ngay; Important sửa trước khi bàn giao; Minor ghi lại (GOALS / `.tech-debt.json` manual) nếu không sửa.

Có thể dùng `/code-review` có sẵn của Claude Code thay cho bước 2.

## Tiếp nhận feedback (từ reviewer hay developer)

```
ĐỌC hết → HIỂU (nhắc lại yêu cầu bằng lời mình) → KIỂM CHỨNG với code thật
→ ĐÁNH GIÁ có đúng cho repo này không → TRẢ LỜI kỹ thuật hoặc phản biện có lý do → SỬA từng mục, test từng mục
```

- Không "Anh nói hoàn toàn đúng!", "Góp ý tuyệt vời!" — nhắc lại yêu cầu kỹ thuật hoặc bắt tay làm.
- Có mục chưa rõ → **dừng**, hỏi hết các mục chưa rõ trước khi sửa mục nào (các mục có thể liên quan nhau).
- Góp ý từ reviewer/agent: hoài nghi nhưng kiểm tra kỹ. Phản biện khi: làm hỏng chức năng có sẵn, thiếu ngữ cảnh,
  vi phạm YAGNI (`rg` xem có ai dùng không), trái ADR đã chốt.
- Góp ý mâu thuẫn quyết định trước đó của developer → dừng, hỏi developer.
- Thứ tự sửa: chặn/bảo mật → sửa đơn giản → refactor/logic phức tạp. Kiểm chứng không hồi quy sau mỗi mục.
