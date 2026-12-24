---
type: Cairn Coding Path
title: Protected-trunk pull-request registration and closure verification
description: Switch this repository's registration transport to pull-request, harden closure content, field, and journal reference checks, and admit a separate single-path closure merge on pull-request only when it faithfully transports a valid isolated closure on an unchanged base while preserving manual-git and historical records.
tags: [coding-path, protected-trunk, registration, closure, checker]
timestamp: 2026-12-23T00:00:00Z
cairn:
  id: CP-CAIRN-020
  route: full
  status: done
  current_step: S07
  base_commit: 940708e04bc891c158c09d128e4c8c1190fd3921
  branch: path/cp-cairn-020
  assigned_writer: cairn-unit
  depends_on: []
  subject_commit: 6ecf25d9c49761ccb95109cfbc5486d7ad3d84d5
  resolution: completed
  writes:
    - cairn.config.json
    - project/coding-paths/binding.md
    - tools/cairn-check.mjs
    - tools/cairn-check.test.mjs
    - tools/cairn-fixture.test.mjs
    - tools/cairn-protected-closure.test.mjs
    - tools/cairn-rules.mjs
    - tools/cairn-rules.test.mjs
    - tools/soundness.md
    - docs/adr/**
    - docs/modules/application.md
    - spec/index.md
    - spec/reference/**
    - spec/concepts/**
    - skills/cairn-open/**
    - skills/cairn-close/**
    - project/coding-paths/CP-CAIRN-020/**
  governs:
    - cairn.config.json@5b9fb03c5db36a166b714021bfd0e185c5df29f2
    - project/coding-paths/binding.md@1d45da6b5936f14ff8fcc6374d29a7af780b4d66
    - docs/architecture/02-cairn-1-2.md@63adb1db5d4e0d36eb75735c96e5ffb4f35b6d38
    - tools/soundness.md@97f6ecb834225af86ac6cdd5c4fb11f85d0a8be3
    - spec/reference/paths.md@ee518485e11e610edc969efdae31e5d5db20e84d
    - spec/reference/path-template.md@8d61da4f133d906b1b594dadff477f15e4889587
    - spec/reference/configuration.md@533b097f76a2f59a342339f858836edccc16745d
    - spec/reference/conformance.md@831bfb07e4e533d22883a5ebca90ed369da8a997
    - spec/reference/execution-protocol.md@9c61bd7d009b43b83449d2368abb37de4b222793
    - docs/adr/ADR-001-sole-owner-opens-and-closes-a-path.md@9d6b190957e8222a69b43ea962c8950667490f52
    - docs/adr/ADR-004-the-checker-reads-what-it-did-not.md@a154982872b4df41a4b84bfed9888bc6dc87ce6e
    - docs/adr/ADR-006-what-closing-leaves-behind.md@ac05522bbf21fa9f154192c9418734cf69ae7e04
    - docs/adr/ADR-008-housekeeping-with-no-choice-in-it.md@e254b2eecef4f29ff232028ed54229c4b1e6b1af
    - docs/adr/ADR-026-the-readings-that-must-not-lie.md@6627cf443bdb7dc36dd93959914e7a0d59430bfa
    - docs/adr/ADR-027-the-ready-behind-an-integrating-commit.md@371e15d1000630d0f618ad08d98358e9636350fc
    - docs/adr/ADR-029-the-checker-asks-the-host-nothing.md@c7ebd4a2970ff3499c34c3dcc738ed642b2eb783
    - docs/adr/ADR-032-registering-on-a-trunk-that-takes-no-direct-push.md@a31343a3d5c1a7c9f49001f1f4e75552bf62707d
    - docs/adr/ADR-040-the-administrative-commit-lands-before-the-reading.md@d7e646810351af8036b3f9979b65c683ed4eba31
    - docs/adr/ADR-044-what-path-1-of-1-2-left-to-a-record.md@55b1072a590de301c0f0784101c8b089aa2733b8
---

# CP-CAIRN-020 — Protected-trunk pull-request registration and closure verification

## Goal

Enable non-bypass registration and protected-trunk pull-request closure on a repository whose trunk requires pull requests and merge commits, by declaring `pull-request` registration in this repository's configuration and binding, hardening closure content, declaration-field, and journal-reference checks, and admitting a separate single-path closure merge on `pull-request` only when it faithfully transports a valid isolated closure commit on an unchanged base.
Reuse Cairn 1.2's existing `pull-request` registration flow, strengthen closure verification before narrowly admitting faithful closure merges, preserve `manual-git` integration and historical records unchanged, and separate protected-trunk correctness from any cycle-shortening redesign.
Do not change GitHub rulesets or bypass settings, modify the installer (`tools/cairn.mjs`) or release/stamp tooling, implement cycle simplification (milestone B), consume deferred Cairn 1.3 backlog items, touch real pilot repositories, publish a release, or merge this path.

**Narrowly bounded bootstrap registration exception:** On `origin/main` at `940708e04bc891c158c09d128e4c8c1190fd3921`, `cairn.config.json` and `project/coding-paths/binding.md` still declare `transport.registration: manual-git` while `main` requires pull requests and merge commits. To avoid using a GitHub ruleset bypass or modifying control-plane configuration outside an accepted path, owner `sinlalune` authorized one bootstrap exception for `CP-CAIRN-020`'s opening alone: route this path's single metadata-only registration commit (`project/coding-paths/CP-CAIRN-020/index.md` and `project/coding-paths/ACTIVE.md`, parent `940708e04bc891c158c09d128e4c8c1190fd3921`) through pull request branch `register/cp-cairn-020` and land it as a merge commit (never a squash or rebase-merge), with no GitHub bypass and no `migration.*` exemption. Because `cairn.config.json` still declares `manual-git` until `CP-CAIRN-020` updates it, `cairn-check`'s `requestRegistrations` predicate does not actively enforce PR-registration purity on this bootstrap PR; purity is verified directly by the writer and owner review, and this exception applies solely to `CP-CAIRN-020`'s registration commit.

## Definition of done

- This repository's configuration (`cairn.config.json`) and host binding (`project/coding-paths/binding.md`) declare `transport.registration: pull-request`, while keeping `transport.integration: pull-request`, `enforcementProfile: ci`, and `pathHistoryPolicy: forbidden` unchanged. In a disposable repository whose trunk refuses direct pushes, a direct registration push is rejected, a metadata-only registration request (`register/<id>`) carrying only the path folder and `ACTIVE.md` passes and lands with its parent preserved as `base_commit`, and a registration request carrying product code or extra commits is refused.
- On every `done` transition — whether evaluated on a closure branch, a plain trunk commit, or a closure merge — `cairn-check` restricts the closure change to the single closing path's closure surface (its path record, `ACTIVE.md`, its new journal entry under `project/log/`, and its closing record on `manual-git`), refusing any revert, deletion, or modification of product files, documentation outside the closure surface, or other paths' records.
- On every `done` transition, `cairn-check` protects declaration fields that closure may not alter, permitting only the closure status transition (`status: done`, `resolution: completed`, retaining `subject_commit` and unchanged opening/identity metadata) and explicitly refusing unauthorized edits including changes to `assigned_writer`, `writes:`, `governs:`, `base_commit`, `branch`, `route`, or `id`, while keeping existing `record-integrity`, `links`, `derived-view`, `scope-digest`, `transition`, and `journal-entry` refusals intact.
- On every `done` transition, `cairn-check` validates the new journal entry's `cairn:` references: `subject_commit` must match the closing path's exact `subject_commit` (refusing an administrative `ready` commit, another commit, or a missing/invalid id), and on `pull-request` integration `integration_commit` must resolve to a trunk commit that actually integrated candidate `C` onto the trunk (refusing unrelated commits such as an opening/registration merge while supporting delayed closures after later trunk commits without requiring `integration_commit` to be the immediate parent). Existing `manual-git` non-circular journal conventions and historical journal entries already on the trunk remain valid without rewriting.
- On `pull-request` integration transport, `cairn-check` continues to refuse arbitrary merge objects carrying `done` and admits a closure merge commit only when it integrates exactly one path, its first parent is the trunk commit already containing candidate `C`, its second parent is a single non-merge isolated closure commit whose parent equals that first parent (unchanged base), the merge commit's tree is identical to the second parent's tree (no extra edits, evidence tampering, or conflict resolution), and the isolated closure commit passes every closure, field, journal, view, and integrity check. Any moved trunk base, bundled second path, merge-time edit, or withdrawn `ready` decision is refused, and pre-merge closure branch evaluation matches actual merge evaluation on the same base.
- `manual-git` integration (`--no-ff` merge carrying `done`, closing record checks, and non-circular journal entries) and historical path records remain preserved with no regression across existing unit, fixture, and pilot test suites.
- An independent test suite (`tools/cairn-protected-closure.test.mjs`) executes the same positive and adverse disposable-repository histories against both the unmodified pre-`CP-CAIRN-020` baseline checker (exported cleanly from `940708e04bc891c158c09d128e4c8c1190fd3921` without `tools/release.json`) and the new `CP-CAIRN-020` checker, proving and documenting every verdict delta — including refusal of product revert, `assigned_writer` mutation, wrong journal candidate/integration references, wrong-path/missing journal, stale `ACTIVE.md`, deleted step record, bundled second path, merge-time modification, moved trunk base, and withdrawn decision — and proving fresh-clone concordance of the path record, journal entry, and `ACTIVE.md` on the disposable trunk. Local simulation limits and remaining real-GitHub confirmations are documented explicitly, with no claim of end-to-end GitHub proof from local trials alone.
- One decision record under `docs/adr/` (`ADR-048`, indexed in `docs/adr/index.md` with explicit cross-references on amended/superseded records) and aligned updates across `spec/index.md`, `spec/reference/**` (including regenerated `spec/reference/conformance.md`), `spec/concepts/**`, `skills/cairn-open/**`, `skills/cairn-close/**`, `docs/modules/application.md`, and `tools/soundness.md` state the protected-trunk registration and closure rules consistently, with no changes to excluded surfaces (`tools/cairn.mjs`, `package.json`, `cairn.lock.json`, `tools/release.json`, `.github/workflows/cairn.yml`, GitHub rulesets, `docs/architecture/**`, `site/**`, `project/backlog/**`, `CHANGELOG.md`, `README.md`, milestone B, releases, or real pilots) and no links to untracked local notes.
- Run `npm test`, `npm run cairn-active -- --check`, and `npm run cairn-check` directly and successfully; publish every reviewed unit on `path/cp-cairn-020` and present the exact checked candidate `C` for owner review. Acceptance, integration, release, and worktree removal are not authorized by this opening.

## Opening acceptance

```yaml
decision: accepted
accepted_by: sinlalune
accepted_roles: [initiator, reviewer]
accepted_at: 2026-12-23T15:49:13Z
scope_ref: project/coding-paths/CP-CAIRN-020/index.md#definition-of-done
scope_digest: sha256:bf65d5c537276358ae6b14adf0a4fab7e6f11506cc4b79ab4bb1a8d2c2d2892f
```

Reviewed and accepted by `sinlalune` in the chat on `2026-12-23T15:49:13Z` (including registration-only merge): route `full` (control plane `cairn.config.json`, `project/coding-paths/binding.md`, `tools/cairn-check.mjs`, `tools/cairn-rules.mjs`; decision record `docs/adr/**`; multi-unit scope), exact Definition of done, declared `writes:` surfaces, zero live-path overlap, explicit exclusions, governing documents, initial writer `cairn-unit`, and the narrowly bounded one-time bootstrap exception routing this metadata-only registration commit via PR branch `register/cp-cairn-020` merged as a merge commit with no GitHub bypass and no `migration.*` exemption. Amendments: none.

## Documentation coverage

### Required

- `cairn.config.json` and `project/coding-paths/binding.md` — current host
  transport declaration (`manual-git` registration, `pull-request`
  integration) updated by this path to `pull-request` registration.
- `docs/architecture/02-cairn-1-2.md` — accepted Cairn 1.2 baseline preserved
  without modification.
- `docs/modules/application.md` and `tools/soundness.md` — tools map,
  adversarial fixture discipline, gate parity, and local-trial limits;
  updated by this path.
- `docs/adr/ADR-001-sole-owner-opens-and-closes-a-path.md`,
  `docs/adr/ADR-004-the-checker-reads-what-it-did-not.md`,
  `docs/adr/ADR-006-what-closing-leaves-behind.md`,
  `docs/adr/ADR-008-housekeeping-with-no-choice-in-it.md`,
  `docs/adr/ADR-026-the-readings-that-must-not-lie.md`,
  `docs/adr/ADR-027-the-ready-behind-an-integrating-commit.md`,
  `docs/adr/ADR-029-the-checker-asks-the-host-nothing.md`,
  `docs/adr/ADR-032-registering-on-a-trunk-that-takes-no-direct-push.md`,
  `docs/adr/ADR-040-the-administrative-commit-lands-before-the-reading.md`,
  and `docs/adr/ADR-044-what-path-1-of-1-2-left-to-a-record.md` — governing
  records for registration transport, closure commits, merge-object refusals,
  `ready` parent reading, host-agnostic checking, and transport-branch
  cleanup.
- `spec/reference/paths.md`, `spec/reference/path-template.md`,
  `spec/reference/configuration.md`, `spec/reference/conformance.md`, and
  `spec/reference/execution-protocol.md` — portable lifecycle, closure,
  configuration, and conformance surfaces aligned by this path.

### Conditional

- `spec/reference/human-records.md` and `spec/concepts/**` — read and align
  where closure review, journal references, lifecycle states, or integration
  transport prose describes `pull-request` `done` integration.
- `tools/cairn-pilot.mjs` and `tools/cairn-pilot.test.mjs` — read-only
  references for disposable-repo pilot behavior and regression verification;
  do not widen `writes:` into installer or pilot refactoring unless a
  concrete defect requires an explicit scope amendment.
- `.github/workflows/cairn.yml` — read-only reference for how `CAIRN_BASE_REF`
  is supplied on pull requests and trunk pushes.

### Deliberately excluded

- `tools/cairn.mjs`, `package.json`, `cairn.lock.json`, `tools/release.json`,
  and `.claude/skills/**` — installer behavior, default `init` templates,
  package manifests, lockfiles, and release/stamp cleanup are excluded.
- `.github/workflows/cairn.yml` and GitHub branch rulesets or bypass settings —
  no workflow edits and no forge permission or ruleset changes.
- `docs/architecture/**`, `site/**`, `CHANGELOG.md`, `README.md`, and
  `project/coding-paths/index.md` — no post-1.2 architecture page, site,
  release-note, README, or roadmap-register edits.
- `project/backlog/**` — all five deferred Cairn 1.3 backlog items
  (`adopt` link-pattern copy, `cairn-audit` `decision-drift` copy, closing
  commits vs register cells, chapter 4 milestone counting, and clock-dated
  release stamp) were read and are deliberately not taken by this path.
- Cycle simplification (milestone B), release tagging/publication, real pilot
  repositories, and all untracked local brainstorm/research notes — never
  modified, linked, or published.

## Steps

- **[S01](./steps/S01.md)** — reproducible baseline before rule changes — COMPLETE
- **[S02](./steps/S02.md)** — pull-request registration and done surface/field checks — COMPLETE
- **[S03](./steps/S03.md)** — harden journal `subject_commit` and `integration_commit` checks — COMPLETE
- **[S04](./steps/S04.md)** — harden closure evidence isolation and trunk verification — COMPLETE
- **[S05](./steps/S05.md)** — narrowly admit faithful pull-request closure merges — COMPLETE
- **[S06](./steps/S06.md)** — fresh-clone proof, ADR-048, and documentation alignment — COMPLETE
- **[S07](./steps/S07.md)** — return ready to running and fix malformed ADR-027 blob pin — COMPLETE

## Resume

### Checkpoint

```text
commit : 6ecf25d9c49761ccb95109cfbc5486d7ad3d84d5
unit   : 6
base   : 940708e04bc891c158c09d128e4c8c1190fd3921
trunk  : d70c380dce22b1956d68a8ec8911f4d0c666cc2f
```

### Next action

Candidate `ec6f96b9cdddeaf48f3ccb36e95df4eaea6d94c9` (administrative `ready` commit `a16358211840fa9fa6a96586fb2c7dc2244a5ccc`) was returned from `ready` to `running` after the PR #44 review found a malformed 39-character ADR-027 blob pin in `governs:` and `Reading order`. With the pin corrected to `371e15d1000630d0f618ad08d98358e9636350fc` and all 19 `governs:` entries and 8 pinned reading-order pointers validated, stop for orchestration of a separately authorized fresh review on the new candidate (do not run `cairn-close`, merge, or integrate).

### Blockers

None.

### Reading order

1. `cairn.config.json@5b9fb03c5db36a166b714021bfd0e185c5df29f2` and `project/coding-paths/binding.md@1d45da6b5936f14ff8fcc6374d29a7af780b4d66`
2. `docs/adr/ADR-008-housekeeping-with-no-choice-in-it.md@e254b2eecef4f29ff232028ed54229c4b1e6b1af`, `docs/adr/ADR-026-the-readings-that-must-not-lie.md@6627cf443bdb7dc36dd93959914e7a0d59430bfa`, `docs/adr/ADR-027-the-ready-behind-an-integrating-commit.md@371e15d1000630d0f618ad08d98358e9636350fc`, and `docs/adr/ADR-032-registering-on-a-trunk-that-takes-no-direct-push.md@a31343a3d5c1a7c9f49001f1f4e75552bf62707d`
3. `tools/cairn-check.mjs`, `tools/cairn-fixture.test.mjs`, and `tools/soundness.md@97f6ecb834225af86ac6cdd5c4fb11f85d0a8be3`
4. `skills/cairn-close/SKILL.md`, `skills/cairn-close/reference.md`, and `spec/reference/conformance.md@831bfb07e4e533d22883a5ebca90ed369da8a997`

### Verify

```bash
npm run cairn-check
npm run cairn-active -- --check
npm test
```
