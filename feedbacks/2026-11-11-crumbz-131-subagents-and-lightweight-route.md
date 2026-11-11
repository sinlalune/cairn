---
type: Cairn Feedback
title: Crumbz multi-path audit (131 subagents across CP-062..CP-069) — control-plane I/O ratio and a true 1-PR lightweight route for 1.3
timestamp: 2026-11-11T11:30:00Z
tags: [feedback, cairn, crumbz, pi, subagents, lightweight-route, trace-analysis]
---

# Crumbz multi-path audit (131 subagents across CP-062..CP-069) — control-plane I/O ratio and a true 1-PR lightweight route for 1.3

Written from the Pi multi-agent session traces of Crumbz (`CP-RADAR-PITCH-062`, `CP-AI-ADVICE-RESEARCH-064`, `CP-UI-OPEN-065`, `CP-AI-PREP-066`, `CP-MOBILE-COMPOSITION-067`, `CP-COMPOSITION-HIERARCHY-068`, `CP-VALUE-SIGNAL-069` on Cairn 1.2.0 `d6183c0`), 2026-11-09 → 2026-11-11, at the owner's request, under ADR-028.

## Context & trace provenance

Following the single-path `CP-UI-FINETUNING-061` lab note (`./2026-11-05-crumbz-cp-ui-finetuning-061-orchestration-lab.md`), Crumbz ran seven parallel and sequential paths across two days using `@earendil-works/pi-coding-agent` v1.5.1 with independent background subagents (`background: true`), a live 6-line Cairn Cockpit Dock TUI, `ask_orchestrator` pause/resume over RPC, and warm-standby subagent sessions (`🔥 1 warm`).

All raw `.jsonl` traces live on disk under `/home/toure/.pi/agent/sessions/` and the full synthesis is in `crumbz/inputs/2026-11-01-cairn-subagents-and-trace-analysis.md` (sections 8–12):

| Trace | Path (under `/home/toure/.pi/agent/sessions/`) | Scope & measured volume |
| :-- | :-- | :-- |
| Parent session `01a1bfa9` | `--home-toure-projects-crumbz--/2026-11-09T09-35-10-194Z_01a1bfa9-5d71-714d-a557-fa018d061a59.jsonl` | **321 parent turns, $43.96** across paths `062`–`069` |
| 131 subagent traces | `subagents/2026-11-09*.jsonl` and `subagents/2026-11-10*.jsonl` | **131 processes, 2,203 turns, 594.2 cumulative minutes (~9 h 54 min), $26.92** (combined total **$70.88**) |
| Parallel pair `01a1c106-ae1f` / `01a1c106-ae20` | `subagents/2026-11-09T15-56-42-912Z_01a1c106-ae1f-….jsonl` & `…913Z_01a1c106-ae20-….jsonl` | Simultaneous doc unit (`064 S02`, 8 min 36 s) and UI/Playwright unit (`062`, with nested review `01a1c10a-e68f` at 4 min 45 s) |

## Empirical distribution of subagent work across 131 runs

Counting every tool call across the 131 subagent `.jsonl` traces (`2026-11-09` and `2026-11-10`) shows where the turns actually go when each micro-iteration runs as a full Cairn work unit:

- **File reads (`read`)**: **887 reads** in `skills/`, `project/`, and `docs/` (**79 %**) vs **237 reads** in `src/` (**21 %**).
- **File writes (`write`/`edit`)**: **212 writes** in Cairn control-plane and doc records (**77 %**) vs **62 writes** in `src/` (**23 %**).
- **Gate & transport commands (`bash`)**: **200 executions** of `cairn-check`, `cairn-active`, `cairn-audit`, and `gh pr`.

### Case study: `CP-MOBILE-COMPOSITION-067` (isolating a pre-existing `main` responsive bug)

To avoid mixing a pre-existing mobile responsive bug on `main` into another feature path, the owner isolated it into its own path `CP-MOBILE-COMPOSITION-067`:

