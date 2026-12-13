# Phase 4 — Bài 1: Workflow Engine

## 1. Engine là gì

Engine là phần nhận **definition** (dữ liệu) và biến nó thành **chuỗi hành động có trạng thái**. Ba câu hỏi thiết kế:

1. Bước nào chạy tiếp? → cần biểu diễn phụ thuộc.
2. Kết quả bước trước dùng thế nào? → cần **execution context**.
3. Chạy dở thì lưu gì để phục hồi? → cần **checkpoint/resume**.

Cách biểu diễn phổ biến:

| Cách | Mô tả | Ưu | Nhược |
|---|---|---|---|
| Danh sách tuần tự | `steps[0] → [1] → [2]` | Rất đơn giản | Không rẽ nhánh, không song song |
| Danh sách có con trỏ | Mỗi bước trỏ `nextStepKey` (hoặc 2 nhánh) | Rẽ nhánh được, vẫn dễ đọc | Chỉ một đường chạy, không fan-out |
| **DAG đầy đủ** | Mỗi node khai báo `dependsOn[]`, engine tìm node đủ điều kiện | Song song, fan-in, đúng bản chất workflow | Cần scheduler node, join, xử lý lỗi nhánh phức tạp |

DAG (Directed Acyclic Graph) khác danh sách ở chỗ **quan hệ phụ thuộc là dữ liệu**, không phải thứ tự mảng. Node đủ điều kiện chạy khi mọi dependency đã `SUCCEEDED`; nhiều node có thể chạy đồng thời.

## 2. Dự án đang ở đâu

`src/modules/execution/domain/workflow-runner.ts` triển khai **danh sách có con trỏ**, không phải DAG đầy đủ:

- Bắt đầu `snapshot.steps[0]`, map `stepKey → step` một lần.
- `http`/`delay` đi tiếp `nextStepKey`; `condition` chọn `onTrueStepKey` hoặc `onFalseStepKey` theo `evaluateCondition`.
- Mỗi lần chạy chỉ đi **một nhánh**; bước ở nhánh còn lại không có dòng `execution_steps` (không phải `SKIPPED`).
- Không có khái niệm "nhiều node cùng đủ điều kiện" ⇒ không có fan-out/fan-in, không cần join.

Đây là lựa chọn hợp lý cho V1: đủ cho automation tuyến tính + if/else, đổi lại không mô hình hóa được workflow song song.

## 3. Execution context và output

- Runner giữ `outputs: Record<stepKey, unknown>` trong bộ nhớ suốt lượt chạy.
- Output theo loại bước: `http` → `{ status, body }`; `condition` → `{ matched, branch }`; `delay` → `{ delayedMs }`.
- Condition đọc context qua dot-path: `field: "steps.check_http.status"` (xem `condition-evaluator.ts`). Context truyền vào là `{ steps: outputs }`, nên `steps.<stepKey>.<field>` ánh xạ trực tiếp.
- `execution_steps.output` lưu output từng bước để UI xem lại; nhưng runner **không đọc lại** output từ DB khi chạy — context chỉ tồn tại trong RAM.

Hệ quả quan trọng: nếu worker chết giữa chừng, output đã ghi vào DB **không đủ** để chạy tiếp, vì không có cấu trúc "bước nào đã xong thuộc nhánh nào".

## 4. Snapshot và versioning

- `executions.workflow_snapshot` là bản chụp đầy đủ tại thời điểm trigger, kèm `workflowVersion`.
- Sửa workflow làm tăng `version` và thay `workflow_steps`, nhưng execution đang chạy/đã chạy vẫn dùng snapshot cũ.
- Retry tạo execution mới với **snapshot của execution gốc** (`execution.use-cases.ts`), nên kết quả tái lập được kể cả khi definition đã đổi.

## 5. Giới hạn 100 bước và hủy hợp tác

- Hai lớp giới hạn: Zod `steps.max(100)` khi tạo/sửa; `MAX_STEPS_PER_RUN = 100` trong runner khi chạy. Lớp thứ hai chặn cả snapshot cũ hoặc definition lách validation, và biến "vòng lặp vô hạn" thành lỗi rõ ràng (`retryable: false`).
- `run(snapshot, hook, signal)` kiểm tra `signal.aborted` trước mỗi bước, truyền signal xuống HTTP client và `clock.sleep`. Nhờ vậy hủy/REPLACE/mất lease cắt được cả request đang bay lẫn bước delay dài.
- Khi abort: runner đóng đúng bước đang dở qua `onStepAborted`, không ghi kết quả cuối; use-case không gọi `markFinished`.

## 6. Phần CHƯA làm (việc tiếp theo)

| Việc | Hiện trạng | Hướng làm |
|---|---|---|
| Resume giữa chừng | ❌ Retry tạo execution mới và chạy lại từ `steps[0]` | Lưu output + nhánh đã chọn; khởi động lại từ bước `FAILED`/`RUNNING`, bỏ qua bước đã `SUCCEEDED` |
| DAG nhiều nhánh song song | ❌ Chỉ một successor mỗi bước | Thêm `dependsOn[]`, hàng đợi node đủ điều kiện, join policy |
| Fan-in / xử lý lỗi nhánh | ❌ Không có | Định nghĩa "chạy tiếp khi một nhánh lỗi" hay "fail toàn bộ" |
| Giới hạn theo thời gian | ⚠️ Chỉ timeout từng bước HTTP và lease | Thêm deadline toàn execution |
| `SKIPPED` cho nhánh không chọn | ❌ Không ghi dòng nào | Ghi `SKIPPED` nếu UI cần hiển thị đủ cây |

## 7. Đánh đổi và câu hỏi mở

- **Resume vs at-least-once:** resume giảm việc chạy lặp nhưng phải tin output đã lưu; nếu bước có tác dụng phụ, chạy lại vẫn có thể lặp. Resume không thay thế idempotency.
- **DAG vs danh sách:** DAG là mô hình tổng quát nhưng chi phí triển khai/tư duy cao hơn nhiều. Chỉ nên chuyển khi có yêu cầu thật về song song.
- Câu hỏi: một bước condition nên có bao nhiêu nhánh? `switch` nhiều nhánh hay chỉ true/false? Có cần cho phép chạy lại chỉ một bước (replay) không? Snapshot có nên đánh số schema để migrate về sau?

## Ghi nhớ nhanh

- [ ] Danh sách tuần tự ≠ DAG: DAG biểu diễn phụ thuộc bằng dữ liệu, cho phép song song.
- [ ] Runner hiện tại là danh sách có con trỏ, một nhánh mỗi lần chạy.
- [ ] Context là `{ steps: { <stepKey>: output } }`, chỉ nằm trong RAM.
- [ ] Snapshot bảo vệ execution khỏi thay đổi definition.
- [ ] Giới hạn 100 bước có ở cả Zod và runner; hủy là cooperative qua `AbortSignal`.
- [ ] Chưa có resume, chưa có DAG song song — đây là việc của Phase 4A tiếp theo.

## Thuật ngữ

`Workflow Engine` · `DAG` · `Node-based Execution` · `Fan-out / Fan-in` · `Execution Context` · `Snapshot` · `Resume` · `Cooperative Cancellation` · `AbortSignal`
