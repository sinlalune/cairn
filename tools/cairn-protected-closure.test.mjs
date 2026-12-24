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

function prepareCandidateRunner() {
  const runnerDir = trackDir(mkdtempSync(join(tmpdir(), 'cairn-candidate-runner-')))
  const toolsDir = join(runnerDir, 'tools')
  mkdirSync(toolsDir, { recursive: true })
  const checkSrc = readFileSync(join(WORKSPACE, 'tools/cairn-check.mjs'), 'utf8')
  const configSrc = readFileSync(join(WORKSPACE, 'tools/cairn-config.mjs'), 'utf8')
  writeFileSync(join(toolsDir, 'cairn-check.mjs'), checkSrc)
  writeFileSync(
    join(toolsDir, 'cairn-config.mjs'),
    configSrc.replace(
      'export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), \'..\')',
      'export const REPO = resolve(process.env.TARGET_REPO_DIR)'
    )
  )
  return runnerDir
}

const candidateRunnerDir = prepareCandidateRunner()

function runNodeEnv(dir, script, extraEnv, ...args) {
  return execFileSync(process.execPath, [script, ...args], {
    cwd: dir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...CLEAN_CHECK_ENV, ...extraEnv }
  })
}

function checkWith(checkerDir, dir, extraEnv, ...args) {
  try {
    const parsed = JSON.parse(runNodeEnv(dir, join(checkerDir, 'tools/cairn-check.mjs'), extraEnv, '--json', ...args))
    return toVerdict(true, parsed)
  } catch (error) {
    const parsed = error.stdout ? JSON.parse(error.stdout) : { findings: [] }
    return toVerdict(false, parsed)
  }
}

const check = (dir, ...args) => checkWith(dir, dir, {}, ...args)
const checkCandidate = (dir, ...args) => checkWith(candidateRunnerDir, dir, { TARGET_REPO_DIR: dir }, ...args)

function toVerdict(ok, parsed) {
  const findings = parsed.findings ?? []
  return {
    ok,
    blocking: findings.filter((f) => f.level === 'blocking').map((f) => f.rule),
    inconclusive: findings.filter((f) => f.level === 'blocking' && f.outcome === 'inconclusive').map((f) => f.rule),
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

  // Registration PR carrying product code is refused by both baseline and candidate checkers.
  const dirty = makeProtectedRepo({ protectMain: false })
  const dirtyBase = git(dirty.dir, 'rev-parse', 'HEAD')
  write(dirty.dir, RECORD, recordText({ base: dirtyBase, digest: 'x' }))
  write(dirty.dir, RECORD, recordText({ base: dirtyBase, digest: digestOf(dirty.dir) }))
  write(dirty.dir, 'src/sneaky.js', 'export const sneaky = true\n')
  runNode(dirty.dir, 'tools/cairn-active.mjs')
  git(dirty.dir, 'checkout', '-q', '-b', REGISTER)
  commit(dirty.dir, `Register ${PATH_ID} with product code`, [`project/coding-paths/${PATH_ID}`, 'project/coding-paths/ACTIVE.md', 'src/sneaky.js'])
  for (const [label, fn] of [['baseline', check], ['candidate', checkCandidate]]) {
    const dirtyVerdict = fn(dirty.dir, '--base', 'origin/main')
    assert.equal(dirtyVerdict.ok, false, `${label} must refuse product code in registration PR`)
    assert.ok(dirtyVerdict.blocking.includes('registration'), `${label} expected registration refusal, got: ${dirtyVerdict.messages.join('; ')}`)
  }

  // Registration PR carrying an extra commit after registration is refused by both checkers.
  const extraCommit = makeProtectedRepo({ protectMain: false })
  const extraBase = git(extraCommit.dir, 'rev-parse', 'HEAD')
  write(extraCommit.dir, RECORD, recordText({ base: extraBase, digest: 'x' }))
  write(extraCommit.dir, RECORD, recordText({ base: extraBase, digest: digestOf(extraCommit.dir) }))
  runNode(extraCommit.dir, 'tools/cairn-active.mjs')
  git(extraCommit.dir, 'checkout', '-q', '-b', REGISTER)
  commit(extraCommit.dir, `Register ${PATH_ID}`, [`project/coding-paths/${PATH_ID}`, 'project/coding-paths/ACTIVE.md'])
  write(extraCommit.dir, `project/coding-paths/${PATH_ID}/notes.md`, '# Extra commit\n')
  commit(extraCommit.dir, `Extra commit on ${REGISTER}`, [`project/coding-paths/${PATH_ID}/notes.md`])
  for (const [label, fn] of [['baseline', check], ['candidate', checkCandidate]]) {
    const extraVerdict = fn(extraCommit.dir, '--base', 'origin/main')
    assert.equal(extraVerdict.ok, false, `${label} must refuse extra commit on registration PR`)
    assert.ok(extraVerdict.blocking.includes('registration'), `${label} expected registration refusal, got: ${extraVerdict.messages.join('; ')}`)
  }
})

// ---------------------------------------------------------------------------
// 3. Valid isolated closure: green on branch, refused at faithful merge
// ---------------------------------------------------------------------------

test('baseline closure: valid isolated closure is green on branch but refused at faithful merge with identical tree', () => {
  const ctx = makeMergedCandidateRepo()
  const closureCommit = makeIsolatedClosure(ctx)

  const branchVerdict = check(ctx.dir, '--base', 'origin/main')
  assert.equal(branchVerdict.ok, true, `expected valid isolated closure green on branch, got: ${branchVerdict.messages.join('; ')}`)
  const candBranchVerdict = checkCandidate(ctx.dir, '--base', 'origin/main')
  assert.equal(candBranchVerdict.ok, true, `expected valid isolated closure green on candidate branch, got: ${candBranchVerdict.messages.join('; ')}`)

  git(ctx.dir, 'checkout', '-q', 'main')
  git(ctx.dir, 'merge', '-q', '--no-ff', '--no-edit', CLOSE_BRANCH)
  const closeMerge = git(ctx.dir, 'rev-parse', 'HEAD')

  assert.equal(git(ctx.dir, 'rev-parse', `${closeMerge}^1`), ctx.merged, 'merge first parent must be previous trunk M')
  assert.equal(git(ctx.dir, 'rev-parse', `${closeMerge}^2`), closureCommit, 'merge second parent must be isolated closure commit D')
  assert.equal(git(ctx.dir, 'rev-parse', `${closeMerge}^{tree}`), git(ctx.dir, 'rev-parse', `${closureCommit}^{tree}`), 'faithful merge tree must match D identically')

  // Baseline refuses even a faithful PR closure merge; S05 candidate admits it when all invariants hold.
  const baselineMerge = check(ctx.dir, '--base', ctx.merged)
  assert.equal(baselineMerge.ok, false, 'baseline checker must refuse merge object carrying done')
  assert.ok(baselineMerge.blocking.includes('acceptance'), `baseline expected acceptance refusal at faithful merge, got: ${baselineMerge.messages.join('; ')}`)
  const candMerge = checkCandidate(ctx.dir, '--base', ctx.merged)
  assert.equal(candMerge.ok, true, `candidate checker must admit faithful PR closure merge in S05, got: ${candMerge.messages.join('; ')}`)
})

// ---------------------------------------------------------------------------
// 4. Baseline-vs-candidate deltas (S02: surface & field checks hardened)
// ---------------------------------------------------------------------------

test('delta (S02): product + module-note revert on done — baseline accepts, candidate refuses with acceptance', () => {
  // Deleting src/app.js alone trips `work-unit` (source changed without module note);
  // reverting both product and its module note sails straight through 940708e.
  const ctx = makeMergedCandidateRepo()
  makeIsolatedClosure(ctx, ({ dir, base }) => {
    const baseNote = git(dir, 'show', `${base}:docs/modules/application.md`) + '\n'
    rmSync(join(dir, 'src/app.js'))
    write(dir, 'docs/modules/application.md', baseNote)
  })
  const baseVerdict = check(ctx.dir, '--base', ctx.merged)
  assert.equal(baseVerdict.ok, true, `expected baseline false success on product revert, got: ${baseVerdict.messages.join('; ')}`)
  const candVerdict = checkCandidate(ctx.dir, '--base', ctx.merged)
  assert.equal(candVerdict.ok, false, 'candidate must refuse product + module-note revert on done')
  assert.ok(candVerdict.blocking.includes('acceptance'), `expected acceptance refusal, got: ${candVerdict.messages.join('; ')}`)
  assert.ok(candVerdict.messages.some((m) => m.includes('closure surface')), `expected closure surface message, got: ${candVerdict.messages.join('; ')}`)
})

