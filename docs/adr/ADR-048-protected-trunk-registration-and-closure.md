---
type: Cairn Decision Record
title: ADR-048 — protected-trunk pull-request registration and closure verification
description: Switch this repository's registration transport to pull-request, enforce closure-surface and declaration-field protection, require exact Git-tree journal references, and narrowly admit faithful single-path pull-request closure merges while preserving manual-git, historical records, and honest local-simulation limits.
tags: [cairn, adr, protected-trunk, registration, closure, checker]
timestamp: 2026-12-24T00:00:00Z
adr:
  id: ADR-048
  status: accepted
  date: 2026-12-24
---

# ADR-048 — protected-trunk pull-request registration and closure verification

Status: accepted · 2026-12-24 · written by CP-CAIRN-020, S06

This record **amends** decision 2 of
[ADR-008](./ADR-008-housekeeping-with-no-choice-in-it.md), decision 4 of
[ADR-026](./ADR-026-the-readings-that-must-not-lie.md), and decision 1 of
[ADR-027](./ADR-027-the-ready-behind-an-integrating-commit.md) for
`pull-request` closure merges only, and **applies** decision 2 of
[ADR-032](./ADR-032-registering-on-a-trunk-that-takes-no-direct-push.md) to
this repository's own binding. Nothing in `manual-git` integration or existing
historical path records is changed.

## Context

On a trunk that requires pull requests and merge commits with no direct-push
bypass, two gaps blocked non-bypass operation while allowing false passes:

1. This repository still declared `transport.registration: manual-git` in
   `cairn.config.json` and `project/coding-paths/binding.md`, forcing either a
   ruleset bypass or a one-time bootstrap exception to register a path.
2. On `pull-request` integration, `cairn-check` refused every merge object
   carrying `done` (leaving no non-bypass way to land closure through a pull
   request), yet did not restrict a `done` transition's changed files or
   protected declaration fields, read journal entries from the working tree
   instead of the committed Git tree, and did not verify `cairn.subject_commit`
   or `cairn.integration_commit` against candidate `C` and the trunk.

CP-CAIRN-020 reproduced those baseline verdicts against the unmodified
pre-change commit `940708e04bc891c158c09d128e4c8c1190fd3921` in
`tools/cairn-protected-closure.test.mjs` and closed the gaps before admitting
faithful closure merges.

## Decisions

### Decision 1 — this repository registers via `pull-request`

`cairn.config.json` and `project/coding-paths/binding.md` declare
`transport.registration: pull-request`, keeping
`transport.integration: pull-request`, `enforcementProfile: ci`, and
`pathHistoryPolicy: forbidden` unchanged. Metadata-only registration requests
(`register/<id>`) carry only the path folder and `ACTIVE.md`, parented on
`base_commit`.

### Decision 2 — every `done` transition protects its closure surface and declaration fields

On every `done` transition — closure branch, plain trunk commit, or closure
merge — `cairn-check` restricts the delta to the single closing path's closure
surface (its path record, `ACTIVE.md`, its new journal entry under
`project/log/`, and its closing record on `manual-git`) and forbids edits to
protected declaration fields (`assigned_writer`, `writes:`, `governs:`,
`base_commit`, `branch`, `route`, `id`, and `subject_commit` once declared at
`ready`). Only `status: done`, `resolution: completed`, and the refreshed
closure views/journal may move.

### Decision 3 — journal references are verified from exact committed Git trees

On every arriving `done`, `journal-entry` reads committed closure evidence
(`loadJournalAt(commit)` and committed-only `closureDeltaFiles()`) rather than
falling back to untracked/dirty working-tree files or historical journal
entries already on the trunk. It verifies that `cairn.subject_commit` equals
the closing path's exact `subject_commit`, and on `pull-request` integration
that `cairn.integration_commit` resolves to a trunk commit (verified against
`TRUNK_BASE_CANDIDATES`) that actually integrated candidate `C` onto the trunk
(supporting delayed closures after later trunk commits). Non-array
`closureFiles`, shallow/truncated history, or unreadable Git/journal evidence
report `inconclusive` rather than passing or issuing a false proven failure.

