---
name: verification-before-completion
description: Dùng ngay TRƯỚC khi nói việc đã xong/đã sửa/đã pass, trước khi commit hoặc chuyển task — chạy lại đủ lệnh kiểm chứng của wf-turbo và đọc output; bằng chứng trước, khẳng định sau. Use before claiming work is complete, fixed, or passing, and before committing.
---

# Verification Before Completion

> Chuyển thể từ `superpowers:verification-before-completion` (obra/superpowers, MIT) cho wf-turbo.

**Luật sắt:** KHÔNG KHẲNG ĐỊNH HOÀN THÀNH KHI CHƯA CÓ BẰNG CHỨNG MỚI CHẠY.
Chưa chạy lệnh trong lượt này thì không được nói nó pass.

## Cổng kiểm chứng của repo (AGENTS.md §2)

```bash
npm run build           # tsc --noEmit, exit 0
npm run lint            # oxlint, 0 error
npm run debt:check      # warning không tăng so với .oxlint-baseline
npm run techdebt:check  # không luật nào trong .tech-debt.json tăng
npm test                # vitest, 0 failed (integration cần PostgreSQL đang chạy)
```

Đổi `prisma/schema.prisma` → thêm: migration đã sinh trong `prisma/migrations/` và `npm run db:generate` không lỗi.
Đổi hành vi API → `docs/api/openapi.yaml` / `features.md` đã cập nhật.

## Quy trình

1. **Xác định**: lệnh nào chứng minh điều mình sắp nói?
2. **Chạy**: đủ lệnh, mới, không dùng kết quả cũ.
3. **Đọc**: toàn bộ output, exit code, số test fail/skip.
4. **Đối chiếu**: output có xác nhận điều định nói không?
   - Không → nói đúng trạng thái thật, kèm bằng chứng.
   - Có → nói kết quả, kèm bằng chứng (vd: "`npm test`: 62 passed, 0 failed").

## Không đủ làm bằng chứng

| Khẳng định | Cần | Không đủ |
|---|---|---|
| Test pass | `npm test` 0 failed | Chỉ chạy 1 file, lần chạy trước |
| Build ok | `npm run build` exit 0 | Lint pass |
| Bug đã sửa | Test tái hiện triệu chứng gốc giờ pass | "Code đã đổi" |
| Test hồi quy hiệu lực | Đỏ-xanh: revert fix → fail → khôi phục → pass | Test pass một lần |
| Subagent làm xong | `git diff` cho thấy thay đổi đúng | Báo cáo "success" của agent |
| Đạt yêu cầu | Đọc lại design/plan, tick từng acceptance criteria | "Test xanh rồi" |

## Red flags

Dùng "chắc là", "có lẽ", "đáng lẽ phải chạy" · reo "Xong!", "Hoàn hảo!" trước khi chạy lệnh ·
sắp commit mà chưa chạy đủ 5 lệnh · tin báo cáo của agent · "lần này thôi".

Bị chặn không chạy được (vd: DB không lên)? Nói rõ bước nào chưa kiểm chứng — không im lặng bỏ qua.
