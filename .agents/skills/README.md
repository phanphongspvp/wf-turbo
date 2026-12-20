# Project skills (wf-turbo)

Quy trình làm việc cho agent (opencode, Claude Code qua symlink `.claude/skills`, agent khác đọc theo AGENTS.md §4):
- Chuyển thể từ [obra/superpowers](https://github.com/obra/superpowers) cho wf-turbo (tiếng Việt, bám AGENTS.md, ADR và lệnh kiểm chứng của repo).
- Cài nguyên bản từ [DietrichGebert/ponytail](https://github.com/DietrichGebert/ponytail) (MIT) cho chế độ lazy senior dev, review, audit, debt, gain, help và task-to-pr. Thứ tự dùng xem AGENTS.md §4.

| Skill | Nguồn |
|---|---|
| `brainstorming` | superpowers — brainstorming (spec → `docs/plans/` hoặc ADR) |
| `writing-plans` | superpowers — writing-plans |
| `executing-plans` | superpowers — executing-plans (commit trên main, không worktree) |
| `test-driven-development` | superpowers — test-driven-development |
| `systematic-debugging` | superpowers — systematic-debugging |
| `verification-before-completion` | superpowers — verification-before-completion |
| `requesting-code-review` | superpowers — requesting-code-review + receiving-code-review |
| `ponytail` | ponytail — lazy senior dev mode (lite/full/ultra) |
| `ponytail-review` | ponytail — review thay đổi |
| `ponytail-audit` | ponytail — audit toàn repo |
| `ponytail-debt` | ponytail — liệt kê `shortcut:` |
| `ponytail-gain` | ponytail — scoreboard lợi ích |
| `ponytail-help` | ponytail — tham chiếu nhanh |
| `ponytail-task-to-pr` | ponytail — task → PR kèm review loop |

Không chuyển thể: `using-git-worktrees`, `finishing-a-development-branch` (repo commit thẳng trên main),
`subagent-driven-development`, `dispatching-parallel-agents`, `writing-skills`, `diagnosing-superpowers`.

---

Nội dung gốc: MIT License, Copyright (c) 2025 Jesse Vincent.
Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files, to deal in the Software without restriction, subject to including the above copyright
notice and this permission notice in all copies or substantial portions of the Software. THE SOFTWARE IS
PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.

Ponytail skills: MIT License, Copyright (c) 2026 DietrichGebert — https://github.com/DietrichGebert/ponytail
