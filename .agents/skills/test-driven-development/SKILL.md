---
name: test-driven-development
description: Dùng khi implement bất kỳ tính năng hoặc bugfix nào trong wf-turbo, TRƯỚC khi viết code production — viết test Vitest fail trước, thấy nó fail, rồi mới viết code tối thiểu. Use when implementing any feature or bugfix, before writing implementation code.
---

# Test-Driven Development

> Chuyển thể từ `superpowers:test-driven-development` (obra/superpowers, MIT) cho wf-turbo.

**Luật sắt:** KHÔNG CÓ CODE PRODUCTION NÀO KHÔNG CÓ TEST FAIL TRƯỚC.
Không thấy test fail thì không biết nó có test đúng thứ cần test không.

Ngoại lệ (phải hỏi developer): spike vứt đi, code generate (Prisma client), file cấu hình.

## Chu trình RED → GREEN → REFACTOR

1. **RED** — một test nhỏ cho một hành vi, tên mô tả hành vi.
2. **Xác nhận RED** (bắt buộc): `npx vitest run <file>` → test *fail* (không phải lỗi import/typo), đúng lý do: tính năng chưa có.
   Test pass ngay → đang test hành vi có sẵn, sửa test.
3. **GREEN** — code tối thiểu để pass. Không thêm option/tham số "cho sau này".
4. **Xác nhận GREEN** (bắt buộc): file đó pass **và** `npm test` toàn bộ vẫn xanh. Test đỏ khác (kể cả không do mình) → nêu tên trong báo cáo.
5. **REFACTOR** — chỉ khi xanh; giữ xanh; không thêm hành vi.

Lỡ viết code trước? Xoá đi, viết lại từ test. Không giữ làm "tham khảo".

## Chọn tầng test trong wf-turbo

| Thay đổi | Test |
|---|---|
| Business rule (trạng thái, retry, điều kiện) | Unit test ở `execution/domain/*.test.ts` — TS thuần, không DB, không mock Prisma |
| Use case / điều phối | `application/*.test.ts` với fake repository (port), không mock nội bộ |
| SQL, lock, `FOR UPDATE SKIP LOCKED`, migration, transaction | `*.integration.test.ts` với PostgreSQL thật (docker compose) |
| HTTP: status, error shape `{ error: { code, message, requestId } }`, 202 PENDING | Route test qua `app.inject` |
| Bug | Test tái hiện bug **trước**, thấy fail, rồi sửa |

Vitest chạy tuần tự từng file (`fileParallelism: false`) vì integration test dùng chung DB — đừng đổi.

## Test tốt

- Một hành vi mỗi test; tên có chữ "và" → tách.
- Assert hành vi thật, không assert mock đã được gọi.
- Trước khi viết, nêu được: "thay đổi production nào sẽ làm test này fail?"
- Không thêm method chỉ-dùng-cho-test vào class production.
- Lỗi hồi quy: kiểm chứng đỏ-xanh — revert fix → test phải fail → khôi phục → pass.

## Red flags → dừng, làm lại

"Đơn giản quá không cần test" · "test sau" · "đã test tay rồi" · test pass ngay lần đầu ·
"giữ code làm tham khảo" · "TDD giáo điều, mình thực dụng".

## Checklist trước khi coi là xong

- [ ] Mỗi hàm/hành vi mới có test
- [ ] Đã thấy từng test fail đúng lý do
- [ ] Code tối thiểu để pass
- [ ] `npm test` toàn bộ xanh, output sạch
- [ ] Edge case & nhánh lỗi được phủ