- **Net product diff in `src/`**: `11 files changed, 92 insertions(+), 54 deletions(-)` (**+38 net lines** of JSX/CSS).
- **Cairn records (`project/`, `docs/`)**: `412 insertions(+), 34 deletions(-)` (**10.8× the code volume**).
- **Wall-clock time**: **~2 h 15 min** across registration PR + 6 steps (`S01`–`S06`, including a `supersedes:` scope amendment on `S02` when a sibling component needed a class tweak) + Mode-1/Mode-2 reviews.

## Four protocol frictions and what they ask of Cairn 1.3

### 7. `route: lightweight` in Cairn 1.2.0 enforces the exact same 5-commit, 2-PR ceremony as `route: full`

**Where in the checker**: `tools/cairn-check.mjs` lines `1679–1700` and `2550–2569`.
In Cairn 1.2.0, declaring `route: lightweight` still requires:
1. **PR #1 on `main`** registering `project/coding-paths/CP-<ID>/index.md` + `ACTIVE.md` (waiting for CI/merge before any code branch is allowed),
2. **Unit commit `S01`** (`steps/S01.md` + `cairn-reviewer` + `index.md`),
3. **Administrative commit `A`** (`status: ready`, `subject_commit: C`, `ACTIVE.md`),
4. **PR #2 to `main`** with the `cairn-audit` closing review,
5. **Post-merge `done` commit on `main`** (`status: done` + `ACTIVE.md` + `project/log/`).

The only rule specific to `lightweight` in `tools/cairn-check.mjs:1686` is a restriction: it fails the gate if `unitCount > 1`. Consequently, isolating a 30-line bug fix from `main` pays the full 5-commit / 2-PR ceremony.

**Ask for 1.3**: Make `route: lightweight` a genuinely lightweight **1-branch → 1-PR route** when a fix touches one `area`, needs one unit, and changes no ADR or control-plane contract:
- **Drop pre-registration PR #1 on `main`** (and the concurrent write to `ACTIVE.md` before coding starts),
- **Drop the `steps/S01.md` subfolder and the separate `subject_commit` administrative commit**,
- **Allow 1 branch (`path/<lowercase-id>`) → 1 PR directly to `main`** carrying the code, the test, and the journal entry `project/log/YYYY-MM-DD-cp-<id>.md` (the 3 `cairn-code` lines *what / why least / what not* + verification command/verdict).

### 8. `cairn-open` on `transport.registration: pull-request` when the primary checkout has untracked owner files

