/**
 * Protected-trunk registration and closure baseline suite (CP-CAIRN-020).
 *
 * Runs real `cairn-check` verdicts from a clean `git archive` export of the
 * unmodified pre-CP-CAIRN-020 baseline commit (no `tools/release.json`) on
 * isolated fictional Git histories that later units can re-evaluate with the
 * candidate checker.
 *
 * Known baseline false successes are asserted explicitly as baseline-only
 * observations so later units can prove every delta. Local `pre-receive` hooks
 * simulate a PR-only trunk; real GitHub ruleset/check behavior is not proven
 * by local trials alone.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { pathToFileURL } from 'node:url'

const BASELINE_COMMIT = '940708e04bc891c158c09d128e4c8c1190fd3921'

const WORKSPACE = process.cwd()
const TODAY = new Date().toISOString().slice(0, 10)
const PATH_ID = 'CP-PROT-001'
const BRANCH = 'path/cp-prot-001'
const REGISTER = 'register/cp-prot-001'
const CLOSE_BRANCH = 'close/cp-prot-001'
const RECORD = `project/coding-paths/${PATH_ID}/index.md`
const STEP = `project/coding-paths/${PATH_ID}/steps/S01.md`
const JOURNAL = `project/log/${TODAY}-${PATH_ID.toLowerCase()}.md`

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 'fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.invalid'
}

const CLEAN_CHECK_ENV = Object.fromEntries(
  Object.entries(GIT_ENV).filter(([k]) => !k.startsWith('GITHUB_') && !k.startsWith('CAIRN_'))
)

const tempDirs = []
const trackDir = (dir) => { tempDirs.push(dir); return dir }

function git(dir, ...args) {
  return execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: GIT_ENV }).trim()
}

function write(dir, rel, content) {
  mkdirSync(dirname(join(dir, rel)), { recursive: true })
  writeFileSync(join(dir, rel), content)
}

function commit(dir, message, paths) {
  git(dir, 'add', ...paths)
  git(dir, 'commit', '-qm', message)
  return git(dir, 'rev-parse', 'HEAD')
}

function runNode(dir, script, ...args) {
  return execFileSync(process.execPath, [script, ...args], {
    cwd: dir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: CLEAN_CHECK_ENV
  })
}

function check(dir, ...args) {
  try {
    const parsed = JSON.parse(runNode(dir, 'tools/cairn-check.mjs', '--json', ...args))
    return toVerdict(true, parsed)
  } catch (error) {
    const parsed = error.stdout ? JSON.parse(error.stdout) : { findings: [] }
    return toVerdict(false, parsed)
  }
}

function toVerdict(ok, parsed) {
  const findings = parsed.findings ?? []
  return {
    ok,
    blocking: findings.filter((f) => f.level === 'blocking').map((f) => f.rule),
    advisory: findings.filter((f) => f.level === 'advisory').map((f) => f.rule),
    messages: findings.filter((f) => f.level === 'blocking').map((f) => `${f.rule}: ${f.message}`)
  }
}

function digestOf(dir, recordPath = RECORD) {
  return runNode(dir, 'tools/cairn-check.mjs', '--scope-digest', `${recordPath}#definition-of-done`).trim()
}

function exportBaseline() {
  const dir = trackDir(mkdtempSync(join(tmpdir(), 'cairn-baseline-export-')))
  const archive = execFileSync('git', ['archive', BASELINE_COMMIT], {
    cwd: WORKSPACE,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe']
  })
  execFileSync('tar', ['-x', '-C', dir], { input: archive, stdio: 'pipe' })
  assert.equal(existsSync(join(dir, 'tools/release.json')), false, 'baseline export must carry no tools/release.json')
  assert.equal(existsSync(join(dir, 'tools/cairn-check.mjs')), true, 'baseline export must include tools/cairn-check.mjs')
  return dir
}

const baselineDir = exportBaseline()
const baselineKit = await import(pathToFileURL(join(baselineDir, 'tools/cairn.mjs')).href)
const baselinePilot = await import(pathToFileURL(join(baselineDir, 'tools/cairn-pilot.mjs')).href)

after(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** Simulate a protected trunk that refuses non-merge pushes to refs/heads/main. */
function installPrOnlyHook(remoteDir) {
  const hook = join(remoteDir, 'hooks/pre-receive')
  writeFileSync(hook, `#!/usr/bin/env bash
set -euo pipefail
while read -r oldrev newrev refname; do
  if [ "$refname" = "refs/heads/main" ]; then
    parents="$(git rev-list --parents -n 1 "$newrev" | wc -w)"
    if [ "$parents" -lt 3 ]; then
      echo "protected-trunk: direct push to $refname refused (merge commit required)" >&2
      exit 1
    fi
  fi
done
`)
  chmodSync(hook, 0o755)
}

