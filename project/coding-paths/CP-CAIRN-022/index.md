---
type: Cairn Coding Path
title: Experimental skill discovery, bounded delegation, and multi-step continuation on disposable projects
description: Build and test an executable experimental coordination prototype (milestone C) on disposable repositories covering a generated shared skill index, local skill choices and updates with independent real blind discovery, bounded delegation and suspension cascades, cross-tool and no-subagent handoff, and an actual multi-step continuation trial with review-finding correction without changing the active kit.
tags: [coding-path, coordination, skills, delegation, handoff, fixtures]
timestamp: 2026-12-25T00:00:00Z
cairn:
  id: CP-CAIRN-022
  route: full
  status: running
  current_step: S23
  base_commit: d059ec2df87389ee6521a162685bbe9ee27de998
  branch: path/cp-cairn-022
  assigned_writer: cairn-unit
  depends_on: []
  subject_commit: null
  resolution: null
  writes:
    - tools/cairn-coord.test.mjs
    - docs/modules/application.md
    - tools/soundness.md
    - project/coding-paths/CP-CAIRN-022/**
  governs:
    - cairn.config.json@535b08cd216c15af6c8ea312ca2fe0e57b204019
    - package.json@7d38548470af7011d97171171531bdceaa6df614
    - project/coding-paths/binding.md@ecacbbe0dc06bc942790ef7864d6ee49dc5d613d
    - docs/architecture/02-cairn-1-2.md@63adb1db5d4e0d36eb75735c96e5ffb4f35b6d38
    - tools/soundness.md@df581dbaaab5a2e6005ec8883183104085552d65
    - spec/reference/paths.md@ee518485e11e610edc969efdae31e5d5db20e84d
    - spec/reference/path-template.md@bb85ac6a168dbe52d3ce1d17deca51644a39631e
    - spec/reference/conformance.md@b0592757cc954a6b16c8d2aa9a3b064cc5cc6990
    - spec/reference/execution-protocol.md@9c61bd7d009b43b83449d2368abb37de4b222793
    - docs/adr/ADR-004-the-checker-reads-what-it-did-not.md@a154982872b4df41a4b84bfed9888bc6dc87ce6e
    - docs/adr/ADR-017-the-review-movement.md@160f854b5ea08ee56af0f14cb5774978b370e111
    - docs/adr/ADR-020-the-one-edge-and-the-one-writer.md@4dabfb709137dd9112c69e0b994514748cab4b69
    - docs/adr/ADR-026-the-readings-that-must-not-lie.md@1c4bc99f9a289a8be5d0fd8bd5a8f0b83c0558e5
    - docs/adr/ADR-029-the-checker-asks-the-host-nothing.md@c7ebd4a2970ff3499c34c3dcc738ed642b2eb783
    - docs/adr/ADR-032-registering-on-a-trunk-that-takes-no-direct-push.md@a4035b3c7f8b825c78d30dc5229f943bc37804d3
    - docs/adr/ADR-036-the-kit-ships-ponytails-skills-where-the-harness-loads-them.md@6c0f6cbeeca9c87a099aa6fd12db2b7dfc405493
    - docs/adr/ADR-047-every-count-is-a-reading.md@92b5d0933834d27ebaf2fe9355357bbb2cc17fdc
    - docs/adr/ADR-048-protected-trunk-registration-and-closure.md@625b41826f6d595273201a956f8d105c890e4dfe
---

# CP-CAIRN-022 — Experimental skill discovery, bounded delegation, and multi-step continuation on disposable projects

## Goal

Build and exercise an executable experimental coordination prototype (milestone C) on disposable repositories covering a shared skill index generated directly from retained skill descriptions, local project skill composition, replacement, and update handling with independent real blind discovery, bounded delegation and suspension cascades, cross-tool and no-subagent handoff, and an actual multi-step continuation trial including a review-finding correction cycle.
Isolate all executable coordination checks and adversarial fixtures in one new test suite (`tools/cairn-coord.test.mjs`) outside `package.json`'s `"files"` delivery list, and record observed results, real human intervention counts, and honest runtime limits in `docs/modules/application.md` and `tools/soundness.md` before changing any kit, installer, or skill surface.
Do not modify the active kit, checker (`tools/cairn-check.mjs`), installer (`tools/cairn.mjs`), installed skills (`skills/**`, `.claude/skills/**`), `package.json`, `cairn.lock.json`, GitHub workflows or rulesets, specification, architecture pages, ADRs, or `project/backlog/` items; do not test or promise live Pi CLI / Roam interoperability, spend paid external services, touch real pilot repositories or private sessions, circumvent runtime limits, reuse `CP-CAIRN-021`'s failed Variant B closure prototype, publish a release, or integrate this path.

This path runs under this repository's active post-`CP-CAIRN-020` and `ADR-048` rules (`transport.registration: pull-request`, `transport.integration: pull-request`, `enforcementProfile: ci`, `pathHistoryPolicy: forbidden`) with **no bootstrap exception**, retains the `ADR-048` evidence-only `close/*` pull-request closure path (never reusing `CP-CAIRN-021`'s failed Variant B closure prototype), and never applies any experimental rule to open, check, or close `CP-CAIRN-022` itself. Writes stay inside the single `application` area (`tools/**`, note `docs/modules/application.md`) plus this path's folder (with `project/coding-paths/ACTIVE.md` regenerated only at prescribed lifecycle transitions); route is `full` because the work is expected to span multiple units and writes in the `tools/` control-plane test and soundness surface.

## Definition of done

- Build an executable coordination prototype and fixture suite in `tools/cairn-coord.test.mjs` operating exclusively on disposable repositories, covering requirements `M01`–`M10`, `R04`–`R06`, `D01`–`D15`, `C03`–`C06`, and `C09` against real files and Git histories with zero self-certifying assertions (every control varies one piece of state at a time and asserts the exact refusing or admitting check).
- Generate one shared skill index directly from the retained kit and project skill descriptions — with no hand-maintained parallel catalogue and no reliance on personal operator configuration — recording each method's provenance, access prerequisites, and explicit project precedence when methods compete, proving that tool auto-discovery and repository-only lookup resolve to the same effective method without installing missing skills (`M02`, `M10`, `D04`).
- Prove state-first method selection (`M01`, `M02`, `M10`, `D01`–`D04`): starting from the mandate and current work state rather than a skill name, checking whether a review has already been requested for the current tested version instead of restarting design or implementation (`D01`), distinguishing a personal learning explanation from a self-contained guide correction without authorizing product-logic edits (`D02`), distinguishing idea capture from hypothesis investigation without authorizing feature work (`D03`), and refusing to claim checks that an active tool cannot actually execute when switching tools (`D04`, `M10`).
- Conduct an actual independent real blind-discovery trial using fresh independent sessions given natural-language requests without naming any skill or pointing to the index — comparing outcomes with and without tool auto-discovery — and report observed routing decisions, ambiguities, and misroutes separately from scripted fixture checks.
- Prove local project skill composition, replacement, and update preservation (`M03`, `M04`, `M05`, `M10`, `D05`–`D09`): combining two complementary methods without repeating an identical check on the same version and conditions while still requiring uncovered checks such as keyboard verification (`D05`); refusing to let a local method override a kit method by name, display order, or agent preference without an explicit scoped project decision, and refusing any local method that weakens common guarantees such as independent review (`D06`); refusing silent fallback to the kit method when a required local method is inaccessible while allowing unrelated work to proceed (`D07`); preserving both a customized copy of one kit skill and an external project-owned skill outside kit-managed files when a kit update introduces a new guarantee, checking whether the local method already covers it, supplementing only the missing check without erasing the local method, and holding only the affected validation (`D08`); and proposing a description improvement or new skill for a recurring procedure without implicit installation or activation (`D09`).
- Prove bounded delegation, autonomous continuation within mandate, scope/budget stops, single-writer safety, and suspension cascades (`M06`–`M09`, `R04`–`R06`, `D10`–`D15`, `C03`–`C06`, `C09`): executing a simple bounded fix with a single agent without spinning up unnecessary subagents while preserving independent review (`D10`); continuing autonomously without unnecessary owner interruptions when mandate, tools, and budget allow, including running independent parallel work while a review is pending (`C05`); halting before modifying a shared component or cross-cutting rule outside the granted mandate and escalating only the decision that belongs above the coordinator (`C03`, `D12`); preventing two missions from double-spending a single shared paid credit or treating an unconfirmed in-flight request as free (`D11`), and halting on exhausted budget rather than paying twice or substituting an older version (`C06`); enforcing one writer per working copy by permitting reads of an unresponsive writer's published state while forbidding writes until prior-session write cessation and explicit writer transfer are confirmed, without assuming unpublished local drafts are present (`C04`); propagating a suspension through primary and third-party sub-delegated actors where the third party holds read-only access unless explicitly transferred under `R05`, refusing to treat primary-only confirmation as stopping the third party, recording unconfirmed external or in-flight operations honestly as `stop requested, outcome unknown` without re-triggering, and halting independent parallel work on a global suspension (`D13`, `C09`); and preserving review version-binding and independence across late or unversioned returns, duplicate-review prevention, same-session role-title renames, reviewer-edited candidates requiring a distinct final reviewer, and no-subagent handoff (`D14`, `D15`).
- Execute an actual multi-step continuation trial on a disposable repository spanning multiple verified steps — including a real independent review finding, a writer correction pass, and a subsequent fresh re-review — directly observing how execution transitions from one verified step to the next in this runtime, distinguishing status notifications from owner-decision prompts, counting real human interventions directly (never deriving them from commit counts), and proving that a scope widening or suspension stops the affected work.
- Separate scripted/simulated fixture assertions from actual observed runtime and fresh-session trial outcomes across all reports. Where the runtime requires a human nudge between steps or cannot enforce an operation (such as automated suspension delivery or cross-tool confirmation), record that outcome honestly as unsupported or runtime-bounded without circumventing the runtime, faking autonomy, or using `CP-CAIRN-021`'s failed Variant B closure prototype.
- Document the verified `M01`–`M10`, `R04`–`R06`, `D01`–`D15`, `C03`–`C06`, and `C09` outcomes, observed blind-discovery and multi-step continuation results, real intervention counts, unsupported/runtime-bounded outcomes, and local-simulation limits in `docs/modules/application.md` and `tools/soundness.md`. Keep all edits strictly inside `writes:` (with `project/coding-paths/ACTIVE.md` touched only at prescribed lifecycle transitions) and completely outside `package.json`'s `"files"` delivery list, leaving active kit tools, installer, skills, workflows, specification, architecture pages, ADRs, and all five `project/backlog/` items untouched, and making no unverified claim of live Pi CLI / Roam interoperability.
- Run `node --test tools/cairn-coord.test.mjs`, `npm test`, `npm run cairn-active -- --check`, and `npm run cairn-check` directly and cleanly (never piped), publish every reviewed unit on `path/cp-cairn-022` under this repository's active `ADR-048` protected-trunk rules (no bootstrap exception, no experimental self-governance), and present the exact checked candidate and documented limits for owner review. Opening acceptance does not authorize candidate acceptance, kit or skill adoption, integration, release, or worktree removal.

## Opening acceptance

```yaml
decision: accepted
accepted_by: sinlalune
accepted_roles: [initiator, reviewer]
accepted_at: 2026-12-25T19:39:24Z
scope_ref: project/coding-paths/CP-CAIRN-022/index.md#definition-of-done
scope_digest: sha256:0429e9136081e4716028c5cee002a34032d35ee0e616dc2f10bdc6ae877bac57
```

Reviewed and accepted by `sinlalune` in the chat on 2026-12-25 (*« Enregistrer et réaliser le chantier C »*): route `full` and multi-unit/control-plane-surface trigger, Definition of done including actual blind-discovery and multi-step continuation trials and honest runtime limits, exact 4-entry `writes:` surface, 18 verified `governs:` pins, zero live-path overlap, explicit exclusions, initial writer `cairn-unit`, and protected pull-request registration (no bootstrap exception) including CI and GitHub Pages rebuild side effects; authorizes registration-only PR merge and path execution, not candidate acceptance, integration, or kit adoption. Amendments: none.

## Documentation coverage

### Required

- `cairn.config.json`, `package.json`, and `project/coding-paths/binding.md` — active post-`CP-CAIRN-020` host configuration (`transport.registration: pull-request`, `transport.integration: pull-request`, `enforcementProfile: ci`, `pathHistoryPolicy: forbidden`) and the package `"files"` delivery boundary that this experimental path must not enter.
- `docs/architecture/02-cairn-1-2.md` and `tools/soundness.md` — current 1.2 architecture baseline and soundness discipline, including the `CP-CAIRN-021` Variant B false-green soundness record.
- `spec/reference/paths.md`, `spec/reference/path-template.md`, `spec/reference/conformance.md`, and `spec/reference/execution-protocol.md` — portable lifecycle, record template, conformance, and single-writer execution rules governing `CP-CAIRN-022` itself.
- `docs/adr/ADR-004-the-checker-reads-what-it-did-not.md`, `docs/adr/ADR-017-the-review-movement.md`, `docs/adr/ADR-020-the-one-edge-and-the-one-writer.md`, `docs/adr/ADR-026-the-readings-that-must-not-lie.md`, `docs/adr/ADR-029-the-checker-asks-the-host-nothing.md`, `docs/adr/ADR-032-registering-on-a-trunk-that-takes-no-direct-push.md`, `docs/adr/ADR-036-the-kit-ships-ponytails-skills-where-the-harness-loads-them.md`, `docs/adr/ADR-047-every-count-is-a-reading.md`, and `docs/adr/ADR-048-protected-trunk-registration-and-closure.md` — governing records for independent fresh-context review, one-writer worktree safety, honest readings and counts, dual skill-discovery surfaces, and protected-trunk pull-request registration and closure.
- `docs/modules/application.md`, `project/log/2026-12-24-cp-cairn-020.md`, and `project/log/2026-12-25-cp-cairn-021.md` — current reference-tool module note and tracked journal evidence of `ADR-048` protected-trunk closure and `CP-CAIRN-021`'s negative Variant B verdict.

### Conditional

- `skills/**`, `tools/cairn.mjs`, `tools/cairn-check.mjs`, `tools/cairn-pilot.mjs`, and `tools/cairn-cycle.test.mjs` — read-only references for installed skill frontmatter/descriptions, kit installation conventions, and disposable-repository fixture patterns; never edited by this path.
- `.github/workflows/cairn.yml` and `.github/workflows/site.yml` — read-only references for trunk-push CI (`protocol`) and GitHub Pages (`site`) rebuild side effects on registration and closure merges.

### Deliberately excluded

- `tools/cairn-check.mjs`, `tools/cairn-active.mjs`, `tools/cairn-audit.mjs`, `tools/cairn-postmortem.mjs`, `tools/cairn-config.mjs`, `tools/cairn-rules.mjs`, `tools/cairn.mjs`, `tools/cairn-pilot.mjs`, `tools/cairn-cycle.test.mjs`, `package.json`, `cairn.lock.json`, and `tools/release.json` — no edits to active reference tools, installer, prior experimental harness, or package delivery files.
- `skills/**`, `.claude/skills/**`, `spec/**`, `docs/architecture/**`, `docs/adr/**`, `site/**`, `.github/workflows/**`, `CHANGELOG.md`, `README.md`, and `project/coding-paths/index.md` — no skill, specification, architecture, ADR, site, workflow, ruleset, release-note, or roadmap-register edits.
- `project/backlog/**` — all five deferred Cairn 1.3 backlog items (`2026-09-25-adopt-reads-links-as-the-checker-does-by-copy.md`, `2026-09-26-cairn-audit-restates-decision-drift.md`, `2026-09-26-chapter-4-does-not-say-how-a-milestone-is-counted.md`, `2026-09-26-the-closing-commits-cannot-carry-the-register.md`, and `2026-09-27-the-stamp-dates-a-release-by-the-clock.md`) were read and are deliberately not taken by this path.
- Live Pi CLI / Roam interoperability tests, paid external services, real pilot repositories, private conversations/sessions, kit release/publication, default adoption of experimental coordination rules, reuse of `CP-CAIRN-021`'s failed Variant B closure prototype, and untracked local notes — never used as fixtures, never linked, and never published.

## Steps

- **S01** — complete (`steps/S01.md`): shared skill index generated directly from repo-local `SKILL.md` frontmatter and disposable Git controls (`tools/cairn-coord.test.mjs`, 5/5 pass, `scripted-lookup` only); `docs/modules/application.md` updated; recorded 1 runtime-required owner launch after registration separately from scope approval and pending trial counters.
- **S02** — complete (`steps/S02.md`): hardened `tools/cairn-coord.test.mjs` against stale capabilities, non-applicable/blank scope (including stale `skill-precedence.json` drift), and deleted required preferred `SKILL.md` (with or without kit counterpart), with neighboring positive controls (6/6 pass, `npm test` 411/411 pass); recorded 1 owner choice of sequencing separately from launch-only prompts and trials.
- **S03** — complete (`steps/S03.md`): unified authorization into one authoritative `resolveMethod` reading current files, exact `projectScope` decision, and `availableTools` (`project/skill-index.json` is a discovery aid with `stale` flag only), added stale homonymous/changed-`requires:` controls with positive restoration, and added compact state-first `D01`–`D04` selection (8/8 pass, `npm test` 413/413 pass); recorded 1 additional owner choice separately from launch-only prompts and trials.
- **S04** — complete (`steps/S04.md`): separated explicitly scripted reader interpretation (`scripted-reader`) from deterministic `authorizeAction` (no keyword classifier, no default-to-edit, literal `=== true` + matching `mandate.scope` + resolved `cairn-unit` for edits, `D01` bound to length-prefixed `candidateResultDigest` rather than `HEAD`, tested against French non-edit prompts, `'false'`/`'true'` strings, missing/recovered method, genuine edits, and fresh clone; 8/8 pass, `npm test` 413/413 pass); recorded 1 additional owner design choice separately.
- **S05** — complete (`steps/S05.md`, immutable): ran independent blind-discovery trial on isolated disposable fixtures (`6` fresh `gemini-helium` readers, `36` batched `P1`–`P6` responses + `3` Antigravity startup-only self-inventories `0/0/9` for repo-only / `.claude/skills/` / `.agents/skills` symlink); preserved `S04` `review-request`-deletion counterexample unfixed; `0` owner prompts during dispatch.
- **S06** — complete (`steps/S06.md`): reproduced `S05` deletion false grant on `b467b72`, then added Git-blob-based `readReviewGate` (`--full-history`, `ls-tree`/`cat-file`, `Set`, `parseReviewJson`) holding edits on orphan receipt, unresolved published request (even both deleted), shallow history (even with `cleared` on disk), unknown/malformed blobs, changed candidate, and stale clearance; separated `standingMandateAllowsEdits` from immediate `authorizesEdits` (9/9 pass, `npm test` 414/414 pass); recorded 1 additional owner sequencing choice separately.
- **S07** — complete (`steps/S07.md`, immutable): reproduced `R1`/`R2` stale-clearance restoration false grant on `d8f466a`, then keyed `readReviewGate` by `(requestId, resultDigest)` with order-independent set difference (`requestedKeys` / `clearedKeys`, no `--reverse`), reused `parseReviewJson(raw, isReceipt)` for receipts, documented legacy ID-less fixture limit, and added Test 10 covering uncommitted/committed restoration, fresh clone, missing receipt, mismatched/ID-less clearances, actual `R2` clearance, malformed receipts, and uncleared `R3` receipt (10/10 pass, `npm test` 415/415 pass); recorded 1 additional owner decision separately.
- **S08** — complete (`steps/S08.md`, immutable): added single-variable local-method controls `D05`–`D09` in `tools/cairn-coord.test.mjs` (`isDeepStrictEqual` check dedup retaining `keyboard`, `entryResolution` common-guarantee floor for `independent-review`, isolated unavailable local method, real pristine-file update preserving customized and unmanaged skills byte-for-byte with covered vs missing guarantee split, non-installing proposals; 13/13 pass, `npm test` 418/418 pass); documented the contrast with unchanged `tools/cairn.mjs` and the two reproduced `S07` causal-order limits (no `S07` repair); recorded 1 additional owner choice separately.
- **S09** — complete (`steps/S09.md`, immutable): fixed all three `D08` defects in `applyExperimentalUpdate` (proven pristine regular files under `skills/` only with `!isAbsolute(relPath)`, `lstatSync().isFile()`, and `Object.hasOwn(baselineKitHashes, relPath)` checked before reading; project-owned and `skills/../` traversal paths protected; guarantees credited only from currently `resolved` providers via `buildSkillIndex`; 13/13 pass, `npm test` 418/418 pass after last code change); preserved `S07` causal-order blockers; recorded 1 additional owner sequencing choice separately.
- **S10** — complete (`steps/S10.md`, immutable): reproduced both `S07` causal-order false grants on `5d2a984`, then replaced unordered set difference in `readReviewGate` with strict Git ancestry (`isStrictAncestor` via `git merge-base --is-ancestor`, originated-blob check over `--format=%H %P`, `requestDirty`-gated `working-only` vs `published` `clearanceSource`, cross-digest `requestId` reuse check across all blobs + working files; 14/14 pass, `npm test` 419/419 pass after last code change); cleared both `S07` causal-order blockers; recorded 1 additional owner sequencing choice separately.
- **S11** — complete (`steps/S11.md`, immutable): reproduced `git rm --cached` bypass on `21b5df6`, then deleted `requestDirty`/`workingClearKey`/`'working-only'` clearance authority from `readReviewGate` so only causally valid Git-recorded originated clearances release a pending review, distinguishing `'committed-local'` from `'proven-shared'` order-independently via `git branch -r --contains` (verified with disposable bare remote before/after push, uncommitted/staged clearances, and `git rm --cached`; 14/14 pass, `npm test` 419/419 pass after last code change); recorded 1 additional owner policy choice separately.
- **S12** — complete (`steps/S12.md`, immutable): reproduced `S11` false `'proven-shared'` on `f882856` (`other`-only push + remote delete without pruning), removed `git branch -r --contains` cache authority from `readReviewGate` (strictly offline `'none' | 'committed-local'`), and added live `verifyHandoff` (`git check-ref-format`, `ls-remote --heads --refs --exit-code` exact match, fresh single-branch recipient recovering causal decision + digest, `authorizesWrites: false`, unknown remote ≠ denied local work; 15/15 pass, `npm test` 420/420 pass after last code change); recorded 1 additional owner policy choice separately.
- **S13** — complete (`steps/S13.md`, immutable): added sorted causal `proof` commit identities to `readReviewGate` and `isDeepStrictEqual(localGate.proof, recipientGate.proof)` to `verifyHandoff` (not requiring identical `HEAD`), rejecting local-only `R1` while remote has no review and local `R2` on same result pushed only to `other` then deleted remotely, while retaining both-never-reviewed (`'none'`), true `R2` (`'proven-shared'`), and peer metadata-only advance (`remoteTip !== HEAD`); 16/16 pass, `npm test` 421/421 pass after last code change; recorded 1 additional owner policy choice separately.
- **S14** — complete (`steps/S14.md`, immutable): added `transferWriter` and `guardedWrite` (`C04`/`R05`) on disposable Git reusing `S13` `verifyHandoff`, proving read-only access to published state without presuming unpublished drafts or granting writes, refusing silence/`stop-requested`/`stop-received`/wrong/stale/tampered transfer and old-writer/`W3`/wrong-scope retries while preserving drafts and admitting only the designated successor after confirmed cessation and explicit scoped transfer (`authoritySource: 'scripted-fixture'`; 17/17 pass, `npm test` 422/422 pass after last code change); recorded 1 additional owner sequencing choice separately.
- **S15** — complete (`steps/S15.md`, immutable): reproduced `S14` stale-clone overwrite and unrelated-repo write on `6ed28b0`, then bound authority to shared canonical per-worktree state (`.git/cairn-writer-lease.json`) with atomic `openSync(..., 'wx')` lock (`withLeaseLock`) and added a real two-process IPC-barrier test (zero sleeps, reusing `guardedWrite` directly) refusing `structuredClone(staleLease)` and mismatched canonical roots while preserving bytes/drafts and all `S14` controls (18/18 pass, `npm test` 423/423 pass after last code change); recorded 1 additional owner design choice separately.
- **S16** — complete (`steps/S16.md`, immutable): executed real multi-step continuity trial (`T0` `081ab75` failing → `T1` `ab4b558` passing → fresh `cairn-reviewer` 3 real findings → `T2` `953b57a` fix + boundary tests → fresh `cairn-reviewer` clean → `T3` self-scripted local stop; corrected in `S17`: `0` decision requests sent/received, `2` synchronous review tool results rather than unsolicited notifications).
- **S17** — complete (`steps/S17.md`, immutable): corrected `S16` reporting in `docs/modules/application.md` and `## Resume`, and executed a real cross-actor scope-widening escalation on disposable `/home/toure/projects/cairn-022-s17-trial` (`18a30a5`): distinct read-only `cairn-reviewer` proposed editing forbidden shared `src/shared/currency.js`; writer stopped before editing and sent `1` actual `ask_orchestrator` request (`0` owner calls during trial); Orchestrator independently verified pre-state and refused expansion (`A`); read-only reproduction confirmed `{ input: 1.005, output: 1 }` with all four SHA-256 digests unchanged.
- **S18** — complete (`steps/S18.md`, immutable): added `evaluateSuspension` and Test 19 (`D13`/`C09`/`C05`/`R05`) across 3 real Node child processes (`primary`, read-only `third`, independent `parallel`) with IPC barriers (zero sleeps) and cooperative `stopped` enforcement — verifying read-only `third`, local vs global suspension (`allowsGlobalSuccess` false on `local`), isolated primary-only confirmation, accumulated stale/wrong/late acks, refused retriggered `start-op` (`opCount === 1`), unconfirmed in-flight op hold, and refused `src/p3.js` write on global suspension (19/19 pass, `npm test` 424/424 pass after last code change); recorded 1 additional owner sequencing choice separately.
- **S19** — complete (`steps/S19.md`, immutable): replaced redundant `S18` ad hoc `targets`/`ackState` scaffolding with `evaluateCascade`, unified `spawnBarrierWorker(code, sessionId = null)` stamping `{ ...msg, channelId: sessionId }` after spread (closing channel-spoofing bypass), derived `requiredActors`/`pendingOps` directly from recorded `delegations` and `ops` (including `delegations: []` and `stop-received` with empty `pendingOps`), made `primary` track delegated children via `cmd: 'delegate'` and emit `relayTo` from its own state (coordinator sends stop to `primary` only), and guarded `msg.generation < currentGen` (19/19 pass, `npm test` 424/424 pass after last code change); recorded 1 additional owner sequencing choice separately.
- **S20** — complete (`steps/S20.md`, immutable): bound `guardedWrite` inside both `S15` and `S20` workers to immutable `SESSION_ID` (`{ ...msg, actorSession: SESSION_ID }`), blocking spoofed `msg.actorSession` writes on real bytes (`third` spoofing `primary`, `W1` spoofing `W2`, and old `primary` spoofing `third` after explicit `R05` transfer) while admitting legitimate `primary` and transferred `third`; replaced `relayTo` with primary-originated `relayFrames` (`{ to, payload: { cmd: 'stop', generation, from: 'primary' } }`), withheld then transparently routed unchanged by coordinator (19/19 pass, `npm test` 424/424 pass after last edit); recorded 1 additional owner sequencing choice separately.
- **S21** — complete (`steps/S21.md`, immutable): added `withBudgetLock`, `readBudget`, `reserveSharedCredit`, `confirmSharedCredit`, `lookupVersionResult`, and Test 20 (`D11`/`C06`) running two real Node child processes (`M1`, `M2`) in distinct disposable Git missions competing for one simulated paid credit with atomic `openSync(..., 'wx')` lockfile, `EEXIST` `'lock-busy'` handling (with `lookupVersionResult` failing closed to `null`), immutable `SESSION_ID` binding on both `paid-dispatch` and `confirm`, on-disk `reservedBeforeDispatch: true` verification against `calls.log`, restart/retry non-replay, single-factor wrong/duplicate confirmations, exhaustion blocking `vA2` without substituting `vA`, positive `(CP-M1, vA)` lookup, and independent free work on `M2` (20/20 pass, `npm test` 425/425 pass after last edit); recorded 1 additional owner sequencing choice separately.
- **S22** — complete (`steps/S22.md`, immutable): added `candidateContributors` (`--full-history`, shallow refusal, `REVIEW_METADATA_FILES` excluded, failing closed on dirty candidate or missing `Cairn-Session:` trailer), `requestReviewIfAbsent` (refusing `await-review` and fail-closed `readReviewGate` holds), `evaluateReviewReturn` (reading live on-disk `project/review-request.json` and `readReviewGate` directly, validating non-empty trimmed IDs/designation, refusing unversioned/wrong-ID/late/undesignated/adverse/non-independent returns), `buildNoSubagentHandoff` (`reviewCompleted: false`, `authorizesWrites: false`), and Test 21 (`D14`/`D15`) including reviewer-becomes-contributor requiring fresh `S-rev-2` for `v2` (21/21 pass, `npm test` 426/426 pass after last edit); recorded 1 additional owner sequencing choice separately.
- **S23** — complete (`steps/S23.md`): added `readCleanHeadFile` and `readMissionBase` (`%H %P` + `ls-tree` single-originating-revision check on `project/mission.json`), bound `evaluateReviewReturn` strictly to committed `HEAD:project/review-request.json` (refusing unstaged/staged reassignment) with trimmed `reviewer` comparison, and bounded `candidateContributors` to `--full-history ${baseCommit}..HEAD` (excluding `REVIEW_METADATA_FILES` + `project/mission.json`) so pre-mission untagged seeds and prior `README.md` edits do not disqualify while missing/dirty/altered/non-ancestor/non-prior mission bases, shallow history, dirty candidate files, merged side-branch reviewer edits, and in-mission untagged commits fail closed (21/21 pass, `npm test` 426/426 pass after last edit); recorded 1 additional owner policy choice separately.

## Resume

### Checkpoint

```text
commit : d44208f3a9b4cc8a733a1e7a28d2e8f6482eb7d3
unit   : 23
base   : d059ec2df87389ee6521a162685bbe9ee27de998
trunk  : b0723c2e7b45984ad8b5bdc9f0c6dab18d4a6645
```

### Next action

Await owner direction for `S24` (remaining `D10`/`D12` controls and/or `tools/soundness.md` synthesis). Do not start `S24` or integration without explicit owner direction.

### Blockers

None.

### Observed runtime counters

- Opening scope approval: `1` (PR `#49`, `b0723c2e7b45984ad8b5bdc9f0c6dab18d4a6645`).
- Observed post-registration launch (between-unit): `1` (`S01`).
- Observed owner choices of sequencing / design / policy (between-unit): `22` (`S02`–`S23`; observed user turns in this runtime, not proven universal necessity).
- Owner prompts during `S05` reader dispatch: `0`.
- Blind-discovery trial (`S05`): `6` fresh `gemini-helium` readers (`36` batched responses) + `3` Antigravity startup-only self-inventories (`0/0/9`, self-reports not telemetry).
- `S16` continuity trial (intra-unit `T0`–`T3`): `2` synchronous `cairn-reviewer` tool results (not unsolicited notifications), `0` orchestrator calls, `0` owner relaunches, `0` decision requests sent/received (`T3` was a self-scripted local stop).
- `S17` escalation trial (intra-unit): `1` distinct read-only actor (`cairn-reviewer`), `1` actual `ask_orchestrator` pause & reply (refusal `A`), `0` owner calls during trial, `0` trial files modified.
- `S18` suspension cascade (automated 3-process fixture): `0` owner calls; scripted stimuli/identities distinct from real IPC messages and file effects.
- `S19` relay cascade (automated 3-process fixture): `0` owner calls; scripted stimuli/identities distinct from real IPC messages and file effects.
- `S20` identity/relay fixture (automated 3-process fixture): `0` owner calls; scripted stimuli/identities and external op state distinct from real IPC messages and file effects.
- `S21` shared-credit fixture (automated 2-process fixture): `0` owner calls; scripted identities/confirmations and simulated paid calls distinct from live providers.
- `S22` review-independence fixture: `0` owner calls; self-declared `Cairn-Session:` trailers and scripted session strings do not cryptographically authenticate real actors or harnesses.
- `S23` mission-base / designation fixture: `0` owner calls; self-declared `Cairn-Session:` trailers and scripted session strings do not cryptographically authenticate real actors or harnesses.

### Reading order

1. `cairn.config.json@535b08cd216c15af6c8ea312ca2fe0e57b204019`, `package.json@7d38548470af7011d97171171531bdceaa6df614`, and `project/coding-paths/binding.md@ecacbbe0dc06bc942790ef7864d6ee49dc5d613d`
2. `docs/architecture/02-cairn-1-2.md@63adb1db5d4e0d36eb75735c96e5ffb4f35b6d38`, `tools/soundness.md@df581dbaaab5a2e6005ec8883183104085552d65`, and `docs/adr/ADR-048-protected-trunk-registration-and-closure.md@625b41826f6d595273201a956f8d105c890e4dfe`
3. `docs/adr/ADR-017-the-review-movement.md@160f854b5ea08ee56af0f14cb5774978b370e111`, `docs/adr/ADR-020-the-one-edge-and-the-one-writer.md@4dabfb709137dd9112c69e0b994514748cab4b69`, `docs/adr/ADR-036-the-kit-ships-ponytails-skills-where-the-harness-loads-them.md@6c0f6cbeeca9c87a099aa6fd12db2b7dfc405493`, and `docs/adr/ADR-047-every-count-is-a-reading.md@92b5d0933834d27ebaf2fe9355357bbb2cc17fdc`
4. `docs/modules/application.md`, `project/log/2026-12-25-cp-cairn-021.md`, and `tools/cairn-cycle.test.mjs`

### Verify

```bash
node --test tools/cairn-coord.test.mjs
npm run cairn-check
npm run cairn-active -- --check
npm test
```
