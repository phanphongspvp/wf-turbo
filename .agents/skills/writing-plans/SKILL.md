---
name: writing-plans
description: Dùng khi đã có design/ADR được duyệt hoặc yêu cầu rõ cho việc nhiều bước, TRƯỚC khi sửa code — viết implementation plan chia task nhỏ, có file, interface, test và lệnh kiểm chứng. Use when you have an approved spec for a multi-step task, before touching code.
---

# Writing Plans

> Chuyển thể từ `superpowers:writing-plans` (obra/superpowers, MIT) cho wf-turbo.

Viết plan cho một engineer viết TypeScript tốt nhưng chưa thấy repo này và chưa đọc design.
Họ không biết điều *mình* đã quyết: file nào, tên/signature nào, giá trị nào từ design, test nào chứng minh task.
Ghi lại đúng những điều đó. DRY. YAGNI. TDD. Commit thường xuyên.

**Lưu ở:** `docs/plans/YYYY-MM-DD-<feature>-plan.md` (cạnh file design).

## Trước khi chia task

- Design chứa nhiều hệ con độc lập → tách thành nhiều plan, mỗi plan ra phần mềm chạy được, test được.
- Liệt kê file sẽ tạo/sửa và trách nhiệm từng file. Bám cấu trúc hiện có:
  `src/modules/<name>/` (public qua `index.ts`), `execution/{domain,application,infrastructure,http}`,
  test đặt cạnh code (`*.test.ts`, `*.integration.test.ts`), migration qua `prisma/migrations/`.
- Task = đơn vị nhỏ nhất có chu trình test riêng và đáng một lần review. Gộp setup/config/docs vào task cần chúng.

## Header bắt buộc

```markdown
# <Tên tính năng> — Implementation Plan

> Thực thi bằng skill `executing-plans`. Bước dùng checkbox `- [ ]`.

**Goal:** <một câu>
**Design/ADR:** <đường dẫn>
**Architecture:** <2–3 câu>

## Global Constraints
<ràng buộc toàn dự án, mỗi dòng một ý, giá trị chép nguyên từ design/ADR — vd: domain/ không import @prisma/client;
lỗi theo docs/api/error-convention.md; không ON DELETE CASCADE vào executions/execution_logs>

## Review Focus
<tối đa 5 input/điều kiện mà design ngụ ý nhưng chưa task nào test, có khả năng gây lỗi nhất
(vd: 2 worker claim cùng job, SIGTERM giữa step, payload rỗng). Mỗi dòng phải có test ở task sở hữu code đó.>
---
```

## Khuôn một task

````markdown
### Task N: <thành phần>

**Files:**
- Create: `src/modules/x/y.ts`
- Modify: `src/modules/x/index.ts`
- Test: `src/modules/x/y.test.ts`

**Interfaces:**
- Consumes: <signature lấy từ task trước>
- Produces: <tên hàm, tham số, kiểu trả về mà task sau dùng>

- [ ] **Step 1: Viết test fail** — tên test + assertion (code), dùng đúng giá trị trong design
- [ ] **Step 2: Chạy, xác nhận FAIL** — `npx vitest run src/modules/x/y.test.ts` → mong đợi: FAIL vì <lý do>
- [ ] **Step 3: Implement `fn(a: A): B` trong `src/modules/x/y.ts`** — một dòng về cách làm nếu có lựa chọn
- [ ] **Step 4: Chạy, xác nhận PASS** — cùng lệnh → PASS
- [ ] **Step 5: Commit** — `git commit -m "feat: ..."` (trên main)
````

Migration là một bước riêng: sửa `prisma/schema.prisma` → `npm run db:migrate -- --name <ten>` → kiểm tra SQL sinh ra.

## Một bước chứa gì

Một bước xong khi người implement chỉ có thể viết đúng một thứ hợp lý từ nó:
- Bước test: tên test + assertion dạng code.
- Bước code: signature chính xác + file + giá trị design chốt. Thân hàm chỉ khi signature/test không quyết định được thuật toán.
- Bước kiểm chứng: lệnh + output nghĩa là pass.

Cấm: "TBD", "xử lý edge case", "thêm validation phù hợp", "viết test cho phần trên", kiểu/hàm không task nào định nghĩa.
Plan dài hơn code nó mô tả = đã viết code thay vì plan.

## Tự review (tự làm, không dispatch)

1. **Phủ design:** mỗi yêu cầu / acceptance criteria trỏ được tới một task?
2. **Quét bước:** bước nào mơ hồ hoặc chép nguyên code thừa?
3. **Nhất quán kiểu:** tên/signature ở task sau khớp task trước?
4. **Review Focus:** mỗi dòng đã có test trong task sở hữu?
5. **Ranh giới:** có task nào import nội bộ module khác, query bảng module khác, hay đặt business rule ở route?

Sửa luôn, không cần review lại.

## Bàn giao

"Plan đã lưu ở `docs/plans/<file>.md`. Nhờ anh/chị review xem đã đúng ý chưa." — chờ duyệt rồi mới dùng `executing-plans`.