function recordText({ id = PATH_ID, branch = BRANCH, base, digest, status = 'running', resolution = 'null', subject = null, writer = 'pilot', stepLinked = false }) {
  const rec = `project/coding-paths/${id}/index.md`
  return `---
type: Cairn Coding Path
title: ${id} — protected closure fixture
description: Fictional path used to verify protected-trunk registration and closure rules.
tags: [coding-path]
timestamp: ${TODAY}T00:00:00Z
cairn:
  id: ${id}
  route: lightweight
  status: ${status}
  current_step: S01
  base_commit: ${base}
  branch: ${branch}
  assigned_writer: ${writer}
  depends_on: []
  subject_commit: ${subject ?? 'null'}
  resolution: ${resolution}
  writes:
    - src/**
    - docs/modules/application.md
    - project/coding-paths/${id}/**
  governs:
    - docs/modules/application.md@${'0'.repeat(40)}
---

# ${id} — protected closure fixture

## Goal

Export one constant and close the path on one exact candidate.

## Definition of done

- \`src/app.js\` exports \`app\`.
- The module note says so.

## Opening acceptance

\`\`\`yaml
decision: accepted
accepted_by: fixture-owner
accepted_roles: [initiator, reviewer]
accepted_at: ${TODAY}T09:00:00Z
scope_ref: ${rec}#definition-of-done
scope_digest: ${digest}
\`\`\`

Reviewed: route lightweight, one unit, one area. Amendments: none.

## Documentation coverage

### Required

- \`docs/modules/application.md\` — the area the constant lives in.

## Steps

${stepLinked ? '- **[S01](./steps/S01.md)** — the constant and its note — COMPLETE' : '- **S01** — in progress'}

## Resume

### Checkpoint

\`\`\`text
commit : ${subject ?? base}
unit   : ${stepLinked ? '01' : '0'}
base   : ${base}
trunk  : ${base}
\`\`\`

### Next action

Close the path.

### Blockers

None.

### Tried and rejected

- Nothing yet.

### Reading order

1. \`docs/modules/application.md\` — the one area.

### Verify

\`\`\`bash
npm run cairn-check
\`\`\`
`
}

function stepText(id = PATH_ID) {
  return `---
type: Cairn Coding Path Step
title: '${id} S01 — the constant and its note'
timestamp: ${TODAY}T00:00:00Z
cairn:
  path: ${id}
  step: S01
---

# ${id} S01

### S01 — the constant and its note — **COMPLETE**

#### Plan

Export one constant and say so in the module note.

#### Work

\`\`\`cairn-unit
step: S01
unit: 01
type: implementation
verified: cairn-check
\`\`\`

- \`src/app.js\` exports \`app\`; the module note names it.

#### Self-review

Lean already.

#### Review

First read, a fresh context given this unit's diff and the two criteria: it found nothing.

#### Verification

\`\`\`text
cairn-check : pass
\`\`\`
`
}

function journalText({ id = PATH_ID, subject, integration }) {
  return `---
type: Cairn Journal Entry
title: ${id} — integrated
timestamp: ${TODAY}T11:00:00Z
cairn:
  path: ${id}
  subject_commit: ${subject}
  integration_commit: ${integration}
  outcome: completed
---

# ${id} — integrated

Fictional integration entry for baseline verification.
`
}