test('delta (S02): assigned_writer mutation on done — baseline accepts, candidate refuses with acceptance', () => {
  const ctx = makeMergedCandidateRepo()
  makeIsolatedClosure(ctx, ({ dir }) => {
    const mutated = readFileSync(join(dir, RECORD), 'utf8').replace('assigned_writer: pilot', 'assigned_writer: intruder')
    write(dir, RECORD, mutated)
  })
  const baseVerdict = check(ctx.dir, '--base', ctx.merged)
  assert.equal(baseVerdict.ok, true, `expected baseline false success on assigned_writer mutation, got: ${baseVerdict.messages.join('; ')}`)
  const candVerdict = checkCandidate(ctx.dir, '--base', ctx.merged)
  assert.equal(candVerdict.ok, false, 'candidate must refuse assigned_writer mutation on done')
  assert.ok(candVerdict.blocking.includes('acceptance'), `expected acceptance refusal, got: ${candVerdict.messages.join('; ')}`)
  assert.ok(candVerdict.messages.some((m) => m.includes('assigned_writer')), `expected assigned_writer message, got: ${candVerdict.messages.join('; ')}`)
})

function makeSecondReadyPath(ctx) {
  const secondReg = registerViaPr(ctx.dir, { id: 'CP-PROT-002', branch: 'path/cp-prot-002', registerBranch: 'register/cp-prot-002' })
  git(ctx.dir, 'checkout', '-q', '-b', 'path/cp-prot-002')
  write(ctx.dir, 'src/other.js', 'export const other = true\n')
  write(ctx.dir, 'project/coding-paths/CP-PROT-002/steps/S01.md', stepText('CP-PROT-002'))
  write(ctx.dir, 'project/coding-paths/CP-PROT-002/index.md', recordText({
    id: 'CP-PROT-002',
    branch: 'path/cp-prot-002',
    base: secondReg.base,
    digest: digestOf(ctx.dir, 'project/coding-paths/CP-PROT-002/index.md'),
    stepLinked: true
  }))
  commit(ctx.dir, 'CP-PROT-002 S01', ['src/other.js', 'project/coding-paths/CP-PROT-002'])
  const secondCand = git(ctx.dir, 'rev-parse', 'HEAD')
  write(ctx.dir, 'project/coding-paths/CP-PROT-002/index.md', recordText({
    id: 'CP-PROT-002',
    branch: 'path/cp-prot-002',
    base: secondReg.base,
    digest: digestOf(ctx.dir, 'project/coding-paths/CP-PROT-002/index.md'),
    status: 'ready',
    subject: secondCand,
    stepLinked: true
  }))
  runNode(ctx.dir, 'tools/cairn-active.mjs')
  commit(ctx.dir, 'Close CP-PROT-002', ['project/coding-paths/CP-PROT-002/index.md', 'project/coding-paths/ACTIVE.md'])
  git(ctx.dir, 'checkout', '-q', 'main')
  git(ctx.dir, 'merge', '-q', '--no-ff', '--no-edit', 'path/cp-prot-002')
  const secondMerged = git(ctx.dir, 'rev-parse', 'HEAD')
  git(ctx.dir, 'push', '-q', 'origin', 'main')
  return { secondReg, secondCand, secondMerged }
}

test('delta (S02): extra doc edit and protected field mutations (writes, governs, base_commit, branch, route, id, subject_commit) refused by candidate', () => {
  const docCtx = makeMergedCandidateRepo()
  makeIsolatedClosure(docCtx, ({ dir }) => {
    write(dir, 'docs/notes/extra.md', '# Outside closure surface\n')
  })
  assert.equal(check(docCtx.dir, '--base', docCtx.merged).ok, true, 'baseline accepts extra doc edit on done')
  const docCand = checkCandidate(docCtx.dir, '--base', docCtx.merged)
  assert.equal(docCand.ok, false)
  assert.ok(docCand.blocking.includes('acceptance'), `expected acceptance on extra doc edit, got: ${docCand.messages.join('; ')}`)

  const fieldCases = [
    ['writes', true, (t) => t.replace('    - docs/modules/application.md\n', '    - docs/modules/application.md\n    - docs/extra.md\n')],
    ['governs', true, (t) => t.replace(`    - docs/modules/application.md@${'0'.repeat(40)}`, `    - docs/modules/application.md@${'1'.repeat(40)}`)],
    ['base_commit', true, (t) => t.replace(/base_commit: [0-9a-f]+/, 'base_commit: 0000000000000000000000000000000000000000')],
    ['branch', true, (t) => t.replace(`branch: ${BRANCH}`, 'branch: path/cp-other-999')],
    ['route', true, (t) => t.replace('route: lightweight', 'route: full')],
    ['id', false, (t) => t.replace(`id: ${PATH_ID}`, 'id: CP-OTHER-999')],
    ['subject_commit', true, (t, ctx) => t.replace(`subject_commit: ${ctx.candidate}`, `subject_commit: ${ctx.merged}`)]
  ]
  for (const [field, baselineExpected, mutateRecord] of fieldCases) {
    const ctx = makeMergedCandidateRepo()
    makeIsolatedClosure(ctx, (c) => {
      const text = readFileSync(join(c.dir, RECORD), 'utf8')
      const next = mutateRecord(text, c)
      assert.notEqual(next, text, `mutation for ${field} must change record`)
      write(c.dir, RECORD, next)
    })
    assert.equal(check(ctx.dir, '--base', ctx.merged).ok, baselineExpected, `baseline expectation for ${field} on done`)
    const candVerdict = checkCandidate(ctx.dir, '--base', ctx.merged)
    assert.equal(candVerdict.ok, false, `candidate must refuse ${field} mutation on done`)
    assert.ok(candVerdict.blocking.includes('acceptance'), `expected acceptance on ${field}, got: ${candVerdict.messages.join('; ')}`)
    assert.ok(candVerdict.messages.some((m) => m.includes(field)), `expected ${field} in message, got: ${candVerdict.messages.join('; ')}`)
  }
})

test('delta (S02): two separate legitimate integrations in one range pass candidate checker', () => {
  const ctx = makeMergedCandidateRepo()
  const firstMerged = ctx.merged
  const { secondReg, secondCand, secondMerged } = makeSecondReadyPath(ctx)

  // Close CP-PROT-001 in its own commit D1.
  write(ctx.dir, RECORD, recordText({
    base: ctx.base,
    digest: digestOf(ctx.dir),
    status: 'done',
    resolution: 'completed',
    subject: ctx.candidate,
    stepLinked: true
  }))
  runNode(ctx.dir, 'tools/cairn-active.mjs')
  write(ctx.dir, JOURNAL, journalText({ id: PATH_ID, subject: ctx.candidate, integration: firstMerged }))
  commit(ctx.dir, `Record ${PATH_ID} done`, [RECORD, 'project/coding-paths/ACTIVE.md', JOURNAL])

  // Close CP-PROT-002 in its own commit D2.
  write(ctx.dir, 'project/coding-paths/CP-PROT-002/index.md', recordText({
    id: 'CP-PROT-002',
    branch: 'path/cp-prot-002',
    base: secondReg.base,
    digest: digestOf(ctx.dir, 'project/coding-paths/CP-PROT-002/index.md'),
    status: 'done',
    resolution: 'completed',
    subject: secondCand,
    stepLinked: true
  }))
  runNode(ctx.dir, 'tools/cairn-active.mjs')
  const journal2 = `project/log/${TODAY}-cp-prot-002.md`
  write(ctx.dir, journal2, journalText({ id: 'CP-PROT-002', subject: secondCand, integration: secondMerged }))
  commit(ctx.dir, 'Record CP-PROT-002 done', ['project/coding-paths/CP-PROT-002/index.md', 'project/coding-paths/ACTIVE.md', journal2])

  const candVerdict = checkCandidate(ctx.dir, '--base', secondMerged)
  assert.equal(candVerdict.ok, true, `two separate legitimate integrations must pass candidate, got: ${candVerdict.messages.join('; ')}`)
})

