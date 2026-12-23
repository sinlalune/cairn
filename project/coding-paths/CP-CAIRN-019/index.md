---
type: Cairn Coding Path
title: Reader compatibility and fictional 1.2 fixture baseline
description: Establish cross-reader compatibility across flat, folder, and read-only numbered-prefix path records, verify identity, collision, and integrity handling including unreadable records, and prove an ordinary 1.2 control correction plus legacy and customized 1.2 update-through-closure scenarios on fictional fixture repositories without changing Cairn 1.2 default formats or rules.
tags: [coding-path, compatibility, readers, fixtures, cairn-1.2]
timestamp: 2026-12-23T00:00:00Z
cairn:
  id: CP-CAIRN-019
  route: full
  status: done
  current_step: S07
  base_commit: 8e38d98ccfd5f87d57c1ee500396020ca7390b27
  branch: path/cp-cairn-019
  assigned_writer: cairn-unit
  depends_on: []
  subject_commit: 8117763ccf69a4977d6e72acd5e5c5589e4899f2
  resolution: completed
  writes:
    - tools/cairn-check.mjs
    - tools/cairn-check.test.mjs
    - tools/cairn-active.mjs
    - tools/cairn-active.test.mjs
    - tools/cairn-audit.mjs
    - tools/cairn-audit.test.mjs
    - tools/cairn-postmortem.mjs
    - tools/cairn-postmortem.test.mjs
    - tools/cairn-pilot.mjs
    - tools/cairn-pilot.test.mjs
    - tools/cairn-fixture.test.mjs
    - tools/cairn.test.mjs
    - tools/soundness.md
    - docs/modules/application.md
    - project/coding-paths/CP-CAIRN-019/**
  governs:
    - docs/architecture/02-cairn-1-2.md@63adb1db5d4e0d36eb75735c96e5ffb4f35b6d38
    - tools/soundness.md@f51871fe018b6cc7b3f3353dd18e4e91edaa9091
    - spec/reference/paths.md@ee518485e11e610edc969efdae31e5d5db20e84d
    - spec/reference/path-template.md@8d61da4f133d906b1b594dadff477f15e4889587
    - docs/adr/ADR-004-the-checker-reads-what-it-did-not.md@a154982872b4df41a4b84bfed9888bc6dc87ce6e
    - docs/adr/ADR-015-a-release-reaches-an-edited-file.md@c13dc326f818337170801a6661d7a77c62bca04a
    - docs/adr/ADR-033-the-installer-reads-what-the-repository-declared.md@440766fcefff3561c7d330eff38ff996ed681dde
    - docs/adr/ADR-034-housekeeping-with-no-choice-in-it-second-edition.md@6f17894cbdb672d7bff01563edf47d90b51a7fd1
    - docs/adr/ADR-035-the-seventh-skill-cairn-update.md@a8a571e641ca5c158dd38ac1dbcdb39af7b951f9
    - project/coding-paths/binding.md@1d45da6b5936f14ff8fcc6374d29a7af780b4d66
---

# CP-CAIRN-019 — Reader compatibility and fictional 1.2 fixture baseline

## Goal

Read historical and trial path layouts consistently and exercise a 1.2 update through closure in disposable repositories.
Reuse the existing pilot and fixtures to establish the baseline before changing what adopters write.
Do not migrate real projects, change the default format, relax 1.2 checks, publish a release or merge this path.

## Definition of done

- Isolated fictional repositories cover pristine and locally customized 1.2.0 installations. One ordinary correction runs end to end. Record the baseline version and origin, gate results, live view, closure evidence, protocol files and installed inventory. Distinguish scripted confirmations from actual human decisions.
- The checker, live view, audit and postmortem agree on each path’s identity in a mixed tree of legacy flat records, standard folders and a numbered-prefix test input. Existing links remain valid. No writer creates a new default layout or renames historical paths.
- Duplicate or conflicting identities are reported rather than shadowed. Existing scope and integrity protections hold across layouts. Distinguish a proven change from a failed read; neither a large valid record nor an inconclusive read is evidence of a rewrite.
- In both fictional installations, the candidate checker evaluates an update path opened under 1.2 through its closure. Verify preservation or explicit reporting of local edits and skill copies. Compare the existing preview with actual effects without changing the installer.
- Given two explicit sets of obligations, an incompatible active path without a transition agreement holds the trial update before writes. Demonstrate and document the boundary between human review and automated checks; do not claim a simulated decision is enforced by the kit.
- Positive and adverse cases distinguish valid inputs, collisions, tampering and inconclusive reads. No 1.2 obligation or check is weakened. Document the behavior and limits in the module note and, where needed, the soundness notes.
- Run `npm test`, `npm run cairn-active -- --check` and `npm run cairn-check` directly and successfully. Publish each reviewed unit on the path branch and present the exact checked candidate for review. Acceptance, integration, release and worktree removal are not authorized by this opening.

## Opening acceptance

```yaml
decision: accepted
accepted_by: sinlalune
accepted_roles: [initiator, reviewer]
accepted_at: 2026-12-23T08:05:35Z
scope_ref: project/coding-paths/CP-CAIRN-019/index.md#definition-of-done
scope_digest: sha256:08b3d745a4b7337cf1edf3d66359094838d0f8a1ae1e34fe6ed08ffcefa1653a
```

Reviewed and accepted by `sinlalune` in the chat on 2026-12-23 (`Accepter ce périmètre et démarrer`): route `full` (control plane `tools/cairn-*` and multi-unit scope), tightened `writes:` and Definition of done covering cross-reader compatibility and fictional 1.2 fixtures, zero live-path overlap, explicit exclusions preserved, initial writer `cairn-unit`. Amendments: none.

## Documentation coverage

### Required

- `docs/architecture/02-cairn-1-2.md` — accepted Cairn 1.2 baseline that this
  path preserves without modification.
- `docs/modules/application.md` — current reference-tool and test-suite map;
  updated in this path to reflect reader compatibility, unreadable-record
  handling, and fictional fixture coverage.
- `tools/soundness.md` — soundness discipline (adversarial fixtures, gate
  parity, and honest inconclusive/unreadable reporting).
- `spec/reference/paths.md` and `spec/reference/path-template.md` — portable
  path lifecycle, flat-versus-folder equivalence, and record immutability.
- `docs/adr/ADR-004-the-checker-reads-what-it-did-not.md`,
  `docs/adr/ADR-015-a-release-reaches-an-edited-file.md`,
  `docs/adr/ADR-033-the-installer-reads-what-the-repository-declared.md`,
  `docs/adr/ADR-034-housekeeping-with-no-choice-in-it-second-edition.md`, and
  `docs/adr/ADR-035-the-seventh-skill-cairn-update.md` — governing records for
  checker readings, update previews, kept/declined files, and update-path
  closure.
- `project/coding-paths/binding.md` — repository host binding (`manual-git`
  registration, `pull-request` integration, `pathHistoryPolicy: forbidden`).

### Conditional

- `tools/cairn.mjs` — read-only reference for current `init`, `status`, and
  `update` planning when verifying legacy and customized update-preview
  observations in tests.
- `spec/reference/conformance.md` — read-only reference for the Cairn 1.2 rule
  catalogue and enforcement table.

### Deliberately excluded

- `tools/cairn.mjs`, `package.json`, `cairn.lock.json`, `tools/release.json` —
  installer refactors, packaging, and distribution are excluded; update-preview
  discrepancies are recorded as baseline findings rather than rewritten here.
- `docs/architecture/**`, `docs/adr/**`, `spec/**`, `skills/**`, `site/**`,
  `CHANGELOG.md`, `README.md` — no post-1.2 architecture/ADR promotion, no
  specification or skill edits, no site or release-note updates.
- `project/coding-paths/index.md` and `project/backlog/**` — no roadmap
  register edit and none of the five deferred Cairn 1.3 backlog items are taken
  by this path.
- Real pilot repositories (including Crumbz, ECOS, Atomik, or any external
  owner project) and all untracked local planning notes — never used as
  fixtures, never published, and never linked.

## Steps

- **[S01](./steps/S01.md)** — reproducible 1.2 correction baseline — COMPLETE
- **[S02](./steps/S02.md)** — cross-reader compatibility and integrity hardening — COMPLETE
- **[S03](./steps/S03.md)** — exact record bytes, non-masking unreadable findings, and malformed-declaration guards — COMPLETE
- **[S04](./steps/S04.md)** — blocking inconclusive reporting for unreadable required markdown reads — COMPLETE
- **[S05](./steps/S05.md)** — fictional 1.2.0 update-through-closure fixtures and hold boundary — COMPLETE
- **[S06](./steps/S06.md)** — manual-git integration merge fidelity and pre-merge trunk gating — COMPLETE
- **[S07](./steps/S07.md)** — separate witness discovery from live registration and tighten application module note — COMPLETE

## Resume

### Checkpoint

```text
commit : 8117763ccf69a4977d6e72acd5e5c5589e4899f2 — S07 candidate C on origin/path/cp-cairn-019
unit   : 07
base   : 8e38d98ccfd5f87d57c1ee500396020ca7390b27
trunk  : 8e38d98ccfd5f87d57c1ee500396020ca7390b27
```

### Next action

Stop before renewed closure, pull request, or merge; await owner review of CP-CAIRN-019 through S07 (and any separate ADR decision on keeping or retiring `<digits>-CP-*/index.md` as a read-only compatibility witness layout).

### Blockers

None.

### Reading order

1. `docs/architecture/02-cairn-1-2.md@63adb1db5d4e0d36eb75735c96e5ffb4f35b6d38`
2. `tools/soundness.md@f51871fe018b6cc7b3f3353dd18e4e91edaa9091`
3. `docs/modules/application.md`
4. `tools/cairn-check.mjs`, `tools/cairn-active.mjs`, `tools/cairn-audit.mjs`,
   `tools/cairn-postmortem.mjs`, and `tools/cairn-fixture.test.mjs`

### Verify

```bash
npm run cairn-check
npm run cairn-active -- --check
npm test
```