/** Create a disposable installed repo on protected-trunk pull-request transports. */
function makeProtectedRepo({ protectMain = false } = {}) {
  const dir = trackDir(mkdtempSync(join(tmpdir(), 'cairn-prot-repo-')))
  const remote = trackDir(mkdtempSync(join(tmpdir(), 'cairn-prot-remote-')))
  baselineKit.applyPlan(
    baselineKit.planInstall({ ...baselineKit.defaultOptions(), profile: 'ci', transport: 'pull-request', registrationTransport: 'pull-request' }),
    dir
  )
  git(dir, 'init', '-q', '-b', 'main')
  const install = commit(dir, 'Install Cairn', ['-A'])
  git(dir, 'init', '-q', '--bare', remote)
  git(dir, 'remote', 'add', 'origin', remote)
  git(dir, 'push', '-q', '-u', 'origin', 'main')
  if (protectMain) installPrOnlyHook(remote)
  return { dir, remote, install }
}

function registerViaPr(dir, { id = PATH_ID, branch = BRANCH, registerBranch = REGISTER } = {}) {
  const base = git(dir, 'rev-parse', 'HEAD')
  const rec = `project/coding-paths/${id}/index.md`
  write(dir, rec, recordText({ id, branch, base, digest: 'x' }))
  write(dir, rec, recordText({ id, branch, base, digest: digestOf(dir, rec) }))
  runNode(dir, 'tools/cairn-active.mjs')
  git(dir, 'checkout', '-q', '-b', registerBranch)
  const registration = commit(dir, `Register ${id}`, [`project/coding-paths/${id}`, 'project/coding-paths/ACTIVE.md'])
  assert.equal(git(dir, 'rev-parse', 'HEAD^'), base, 'registration commit parent must equal base_commit')
  git(dir, 'push', '-q', '-u', 'origin', registerBranch)
  const prVerdict = check(dir, '--base', 'origin/main')
  git(dir, 'checkout', '-q', 'main')
  git(dir, 'merge', '-q', '--no-ff', '--no-edit', registerBranch)
  const registrationMerge = git(dir, 'rev-parse', 'HEAD')
  git(dir, 'push', '-q', 'origin', 'main')
  const trunkVerdict = check(dir, '--base', base)
  return { base, registration, registrationMerge, prVerdict, trunkVerdict }
}

/** Build a reusable protected-trunk history stopped right after candidate merge M. */
function makeMergedCandidateRepo() {
  const { dir, remote, install } = makeProtectedRepo({ protectMain: true })
  const reg = registerViaPr(dir)
  assert.equal(reg.prVerdict.ok, true, `PR registration failed: ${reg.prVerdict.messages.join('; ')}`)
  assert.equal(reg.trunkVerdict.ok, true, `trunk registration merge failed: ${reg.trunkVerdict.messages.join('; ')}`)

  git(dir, 'checkout', '-q', '-b', BRANCH)
  write(dir, 'src/app.js', 'export const app = true\n')
  write(dir, 'docs/modules/application.md', readFileSync(join(dir, 'docs/modules/application.md'), 'utf8') + '\nExports `app`.\n')
  write(dir, STEP, stepText())
  write(dir, RECORD, recordText({ base: reg.base, digest: digestOf(dir), stepLinked: true }))
  commit(dir, `${PATH_ID} S01: the constant and its note`, ['src/app.js', 'docs/modules/application.md', RECORD, STEP])
  git(dir, 'push', '-q', 'origin', BRANCH)

  const candidate = git(dir, 'rev-parse', 'HEAD')
  write(dir, RECORD, recordText({ base: reg.base, digest: digestOf(dir), status: 'ready', subject: candidate, stepLinked: true }))
  runNode(dir, 'tools/cairn-active.mjs')
  const administrative = commit(dir, `Close ${PATH_ID} candidate ${candidate.slice(0, 7)}`, [RECORD, 'project/coding-paths/ACTIVE.md'])
  git(dir, 'push', '-q', 'origin', BRANCH)
  assert.equal(check(dir, '--base', 'origin/main').ok, true, 'ready commit must pass on branch')

  git(dir, 'checkout', '-q', 'main')
  git(dir, 'merge', '-q', '--no-ff', '--no-edit', BRANCH)
  const merged = git(dir, 'rev-parse', 'HEAD')
  git(dir, 'push', '-q', 'origin', 'main')
  assert.equal(git(dir, 'merge-base', '--is-ancestor', candidate, merged), '')

  return { dir, remote, install, ...reg, candidate, administrative, merged }
}