**Movement**: `cairn-open` §2 (registration on the remote trunk).
**What happened (Session `01a1bfa9`)**: Because the primary checkout `/home/toure/projects/crumbz` held untracked owner brainstorm/source files (`project/brainstorm/*`, `project/sources/20261109_*.JPG`, `next-env.d.ts`) and `transport.registration` is `pull-request`, `cairn-open` could not switch branches in-place to open registration/abandonment PRs (#163, #164, #165). It therefore created 4 temporary administrative worktrees (`crumbz-ui-restart-admin`, `crumbz-ai-prep-066-admin`, `crumbz-ui-open-065-admin`, `crumbz-ui-restart-draft`) and 3 backup directories in `/home/toure/projects/` without running `git worktree remove` after the PRs merged.

**Ask for 1.3**:
1. In `skills/cairn-open/SKILL.md` and `reference.md`, specify that if the primary checkout is dirty on `pull-request` transport, any temporary registration worktree must be created under `/tmp/cairn-open-admin-<id>` and **removed immediately (`git worktree remove && git worktree prune`)** once the registration PR merges — never left as a sibling directory in `<parent-dir>`.
2. Better yet, allow registering a path on `origin` via plumbing (`git commit-tree` + `git push origin <sha>:refs/heads/register/<id>`) or via Ask 7 (no pre-registration PR for `lightweight` paths) so `cairn-open` never needs to switch branches in the owner's checkout.

### 9. Single-file `writes:` locks in `cairn-open` trigger mid-iteration `supersedes:` churn

**Movement**: `cairn-open` §1 (`writes:` declaration) and `cairn-unit` §1–2.
**What happened (`CP-MOBILE-COMPOSITION-067` `S02`)**: `cairn-open` declared narrow file paths in `writes:`. During mobile layout tuning, adjusting a flex container required touching a sibling component in the same folder, forcing a full `supersedes:` scope amendment (`--scope-digest` + acceptance block) mid-step.

**Ask for 1.3**: Recommend **resilient subtree globs** (`src/components/crumb-trail/**`, `src/app/globals.css`) by default in `skills/cairn-open/SKILL.md` whenever a path targets UI or component composition within an `area`, reserving single-file `writes:` pins for surgical backend/contract fixes.

### 10. `step-record-integrity` vs intermediate WIP commits on an open unit (`066 S01` → `S02`)

**Movement**: `cairn-unit` Movement 6 and `tools/cairn-check.mjs` (`step-record-integrity`).
**What happened (`CP-AI-PREP-066`)**: When an agent pushes an intermediate or interrupted commit on `path/<id>` that already includes `steps/S01.md` and then finishes or amends `steps/S01.md` in a follow-up commit on the same unit, `step-record-integrity` flags `steps/S01.md` as an illegal rewrite of an earlier step record under `pathHistoryPolicy: forbidden`, forcing the writer to open a dummy administrative unit `S02` just to close out `S01`'s record.

**Ask for 1.3**: In `step-record-integrity`, treat `steps/S<NN>.md` as **mutable while `current_step` in `index.md` is still `S<NN>`** (or until `S<NN+1>` / `status: review` is committed), and freeze `steps/S<NN>.md` only once the path advances past `S<NN>`.

## What we mitigated harness-side in Pi (`~/.pi/agent/`, zero change to Cairn 1.2.0)

While awaiting Cairn 1.3, we implemented four harness-level workflows in `~/.pi/agent/extensions/subagent/index.ts` that respect Cairn 1.2.0's gate 100%:

1. **Hybrid "Hot-Loop" Mode (inside an open path worktree)**: For UI tweaks and visual iterations (< 50 lines), the Orchestrator edits the file directly in the path worktree, captures a headless Chromium snapshot (`ui-snapshot`, ~3 s) or runs Vitest, and loops with the owner via `questionnaire` in ~30 s/iteration — sealing the Cairn unit (`steps/S<NN>.md` + `cairn-reviewer` + `cairn-check` + commit/push) **only once** after the owner validates the visual result.
2. **Ultra-Light "Sandbox First, 1-Unit Seal"**: When isolating a pre-existing bug on `main`, the Orchestrator immediately creates `/tmp/sandbox-<slug>` from `origin/main`, reads only the 1–2 target files (zero protocol cold-start), iterates in a 30 s hot-loop with the owner, and **only after owner validation** delegates a single background job to package and seal the validated diff as a 1-unit `route: lightweight` path (`S01` + `ready`).
3. **Warm Standby Subagent Sessions (`🔥 1 warm`, `subagent_jobs` `send` / `close`)**: When a background subagent reaches `agent_settled`, its RPC process stays alive in warm standby with its full file/token cache in memory while reporting its boundary to the Orchestrator. Follow-up adjustments before owner sign-off use `subagent_jobs({ action: "send", id, prompt })` with zero cold-start, and `subagent_jobs({ action: "close", id })` once validated.
4. **6-Line Cairn Cockpit Dock + `ask_orchestrator`**: Fixed 6-line TUI tiles above the prompt (mouse click + `Alt+1..9` + live `⏱` timer) and an `ask_orchestrator` RPC tool allowing a background subagent to pause in-place and ask the Chief Architect a question without losing its warm context.