### Decision 4 — narrow admission of faithful single-path `pull-request` closure merges

Amends ADR-008 decision 2, ADR-026 decision 4, and ADR-027 decision 1 for
`pull-request` integration only. Arbitrary merge objects carrying `done` remain
refused. A 2-parent `pull-request` closure merge is admitted only when
`faithfulClosureMergeState()` proves:

- its first parent already contains candidate `C` and currently declares
  `status: ready` (preventing withdrawn-`ready` and moved-base merges);
- its second parent is one isolated non-merge closure commit whose sole parent
  equals that first parent (unchanged base);
- the merge commit's tree is identical to the second parent's tree (no
  merge-time edits, conflict resolutions, or tampering);
- the isolated closure commit passes every closure-surface, field, journal,
  live-view, and integrity check for exactly one path.

Unreadable or shallow evidence returns `inconclusive`. Both valid remedies —
a plain commit directly on the trunk, or a faithful single-path closure merge
— are named in the refusal message.

### Decision 5 — `manual-git` and historical records stay unchanged

`manual-git` integration (`--no-ff` merge carrying `done`, closing record
checks, and non-circular journal entries) and existing historical path records
remain valid without rewriting.

### Decision 6 — local simulation is not end-to-end GitHub proof

The disposable-repository trials in `tools/cairn-protected-closure.test.mjs`
use local bare remotes with `pre-receive` hooks to simulate a PR-only trunk
and verify fresh-clone concordance of ordinary trunk history, path record,
journal entry, candidate ancestry, and `ACTIVE.md`. Local trials prove Git
structure and checker verdicts; they do not prove live GitHub ruleset
enforcement, required-check gating, or merge-button semantics.

## Alternatives rejected

- **Requiring a ruleset bypass for registration or closure**: defeats the goal
  of non-bypass protected-trunk operation.
- **Admitting arbitrary merge objects carrying `done` on `pull-request`**:
  allows bundled paths, moved trunk bases, withdrawn `ready` decisions, and
  merge-time edits to land unexamined.
- **Allowing `journal-entry` to fall back to working-tree or historical
  entries**: lets a committed `done` pass with missing, wrong, or uncommitted
  evidence.
- **Rewriting `manual-git` or historical journal entries**: breaks existing
  adopters and violates append-only history.

## Consequences

- Protected trunks requiring pull requests and merge commits can both register
  and close paths without a bypass while keeping strict surface, field,
  journal, and tree-identity guarantees.
- `ADR-008`, `ADR-026`, `ADR-027`, and `ADR-032` stay intact with explicit
  cross-references pointing here.
- Real GitHub ruleset/check confirmation remains an explicit external step when
  a protected-trunk pull request is actually run on GitHub.

## What implements this record

| Decision | Surface it changes | Named today as |
| :-- | :-- | :-- |
| 1 | repository transport config and binding | `cairn.config.json`; `project/coding-paths/binding.md` |
| 2 | closure surface and field protection | `closureDeltaFiles`, `closureFieldErrors`, `pendingWorkingFiles` in `tools/cairn-check.mjs` |
| 3 | exact Git-tree journal verification | `loadJournalAt`, `TRUNK_BASE_CANDIDATES` in `tools/cairn-check.mjs` |
| 4 | faithful PR closure merge admission | `faithfulClosureMergeState` in `tools/cairn-check.mjs` |
| 5 | `manual-git` preservation and baseline deltas | `tools/cairn-protected-closure.test.mjs`; `tools/cairn-fixture.test.mjs`; `tools/cairn-pilot.test.mjs` |
| 6 | docs, spec, skills, and soundness limits | `tools/soundness.md`; `docs/modules/application.md`; `spec/reference/conformance.md`; `skills/cairn-close/SKILL.md`; `skills/cairn-close/reference.md` |