/** Build one isolated closure commit D on CLOSE_BRANCH from merged M, with an optional mutation. */
function makeIsolatedClosure(ctx, mutate) {
  git(ctx.dir, 'checkout', '-q', '-b', CLOSE_BRANCH, ctx.merged)
  write(ctx.dir, RECORD, recordText({
    base: ctx.base,
    digest: digestOf(ctx.dir),
    status: 'done',
    resolution: 'completed',
    subject: ctx.candidate,
    stepLinked: true
  }))
  runNode(ctx.dir, 'tools/cairn-active.mjs')
  write(ctx.dir, JOURNAL, journalText({ id: PATH_ID, subject: ctx.candidate, integration: ctx.merged }))
  if (mutate) mutate(ctx)
  const closureCommit = commit(ctx.dir, `Record ${PATH_ID} done`, ['-A'])
  assert.equal(git(ctx.dir, 'rev-parse', `${closureCommit}^`), ctx.merged, 'isolated closure commit must sit directly on merged trunk M')
  return closureCommit
}

// ---------------------------------------------------------------------------
// 1. Pinned baseline export & unchanged pilot sanity
// ---------------------------------------------------------------------------

test('baseline: pinned export has no tools/release.json and unchanged pilot passes on both transports', () => {
  assert.equal(existsSync(join(baselineDir, 'tools/release.json')), false)
  for (const transport of ['pull-request', 'manual-git']) {
    const result = baselinePilot.runPilot({ transport })
    assert.ok(result.stages.every((s) => s.ok), `unchanged baseline pilot must pass on ${transport}`)
  }
})

// ---------------------------------------------------------------------------
// 2. Protected-trunk registration (pull-request transport)
// ---------------------------------------------------------------------------

test('baseline registration: direct push refused on protected trunk; metadata-only PR passes; product code in PR refused', () => {
  // Direct registration push rejected by protected trunk hook.
  const direct = makeProtectedRepo({ protectMain: true })
  const base = git(direct.dir, 'rev-parse', 'HEAD')
  write(direct.dir, RECORD, recordText({ base, digest: 'x' }))
  write(direct.dir, RECORD, recordText({ base, digest: digestOf(direct.dir) }))
  runNode(direct.dir, 'tools/cairn-active.mjs')
  commit(direct.dir, `Register ${PATH_ID} directly`, [`project/coding-paths/${PATH_ID}`, 'project/coding-paths/ACTIVE.md'])
  assert.throws(
    () => git(direct.dir, 'push', 'origin', 'main'),
    /direct push to refs\/heads\/main refused/,
    'protected trunk must reject a direct registration push'
  )

  // Metadata-only PR registration passes on branch and after merge.
  const viaPr = makeProtectedRepo({ protectMain: true })
  const reg = registerViaPr(viaPr.dir)
  assert.equal(reg.prVerdict.ok, true, `PR registration failed: ${reg.prVerdict.messages.join('; ')}`)
  assert.equal(reg.trunkVerdict.ok, true, `trunk merge failed: ${reg.trunkVerdict.messages.join('; ')}`)

  // Registration PR carrying product code is refused by the baseline checker.
  const dirty = makeProtectedRepo({ protectMain: false })
  const dirtyBase = git(dirty.dir, 'rev-parse', 'HEAD')
  write(dirty.dir, RECORD, recordText({ base: dirtyBase, digest: 'x' }))
  write(dirty.dir, RECORD, recordText({ base: dirtyBase, digest: digestOf(dirty.dir) }))
  write(dirty.dir, 'src/sneaky.js', 'export const sneaky = true\n')
  runNode(dirty.dir, 'tools/cairn-active.mjs')
  git(dirty.dir, 'checkout', '-q', '-b', REGISTER)
  commit(dirty.dir, `Register ${PATH_ID} with product code`, [`project/coding-paths/${PATH_ID}`, 'project/coding-paths/ACTIVE.md', 'src/sneaky.js'])
  const dirtyVerdict = check(dirty.dir, '--base', 'origin/main')
  assert.equal(dirtyVerdict.ok, false)
  assert.ok(dirtyVerdict.blocking.includes('registration'), `expected registration refusal, got: ${dirtyVerdict.messages.join('; ')}`)
})

