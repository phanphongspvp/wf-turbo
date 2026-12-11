---
name: executing-plans
description: Dùng khi thực thi một implementation plan đã được duyệt trong docs/plans/ — làm tuần tự từng task theo TDD, kiểm chứng và commit trên main, dừng lại khi plan sai hoặc bị chặn. Use when executing an approved implementation plan.
---

# Executing Plans

> Chuyển thể từ `superpowers:executing-plans` (obra/superpowers, MIT) cho wf-turbo.

## Trước khi bắt đầu

1. Đọc toàn bộ plan **và** design/ADR mà plan trỏ tới.
2. Review phản biện: thấy mâu thuẫn, thiếu, hay vi phạm AGENTS.md §3 → báo developer **trước** khi code.
3. `git status` sạch, đang ở `main` (repo này commit thẳng trên main, không dùng feature branch/worktree).
4. Chạy `npm test` một lần để có baseline. Test đỏ có sẵn → báo, không tự sửa lẫn vào.

## Mỗi task

1. Làm đúng các bước trong plan, theo skill `test-driven-development` (thấy test FAIL trước khi viết code).
2. Chỉ sửa trong phạm vi task — không "tiện tay" refactor.
3. Hết task: chạy test của task + `npm run build`; đánh dấu `- [x]` trong plan.
4. Commit theo kiểu repo: `feat|fix|test|docs|harden|chore: <mô tả> (#<mục GOALS nếu có>)`.

## Khi nào phải DỪNG và hỏi

- Plan sai với code thực tế (signature, bảng, file không tồn tại).
- Một bước buộc phải vi phạm ADR hoặc quy ước cốt lõi.
- Test fail không rõ lý do → chuyển sang `systematic-debugging`, không đoán.
- Phát hiện cần quyết định kiến trúc mới → quay lại `brainstorming` / ADR.

Không âm thầm lệch khỏi plan. Lệch có lý do → ghi chú vào plan và báo.

## Kết thúc

1. Chạy `verification-before-completion` (đủ 5 lệnh của repo).
2. Dùng `requesting-code-review` cho toàn bộ dải commit của plan.
3. Cập nhật docs liên quan (`docs/api/openapi.yaml`, `docs/api/features.md`, `docs/database/*`, trạng thái ADR) nếu hành vi đổi.
4. Báo developer: đã làm gì, bằng chứng kiểm chứng, phần chưa đạt/rủi ro còn lại.
