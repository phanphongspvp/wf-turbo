# Project skills (wf-turbo)

Quy trình làm việc cho agent (opencode, Claude Code qua symlink `.claude/skills`, agent khác đọc theo AGENTS.md §4), chuyển thể từ [obra/superpowers](https://github.com/obra/superpowers)
cho wf-turbo (tiếng Việt, bám AGENTS.md, ADR và lệnh kiểm chứng của repo). Thứ tự dùng xem AGENTS.md §4.

| Skill | Nguồn superpowers |
|---|---|
| `brainstorming` | brainstorming (spec → `docs/plans/` hoặc ADR) |
| `writing-plans` | writing-plans |
| `executing-plans` | executing-plans (commit trên main, không worktree) |
| `test-driven-development` | test-driven-development |
| `systematic-debugging` | systematic-debugging |
| `verification-before-completion` | verification-before-completion |
| `requesting-code-review` | requesting-code-review + receiving-code-review |

Không chuyển thể: `using-git-worktrees`, `finishing-a-development-branch` (repo commit thẳng trên main),
`subagent-driven-development`, `dispatching-parallel-agents`, `writing-skills`, `diagnosing-superpowers`.

---

Nội dung gốc: MIT License, Copyright (c) 2025 Jesse Vincent.
Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files, to deal in the Software without restriction, subject to including the above copyright
notice and this permission notice in all copies or substantial portions of the Software. THE SOFTWARE IS
PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.