// ---------------------------------------------------------------------------
// 3. Valid isolated closure: green on branch, refused at faithful merge
// ---------------------------------------------------------------------------

test('baseline closure: valid isolated closure is green on branch but refused at faithful merge with identical tree', () => {
  const ctx = makeMergedCandidateRepo()
  const closureCommit = makeIsolatedClosure(ctx)

  const branchVerdict = check(ctx.dir, '--base', 'origin/main')
  assert.equal(branchVerdict.ok, true, `expected valid isolated closure green on branch, got: ${branchVerdict.messages.join('; ')}`)

  git(ctx.dir, 'checkout', '-q', 'main')
  git(ctx.dir, 'merge', '-q', '--no-ff', '--no-edit', CLOSE_BRANCH)
  const closeMerge = git(ctx.dir, 'rev-parse', 'HEAD')

  assert.equal(git(ctx.dir, 'rev-parse', `${closeMerge}^1`), ctx.merged, 'merge first parent must be previous trunk M')
  assert.equal(git(ctx.dir, 'rev-parse', `${closeMerge}^2`), closureCommit, 'merge second parent must be isolated closure commit D')
  assert.equal(git(ctx.dir, 'rev-parse', `${closeMerge}^{tree}`), git(ctx.dir, 'rev-parse', `${closureCommit}^{tree}`), 'faithful merge tree must match D identically')

  const mergeVerdict = check(ctx.dir, '--base', ctx.merged)
  assert.equal(mergeVerdict.ok, false, 'baseline checker must refuse merge object carrying done')
  assert.ok(mergeVerdict.blocking.includes('acceptance'), `expected acceptance refusal at faithful merge, got: ${mergeVerdict.messages.join('; ')}`)
})

// ---------------------------------------------------------------------------
// 4. Known baseline FALSE SUCCESSES (explicitly recorded as baseline-only)
// ---------------------------------------------------------------------------

test('baseline-only FALSE SUCCESS: adverse product + module-note revert on done is accepted at 940708e', () => {
  // Deleting src/app.js alone trips `work-unit` (source changed without module note);
  // reverting both product and its module note sails straight through 940708e.
  const ctx = makeMergedCandidateRepo()
  makeIsolatedClosure(ctx, ({ dir, base }) => {
    const baseNote = git(dir, 'show', `${base}:docs/modules/application.md`) + '\n'
    rmSync(join(dir, 'src/app.js'))
    write(dir, 'docs/modules/application.md', baseNote)
  })
  const verdict = check(ctx.dir, '--base', ctx.merged)
  assert.equal(verdict.ok, true, `expected baseline false success on product revert, got: ${verdict.messages.join('; ')}`)
})

test('baseline-only FALSE SUCCESS: assigned_writer mutation on done is accepted at 940708e', () => {
  const ctx = makeMergedCandidateRepo()
  makeIsolatedClosure(ctx, ({ dir }) => {
    const mutated = readFileSync(join(dir, RECORD), 'utf8').replace('assigned_writer: pilot', 'assigned_writer: intruder')
    write(dir, RECORD, mutated)
  })
  const verdict = check(ctx.dir, '--base', ctx.merged)
  assert.equal(verdict.ok, true, `expected baseline false success on assigned_writer mutation, got: ${verdict.messages.join('; ')}`)
})

