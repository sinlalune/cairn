---
type: Cairn Coding Path
title: Experimental low-interruption cycle and comparative baseline on disposable repositories
description: Build and test an executable experimental low-interruption cycle (milestone B) on disposable repositories, comparing the same bounded correction across Git+tests+review, pinned Cairn 1.2.0, the current post-CP-CAIRN-020 host, and the experimental cycle with real evidence, adverse cases, protected-trunk variants, a fresh blind handoff, and honest cost measurements without changing the active kit.
tags: [coding-path, experimental-cycle, pilot, fixtures, comparison]
timestamp: 2026-12-24T00:00:00Z
cairn:
  id: CP-CAIRN-021
  route: full
  status: done
  current_step: S14
  base_commit: 42be70f01e0e7a15440a9d341685131d94013566
  branch: path/cp-cairn-021
  assigned_writer: cairn-unit
  depends_on: []
  subject_commit: 23cc2a106da9488ef4908909cd069905e61804f9
  resolution: completed
  writes:
    - tools/cairn-pilot.mjs
    - tools/cairn-pilot.test.mjs
    - tools/cairn-cycle.test.mjs
    - tools/cairn-fixture.test.mjs
    - tools/soundness.md
    - docs/modules/application.md
    - project/coding-paths/CP-CAIRN-021/**
  governs:
    - cairn.config.json@535b08cd216c15af6c8ea312ca2fe0e57b204019
    - package.json@7d38548470af7011d97171171531bdceaa6df614
    - project/coding-paths/binding.md@ecacbbe0dc06bc942790ef7864d6ee49dc5d613d
    - docs/architecture/02-cairn-1-2.md@63adb1db5d4e0d36eb75735c96e5ffb4f35b6d38
    - tools/soundness.md@2b38e060bff5942ddad024731e48f85a8cc9ebaa
    - spec/reference/paths.md@ee518485e11e610edc969efdae31e5d5db20e84d
    - spec/reference/path-template.md@bb85ac6a168dbe52d3ce1d17deca51644a39631e
    - spec/reference/conformance.md@b0592757cc954a6b16c8d2aa9a3b064cc5cc6990
    - spec/reference/execution-protocol.md@9c61bd7d009b43b83449d2368abb37de4b222793
    - docs/adr/ADR-004-the-checker-reads-what-it-did-not.md@a154982872b4df41a4b84bfed9888bc6dc87ce6e
    - docs/adr/ADR-026-the-readings-that-must-not-lie.md@1c4bc99f9a289a8be5d0fd8bd5a8f0b83c0558e5
    - docs/adr/ADR-029-the-checker-asks-the-host-nothing.md@c7ebd4a2970ff3499c34c3dcc738ed642b2eb783
    - docs/adr/ADR-032-registering-on-a-trunk-that-takes-no-direct-push.md@a4035b3c7f8b825c78d30dc5229f943bc37804d3
    - docs/adr/ADR-047-every-count-is-a-reading.md@92b5d0933834d27ebaf2fe9355357bbb2cc17fdc
    - docs/adr/ADR-048-protected-trunk-registration-and-closure.md@625b41826f6d595273201a956f8d105c890e4dfe
---

# CP-CAIRN-021 — Experimental low-interruption cycle and comparative baseline on disposable repositories

## Goal

Build and exercise an executable experimental low-interruption cycle (milestone B) on disposable repositories, comparing the same bounded correction across Git+tests+independent review alone, pinned Cairn `1.2.0` (`d6183c084ada77f32ebfe34b062c2b4bbc0bc333`), the current post-`CP-CAIRN-020` host (`42be70f01e0e7a15440a9d341685131d94013566`, ADR-048), and the experimental cycle with real Git/file evidence, adverse counterexamples, protected-trunk closure variants, a fresh blind handoff read, and honest cost measurements.
Reuse the existing disposable-repository pilot and fixture harness (`tools/cairn-pilot.mjs`, `tools/cairn-pilot.test.mjs`, `tools/cairn-fixture.test.mjs`), add one dedicated experimental-cycle suite (`tools/cairn-cycle.test.mjs`), and document verified findings and limits in `docs/modules/application.md` and `tools/soundness.md` so any future protocol simplification rests on reproducible evidence before changing the active kit.
Do not modify the installed checker (`tools/cairn-check.mjs`), active rules, skills, installer (`tools/cairn.mjs`), `package.json`, GitHub workflows or rulesets, specification, architecture pages, or ADRs; do not adopt the experimental cycle by default, use real pilot repositories or private sessions, spend additional paid services, self-certify protections, take any deferred `project/backlog/` item, publish a release, or integrate this path.

This path runs under the repository's active post-`CP-CAIRN-020` rules (`transport.registration: pull-request`, `transport.integration: pull-request`, `enforcementProfile: ci`, `pathHistoryPolicy: forbidden`) with **no bootstrap exception** and never applies any experimental rule to open, check, or close `CP-CAIRN-021` itself. Writes stay within the single `application` area (`tools/**`, note `docs/modules/application.md`) plus this path's folder (with `project/coding-paths/ACTIVE.md` regenerated only at prescribed transitions); route is `full` because the experiment is expected to span multiple units and exercises the `tools/` control-plane pilot and fixture harness.

## Definition of done

- Run the same small, single-pass product correction (identical initial repository state, defect, and product test) in isolated disposable repositories under four explicitly distinguished regimes: Git + tests + independent review alone, pinned Cairn `1.2.0` (`d6183c084ada77f32ebfe34b062c2b4bbc0bc333`), the current post-`CP-CAIRN-020` host (`42be70f01e0e7a15440a9d341685131d94013566`, ADR-048), and the experimental cycle. In the experimental cycle, demonstrate no redundant second opening confirmation, one independent review of the unchanged candidate, and no mandatory intermediate narrative, and prove that an analysis-only request does not authorize implementation.
- Demonstrate two missions opened concurrently in a disposable repository where shared registration precedes implementation writes, both new records are compared against each other and against running paths even when prior active work was empty, an agreed shared-surface split permits parallel progress, and when two openings cross, the second accounts for the first.
- Demonstrate recovery after a lost working copy from repository state alone (without ticket tracker, forge UI, or conversation history), proving that a restriction newer than the last recoverable work prevails and that a published provisional draft is neither silently resolved nor masked by an unrelated change. Conduct an actual fresh-session blind handoff read of an interrupted dossier without supplying the answer, verifying both what the fresh reader recovers (mandate, published result, checks, review verdict, caveats, next action) and what it refuses to infer, and report this separately from scripted or simulated approvals.
- Prove in disposable repositories that transmitting a post-presentation decision or faithfully transcribing a review verdict without modifying the reviewed candidate does not re-trigger review; modifying the candidate (including its help or documentation text) invalidates the prior review; an already in-flight review for the current candidate is not ordered twice; and the author alone cannot substitute for an independent reader.
- Under delegated integration, verify scope, exact candidate version, intervening trunk edits (distinguishing an overlapping trunk change that invalidates acceptance from an unrelated change), and authorized effects. Prove refusal of the affected action when required evidence is missing or inaccessible, when an approval is withdrawn (including replaying withdrawal in `manual-git` even if a parent commit preserves the earlier approval), or when current approval validity cannot be established; prove that merge authorization alone never permits automatic production deployment or an action bundling an unauthorized side effect.
- Verify the result actually integrated on the shared trunk and its journal entry across both `manual-git` and `pull-request` transports; distinguish integrated, distributed, and deferred-observation-pending states; and prove that resuming an already integrated or waiting dossier triggers neither a second merge nor premature closure.
- Reproduce locally a disposable repository with a bare remote rejecting direct pushes to the trunk and prove that direct-push refusal with a negative test. Verify upfront that a non-bypass authorized route exists both to open and to close. Compare two closure variants without requiring a second request on principle — a closure request limited to closure evidence (explicitly distinguishing pinned `1.2.0` refusal from current post-`CP-CAIRN-020` host admission under ADR-048) versus closure established from the integration merge and available evidence. In every variant, compare the proposed state against what lands on the trunk, refuse hidden product edits in closure, versions absent from the trunk, and withdrawn approvals, and mark any variant requiring a bypass as failed; state explicitly what local simulation cannot prove about live GitHub rulesets, required checks, or merge buttons.
- Execute every control against real files and Git histories in disposable repositories, varying one piece of evidence at a time and recording the exact refusing check — with zero self-certifying tests that hard-code refusal strings without invoking real checks. Keep known pinned `1.2.0` failures as comparison baselines rather than guarantees. For every scenario, compare required human decisions, protocol prompts, authored artifacts, commits/saves (never counting a commit as a remote push by default), remote pushes, trunk writes, and publications (measuring trunk-push site deployments without changing site workflows), separating measured, simulated, and unavailable figures and never inferring human time savings from automated scenarios.
- Evaluate the results against the recommendation threshold — removing redundant opening confirmation and mandatory intermediate narrative on the simple correction without losing resumability, independent review, or authorization control — and document the verdict, shifted or added costs, behavior, and limits in `docs/modules/application.md` and `tools/soundness.md`. Insufficient evidence retains the current rule, and a documented negative result stands as a trial conclusion rather than an adoption authorization. Keep all edits strictly inside `writes:` and outside `package.json`'s declared `"files"` delivery list, leaving the active kit, checker, installer, workflows, specification, and ADRs untouched.
- Run the targeted experimental suites plus `npm test`, `npm run cairn-active -- --check`, and `npm run cairn-check` directly and cleanly. Publish every reviewed unit on `path/cp-cairn-021` under this repository's active protected-trunk rules (no bootstrap exception, no experimental self-governance) and present the exact checked candidate and caveats for owner review. Opening acceptance does not authorize candidate acceptance, experimental-cycle adoption, integration, release, or worktree removal.

## Opening acceptance

```yaml
decision: accepted
accepted_by: sinlalune
accepted_roles: [initiator, reviewer]
accepted_at: 2026-12-24T12:05:50Z
scope_ref: project/coding-paths/CP-CAIRN-021/index.md#definition-of-done
scope_digest: sha256:3d1dadd9b5e2ed8fec04e362cc9edb5912f58ed886f7fad903990e89634d3b8e
```

Reviewed and accepted by `sinlalune` in the chat on 2026-12-24 (`Enregistrer et réaliser le chantier B`): route `full` and multi-unit/control-plane-harness trigger, Definition of done across the four compared baselines, exact 7-entry `writes:` surface, 15 verified `governs:` pins, zero live-path overlap, explicit exclusions, initial writer `cairn-unit`, and protected pull-request registration (no bootstrap exception) including trunk CI and GitHub Pages rebuild side effects. Amendments: none.

## Documentation coverage

### Required

- `cairn.config.json` and `project/coding-paths/binding.md` — active post-`CP-CAIRN-020` host configuration (`transport.registration: pull-request`, `transport.integration: pull-request`, `enforcementProfile: ci`, `pathHistoryPolicy: forbidden`) governing `CP-CAIRN-021` itself with no bootstrap exception.
- `package.json` — declared kit delivery manifest (`"files"`), ensuring pilot and experimental test files remain outside the published package.
- `docs/architecture/02-cairn-1-2.md` — accepted Cairn 1.2 baseline preserved without modification.
- `docs/modules/application.md` — reference-tool and test-suite map; updated in this path to document the experimental cycle harness, comparative baselines, and observed limits.
- `tools/soundness.md` — soundness discipline (adversarial fixtures, real-evidence checks, honest inconclusive reporting, local-simulation vs hosted-GitHub boundaries, procedural vs automated boundaries); updated in this path with milestone B limits and non-self-certification boundaries.
- `spec/reference/paths.md`, `spec/reference/path-template.md`, `spec/reference/conformance.md`, and `spec/reference/execution-protocol.md` — portable lifecycle, template, weight-budget measurement method, and execution order governing the comparison and this path's own operation.
- `docs/adr/ADR-004-the-checker-reads-what-it-did-not.md`, `docs/adr/ADR-026-the-readings-that-must-not-lie.md`, `docs/adr/ADR-029-the-checker-asks-the-host-nothing.md`, `docs/adr/ADR-032-registering-on-a-trunk-that-takes-no-direct-push.md`, `docs/adr/ADR-047-every-count-is-a-reading.md`, and `docs/adr/ADR-048-protected-trunk-registration-and-closure.md` — governing records for multi-path fixture discipline, non-lying verdicts, host-agnostic checking, pull-request registration, honest readings, and the post-`CP-CAIRN-020` protected-trunk host baseline.
- `feedbacks/2026-10-01-crumbz-done-landed-through-a-request.md`, `project/log/2026-12-23-cp-cairn-019.md`, and `project/log/2026-12-24-cp-cairn-020.md` — tracked evidence for why checking only the proposed branch is insufficient and what milestones A (`CP-CAIRN-019`) and protected-trunk hardening (`CP-CAIRN-020`) already established on `main`.

### Conditional

- `tools/cairn-check.mjs`, `tools/cairn-active.mjs`, `tools/cairn-audit.mjs`, `tools/cairn-postmortem.mjs`, `tools/cairn.mjs`, and `tools/cairn-protected-closure.test.mjs` — read-only references for invoking the current post-`CP-CAIRN-020` host tools and pinned `1.2.0` (`d6183c084ada77f32ebfe34b062c2b4bbc0bc333`) git-archive installations inside disposable repositories.
- `.github/workflows/cairn.yml` and `.github/workflows/site.yml` — read-only references for measuring trunk-push workflow and GitHub Pages deployment side effects without altering them.

### Deliberately excluded

- `tools/cairn-check.mjs`, `tools/cairn-active.mjs`, `tools/cairn-audit.mjs`, `tools/cairn-postmortem.mjs`, `tools/cairn-config.mjs`, `tools/cairn-rules.mjs`, `tools/cairn.mjs`, `package.json`, `cairn.lock.json`, and `tools/release.json` — no edits to installed reference tools, active rules, installer, or package delivery surface.
- `skills/**`, `.claude/skills/**`, `spec/**`, `docs/architecture/**`, `docs/adr/**`, `site/**`, `.github/workflows/**`, `CHANGELOG.md`, `README.md`, and `project/coding-paths/index.md` — no skill, specification, architecture, ADR, site, workflow, ruleset, release-note, or roadmap-register edits; site deployment triggers on trunk pushes are measured only, not changed here.
- `project/backlog/**` — all five deferred Cairn 1.3 backlog items (`2026-09-25-adopt-reads-links-as-the-checker-does-by-copy.md`, `2026-09-26-cairn-audit-restates-decision-drift.md`, `2026-09-26-chapter-4-does-not-say-how-a-milestone-is-counted.md`, `2026-09-26-the-closing-commits-cannot-carry-the-register.md`, and `2026-09-27-the-stamp-dates-a-release-by-the-clock.md`) were read and are deliberately not taken by this path.
- Real pilot repositories, private conversations/sessions, paid external services, kit release/publication, default adoption of the experimental cycle, and all untracked local notes — never used as fixtures, never linked, and never published.

## Steps

- **[S01](./steps/S01.md)** — apples-to-apples comparative harness on disposable repositories — COMPLETE
- **[S02](./steps/S02.md)** — shared openings, concurrent entrants, and honest event counts — COMPLETE (five publisher defects later corrected in `S03`)
- **[S03](./steps/S03.md)** — harden experimental shared-opening publisher against all five S02 defects — COMPLETE
- **[S04](./steps/S04.md)** — lost-working-copy recovery from bare Git remote and two fresh-session blind handoff reads — COMPLETE
- **[S05](./steps/S05.md)** — harden recovery against vanished evidence, unapproved lifts, and stale reviews — COMPLETE
- **[S06](./steps/S06.md)** — review-lifecycle guards, transcription fidelity, and invalidation — COMPLETE
- **[S07](./steps/S07.md)** — five-field request/verdict matching and order-proof variants — COMPLETE
- **[S08](./steps/S08.md)** — delegated integration checks and side-effect guards — COMPLETE
- **[S09](./steps/S09.md)** — harden S08 restriction vocabulary, remote-ref presence, and unresolved-draft guards — COMPLETE
- **[S10](./steps/S10.md)** — restore wildcard/integrate restriction protections and fail closed on unknown or invalid restrictions — COMPLETE
- **[S11](./steps/S11.md)** — post-integration and journal verification across manual-git and simulated pull-request — COMPLETE
- **[S12](./steps/S12.md)** — anchor post-merge recovery in immutable integration parents and validate landed metadata and flags — COMPLETE
- **[S13](./steps/S13.md)** — compare protected-trunk closure variants on a direct-push-rejecting bare remote — COMPLETE
- **[S14](./steps/S14.md)** — record Variant B safeguard failures and final synthesis verdict — COMPLETE

## Resume

### Checkpoint

```text
commit : 23cc2a106da9488ef4908909cd069905e61804f9
unit   : 14
base   : 42be70f01e0e7a15440a9d341685131d94013566
trunk  : 42be70f01e0e7a15440a9d341685131d94013566
```

### Next action

Present the checked `CP-CAIRN-021` candidate (`S01`–`S14`, Variant B negative conclusion retaining the ADR-048 closure PR) and documented gaps/limits to the owner for review; do not transition to `ready`, open a PR, integrate, or remove the worktree without owner authorization.

### Owner standing communication preference

Information alone requires no reply: proceed across separate units without further input within authorized Chantier B (`CP-CAIRN-021`) when no owner feedback is needed, interrupt only for genuine decisions or required boundaries, and give clickable options when input is needed.

### Blockers

None.

### Tried and rejected

- Spawning child `node --test src/clamp.test.mjs` inside `node --test` without stripping `NODE_TEST_CONTEXT` silently returned exit code `0` on a failing test; fixed by deleting `NODE_TEST_CONTEXT` from child env and asserting `9 !== 10` before / `pass 1` after.
- Counting `git push` inside `seedProduct` inflated `remotePushes` relative to post-seed `commits`, and lumping `origin --delete` into `remotePushes` masked branch deletes; fixed by excluding seed push and tracking `remoteContentPushes` and `remoteBranchDeletes` separately.
- Duplicating `runPilot({ transport: 'pull-request' })` and installing unused pinned tools in `runExperimental()` were removed after fresh `cairn-reviewer` feedback.

### Reading order

1. `cairn.config.json@535b08cd216c15af6c8ea312ca2fe0e57b204019` and `project/coding-paths/binding.md@ecacbbe0dc06bc942790ef7864d6ee49dc5d613d`
2. `docs/architecture/02-cairn-1-2.md@63adb1db5d4e0d36eb75735c96e5ffb4f35b6d38`, `tools/soundness.md@2b38e060bff5942ddad024731e48f85a8cc9ebaa`, and `docs/adr/ADR-048-protected-trunk-registration-and-closure.md@625b41826f6d595273201a956f8d105c890e4dfe`
3. `docs/adr/ADR-047-every-count-is-a-reading.md@92b5d0933834d27ebaf2fe9355357bbb2cc17fdc`, `docs/adr/ADR-026-the-readings-that-must-not-lie.md@1c4bc99f9a289a8be5d0fd8bd5a8f0b83c0558e5`, and `docs/adr/ADR-029-the-checker-asks-the-host-nothing.md@c7ebd4a2970ff3499c34c3dcc738ed642b2eb783`
4. `docs/modules/application.md`, `tools/cairn-pilot.mjs`, `tools/cairn-pilot.test.mjs`, `tools/cairn-fixture.test.mjs`, and `tools/cairn-protected-closure.test.mjs`

### Verify

```bash
npm run cairn-check
npm run cairn-active -- --check
npm test
```