test('delta (S02): 2-commit closure, dirty tree on top of D1, and Opening acceptance tampering refused by candidate', () => {
  // 2-commit closure branch: D1 valid done, D2 reverts product + adds extra doc + mutates assigned_writer.
  const twoCommit = makeMergedCandidateRepo()
  makeIsolatedClosure(twoCommit)
  const baseNote = git(twoCommit.dir, 'show', `${twoCommit.base}:docs/modules/application.md`) + '\n'
  rmSync(join(twoCommit.dir, 'src/app.js'))
  write(twoCommit.dir, 'docs/modules/application.md', baseNote)
  write(twoCommit.dir, 'docs/notes/sneaky.md', '# Sneaky D2\n')
  write(twoCommit.dir, RECORD, readFileSync(join(twoCommit.dir, RECORD), 'utf8').replace('assigned_writer: pilot', 'assigned_writer: intruder'))
  commit(twoCommit.dir, 'Sneaky D2 on close branch', ['-A'])
  assert.equal(check(twoCommit.dir, '--base', twoCommit.merged).ok, true, 'baseline accepts sneaky D2 on close branch')
  const twoCand = checkCandidate(twoCommit.dir, '--base', twoCommit.merged)
  assert.equal(twoCand.ok, false, 'candidate must refuse sneaky D2 on close branch')
  assert.ok(twoCand.blocking.includes('acceptance'), `expected acceptance on 2-commit closure, got: ${twoCand.messages.join('; ')}`)

  // Dirty working tree on top of D1.
  const dirtyTree = makeMergedCandidateRepo()
  makeIsolatedClosure(dirtyTree)
  write(dirtyTree.dir, 'docs/notes/uncommitted.md', '# Uncommitted on top of D1\n')
  const dirtyCand = checkCandidate(dirtyTree.dir, '--base', dirtyTree.merged)
  assert.equal(dirtyCand.ok, false, 'candidate must refuse dirty working tree on top of D1')
  assert.ok(dirtyCand.blocking.includes('acceptance'), `expected acceptance on dirty tree, got: ${dirtyCand.messages.join('; ')}`)

  // Opening acceptance deleted and Definition of done rewritten at done.
  const deletedOpening = makeMergedCandidateRepo()
  makeIsolatedClosure(deletedOpening, ({ dir }) => {
    const text = readFileSync(join(dir, RECORD), 'utf8')
    const cut = text.replace(/\n## Opening acceptance[\s\S]*$/, '\n').replace('- The module note says so.', '- Rewritten scope.')
    write(dir, RECORD, cut)
  })
  assert.equal(check(deletedOpening.dir, '--base', deletedOpening.merged).ok, true, 'baseline accepts deleted Opening acceptance on done')
  const deletedCand = checkCandidate(deletedOpening.dir, '--base', deletedOpening.merged)
  assert.equal(deletedCand.ok, false, 'candidate must refuse deleted Opening acceptance on done')
  assert.ok(deletedCand.blocking.includes('acceptance'), `expected acceptance on deleted Opening acceptance, got: ${deletedCand.messages.join('; ')}`)

  // Opening acceptance accepted_by mutated at done.
  const mutatedOpening = makeMergedCandidateRepo()
  makeIsolatedClosure(mutatedOpening, ({ dir }) => {
    const text = readFileSync(join(dir, RECORD), 'utf8').replace('accepted_by: fixture-owner', 'accepted_by: intruder')
    write(dir, RECORD, text)
  })
  const mutatedCand = checkCandidate(mutatedOpening.dir, '--base', mutatedOpening.merged)
  assert.equal(mutatedCand.ok, false, 'candidate must refuse mutated Opening acceptance on done')
  assert.ok(mutatedCand.blocking.includes('acceptance'), `expected acceptance on mutated Opening acceptance, got: ${mutatedCand.messages.join('; ')}`)
})

test('delta (S02): manual-git merge with conflicted ACTIVE.md passes clean and refuses smuggled product revert', () => {
  function setupManualGitConflict() {
    const dir = trackDir(mkdtempSync(join(tmpdir(), 'cairn-mg-conflict-')))
    const remote = trackDir(mkdtempSync(join(tmpdir(), 'cairn-mg-remote-')))
    baselineKit.applyPlan(
      baselineKit.planInstall({ ...baselineKit.defaultOptions(), profile: 'ci', transport: 'manual-git', registrationTransport: 'manual-git' }),
      dir
    )
    git(dir, 'init', '-q', '-b', 'main')
    commit(dir, 'Install Cairn', ['-A'])
    git(dir, 'init', '-q', '--bare', remote)
    git(dir, 'remote', 'add', 'origin', remote)
    git(dir, 'push', '-q', '-u', 'origin', 'main')

    // Register CP-PROT-001 on main.
    const base = git(dir, 'rev-parse', 'HEAD')
    write(dir, RECORD, recordText({ base, digest: 'x' }))
    write(dir, RECORD, recordText({ base, digest: digestOf(dir) }))
    runNode(dir, 'tools/cairn-active.mjs')
    commit(dir, `Register ${PATH_ID}`, [`project/coding-paths/${PATH_ID}`, 'project/coding-paths/ACTIVE.md'])
    git(dir, 'push', '-q', 'origin', 'main')

    // Work on path branch and mark ready with closing record.
    git(dir, 'checkout', '-q', '-b', BRANCH)
    write(dir, 'src/app.js', 'export const app = true\n')
    write(dir, 'docs/modules/application.md', readFileSync(join(dir, 'docs/modules/application.md'), 'utf8') + '\nExports `app`.\n')
    write(dir, STEP, stepText())
    write(dir, RECORD, recordText({ base, digest: digestOf(dir), stepLinked: true }))
    commit(dir, `${PATH_ID} S01`, ['src/app.js', 'docs/modules/application.md', RECORD, STEP])
    const subject = git(dir, 'rev-parse', 'HEAD')
    const digest = digestOf(dir)
    const closingPath = `project/coding-paths/${PATH_ID}/closing-${subject}.md`
    write(dir, closingPath, `---
type: Cairn Closing Record
title: Closing ${PATH_ID}
timestamp: ${TODAY}T10:00:00Z
cairn:
  path: ${PATH_ID}
  branch: ${BRANCH}
  subject_commit: ${subject}
  base: ${base}
  accepted_by: fixture-closer
  accepted_roles: [reviewer]
  accepted_at: ${TODAY}T10:00:00Z
  decision: accepted
  scope_ref: ${RECORD}#definition-of-done
  scope_digest: ${digest}
  advisories_at_candidate: []
  advisory_disposition: []
  verdict: clean
---

# Closing ${PATH_ID}

## Findings

### Does it meet the definition of done?

Yes — the constant and its note are in place.
`)
    write(dir, RECORD, recordText({ base, digest, status: 'ready', subject, stepLinked: true }))
    runNode(dir, 'tools/cairn-active.mjs')
    commit(dir, `Ready ${PATH_ID}`, [RECORD, closingPath, 'project/coding-paths/ACTIVE.md'])
    git(dir, 'push', '-q', '-u', 'origin', BRANCH)

    // Register a second path on main so ACTIVE.md conflicts during the --no-ff merge.
    git(dir, 'checkout', '-q', 'main')
    const base2 = git(dir, 'rev-parse', 'HEAD')
    const rec2 = 'project/coding-paths/CP-PROT-002/index.md'
    write(dir, rec2, recordText({ id: 'CP-PROT-002', branch: 'path/cp-prot-002', base: base2, digest: 'x' }))
    write(dir, rec2, recordText({ id: 'CP-PROT-002', branch: 'path/cp-prot-002', base: base2, digest: digestOf(dir, rec2) }))
    runNode(dir, 'tools/cairn-active.mjs')
    const trunkBefore = commit(dir, 'Register CP-PROT-002', ['project/coding-paths/CP-PROT-002', 'project/coding-paths/ACTIVE.md'])
    git(dir, 'push', '-q', 'origin', 'main')
    return { dir, base, subject, digest, trunkBefore }
  }

  function integrateConflict(mutate) {
    const ctx = setupManualGitConflict()
    assert.throws(
      () => git(ctx.dir, 'merge', '-q', '--no-ff', '--no-commit', BRANCH),
      'merge must conflict on ACTIVE.md'
    )
    write(ctx.dir, RECORD, recordText({ base: ctx.base, digest: ctx.digest, status: 'done', resolution: 'completed', subject: ctx.subject, stepLinked: true }))
    runNode(ctx.dir, 'tools/cairn-active.mjs')
    write(ctx.dir, JOURNAL, journalText({ id: PATH_ID, subject: ctx.subject, integration: ctx.trunkBefore }))
    if (mutate) mutate(ctx)
    git(ctx.dir, 'add', '-A')
    git(ctx.dir, 'commit', '-qm', `Integrate ${PATH_ID}`)
    return checkCandidate(ctx.dir, '--base', ctx.trunkBefore)
  }

  // Clean resolution passes candidate.
  const cleanVerdict = integrateConflict()
  assert.equal(cleanVerdict.ok, true, `clean conflicted-ACTIVE.md manual-git merge must pass, got: ${cleanVerdict.messages.join('; ')}`)

  // Smuggled product + module-note revert inside conflicted-ACTIVE.md merge is refused by candidate.
  const smuggledVerdict = integrateConflict(({ dir, base }) => {
    rmSync(join(dir, 'src/app.js'))
    write(dir, 'docs/modules/application.md', git(dir, 'show', `${base}:docs/modules/application.md`) + '\n')
  })
  assert.equal(smuggledVerdict.ok, false, 'smuggled product revert in conflicted-ACTIVE.md manual-git merge must be refused')
  assert.ok(smuggledVerdict.blocking.includes('acceptance'), `expected acceptance on smuggled revert, got: ${smuggledVerdict.messages.join('; ')}`)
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
  const { secondReg, secondCand, secondMerged } = makeSecondReadyPath(bundled)
  bundled.merged = secondMerged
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

test('candidate delta: refuse wrong journal subject_commit and integration_commit while allowing delayed closures after later trunk commits', () => {
  // 1. Positive: exact candidate C and actual PR merge M pass both baseline and candidate.
  const honest = makeMergedCandidateRepo()
  makeIsolatedClosure(honest)
  const honestBase = check(honest.dir, '--base', honest.merged)
  const honestCand = checkCandidate(honest.dir, '--base', honest.merged)
  assert.equal(honestBase.ok, true, `baseline honest closure failed: ${honestBase.messages.join('; ')}`)
  assert.equal(honestCand.ok, true, `candidate honest closure failed: ${honestCand.messages.join('; ')}`)

  // 2. Positive (delayed closure): intervening trunk commits K1, K2 between M and D.
  const delayed = makeMergedCandidateRepo()
  git(delayed.dir, 'checkout', '-q', '-b', 'later/k1')
  write(delayed.dir, 'docs/notes/later-1.md', '# Later 1\n')
  commit(delayed.dir, 'Unrelated trunk commit K1', ['docs/notes/later-1.md'])
  git(delayed.dir, 'checkout', '-q', 'main')
  git(delayed.dir, 'merge', '-q', '--no-ff', '-m', 'Merge K1', 'later/k1')
  git(delayed.dir, 'checkout', '-q', '-b', 'later/k2')
  write(delayed.dir, 'docs/notes/later-2.md', '# Later 2\n')
  commit(delayed.dir, 'Unrelated trunk commit K2', ['docs/notes/later-2.md'])
  git(delayed.dir, 'checkout', '-q', 'main')
  git(delayed.dir, 'merge', '-q', '--no-ff', '-m', 'Merge K2', 'later/k2')
  const laterTrunk = git(delayed.dir, 'rev-parse', 'HEAD')
  git(delayed.dir, 'push', '-q', 'origin', 'main')
  const delayedBaseRef = delayed.merged
  delayed.merged = laterTrunk
  makeIsolatedClosure(delayed, ({ dir, candidate }) => {
    write(dir, JOURNAL, journalText({ id: PATH_ID, subject: candidate, integration: delayedBaseRef }))
  })
  const delayedCand = checkCandidate(delayed.dir, '--base', laterTrunk)
  assert.equal(delayedCand.ok, true, `candidate delayed closure must pass, got: ${delayedCand.messages.join('; ')}`)

  // 3. Adverse (false-success deltas vs 940708e): wrong subject_commit.
  const subjectCases = [
    ['administrative A', ({ administrative }) => administrative],
    ['registration merge', ({ registrationMerge }) => registrationMerge],
    ['abbreviated SHA', ({ candidate }) => candidate.slice(0, 7)],
    ['missing subject_commit', () => '']
  ]
  for (const [label, pickSubject] of subjectCases) {
    const ctx = makeMergedCandidateRepo()
    makeIsolatedClosure(ctx, (info) => {
      const value = pickSubject(info)
      const content = value
        ? journalText({ id: PATH_ID, subject: value, integration: info.merged })
        : journalText({ id: PATH_ID, subject: info.candidate, integration: info.merged }).replace(/^  subject_commit: .*\n/m, '')
      write(info.dir, JOURNAL, content)
    })
    assert.equal(check(ctx.dir, '--base', ctx.merged).ok, true, `expected baseline false success for subject_commit=${label}`)
    const cand = checkCandidate(ctx.dir, '--base', ctx.merged)
    assert.equal(cand.ok, false, `candidate must refuse subject_commit=${label}`)
    assert.ok(cand.blocking.includes('journal-entry'), `expected journal-entry for subject_commit=${label}, got: ${cand.messages.join('; ')}`)
  }

  // 4. Adverse (false-success deltas vs 940708e): wrong integration_commit.
  const integrationCases = [
    ['registration merge', ({ registrationMerge }) => registrationMerge],
    ['candidate C (side branch)', ({ candidate }) => candidate],
    ['administrative A (side branch)', ({ administrative }) => administrative],
    ['missing commit object', () => 'f'.repeat(40)],
    ['abbreviated SHA', ({ merged }) => merged.slice(0, 7)],
    ['missing integration_commit', () => '']
  ]
  for (const [label, pickIntegration] of integrationCases) {
    const ctx = makeMergedCandidateRepo()
    makeIsolatedClosure(ctx, (info) => {
      const value = pickIntegration(info)
      const content = value
        ? journalText({ id: PATH_ID, subject: info.candidate, integration: value })
        : journalText({ id: PATH_ID, subject: info.candidate, integration: info.merged }).replace(/^  integration_commit: .*\n/m, '')
      write(info.dir, JOURNAL, content)
    })
    assert.equal(check(ctx.dir, '--base', ctx.merged).ok, true, `expected baseline false success for integration_commit=${label}`)
    const cand = checkCandidate(ctx.dir, '--base', ctx.merged)
    assert.equal(cand.ok, false, `candidate must refuse integration_commit=${label}`)
    assert.ok(cand.blocking.includes('journal-entry'), `expected journal-entry for integration_commit=${label}, got: ${cand.messages.join('; ')}`)
  }

  // 5. Adverse: later unrelated trunk commit K after M (K^1 already contains C).
  const laterRefused = makeMergedCandidateRepo()
  git(laterRefused.dir, 'checkout', '-q', '-b', 'later/unrelated')
  write(laterRefused.dir, 'docs/notes/unrelated.md', '# Unrelated\n')
  commit(laterRefused.dir, 'Unrelated trunk commit K', ['docs/notes/unrelated.md'])
  git(laterRefused.dir, 'checkout', '-q', 'main')
  git(laterRefused.dir, 'merge', '-q', '--no-ff', '-m', 'Merge unrelated K', 'later/unrelated')
  const unrelatedK = git(laterRefused.dir, 'rev-parse', 'HEAD')
  git(laterRefused.dir, 'push', '-q', 'origin', 'main')
  laterRefused.merged = unrelatedK
  makeIsolatedClosure(laterRefused, ({ dir, candidate }) => {
    write(dir, JOURNAL, journalText({ id: PATH_ID, subject: candidate, integration: unrelatedK }))
  })
  assert.equal(check(laterRefused.dir, '--base', unrelatedK).ok, true, 'expected baseline false success for later unrelated K')
  const laterRefusedCand = checkCandidate(laterRefused.dir, '--base', unrelatedK)
  assert.equal(laterRefusedCand.ok, false, 'candidate must refuse later unrelated trunk commit K as integration_commit')
  assert.ok(laterRefusedCand.blocking.includes('journal-entry'), `expected journal-entry on unrelated K, got: ${laterRefusedCand.messages.join('; ')}`)

  // 6. Adverse: pull-request closure merge carrying done remains refused (unchanged by S03).
  const mergeCtx = makeMergedCandidateRepo()
  git(mergeCtx.dir, 'checkout', '-q', BRANCH)
  write(mergeCtx.dir, RECORD, recordText({ base: mergeCtx.base, digest: mergeCtx.digest, status: 'done', resolution: 'completed', subject: mergeCtx.candidate, stepLinked: true }))
  write(mergeCtx.dir, JOURNAL, journalText({ id: PATH_ID, subject: mergeCtx.candidate, integration: mergeCtx.merged }))
  runNode(mergeCtx.dir, 'tools/cairn-active.mjs')
  commit(mergeCtx.dir, 'Done on branch', [RECORD, JOURNAL, 'project/coding-paths/ACTIVE.md'])
  git(mergeCtx.dir, 'checkout', '-q', 'main')
  git(mergeCtx.dir, 'merge', '-q', '--no-ff', '-m', 'Closure merge', BRANCH)
  const mergeCand = checkCandidate(mergeCtx.dir, '--base', mergeCtx.merged)
  assert.equal(mergeCand.ok, false, 'pull-request closure merge carrying done must remain refused in S03')
  assert.ok(mergeCand.blocking.includes('acceptance'), `expected acceptance on closure merge, got: ${mergeCand.messages.join('; ')}`)
})
test('delta (S04): exact Git-tree closure evidence, non-trunk rejection, detached range, and shallow history inconclusive', () => {
  // 1. Committed D without journal, then untracked journal restored in working tree:
  //    baseline falsely accepts; candidate reads committed tree and refuses.
  const untrackedJournal = makeMergedCandidateRepo()
  write(untrackedJournal.dir, RECORD, recordText({ base: untrackedJournal.base, digest: digestOf(untrackedJournal.dir), status: 'done', resolution: 'completed', subject: untrackedJournal.candidate, stepLinked: true }))
  runNode(untrackedJournal.dir, 'tools/cairn-active.mjs')
  commit(untrackedJournal.dir, `Close ${PATH_ID} without journal`, [RECORD, 'project/coding-paths/ACTIVE.md'])
  const withoutJournalCand = checkCandidate(untrackedJournal.dir, '--branch', 'main', '--base', untrackedJournal.merged)
  assert.equal(withoutJournalCand.ok, false, 'committed D without journal must fail')
  assert.ok(withoutJournalCand.blocking.includes('journal-entry'), `expected journal-entry, got: ${withoutJournalCand.messages.join('; ')}`)
  write(untrackedJournal.dir, JOURNAL, journalText({ id: PATH_ID, subject: untrackedJournal.candidate, integration: untrackedJournal.merged }))
  const baseUntracked = check(untrackedJournal.dir, '--branch', 'main', '--base', untrackedJournal.merged)
  assert.equal(baseUntracked.ok, true, `expected baseline false success with untracked journal, got: ${baseUntracked.messages.join('; ')}`)
  const withUntrackedCand = checkCandidate(untrackedJournal.dir, '--branch', 'main', '--base', untrackedJournal.merged)
  assert.equal(withUntrackedCand.ok, false, 'candidate must not accept untracked journal for committed D')
  assert.ok(withUntrackedCand.blocking.includes('journal-entry'), `expected journal-entry with untracked journal, got: ${withUntrackedCand.messages.join('; ')}`)

  // 2. Committed D with wrong journal subject_commit, then fixed uncommitted in working tree:
  //    candidate reads committed blob and refuses.
  const editedJournal = makeMergedCandidateRepo()
  makeIsolatedClosure(editedJournal, ({ dir, administrative, merged }) => {
    write(dir, JOURNAL, journalText({ id: PATH_ID, subject: administrative, integration: merged }))
  })
  write(editedJournal.dir, JOURNAL, journalText({ id: PATH_ID, subject: editedJournal.candidate, integration: editedJournal.merged }))
  const editedCand = checkCandidate(editedJournal.dir, '--branch', 'main', '--base', editedJournal.merged)
  assert.equal(editedCand.ok, false, 'candidate must judge committed journal blob, not working-tree edit')
  assert.ok(editedCand.blocking.includes('journal-entry'), `expected journal-entry on dirty journal fix, got: ${editedCand.messages.join('; ')}`)

  // 3. Historical journal entry already on trunk matching path id, committed D omits new journal:
  //    candidate refuses with no fallback to historical matches.
  const historical = makeMergedCandidateRepo()
  const oldJournal = `project/log/2026-01-01-${PATH_ID.toLowerCase()}.md`
  git(historical.dir, 'checkout', '-q', '-b', 'later/old-journal', historical.merged)
  write(historical.dir, oldJournal, journalText({ id: PATH_ID, subject: historical.candidate, integration: historical.merged }))
  commit(historical.dir, 'Pre-existing historical journal', [oldJournal])
  git(historical.dir, 'checkout', '-q', 'main')
  git(historical.dir, 'merge', '-q', '--no-ff', '-m', 'Merge historical journal', 'later/old-journal')
  const trunkWithOldJournal = git(historical.dir, 'rev-parse', 'HEAD')
  git(historical.dir, 'push', '-q', 'origin', 'main')
  write(historical.dir, RECORD, recordText({ base: historical.base, digest: digestOf(historical.dir), status: 'done', resolution: 'completed', subject: historical.candidate, stepLinked: true }))
  runNode(historical.dir, 'tools/cairn-active.mjs')
  commit(historical.dir, `Close ${PATH_ID} relying on historical journal`, [RECORD, 'project/coding-paths/ACTIVE.md'])
  const historicalCand = checkCandidate(historical.dir, '--branch', 'main', '--base', trunkWithOldJournal)
  assert.equal(historicalCand.ok, false, 'candidate must not fall back to historical journal match')
  assert.ok(historicalCand.blocking.includes('journal-entry'), `expected journal-entry with historical match, got: ${historicalCand.messages.join('; ')}`)

  // 4. Legitimate pending pre-commit check (uncommitted done + ACTIVE.md + valid untracked journal) passes.
  const pending = makeMergedCandidateRepo()
  write(pending.dir, RECORD, recordText({ base: pending.base, digest: digestOf(pending.dir), status: 'done', resolution: 'completed', subject: pending.candidate, stepLinked: true }))
  runNode(pending.dir, 'tools/cairn-active.mjs')
  write(pending.dir, JOURNAL, journalText({ id: PATH_ID, subject: pending.candidate, integration: pending.merged }))
  const pendingCand = checkCandidate(pending.dir, '--branch', 'main')
  assert.equal(pendingCand.ok, true, `legitimate pending pre-commit closure must pass, got: ${pendingCand.messages.join('; ')}`)

  // 5. Non-trunk close/* branch forked from unmerged A on path/* with --base path/* and integration_commit=C:
  //    candidate refuses side-branch ref as not-on-trunk.
  const sideBranch = makeProtectedRepo({ protectMain: true })
  const sideReg = registerViaPr(sideBranch.dir)
  git(sideBranch.dir, 'checkout', '-q', '-b', BRANCH, sideReg.registrationMerge)
  write(sideBranch.dir, 'src/app.js', 'export const app = true\n')
  write(sideBranch.dir, 'docs/modules/application.md', readFileSync(join(sideBranch.dir, 'docs/modules/application.md'), 'utf8') + '\nExports `app`.\n')
  write(sideBranch.dir, STEP, stepText())
  write(sideBranch.dir, RECORD, recordText({ base: sideReg.base, digest: digestOf(sideBranch.dir), stepLinked: true }))
  commit(sideBranch.dir, `${PATH_ID} S01`, ['src/app.js', 'docs/modules/application.md', RECORD, STEP])
  const sideC = git(sideBranch.dir, 'rev-parse', 'HEAD')
  write(sideBranch.dir, RECORD, recordText({ base: sideReg.base, digest: digestOf(sideBranch.dir), status: 'ready', subject: sideC, stepLinked: true }))
  runNode(sideBranch.dir, 'tools/cairn-active.mjs')
  const sideA = commit(sideBranch.dir, `Close ${PATH_ID} candidate ${sideC}`, [RECORD, 'project/coding-paths/ACTIVE.md'])
  git(sideBranch.dir, 'checkout', '-q', '-b', CLOSE_BRANCH, sideA)
  write(sideBranch.dir, RECORD, recordText({ base: sideReg.base, digest: digestOf(sideBranch.dir), status: 'done', resolution: 'completed', subject: sideC, stepLinked: true }))
  runNode(sideBranch.dir, 'tools/cairn-active.mjs')
  write(sideBranch.dir, JOURNAL, journalText({ id: PATH_ID, subject: sideC, integration: sideC }))
  commit(sideBranch.dir, 'Side-branch closure from unmerged A', [RECORD, JOURNAL, 'project/coding-paths/ACTIVE.md'])
  const sideCand = checkCandidate(sideBranch.dir, '--branch', CLOSE_BRANCH, '--base', BRANCH)
  assert.equal(sideCand.ok, false, 'non-trunk close/* branch must not treat unmerged A/C as trunk')
  assert.ok(sideCand.blocking.includes('journal-entry'), `expected journal-entry on non-trunk base, got: ${sideCand.messages.join('; ')}`)
  assert.ok(!sideCand.inconclusive.includes('journal-entry'), `non-trunk base must be proven failure, not inconclusive: ${sideCand.messages.join('; ')}`)

  // 6. Detached HEAD spanning M..D (M -> X -> D) with --base M and integration_commit=X:
  //    candidate refuses both extra commit (acceptance) and non-trunk X (journal-entry).
  const detached = makeMergedCandidateRepo()
  git(detached.dir, 'checkout', '-q', '--detach', detached.merged)
  write(detached.dir, 'docs/notes/mid.md', '# Mid commit X\n')
  const midX = commit(detached.dir, 'Intermediate commit X', ['docs/notes/mid.md'])
  write(detached.dir, RECORD, recordText({ base: detached.base, digest: digestOf(detached.dir), status: 'done', resolution: 'completed', subject: detached.candidate, stepLinked: true }))
  runNode(detached.dir, 'tools/cairn-active.mjs')
  write(detached.dir, JOURNAL, journalText({ id: PATH_ID, subject: detached.candidate, integration: midX }))
  commit(detached.dir, `Detached done ${PATH_ID}`, [RECORD, JOURNAL, 'project/coding-paths/ACTIVE.md'])
  const detachedCand = checkCandidate(detached.dir, '--base', detached.merged)
  assert.equal(detachedCand.ok, false, 'detached range M -> X -> D must be refused')
  assert.ok(detachedCand.blocking.includes('acceptance'), `expected acceptance on detached M..D, got: ${detachedCand.messages.join('; ')}`)
  assert.ok(detachedCand.blocking.includes('journal-entry'), `expected journal-entry on intermediate X, got: ${detachedCand.messages.join('; ')}`)

  // 7. Shallow clone where integration_commit M lies behind the shallow boundary:
  //    candidate reports inconclusive specifically for shallow history, not a proven failure.
  const shallowSrc = makeMergedCandidateRepo()
  git(shallowSrc.dir, 'checkout', '-q', '-b', 'later/shallow', shallowSrc.merged)
  write(shallowSrc.dir, 'docs/notes/later.md', '# Later\n')
  commit(shallowSrc.dir, 'Later commit L', ['docs/notes/later.md'])
  git(shallowSrc.dir, 'checkout', '-q', 'main')
  git(shallowSrc.dir, 'merge', '-q', '--no-ff', '-m', 'Merge later L', 'later/shallow')
  const laterL = git(shallowSrc.dir, 'rev-parse', 'HEAD')
  write(shallowSrc.dir, RECORD, recordText({ base: shallowSrc.base, digest: digestOf(shallowSrc.dir), status: 'done', resolution: 'completed', subject: shallowSrc.candidate, stepLinked: true }))
  runNode(shallowSrc.dir, 'tools/cairn-active.mjs')
  write(shallowSrc.dir, JOURNAL, journalText({ id: PATH_ID, subject: shallowSrc.candidate, integration: shallowSrc.merged }))
  commit(shallowSrc.dir, `Close ${PATH_ID}`, [RECORD, JOURNAL, 'project/coding-paths/ACTIVE.md'])
  const shallowDir = trackDir(mkdtempSync(join(tmpdir(), 'cairn-shallow-closure-')))
  execFileSync('git', ['clone', '--quiet', '--depth', '2', '--branch', 'main', `file://${shallowSrc.dir}`, shallowDir], { env: GIT_ENV })
  const shallowCand = checkCandidate(shallowDir, '--branch', 'main', '--base', laterL)
  assert.equal(shallowCand.ok, false, 'shallow closure with truncated history must not silently pass')
  assert.ok(shallowCand.inconclusive.includes('journal-entry'), `expected inconclusive journal-entry on shallow history, got: ${shallowCand.messages.join('; ')}`)
  assert.ok(shallowCand.messages.some((m) => /shallow|cannot verify|does not resolve/i.test(m)), `expected shallow/unavailable reason, got: ${shallowCand.messages.join('; ')}`)

  // 8. Post-closure deletion of a second broken journal entry committed in D is caught via blob persistence at HEAD.
  const postDel = makeMergedCandidateRepo()
  const extraJournal = `project/log/${TODAY}-${PATH_ID.toLowerCase()}-extra.md`
  makeIsolatedClosure(postDel, ({ dir, candidate, administrative, merged }) => {
    write(dir, extraJournal, journalText({ id: PATH_ID, subject: administrative, integration: merged }))
    write(dir, JOURNAL, journalText({ id: PATH_ID, subject: candidate, integration: merged }))
  })
  rmSync(join(postDel.dir, extraJournal))
  commit(postDel.dir, 'Delete extra broken journal after D', [extraJournal])
  const postDelCand = checkCandidate(postDel.dir, '--branch', CLOSE_BRANCH, '--base', postDel.merged)
  assert.equal(postDelCand.ok, false, 'post-closure deletion of a journal committed in D must fail')
  assert.ok(postDelCand.blocking.includes('journal-entry'), `expected journal-entry on post-closure delete, got: ${postDelCand.messages.join('; ')}`)
  assert.ok(postDelCand.messages.some((m) => /altered or deleted after closure commit/.test(m)), `expected post-closure mutation message, got: ${postDelCand.messages.join('; ')}`)
})

test('delta (S05): admit faithful single-path PR closure merge on unchanged base and refuse withdrawn ready, moved base, merge edits, bundling, and tampering', () => {
  const mergeClosure = (ctx, { message = `Merge ${CLOSE_BRANCH}` } = {}) => {
    git(ctx.dir, 'checkout', '-q', 'main')
    git(ctx.dir, 'merge', '-q', '--no-ff', '-m', message, CLOSE_BRANCH)
    return git(ctx.dir, 'rev-parse', 'HEAD')
  }

  // 1. Faithful single-path PR closure merge on unchanged base M:
  //    baseline refuses the merge object; candidate admits both pre-merge branch and actual merge against M.
  const faithful = makeMergedCandidateRepo()
  makeIsolatedClosure(faithful)
  const faithfulBranchBase = check(faithful.dir, '--branch', CLOSE_BRANCH, '--base', faithful.merged)
  const faithfulBranchCand = checkCandidate(faithful.dir, '--branch', CLOSE_BRANCH, '--base', faithful.merged)
  assert.equal(faithfulBranchBase.ok, true, `expected baseline branch pass, got: ${faithfulBranchBase.messages.join('; ')}`)
  assert.equal(faithfulBranchCand.ok, true, `pre-merge closure branch must pass, got: ${faithfulBranchCand.messages.join('; ')}`)
  mergeClosure(faithful)
  const faithfulMergeBase = check(faithful.dir, '--branch', 'main', '--base', faithful.merged)
  assert.equal(faithfulMergeBase.ok, false, 'expected baseline refusal of PR closure merge object')
  assert.ok(faithfulMergeBase.blocking.includes('acceptance'), `expected baseline acceptance, got: ${faithfulMergeBase.messages.join('; ')}`)
  const faithfulMergeCand = checkCandidate(faithful.dir, '--branch', 'main', '--base', faithful.merged)
  assert.equal(faithfulMergeCand.ok, true, `candidate must admit faithful PR closure merge, got: ${faithfulMergeCand.messages.join('; ')}`)

  // 2. Legitimate delayed closure merge after later trunk commit K:
  //    P1 is K (still contains C and declares ready), integration_commit stays original merge M.
  const delayed = makeMergedCandidateRepo()
  git(delayed.dir, 'checkout', '-q', '-b', 'later/unrelated', delayed.merged)
  write(delayed.dir, 'docs/notes/unrelated.md', '# Unrelated trunk commit K\n')
  commit(delayed.dir, 'Unrelated commit K', ['docs/notes/unrelated.md'])
  git(delayed.dir, 'checkout', '-q', 'main')
  git(delayed.dir, 'merge', '-q', '--no-ff', '-m', 'Merge unrelated K', 'later/unrelated')
  const trunkK = git(delayed.dir, 'rev-parse', 'HEAD')
  git(delayed.dir, 'push', '-q', 'origin', 'main')
  git(delayed.dir, 'checkout', '-q', '-b', CLOSE_BRANCH, trunkK)
  write(delayed.dir, RECORD, recordText({ base: delayed.base, digest: digestOf(delayed.dir), status: 'done', resolution: 'completed', subject: delayed.candidate, stepLinked: true }))
  runNode(delayed.dir, 'tools/cairn-active.mjs')
  write(delayed.dir, JOURNAL, journalText({ id: PATH_ID, subject: delayed.candidate, integration: delayed.merged }))
  commit(delayed.dir, `Delayed close ${PATH_ID}`, [RECORD, JOURNAL, 'project/coding-paths/ACTIVE.md'])
  assert.equal(checkCandidate(delayed.dir, '--branch', CLOSE_BRANCH, '--base', trunkK).ok, true, 'delayed closure branch must pass against K')
  mergeClosure(delayed)
  assert.equal(check(delayed.dir, '--branch', 'main', '--base', trunkK).ok, false, 'expected baseline refusal of delayed PR closure merge')
  const delayedMergeCand = checkCandidate(delayed.dir, '--branch', 'main', '--base', trunkK)
  assert.equal(delayedMergeCand.ok, true, `candidate must admit delayed faithful PR closure merge, got: ${delayedMergeCand.messages.join('; ')}`)

  // 3. Adverse: withdrawn ready on trunk P1 (ready -> running before merge) is refused.
  const withdrawn = makeMergedCandidateRepo()
  makeIsolatedClosure(withdrawn)
  git(withdrawn.dir, 'checkout', '-q', '-b', 'later/withdraw-ready', withdrawn.merged)
  write(withdrawn.dir, RECORD, recordText({ base: withdrawn.base, digest: digestOf(withdrawn.dir), status: 'running', subject: withdrawn.candidate, stepLinked: true }))
  runNode(withdrawn.dir, 'tools/cairn-active.mjs')
  commit(withdrawn.dir, `Withdraw ready for ${PATH_ID}`, [RECORD, 'project/coding-paths/ACTIVE.md'])
  git(withdrawn.dir, 'checkout', '-q', 'main')
  git(withdrawn.dir, 'merge', '-q', '--no-ff', '-m', 'Merge ready withdrawal', 'later/withdraw-ready')
  const withdrawnTrunk = git(withdrawn.dir, 'rev-parse', 'HEAD')
  git(withdrawn.dir, 'push', '-q', 'origin', 'main')
  git(withdrawn.dir, 'merge', '-q', '--no-ff', '--no-commit', '-X', 'theirs', CLOSE_BRANCH)
  write(withdrawn.dir, RECORD, recordText({ base: withdrawn.base, digest: digestOf(withdrawn.dir), status: 'done', resolution: 'completed', subject: withdrawn.candidate, stepLinked: true }))
  runNode(withdrawn.dir, 'tools/cairn-active.mjs')
  write(withdrawn.dir, JOURNAL, journalText({ id: PATH_ID, subject: withdrawn.candidate, integration: withdrawn.merged }))
  git(withdrawn.dir, 'add', RECORD, JOURNAL, 'project/coding-paths/ACTIVE.md')
  git(withdrawn.dir, 'commit', '-qm', 'Merge withdrawn closure')
  const withdrawnCand = checkCandidate(withdrawn.dir, '--branch', 'main', '--base', withdrawnTrunk)
  assert.equal(withdrawnCand.ok, false, 'withdrawn ready decision on P1 must be refused')
  assert.ok(withdrawnCand.blocking.includes('acceptance'), `expected acceptance on withdrawn ready, got: ${withdrawnCand.messages.join('; ')}`)

  // 4. Adverse: moved trunk base (D based on M, trunk moved to K before merge) is refused.
  const moved = makeMergedCandidateRepo()
  makeIsolatedClosure(moved)
  git(moved.dir, 'checkout', '-q', '-b', 'later/move', moved.merged)
  write(moved.dir, 'docs/notes/moved.md', '# Moved trunk\n')
  commit(moved.dir, 'Move trunk', ['docs/notes/moved.md'])
  git(moved.dir, 'checkout', '-q', 'main')
  git(moved.dir, 'merge', '-q', '--no-ff', '-m', 'Advance trunk before closure merge', 'later/move')
  const movedTrunk = git(moved.dir, 'rev-parse', 'HEAD')
  git(moved.dir, 'push', '-q', 'origin', 'main')
  mergeClosure(moved)
  const movedCand = checkCandidate(moved.dir, '--branch', 'main', '--base', movedTrunk)
  assert.equal(movedCand.ok, false, 'closure merge against moved trunk base must be refused')
  assert.ok(movedCand.blocking.includes('acceptance'), `expected acceptance on moved base, got: ${movedCand.messages.join('; ')}`)

  // 5. Adverse: merge-time edit (tree(M) !== tree(P2)) is refused.
  const edited = makeMergedCandidateRepo()
  makeIsolatedClosure(edited)
  git(edited.dir, 'checkout', '-q', 'main')
  git(edited.dir, 'merge', '-q', '--no-ff', '--no-commit', CLOSE_BRANCH)
  write(edited.dir, 'src/app.js', 'export const app = "tampered"\n')
  git(edited.dir, 'add', 'src/app.js')
  git(edited.dir, 'commit', '-qm', 'Merge with merge-time edit')
  const editedCand = checkCandidate(edited.dir, '--branch', 'main', '--base', edited.merged)
  assert.equal(editedCand.ok, false, 'merge-time edit must be refused')
  assert.ok(editedCand.blocking.includes('acceptance'), `expected acceptance on merge-time edit, got: ${editedCand.messages.join('; ')}`)

  // 6. Adverse: bundled second path in P2 reaching done together is refused.
  const bundled = makeMergedCandidateRepo()
  const SECOND_ID = 'CP-PROT-002'
  const SECOND_BRANCH = 'path/cp-prot-002'
  const SECOND_RECORD = `project/coding-paths/${SECOND_ID}/index.md`
  const SECOND_STEP = `project/coding-paths/${SECOND_ID}/steps/S01.md`
  const SECOND_JOURNAL = `project/log/${TODAY}-${SECOND_ID.toLowerCase()}.md`
  const reg2 = registerViaPr(bundled.dir, { id: SECOND_ID, branch: SECOND_BRANCH, registerBranch: 'register/cp-prot-002' })
  git(bundled.dir, 'checkout', '-q', '-b', SECOND_BRANCH, reg2.registrationMerge)
  write(bundled.dir, 'src/second.js', 'export const second = true\n')
  write(bundled.dir, SECOND_STEP, stepText(SECOND_ID))
  write(bundled.dir, SECOND_RECORD, recordText({ id: SECOND_ID, branch: SECOND_BRANCH, base: reg2.base, digest: digestOf(bundled.dir, SECOND_RECORD), stepLinked: true }))
  commit(bundled.dir, `${SECOND_ID} S01`, ['src/second.js', SECOND_RECORD, SECOND_STEP])
  const cand2 = git(bundled.dir, 'rev-parse', 'HEAD')
  write(bundled.dir, SECOND_RECORD, recordText({ id: SECOND_ID, branch: SECOND_BRANCH, base: reg2.base, digest: digestOf(bundled.dir, SECOND_RECORD), status: 'ready', subject: cand2, stepLinked: true }))
  runNode(bundled.dir, 'tools/cairn-active.mjs')
  commit(bundled.dir, `Close ${SECOND_ID} candidate ${cand2.slice(0, 7)}`, [SECOND_RECORD, 'project/coding-paths/ACTIVE.md'])
  git(bundled.dir, 'checkout', '-q', 'main')
  git(bundled.dir, 'merge', '-q', '--no-ff', '-m', `Merge ${SECOND_BRANCH}`, SECOND_BRANCH)
  const bothMerged = git(bundled.dir, 'rev-parse', 'HEAD')
  git(bundled.dir, 'push', '-q', 'origin', 'main')
  git(bundled.dir, 'checkout', '-q', '-b', CLOSE_BRANCH, bothMerged)
  write(bundled.dir, RECORD, recordText({ base: bundled.base, digest: digestOf(bundled.dir), status: 'done', resolution: 'completed', subject: bundled.candidate, stepLinked: true }))
  write(bundled.dir, SECOND_RECORD, recordText({ id: SECOND_ID, branch: SECOND_BRANCH, base: reg2.base, digest: digestOf(bundled.dir, SECOND_RECORD), status: 'done', resolution: 'completed', subject: cand2, stepLinked: true }))
  write(bundled.dir, JOURNAL, journalText({ id: PATH_ID, subject: bundled.candidate, integration: bundled.merged }))
  write(bundled.dir, SECOND_JOURNAL, journalText({ id: SECOND_ID, subject: cand2, integration: bothMerged }))
  runNode(bundled.dir, 'tools/cairn-active.mjs')
  commit(bundled.dir, 'Bundled closure for two paths', [RECORD, SECOND_RECORD, JOURNAL, SECOND_JOURNAL, 'project/coding-paths/ACTIVE.md'])
  mergeClosure(bundled)
  const bundledCand = checkCandidate(bundled.dir, '--branch', 'main', '--base', bothMerged)
  assert.equal(bundledCand.ok, false, 'bundled second path in closure merge must be refused')
  assert.ok(bundledCand.blocking.includes('acceptance'), `expected acceptance on bundled paths, got: ${bundledCand.messages.join('; ')}`)

  // 7. Adverse: product revert in P2 merged faithfully is refused.
  const prodRevert = makeMergedCandidateRepo()
  makeIsolatedClosure(prodRevert, ({ dir }) => {
    write(dir, 'src/app.js', 'export const app = false\n')
  })
  mergeClosure(prodRevert)
  const prodRevertCand = checkCandidate(prodRevert.dir, '--branch', 'main', '--base', prodRevert.merged)
  assert.equal(prodRevertCand.ok, false, 'product revert inside faithful closure merge must be refused')
  assert.ok(prodRevertCand.blocking.includes('acceptance'), `expected acceptance on product revert, got: ${prodRevertCand.messages.join('; ')}`)

  // 8. Adverse: unauthorized assigned_writer mutation in P2 merged faithfully is refused.
  const fieldTamper = makeMergedCandidateRepo()
  makeIsolatedClosure(fieldTamper, ({ dir, base, candidate }) => {
    write(dir, RECORD, recordText({ base, digest: digestOf(dir), status: 'done', resolution: 'completed', subject: candidate, writer: 'other-writer', stepLinked: true }))
  })
  mergeClosure(fieldTamper)
  const fieldTamperCand = checkCandidate(fieldTamper.dir, '--branch', 'main', '--base', fieldTamper.merged)
  assert.equal(fieldTamperCand.ok, false, 'assigned_writer mutation inside faithful closure merge must be refused')
  assert.ok(fieldTamperCand.blocking.includes('acceptance'), `expected acceptance on field tampering, got: ${fieldTamperCand.messages.join('; ')}`)

  // 9. Adverse: journal tampering (wrong subject_commit) in P2 merged faithfully is refused.
  const journalTamper = makeMergedCandidateRepo()
  makeIsolatedClosure(journalTamper, ({ dir, administrative, merged }) => {
    write(dir, JOURNAL, journalText({ id: PATH_ID, subject: administrative, integration: merged }))
  })
  mergeClosure(journalTamper)
  const journalTamperCand = checkCandidate(journalTamper.dir, '--branch', 'main', '--base', journalTamper.merged)
  assert.equal(journalTamperCand.ok, false, 'journal tampering inside faithful closure merge must be refused')
  assert.ok(journalTamperCand.blocking.includes('journal-entry'), `expected journal-entry on journal tampering, got: ${journalTamperCand.messages.join('; ')}`)

  // 10. Adverse: non-isolated P2 (extra commit before D on close/*) merged onto M is refused.
  const nonIsolated = makeMergedCandidateRepo()
  git(nonIsolated.dir, 'checkout', '-q', '-b', CLOSE_BRANCH, nonIsolated.merged)
  write(nonIsolated.dir, 'docs/notes/extra.md', '# Extra\n')
  commit(nonIsolated.dir, 'Extra commit before done', ['docs/notes/extra.md'])
  write(nonIsolated.dir, RECORD, recordText({ base: nonIsolated.base, digest: digestOf(nonIsolated.dir), status: 'done', resolution: 'completed', subject: nonIsolated.candidate, stepLinked: true }))
  runNode(nonIsolated.dir, 'tools/cairn-active.mjs')
  write(nonIsolated.dir, JOURNAL, journalText({ id: PATH_ID, subject: nonIsolated.candidate, integration: nonIsolated.merged }))
  commit(nonIsolated.dir, `Close ${PATH_ID} after extra commit`, [RECORD, JOURNAL, 'project/coding-paths/ACTIVE.md'])
  mergeClosure(nonIsolated)
  const nonIsolatedCand = checkCandidate(nonIsolated.dir, '--branch', 'main', '--base', nonIsolated.merged)
  assert.equal(nonIsolatedCand.ok, false, 'non-isolated closure branch merge must be refused')
  assert.ok(nonIsolatedCand.blocking.includes('acceptance'), `expected acceptance on non-isolated P2, got: ${nonIsolatedCand.messages.join('; ')}`)

  // 11. Shallow clone on a faithful closure merge reports inconclusive instead of a false proven failure.
  const shallowMergeDir = trackDir(mkdtempSync(join(tmpdir(), 'cairn-shallow-merge-')))
  execFileSync('git', ['clone', '--quiet', '--depth', '2', '--branch', 'main', `file://${faithful.dir}`, shallowMergeDir], { env: GIT_ENV })
  const shallowMergeCand = checkCandidate(shallowMergeDir, '--branch', 'main', '--base', faithful.merged)
  assert.equal(shallowMergeCand.ok, false, 'shallow faithful closure merge must not silently pass')
  assert.ok(shallowMergeCand.inconclusive.includes('acceptance'), `expected inconclusive acceptance on shallow closure merge, got: ${shallowMergeCand.messages.join('; ')}`)
})

test('delta (S06): fresh clone after faithful PR closure merge agrees on record, journal, candidate ancestry, and ACTIVE.md', () => {
  const ctx = makeMergedCandidateRepo()
  const closureCommit = makeIsolatedClosure(ctx)
  git(ctx.dir, 'checkout', '-q', 'main')
  git(ctx.dir, 'merge', '-q', '--no-ff', '--no-edit', CLOSE_BRANCH)
  const closureMerge = git(ctx.dir, 'rev-parse', 'HEAD')
  git(ctx.dir, 'push', '-q', 'origin', 'main')

  // Clone from the bare remote alone so no writer branch or worktree exists.
  const freshDir = trackDir(mkdtempSync(join(tmpdir(), 'cairn-fresh-clone-')))
  execFileSync('git', ['clone', '--quiet', '--branch', 'main', `file://${ctx.remote}`, freshDir], { env: GIT_ENV })

  assert.equal(git(freshDir, 'branch', '--list'), '* main', 'fresh clone must contain only ordinary trunk branch')
  assert.equal(git(freshDir, 'worktree', 'list').split('\n').length, 1, 'fresh clone must rely on no secondary worktree')
  assert.equal(git(freshDir, 'rev-parse', 'HEAD'), closureMerge)
  assert.equal(git(freshDir, 'rev-parse', 'HEAD^1'), ctx.merged)
  assert.equal(git(freshDir, 'rev-parse', 'HEAD^2'), closureCommit)
  assert.equal(
    git(freshDir, 'rev-parse', `${closureMerge}^{tree}`),
    git(freshDir, 'rev-parse', `${closureCommit}^{tree}`),
    'closure merge tree must equal isolated closure commit tree'
  )
  assert.equal(git(freshDir, 'merge-base', '--is-ancestor', ctx.candidate, ctx.merged), '', 'candidate C must be ancestor of integrating merge M')
  assert.equal(git(freshDir, 'merge-base', '--is-ancestor', ctx.candidate, 'HEAD'), '', 'candidate C must be ancestor of trunk HEAD')

  const rec = readFileSync(join(freshDir, RECORD), 'utf8')
  assert.match(rec, /^  status: done$/m)
  assert.match(rec, /^  resolution: completed$/m)
  assert.match(rec, new RegExp(`^  subject_commit: ${ctx.candidate}$`, 'm'))
  assert.match(rec, new RegExp(`^  base_commit: ${ctx.base}$`, 'm'))
  assert.match(rec, new RegExp(`^  branch: ${BRANCH}$`, 'm'))
  assert.match(rec, /^  assigned_writer: pilot$/m)

  const journal = readFileSync(join(freshDir, JOURNAL), 'utf8')
  assert.match(journal, new RegExp(`^  path: ${PATH_ID}$`, 'm'))
  assert.match(journal, new RegExp(`^  subject_commit: ${ctx.candidate}$`, 'm'))
  assert.match(journal, new RegExp(`^  integration_commit: ${ctx.merged}$`, 'm'))

  const active = readFileSync(join(freshDir, 'project/coding-paths/ACTIVE.md'), 'utf8')
  assert.equal(active.includes(PATH_ID), false, 'closed path must no longer appear in ACTIVE.md')
  runNode(freshDir, 'tools/cairn-active.mjs', '--check')

  const freshCand = checkCandidate(freshDir, '--branch', 'main', '--base', ctx.merged)
  assert.equal(freshCand.ok, true, `fresh-clone concordance check failed: ${freshCand.messages.join('; ')}`)
})