test('baseline-only FALSE SUCCESS: journal subject_commit pointing at administrative A (not C) is accepted at 940708e', () => {
  const ctx = makeMergedCandidateRepo()
  makeIsolatedClosure(ctx, ({ dir, administrative, merged }) => {
    write(dir, JOURNAL, journalText({ id: PATH_ID, subject: administrative, integration: merged }))
  })
  const verdict = check(ctx.dir, '--base', ctx.merged)
  assert.equal(verdict.ok, true, `expected baseline false success on wrong journal subject_commit, got: ${verdict.messages.join('; ')}`)
})

test('baseline-only FALSE SUCCESS: journal integration_commit pointing at registration merge (not M) is accepted at 940708e', () => {
  const ctx = makeMergedCandidateRepo()
  makeIsolatedClosure(ctx, ({ dir, candidate, registrationMerge }) => {
    write(dir, JOURNAL, journalText({ id: PATH_ID, subject: candidate, integration: registrationMerge }))
  })
  const verdict = check(ctx.dir, '--base', ctx.merged)
  assert.equal(verdict.ok, true, `expected baseline false success on wrong journal integration_commit, got: ${verdict.messages.join('; ')}`)
})

// ---------------------------------------------------------------------------
// 5. Existing baseline refusals already enforced at 940708e
// ---------------------------------------------------------------------------

test('baseline existing refusals: missing journal, wrong-path journal, stale ACTIVE.md, deleted step, bundled second path', () => {
  // Missing journal entry.
  const missingJournal = makeMergedCandidateRepo()
  makeIsolatedClosure(missingJournal, ({ dir }) => { rmSync(join(dir, JOURNAL)) })
  const missingVerdict = check(missingJournal.dir, '--base', missingJournal.merged)
  assert.equal(missingVerdict.ok, false)
  assert.ok(missingVerdict.blocking.includes('journal-entry'), `expected journal-entry, got: ${missingVerdict.messages.join('; ')}`)

  // Wrong-path journal entry.
  const wrongPath = makeMergedCandidateRepo()
  makeIsolatedClosure(wrongPath, ({ dir, candidate, merged }) => {
    write(dir, JOURNAL, journalText({ id: 'CP-OTHER-999', subject: candidate, integration: merged }))
  })
  const wrongVerdict = check(wrongPath.dir, '--base', wrongPath.merged)
  assert.equal(wrongVerdict.ok, false)
  assert.ok(wrongVerdict.blocking.includes('journal-entry'), `expected journal-entry, got: ${wrongVerdict.messages.join('; ')}`)

  // Stale ACTIVE.md.
  const staleActive = makeMergedCandidateRepo()
  makeIsolatedClosure(staleActive, ({ dir }) => {
    const text = readFileSync(join(dir, 'project/coding-paths/ACTIVE.md'), 'utf8')
    write(dir, 'project/coding-paths/ACTIVE.md', text.replace('<!-- cairn:paths:end -->', `- **${PATH_ID}** — stale\n<!-- cairn:paths:end -->`))
  })
  const staleVerdict = check(staleActive.dir, '--base', staleActive.merged)
  assert.equal(staleVerdict.ok, false)
  assert.ok(staleVerdict.blocking.includes('derived-view'), `expected derived-view, got: ${staleVerdict.messages.join('; ')}`)

  // Deleted step record.
  const deletedStep = makeMergedCandidateRepo()
  makeIsolatedClosure(deletedStep, ({ dir }) => { rmSync(join(dir, STEP)) })
  const stepVerdict = check(deletedStep.dir, '--base', deletedStep.merged)
  assert.equal(stepVerdict.ok, false)
  assert.ok(stepVerdict.blocking.includes('record-integrity'), `expected record-integrity, got: ${stepVerdict.messages.join('; ')}`)

  // Bundled second path reaching done in the same commit.
  const bundled = makeMergedCandidateRepo()
  const firstMerged = bundled.merged
  const secondReg = registerViaPr(bundled.dir, { id: 'CP-PROT-002', branch: 'path/cp-prot-002', registerBranch: 'register/cp-prot-002' })
  git(bundled.dir, 'checkout', '-q', '-b', 'path/cp-prot-002')
  write(bundled.dir, 'src/other.js', 'export const other = true\n')
  write(bundled.dir, 'project/coding-paths/CP-PROT-002/steps/S01.md', stepText('CP-PROT-002'))
  write(bundled.dir, 'project/coding-paths/CP-PROT-002/index.md', recordText({
    id: 'CP-PROT-002',
    branch: 'path/cp-prot-002',
    base: secondReg.base,
    digest: digestOf(bundled.dir, 'project/coding-paths/CP-PROT-002/index.md'),
    stepLinked: true
  }))
  commit(bundled.dir, 'CP-PROT-002 S01', ['src/other.js', 'project/coding-paths/CP-PROT-002'])
  const secondCand = git(bundled.dir, 'rev-parse', 'HEAD')
  write(bundled.dir, 'project/coding-paths/CP-PROT-002/index.md', recordText({
    id: 'CP-PROT-002',
    branch: 'path/cp-prot-002',
    base: secondReg.base,
    digest: digestOf(bundled.dir, 'project/coding-paths/CP-PROT-002/index.md'),
    status: 'ready',
    subject: secondCand,
    stepLinked: true
  }))
  runNode(bundled.dir, 'tools/cairn-active.mjs')
  commit(bundled.dir, 'Close CP-PROT-002', ['project/coding-paths/CP-PROT-002/index.md', 'project/coding-paths/ACTIVE.md'])
  git(bundled.dir, 'checkout', '-q', 'main')
  git(bundled.dir, 'merge', '-q', '--no-ff', '--no-edit', 'path/cp-prot-002')
  bundled.merged = git(bundled.dir, 'rev-parse', 'HEAD')
  git(bundled.dir, 'push', '-q', 'origin', 'main')
  makeIsolatedClosure(bundled, ({ dir }) => {
    write(dir, JOURNAL, journalText({ id: PATH_ID, subject: bundled.candidate, integration: firstMerged }))
    write(dir, 'project/coding-paths/CP-PROT-002/index.md', recordText({
      id: 'CP-PROT-002',
      branch: 'path/cp-prot-002',
      base: secondReg.base,
      digest: digestOf(dir, 'project/coding-paths/CP-PROT-002/index.md'),
      status: 'done',
      resolution: 'completed',
      subject: secondCand,
      stepLinked: true
    }))
    write(dir, `project/log/${TODAY}-cp-prot-002.md`, journalText({ id: 'CP-PROT-002', subject: secondCand, integration: bundled.merged }))
    runNode(dir, 'tools/cairn-active.mjs')
  })
  const bundledVerdict = check(bundled.dir, '--base', bundled.merged)
  assert.equal(bundledVerdict.ok, false)
  assert.ok(bundledVerdict.blocking.includes('acceptance'), `expected acceptance on bundled second path, got: ${bundledVerdict.messages.join('; ')}`)
})

// ---------------------------------------------------------------------------
// 6. Pending candidate-checker delta cases (later units of CP-CAIRN-020)
// ---------------------------------------------------------------------------

test.todo('candidate delta: refuse product revert, documentation edits outside closure surface, and writes/governs/base_commit/branch/route/id mutations on done')
test.todo('candidate delta: refuse wrong journal subject_commit and integration_commit while allowing delayed closures after later trunk commits')
test.todo('candidate delta: admit faithful single-path closure merge on unchanged base and refuse merge-time edits, moved trunk base, and withdrawn ready decision')
test.todo('candidate delta: verify fresh-clone concordance of path record, journal entry, and ACTIVE.md on disposable trunk')
