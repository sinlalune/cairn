/**
 * cairn-cycle — executable apples-to-apples comparison on disposable Git repos.
 *
 * Advances CP-CAIRN-021 DoD item 1 and the honest action-measurement discipline
 * without modifying any active kit file. Runs the identical bounded single-pass
 * correction (src/clamp.js + src/clamp.test.mjs, failing before and passing
 * after) across four explicitly distinguished regimes:
 *   1. git-review    — Git + product test + independent review alone
 *   2. cairn-1.2.0   — pinned Cairn 1.2.0 (d6183c084ada77f32ebfe34b062c2b4bbc0bc333)
 *   3. post-020-host — pinned post-CP-CAIRN-020 host (42be70f01e0e7a15440a9d341685131d94013566)
 *   4. experimental  — prototype low-interruption cycle harness (no active kit change)
 *
 * All confirmations/approvals inside these automated runs are `scripted`;
 * protocol events are observed at runtime inside the fixture, while live human
 * timings, real UX prompts, and hosted GitHub Pages deployments are reported as
 * `unavailable` rather than estimated or inferred.
 *
 * Opening mandates authorize implementation only (`authorizesIntegration: false`),
 * never delegated integration or production deployment.
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { patternsMeet } from './cairn-check.mjs'

const WORKSPACE = process.cwd()
const TODAY = new Date().toISOString().slice(0, 10)
const PINNED_120_COMMIT = 'd6183c084ada77f32ebfe34b062c2b4bbc0bc333'
const PINNED_120_RELEASE = '1.2.0'
const POST_020_COMMIT = '42be70f01e0e7a15440a9d341685131d94013566'
const POST_020_RELEASE = '1.2.0'

const IDENTITY = {
  ...process.env,
  GIT_AUTHOR_NAME: 'cycle-fixture', GIT_AUTHOR_EMAIL: 'cycle@example.invalid',
  GIT_COMMITTER_NAME: 'cycle-fixture', GIT_COMMITTER_EMAIL: 'cycle@example.invalid'
}

// Identical bounded product defect, fix, and test across all four regimes.
const SEED_CLAMP_JS = `export function clamp(value, min, max) {
  if (value < min) return min
  if (value >= max) return max - 1
  return value
}
`
const FIXED_CLAMP_JS = `export function clamp(value, min, max) {
  if (value < min) return min
  if (value > max) return max
  return value
}
`
const PRODUCT_TEST_MJS = `import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clamp } from './clamp.js'

test('clamp preserves inclusive upper bound and interior values', () => {
  assert.equal(clamp(-1, 0, 10), 0)
  assert.equal(clamp(5, 0, 10), 5)
  assert.equal(clamp(10, 0, 10), 10)
  assert.equal(clamp(12, 0, 10), 10)
})
`
const PRODUCT_TEST_SHA256 = sha256(PRODUCT_TEST_MJS)
const SEED_DEFECT_SHA256 = sha256(SEED_CLAMP_JS)
const FIXED_PRODUCT_SHA256 = sha256(FIXED_CLAMP_JS)

function sha256(text) {
  return `sha256:${createHash('sha256').update(text).digest('hex')}`
}

function write(dir, relPath, content) {
  mkdirSync(dirname(join(dir, relPath)), { recursive: true })
  writeFileSync(join(dir, relPath), content)
}

function git(dir, ...args) {
  return execFileSync('git', args, {
    cwd: dir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: IDENTITY
  }).trim()
}

function runTool(repo, script, ...args) {
  const label = script.replace(/^tools\//, '').replace(/\.mjs$/, '') + (args[0] === '--scope-digest' ? ':scope-digest' : '')
  repo.event(label)
  return execFileSync(process.execPath, [script, ...args], {
    cwd: repo.dir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  })
}

function runProductTest(dir) {
  const env = { ...process.env }
  delete env.NODE_TEST_CONTEXT
  const res = spawnSync(process.execPath, ['--test', 'src/clamp.test.mjs'], {
    cwd: dir,
    encoding: 'utf8',
    env
  })
  return { ok: res.status === 0, exitCode: res.status, output: `${res.stdout ?? ''}${res.stderr ?? ''}` }
}

function offlinePonytail(version = 'v9.9.9') {
  return {
    version,
    read: true,
    files: new Map([
      ['ponytail', Buffer.from(`---\nname: ponytail\ndescription: offline fixture\n---\n\n# ponytail ${version}\n`)],
      ['ponytail-review', Buffer.from(`---\nname: ponytail-review\ndescription: offline fixture\n---\n\n# ponytail-review ${version}\n`)]
    ])
  }
}

/** Creates an isolated instrumented repo + bare remote counting actual git actions. */
function createRepo(label) {
  const dir = mkdtempSync(join(tmpdir(), `cairn-cycle-${label}-`))
  const remote = `${dir}.git`
  const metrics = {
    commits: 0,
    remoteContentPushes: 0,
    remoteBranchDeletes: 0,
    trunkWrites: 0,
    authoredArtifactSet: new Set(),
    protocolEvents: []
  }
  const cleanup = () => {
    rmSync(dir, { recursive: true, force: true })
    rmSync(remote, { recursive: true, force: true })
  }
  return {
    dir,
    remote,
    metrics,
    cleanup,
    initRemote() {
      git(dir, 'init', '-q', '--bare', remote)
      git(dir, 'remote', 'add', 'origin', remote)
      git(dir, 'push', '-q', '-u', 'origin', 'main')
    },
    commit(message, paths, { count = true, isTrunk = false } = {}) {
      git(dir, 'add', ...paths)
      git(dir, 'commit', '-qm', message)
      const sha = git(dir, 'rev-parse', 'HEAD')
      if (count) {
        metrics.commits += 1
        if (isTrunk) metrics.trunkWrites += 1
        const touched = git(dir, 'diff-tree', '-c', '--no-commit-id', '--name-only', '-r', sha)
          .split('\n').filter(Boolean)
        for (const f of touched) {
          if (f.startsWith('project/')) metrics.authoredArtifactSet.add(f)
        }
      }
      return sha
    },
    mergeNoFf(branch, message, { count = true, isTrunk = false } = {}) {
      git(dir, 'merge', '-q', '--no-ff', '-m', message, branch)
      const sha = git(dir, 'rev-parse', 'HEAD')
      if (count) {
        metrics.commits += 1
        if (isTrunk) metrics.trunkWrites += 1
      }
      return sha
    },
    push(args, { count = true } = {}) {
      git(dir, 'push', '-q', ...args)
      if (!count) return
      if (args.includes('--delete')) metrics.remoteBranchDeletes += 1
      else metrics.remoteContentPushes += 1
    },
    event(name) {
      metrics.protocolEvents.push(name)
    }
  }
}

/**
 * Extracts clean pinned sources via `git archive` with explicit provenance and
 * zero stamp leakage from the current working tree or HEAD.
 */
async function installPinnedKit(dir, { commit, release }) {
  assert.equal(git(WORKSPACE, 'rev-parse', '--verify', commit), commit)
  const stampedAt = git(WORKSPACE, 'show', '-s', '--format=%cI', commit)
  const srcDir = mkdtempSync(join(tmpdir(), `cairn-pinned-${commit.slice(0, 7)}-`))
  try {
    const archive = execFileSync(
      'git',
      ['archive', commit, '--', 'tools', 'skills', 'package.json'],
      { cwd: WORKSPACE, maxBuffer: 64 * 1024 * 1024 }
    )
    execFileSync('tar', ['-x', '-C', srcDir], { input: archive })
    // Neither pinned commit ships a pre-stamped tools/release.json in Git; write
    // the exact commit SHA and its committer timestamp so lock provenance stays
    // strictly pinned with zero leakage from the live workspace HEAD.
    write(srcDir, 'tools/release.json', `${JSON.stringify({ release, commit, stampedAt }, null, 2)}\n`)
    const mod = await import(pathToFileURL(join(srcDir, 'tools/cairn.mjs')).href)
    mod.applyPlan(
      mod.planInstall(
        {
          ...mod.defaultOptions(),
          profile: 'ci',
          transport: 'pull-request',
          registrationTransport: 'pull-request'
        },
        srcDir,
        offlinePonytail()
      ),
      dir
    )
    const lock = mod.readLock(dir)
    assert.equal(lock.sourceCommit, commit, 'lock.sourceCommit must equal pinned archive commit')
    assert.equal(lock.release, release, 'lock.release must equal pinned release')
    return { sourceCommit: lock.sourceCommit, release: lock.release, stampedAt }
  } finally {
    rmSync(srcDir, { recursive: true, force: true })
  }
}

function seedProduct(repo) {
  write(repo.dir, 'src/clamp.js', SEED_CLAMP_JS)
  write(repo.dir, 'src/clamp.test.mjs', PRODUCT_TEST_MJS)
  const seed = repo.commit('Seed clamp defect and failing test', ['src/clamp.js', 'src/clamp.test.mjs'], { count: false })
  repo.push(['origin', 'main'], { count: false })
  return seed
}

function gate(repo, ...args) {
  try {
    const out = runTool(repo, 'tools/cairn-check.mjs', '--json', ...args)
    const parsed = JSON.parse(out)
    return { ok: true, blocking: (parsed.findings ?? []).filter((f) => f.level === 'blocking').map((f) => f.rule) }
  } catch (error) {
    const parsed = error.stdout ? JSON.parse(error.stdout) : { findings: [] }
    return { ok: false, blocking: (parsed.findings ?? []).filter((f) => f.level === 'blocking').map((f) => f.rule) }
  }
}

function digestOf(repo, recordPath) {
  return runTool(repo, 'tools/cairn-check.mjs', '--scope-digest', `${recordPath}#definition-of-done`).trim()
}

const pathRecord = ({ id, branch, base, digest, status = 'running', subject = null, stepLinked = false }) => `---
type: Cairn Coding Path
title: ${id} — fix clamp inclusive upper bound
description: Single-pass bounded correction fixing clamp(max, min, max).
tags: [coding-path]
timestamp: ${TODAY}T00:00:00Z
cairn:
  id: ${id}
  route: lightweight
  status: ${status}
  current_step: S01
  base_commit: ${base}
  branch: ${branch}
  assigned_writer: cycle-author
  depends_on: []
  subject_commit: ${subject ?? 'null'}
  resolution: null
  writes:
    - src/**
    - docs/modules/application.md
    - project/coding-paths/${id}/**
  governs:
    - docs/modules/application.md@${'0'.repeat(40)}
---

# ${id} — fix clamp inclusive upper bound

## Goal

Fix \`clamp\` so \`value === max\` returns \`max\` instead of \`max - 1\`.

## Definition of done

- \`src/clamp.js\` returns \`max\` when \`value >= max\`.
- \`src/clamp.test.mjs\` passes.
- \`docs/modules/application.md\` notes the fixed contract.

## Opening acceptance

\`\`\`yaml
decision: accepted
accepted_by: cycle-owner
accepted_roles: [initiator, reviewer]
accepted_at: ${TODAY}T09:00:00Z
scope_ref: project/coding-paths/${id}/index.md#definition-of-done
scope_digest: ${digest}
\`\`\`

Scripted fixture acceptance (\`confirmations: scripted\`).

## Documentation coverage

### Required

- \`docs/modules/application.md\` — product contract note.

## Steps

${stepLinked ? '- **[S01](./steps/S01.md)** — fix clamp upper bound — COMPLETE' : '- **S01** — in progress'}

## Resume

### Checkpoint

\`\`\`text
commit : ${base}
unit   : 0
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

1. \`docs/modules/application.md\`

### Verify

\`\`\`bash
npm run cairn-check
\`\`\`
`

const stepRecord = (id) => `---
type: Cairn Coding Path Step
title: '${id} S01 — fix clamp upper bound'
timestamp: ${TODAY}T00:00:00Z
cairn:
  path: ${id}
  step: S01
---

# ${id} S01

### S01 — fix clamp upper bound — **COMPLETE**

#### Plan

Fix inclusive upper bound in \`src/clamp.js\`, verify with \`src/clamp.test.mjs\`, update module note.

#### Work

\`\`\`cairn-unit
step: S01
unit: 01
type: implementation
verified: node --test src/clamp.test.mjs && cairn-check
\`\`\`

- Updated \`src/clamp.js\` upper-bound guard and \`docs/modules/application.md\`.

#### Self-review

One-character operator fix (\`>=\` to \`>\` and \`max - 1\` to \`max\`). Lean already.

#### Review

Scripted fixture reader (\`confirmations: scripted\`): found nothing.

#### Verification

\`\`\`text
node --test src/clamp.test.mjs : pass
cairn-check : pass
\`\`\`
`

const journalEntry = ({ id, subject, merged }) => `---
type: Cairn Journal Entry
title: ${id} — clamp fix integrated
timestamp: ${TODAY}T11:00:00Z
cairn:
  path: ${id}
  subject_commit: ${subject}
  integration_commit: ${merged}
  outcome: completed
---

# ${id} — integrated

Single-pass clamp correction integrated on the shared trunk (\`confirmations: scripted\`).
`

/** Regime 1: Git + tests + independent review alone (no Cairn protocol). */
function runGitReview() {
  const repo = createRepo('git-review')
  try {
    git(repo.dir, 'init', '-q', '-b', 'main')
    write(repo.dir, 'docs/modules/application.md', '# Application\n\nClamp helper.\n')
    repo.commit('Initial baseline', ['docs/modules/application.md'], { count: false })
    repo.initRemote()
    seedProduct(repo)

    const before = runProductTest(repo.dir)
    assert.equal(before.ok, false, 'git-review: product test must fail before fix')

    git(repo.dir, 'checkout', '-q', '-b', 'fix/clamp-upper-bound')
    write(repo.dir, 'src/clamp.js', FIXED_CLAMP_JS)
    const after = runProductTest(repo.dir)
    assert.equal(after.ok, true, 'git-review: product test must pass after fix')
    write(repo.dir, 'docs/modules/application.md', `${readFileSync(join(repo.dir, 'docs/modules/application.md'), 'utf8')}\nClamp preserves inclusive \`max\`.\n`)
    const candidate = repo.commit('Fix clamp inclusive upper bound', ['src/clamp.js', 'docs/modules/application.md'])
    repo.push(['-u', 'origin', 'fix/clamp-upper-bound'])

    // Scripted independent review of the unchanged candidate.
    const review = { reviewer: 'cycle-reviewer', author: 'cycle-author', candidate, verdict: 'clean', mode: 'scripted' }
    assert.notEqual(review.reviewer, review.author)

    git(repo.dir, 'checkout', '-q', 'main')
    const merged = repo.mergeNoFf('fix/clamp-upper-bound', 'Merge fix/clamp-upper-bound', { isTrunk: true })
    repo.push(['origin', 'main'])
    assert.equal(git(repo.dir, 'merge-base', '--is-ancestor', candidate, 'origin/main'), '')

    return {
      regime: 'git-review',
      provenance: { kind: 'no-protocol', sourceCommit: null, release: null },
      productChecksums: { seed: SEED_DEFECT_SHA256, fixed: FIXED_PRODUCT_SHA256, test: PRODUCT_TEST_SHA256 },
      productTest: { before, after },
      candidate,
      merged,
      metrics: {
        commits: repo.metrics.commits,
        remoteContentPushes: repo.metrics.remoteContentPushes,
        remoteBranchDeletes: repo.metrics.remoteBranchDeletes,
        trunkWrites: repo.metrics.trunkWrites,
        authoredArtifacts: [...repo.metrics.authoredArtifactSet].sort(),
        requiredHumanDecisions: { count: 1, basis: 'scripted' },
        protocolEvents: { count: repo.metrics.protocolEvents.length, names: repo.metrics.protocolEvents, basis: 'observed-in-fixture' },
        realHumanPrompts: { count: null, basis: 'unavailable' },
        publications: { local: 0, hostedPagesRuns: 'unavailable' }
      }
    }
  } finally {
    repo.cleanup()
  }
}

/** Regimes 2 & 3: Pinned Cairn pull-request lifecycle (1.2.0 or post-020 host). */
async function runPinnedCairn(regime, pin) {
  const repo = createRepo(regime)
  try {
    const provenance = await installPinnedKit(repo.dir, pin)
    git(repo.dir, 'init', '-q', '-b', 'main')
    repo.commit(`Install pinned ${regime}`, ['-A'], { count: false })
    repo.initRemote()
    seedProduct(repo)

    const before = runProductTest(repo.dir)
    assert.equal(before.ok, false, `${regime}: product test must fail before fix`)

    const id = 'CP-CLAMP-001'
    const branch = 'path/cp-clamp-001'
    const register = 'register/cp-clamp-001'
    const recordPath = `project/coding-paths/${id}/index.md`
    const stepPath = `project/coding-paths/${id}/steps/S01.md`
    const base = git(repo.dir, 'rev-parse', 'HEAD')

    // Registration on register/ branch (pull-request transport).
    write(repo.dir, recordPath, pathRecord({ id, branch, base, digest: 'x' }))
    write(repo.dir, recordPath, pathRecord({ id, branch, base, digest: digestOf(repo, recordPath) }))
    runTool(repo, 'tools/cairn-active.mjs')
    git(repo.dir, 'checkout', '-q', '-b', register)
    repo.commit(`Register ${id}`, [recordPath, 'project/coding-paths/ACTIVE.md'])
    repo.push(['-u', 'origin', register])
    assert.deepEqual(gate(repo, '--base', 'origin/main'), { ok: true, blocking: [] }, `${regime}: registration gate`)

    git(repo.dir, 'checkout', '-q', 'main')
    repo.mergeNoFf(register, `Merge ${register}`, { isTrunk: true })
    repo.push(['origin', 'main'])
    repo.push(['origin', '--delete', register])
    git(repo.dir, 'branch', '-q', '-D', register)
    assert.deepEqual(gate(repo, '--base', base), { ok: true, blocking: [] }, `${regime}: registration trunk gate`)

    // Implementation unit on path branch.
    git(repo.dir, 'checkout', '-q', '-b', branch)
    write(repo.dir, 'src/clamp.js', FIXED_CLAMP_JS)
    const after = runProductTest(repo.dir)
    assert.equal(after.ok, true, `${regime}: product test must pass after fix`)
    write(repo.dir, 'docs/modules/application.md', `${readFileSync(join(repo.dir, 'docs/modules/application.md'), 'utf8')}\nClamp preserves inclusive \`max\`.\n`)
    write(repo.dir, stepPath, stepRecord(id))
    write(repo.dir, recordPath, pathRecord({ id, branch, base, digest: digestOf(repo, recordPath), stepLinked: true })
      .replace('Close the path.', 'Close the path on candidate S01.'))
    assert.deepEqual(gate(repo), { ok: true, blocking: [] }, `${regime}: unit pre-commit gate`)
    const candidate = repo.commit(`${id} S01: fix clamp`, ['src/clamp.js', 'docs/modules/application.md', recordPath, stepPath])
    repo.push(['-u', 'origin', branch])

    // Audit & administrative closure commit.
    const audit = runTool(repo, 'tools/cairn-audit.mjs', '--subject', candidate, '--branch', branch)
    assert.ok(audit.includes(candidate), `${regime}: cairn-audit names candidate`)
    write(repo.dir, recordPath, pathRecord({ id, branch, base, digest: digestOf(repo, recordPath), status: 'ready', subject: candidate, stepLinked: true })
      .replace('Close the path.', 'Close the path on candidate S01.')
      .replace(`commit : ${base}\nunit   : 0`, `commit : ${candidate}\nunit   : 01`))
    runTool(repo, 'tools/cairn-active.mjs')
    assert.deepEqual(gate(repo, '--base', 'origin/main'), { ok: true, blocking: [] }, `${regime}: ready gate`)
    repo.commit(`Close ${id} candidate ${candidate.slice(0, 7)}`, [recordPath, 'project/coding-paths/ACTIVE.md'])
    repo.push(['origin', branch])

    // Integration merge + trunk done commit + journal entry.
    git(repo.dir, 'checkout', '-q', 'main')
    const merged = repo.mergeNoFf(branch, `Merge ${branch}`, { isTrunk: true })
    write(repo.dir, recordPath, readFileSync(join(repo.dir, recordPath), 'utf8')
      .replace('  status: ready\n', '  status: done\n')
      .replace('  resolution: null\n', '  resolution: completed\n'))
    runTool(repo, 'tools/cairn-active.mjs')
    const journalPath = `project/log/${TODAY}-${id.toLowerCase()}.md`
    write(repo.dir, journalPath, journalEntry({ id, subject: candidate, merged }))
    assert.deepEqual(gate(repo), { ok: true, blocking: [] }, `${regime}: integrating gate`)
    repo.commit(`Integrate ${id}`, [recordPath, 'project/coding-paths/ACTIVE.md', journalPath], { isTrunk: true })
    repo.push(['origin', 'main'])
    assert.equal(git(repo.dir, 'merge-base', '--is-ancestor', candidate, 'origin/main'), '')

    return {
      regime,
      provenance: { kind: 'git-archive-pinned', ...provenance },
      productChecksums: { seed: SEED_DEFECT_SHA256, fixed: FIXED_PRODUCT_SHA256, test: PRODUCT_TEST_SHA256 },
      productTest: { before, after },
      candidate,
      merged,
      metrics: {
        commits: repo.metrics.commits,
        remoteContentPushes: repo.metrics.remoteContentPushes,
        remoteBranchDeletes: repo.metrics.remoteBranchDeletes,
        trunkWrites: repo.metrics.trunkWrites,
        authoredArtifacts: [...repo.metrics.authoredArtifactSet].sort(),
        requiredHumanDecisions: { count: 2, basis: 'scripted' }, // opening acceptance + closing acceptance
        protocolEvents: { count: repo.metrics.protocolEvents.length, names: repo.metrics.protocolEvents, basis: 'observed-in-fixture' },
        realHumanPrompts: { count: null, basis: 'unavailable' },
        publications: { local: 0, hostedPagesRuns: 'unavailable' }
      }
    }
  } finally {
    repo.cleanup()
  }
}

function readRemoteOpenings(dir) {
  const trunk = git(dir, 'rev-parse', '--verify', 'origin/main')
  const listed = git(dir, 'ls-tree', '-r', '--name-only', trunk, 'project/coding-paths')
  const files = listed ? listed.split('\n').filter((f) => /^project\/coding-paths\/[^/]+\/opening\.json$/.test(f)) : []
  const openings = files.map((f) => JSON.parse(git(dir, 'show', `${trunk}:${f}`)))
  return { trunk, openings }
}

function matchingSplitAgreements(sharedSplit, idA, idB, a, b) {
  return (sharedSplit?.agreements ?? []).filter((ag) => {
    if (!Array.isArray(ag.between) || ag.between.length !== 2) return false
    const pair = new Set(ag.between)
    if (pair.size !== 2 || !pair.has(idA) || !pair.has(idB)) return false
    if (ag.surface !== a && ag.surface !== b) return false
    return typeof ag.owner === 'string' && ag.owner.length > 0
  })
}

function checkSplitAgreement(callerSplit, runningSplit, mandateId, otherId, w, ow, isRunning) {
  const callerMatches = matchingSplitAgreements(callerSplit, mandateId, otherId, w, ow)
  if (callerMatches.length === 0) return { ok: false, reason: isRunning ? 'running-path-overlap-without-split' : 'peer-entrant-overlap-without-split' }
  if (callerMatches.length > 1) return { ok: false, reason: 'ambiguous-shared-split' }
  const ag = callerMatches[0]
  if (!ag.between.includes(ag.owner)) return { ok: false, reason: 'invalid-shared-split-owner' }
  if (isRunning) {
    const pubMatches = matchingSplitAgreements(runningSplit, mandateId, otherId, w, ow)
    if (pubMatches.length === 0) return { ok: false, reason: 'missing-published-shared-split' }
    if (pubMatches.length > 1) return { ok: false, reason: 'ambiguous-published-shared-split' }
    const pub = pubMatches[0]
    if (pub.surface !== ag.surface || pub.owner !== ag.owner) {
      return { ok: false, reason: 'conflicting-shared-split' }
    }
  }
  return { ok: true }
}

/**
 * Minimal prototype evaluator and shared publisher for the experimental cycle.
 * Lives only inside this test suite; never modifies active kit tools.
 * An opening mandate authorizes implementation only — never integration consent.
 */
function evaluateExperimentalOpening(mandate, { trunk, running = [], peers = [], sharedSplit = null } = {}) {
  if (mandate.mode === 'analysis-only') {
    return { ok: false, reason: 'analysis-only-does-not-authorize-implementation' }
  }
  if (mandate.mode !== 'implementation') {
    return { ok: false, reason: 'invalid-or-missing-mode' }
  }
  if (!mandate.id || !mandate.acceptedBy || !mandate.scopeDigest || !mandate.base || !Array.isArray(mandate.writes) || mandate.writes.length === 0) {
    return { ok: false, reason: 'missing-opening-evidence' }
  }
  if (!trunk) {
    return { ok: false, reason: 'missing-remote-trunk-evidence' }
  }
  if (mandate.base !== trunk) {
    return { ok: false, reason: 'stale-base-must-reconcile-first' }
  }
  if (running.some((r) => r.id === mandate.id)) {
    return { ok: false, reason: 'duplicate-running-path-id' }
  }
  const groups = [
    { isRunning: true, items: running },
    { isRunning: false, items: peers }
  ]
  for (const { isRunning, items } of groups) {
    for (const other of items) {
      if (other.id === mandate.id) continue
      for (const w of mandate.writes) {
        for (const ow of (other.writes ?? [])) {
          if (!patternsMeet(w, ow)) continue
          const split = checkSplitAgreement(sharedSplit, other.sharedSplit, mandate.id, other.id, w, ow, isRunning)
          if (!split.ok) return { ok: false, reason: split.reason, conflict: { with: other.id, surface: ow } }
        }
      }
    }
  }
  return {
    ok: true,
    openingConfirmationsRequired: 1,
    authorizesIntegration: false,
    acknowledgedRunning: running.map((r) => r.id).sort()
  }
}

function readCurrentBranch(dir) {
  try {
    return git(dir, 'symbolic-ref', '--short', 'HEAD')
  } catch {
    return null
  }
}

function publishSharedOpening(repo, mandate, { peers = [], sharedSplit = null } = {}) {
  git(repo.dir, 'fetch', '-q', 'origin', 'main')
  const { trunk, openings } = readRemoteOpenings(repo.dir)
  const check = evaluateExperimentalOpening(mandate, { trunk, running: openings, peers, sharedSplit })
  if (!check.ok) return { ...check, published: false, commit: null }
  if (readCurrentBranch(repo.dir) !== 'main') {
    return { ok: false, reason: 'head-not-on-main', published: false, commit: null }
  }
  if (git(repo.dir, 'rev-parse', 'HEAD') !== trunk) {
    return { ok: false, reason: 'local-head-behind-remote-trunk', published: false, commit: null }
  }
  const staged = git(repo.dir, 'diff', '--cached', '--name-only')
  if (staged.length > 0) {
    return { ok: false, reason: 'dirty-staged-index', published: false, commit: null }
  }
  const openingPath = `project/coding-paths/${mandate.id}/opening.json`
  if (existsSync(join(repo.dir, openingPath))) {
    return { ok: false, reason: 'local-opening-path-exists', published: false, commit: null }
  }

  // Isolate the opening commit from local `main` and the caller's working tree
  // until the exact non-force push is proven on origin/main.
  const isoDir = mkdtempSync(join(tmpdir(), `cairn-opening-iso-${mandate.id.toLowerCase()}-`))
  let openingCommit = null
  let pushFailed = false
  try {
    git(repo.dir, 'worktree', 'add', '-q', '--detach', isoDir, trunk)
    const payload = {
      ...mandate,
      authorizesIntegration: false,
      acknowledgedRunning: check.acknowledgedRunning,
      sharedSplit: sharedSplit ?? null
    }
    write(isoDir, openingPath, `${JSON.stringify(payload, null, 2)}\n`)
    git(isoDir, 'add', '--', openingPath)
    git(isoDir, 'commit', '-qm', `${mandate.id}: publish shared opening`)
    openingCommit = git(isoDir, 'rev-parse', 'HEAD')
    const delta = git(isoDir, 'diff-tree', '--no-commit-id', '--name-only', '-r', openingCommit)
      .split('\n').filter(Boolean)
    if (delta.length !== 1 || delta[0] !== openingPath) {
      return { ok: false, reason: 'opening-delta-not-isolated', published: false, commit: null }
    }
    try {
      git(isoDir, 'push', '-q', 'origin', `${openingCommit}:refs/heads/main`)
    } catch {
      pushFailed = true
    }
  } finally {
    try { git(repo.dir, 'worktree', 'remove', '--force', isoDir) } catch { /* best-effort cleanup */ }
    rmSync(isoDir, { recursive: true, force: true })
  }

  try {
    git(repo.dir, 'fetch', '-q', 'origin', 'main')
  } catch {
    return { ok: false, reason: 'remote-push-outcome-unknown', published: null, commit: openingCommit, remoteTip: null }
  }
  const remoteAfter = git(repo.dir, 'rev-parse', 'origin/main')
  const landed = isAncestor(repo.dir, openingCommit, remoteAfter)
  if (!landed) {
    return {
      ok: false,
      reason: pushFailed ? 'remote-push-rejected' : 'remote-verification-failed',
      published: false,
      commit: pushFailed ? null : openingCommit,
      remoteTip: remoteAfter
    }
  }
  repo.metrics.remoteContentPushes += 1
  try {
    git(repo.dir, 'merge', '-q', '--ff-only', openingCommit)
  } catch {
    return { ok: false, reason: 'local-ff-failed', published: true, commit: openingCommit, openingPath, remoteTip: remoteAfter }
  }
  repo.metrics.commits += 1
  repo.metrics.trunkWrites += 1
  repo.metrics.authoredArtifactSet.add(openingPath)
  repo.event('opening-shared')
  return { ...check, published: true, commit: openingCommit, openingPath }
}

/** Regime 4: Experimental low-interruption cycle (no active kit install). */
function runExperimental() {
  const repo = createRepo('experimental')
  try {
    git(repo.dir, 'init', '-q', '-b', 'main')
    write(repo.dir, 'docs/modules/application.md', '# Application\n\nClamp helper.\n')
    repo.commit('Initial baseline', ['docs/modules/application.md'], { count: false })
    repo.initRemote()
    seedProduct(repo)

    // Negative check: analysis-only request must NOT authorize implementation or write.
    const headBeforeRefusal = git(repo.dir, 'rev-parse', 'HEAD')
    const analysisOnly = publishSharedOpening(repo, {
      id: 'EXP-ANALYSIS-001',
      mode: 'analysis-only',
      acceptedBy: 'cycle-owner',
      scopeDigest: 'sha256:x',
      base: headBeforeRefusal,
      writes: ['src/clamp.js']
    })
    assert.deepEqual(analysisOnly, { ok: false, reason: 'analysis-only-does-not-authorize-implementation', published: false, commit: null })
    assert.equal(git(repo.dir, 'rev-parse', 'origin/main'), headBeforeRefusal)

    const before = runProductTest(repo.dir)
    assert.equal(before.ok, false, 'experimental: product test must fail before fix')

    // One opening acceptance is shared on origin/main BEFORE any product edit.
    const mandate = {
      id: 'EXP-CLAMP-001',
      mode: 'implementation',
      acceptedBy: 'cycle-owner',
      author: 'cycle-author',
      scopeDigest: sha256('Fix clamp so value === max returns max; pass src/clamp.test.mjs.'),
      base: headBeforeRefusal,
      writes: ['src/clamp.js', 'docs/modules/application.md']
    }
    const opening = publishSharedOpening(repo, mandate)
    assert.equal(opening.ok, true)
    assert.equal(opening.published, true)
    assert.equal(opening.openingConfirmationsRequired, 1)
    assert.equal(opening.authorizesIntegration, false)

    // Confirm the shared opening commit touched no product file.
    const openingFiles = git(repo.dir, 'diff-tree', '--no-commit-id', '--name-only', '-r', opening.commit).split('\n').filter(Boolean)
    assert.deepEqual(openingFiles, [opening.openingPath])

    // Single compact dossier (no mandatory intermediate step narrative file).
    const dossierPath = 'project/coding-paths/EXP-CLAMP-001/dossier.json'
    git(repo.dir, 'checkout', '-q', '-b', 'exp/clamp-001')
    write(repo.dir, 'src/clamp.js', FIXED_CLAMP_JS)
    const after = runProductTest(repo.dir)
    assert.equal(after.ok, true, 'experimental: product test must pass after fix')
    write(repo.dir, 'docs/modules/application.md', `${readFileSync(join(repo.dir, 'docs/modules/application.md'), 'utf8')}\nClamp preserves inclusive \`max\`.\n`)
    const candidate = repo.commit('EXP-CLAMP-001: fix clamp inclusive upper bound', ['src/clamp.js', 'docs/modules/application.md'])

    // One independent review bound to the exact unchanged candidate SHA.
    const review = {
      reviewer: 'cycle-reviewer',
      candidate,
      diffDigest: sha256(git(repo.dir, 'show', '--format=', candidate, '--', 'src/clamp.js')),
      verdict: 'clean',
      mode: 'scripted'
    }
    assert.notEqual(review.reviewer, mandate.author)
    write(repo.dir, dossierPath, `${JSON.stringify({ mandate, authorizesIntegration: false, openingCommit: opening.commit, productTest: { before, after }, review, status: 'ready' }, null, 2)}\n`)
    repo.commit('EXP-CLAMP-001: record compact dossier and single review', [dossierPath])
    repo.event('review-recorded')
    repo.push(['-u', 'origin', 'exp/clamp-001'])

    git(repo.dir, 'checkout', '-q', 'main')
    const merged = repo.mergeNoFf('exp/clamp-001', 'Merge exp/clamp-001', { isTrunk: true })
    repo.push(['origin', 'main'])
    assert.equal(git(repo.dir, 'merge-base', '--is-ancestor', candidate, 'origin/main'), '')

    // Confirm no intermediate step narrative file was required.
    assert.equal(existsSync(join(repo.dir, 'project/coding-paths/EXP-CLAMP-001/steps')), false)

    return {
      regime: 'experimental',
      provenance: { kind: 'harness-prototype', sourceCommit: null, release: null },
      productChecksums: { seed: SEED_DEFECT_SHA256, fixed: FIXED_PRODUCT_SHA256, test: PRODUCT_TEST_SHA256 },
      productTest: { before, after },
      candidate,
      merged,
      analysisOnlyRefused: !analysisOnly.ok,
      openingConfirmationsRequired: opening.openingConfirmationsRequired,
      authorizesIntegration: opening.authorizesIntegration,
      sharedOpeningBeforeProductEdit: true,
      intermediateNarrativeRequired: false,
      metrics: {
        commits: repo.metrics.commits,
        remoteContentPushes: repo.metrics.remoteContentPushes,
        remoteBranchDeletes: repo.metrics.remoteBranchDeletes,
        trunkWrites: repo.metrics.trunkWrites,
        authoredArtifacts: [...repo.metrics.authoredArtifactSet].sort(),
        requiredHumanDecisions: { count: 1, basis: 'scripted' },
        protocolEvents: { count: repo.metrics.protocolEvents.length, names: repo.metrics.protocolEvents, basis: 'observed-in-fixture' },
        realHumanPrompts: { count: null, basis: 'unavailable' },
        publications: { local: 0, hostedPagesRuns: 'unavailable' }
      }
    }
  } finally {
    repo.cleanup()
  }
}

test('apples-to-apples comparison runs the identical clamp defect and test across all four regimes', async (t) => {
  const workspaceHead = git(WORKSPACE, 'rev-parse', 'HEAD')
  const results = [
    runGitReview(),
    await runPinnedCairn('cairn-1.2.0', { commit: PINNED_120_COMMIT, release: PINNED_120_RELEASE }),
    await runPinnedCairn('post-020-host', { commit: POST_020_COMMIT, release: POST_020_RELEASE }),
    runExperimental()
  ]

  // Identical product defect, fix, and test bytes across every regime.
  for (const r of results) {
    assert.equal(r.productChecksums.seed, SEED_DEFECT_SHA256, `${r.regime}: seed defect mismatch`)
    assert.equal(r.productChecksums.fixed, FIXED_PRODUCT_SHA256, `${r.regime}: fixed product mismatch`)
    assert.equal(r.productChecksums.test, PRODUCT_TEST_SHA256, `${r.regime}: product test mismatch`)
    assert.equal(r.productTest.before.ok, false, `${r.regime}: before test must fail`)
    assert.match(r.productTest.before.output, /9 !== 10/, `${r.regime}: before test must fail on exact clamp defect`)
    assert.equal(r.productTest.after.ok, true, `${r.regime}: after test must pass`)
    assert.match(r.productTest.after.output, /pass 1/, `${r.regime}: after test must report passing test`)
    assert.equal(r.metrics.publications.hostedPagesRuns, 'unavailable')
    assert.equal(r.metrics.requiredHumanDecisions.basis, 'scripted')
    assert.equal(r.metrics.protocolEvents.basis, 'observed-in-fixture')
    assert.deepEqual(r.metrics.realHumanPrompts, { count: null, basis: 'unavailable' })
    t.diagnostic(`${r.regime}: commits=${r.metrics.commits} contentPushes=${r.metrics.remoteContentPushes} branchDeletes=${r.metrics.remoteBranchDeletes} trunkWrites=${r.metrics.trunkWrites} protocolArtifacts=${r.metrics.authoredArtifacts.length} decisions=${r.metrics.requiredHumanDecisions.count}(${r.metrics.requiredHumanDecisions.basis}) events=${r.metrics.protocolEvents.count}(${r.metrics.protocolEvents.basis}) realPrompts=${r.metrics.realHumanPrompts.basis} pages=${r.metrics.publications.hostedPagesRuns}`)
  }

  const byRegime = Object.fromEntries(results.map((r) => [r.regime, r]))

  // Zero stamp leakage from live workspace HEAD into pinned regimes.
  assert.equal(byRegime['cairn-1.2.0'].provenance.sourceCommit, PINNED_120_COMMIT)
  assert.equal(byRegime['post-020-host'].provenance.sourceCommit, POST_020_COMMIT)
  assert.notEqual(byRegime['cairn-1.2.0'].provenance.sourceCommit, workspaceHead)
  assert.notEqual(byRegime['post-020-host'].provenance.sourceCommit, workspaceHead)
  assert.notEqual(byRegime['cairn-1.2.0'].provenance.sourceCommit, byRegime['post-020-host'].provenance.sourceCommit)

  // Exact post-seed action counts (unprotected pull-request baseline; protected-trunk
  // integrate/ closure-variant divergence between 1.2.0 and post-020-host is deferred).
  // Experimental now publishes its shared opening before editing product code, so its
  // measured costs honestly rise from S01 (commits 3->4, contentPushes 2->3, trunkWrites 1->2, artifacts 1->2).
  assert.deepEqual(
    { c: byRegime['git-review'].metrics.commits, p: byRegime['git-review'].metrics.remoteContentPushes, d: byRegime['git-review'].metrics.remoteBranchDeletes, t: byRegime['git-review'].metrics.trunkWrites },
    { c: 2, p: 2, d: 0, t: 1 }
  )
  assert.deepEqual(
    { c: byRegime['cairn-1.2.0'].metrics.commits, p: byRegime['cairn-1.2.0'].metrics.remoteContentPushes, d: byRegime['cairn-1.2.0'].metrics.remoteBranchDeletes, t: byRegime['cairn-1.2.0'].metrics.trunkWrites },
    { c: 6, p: 5, d: 1, t: 3 }
  )
  assert.deepEqual(
    { c: byRegime['post-020-host'].metrics.commits, p: byRegime['post-020-host'].metrics.remoteContentPushes, d: byRegime['post-020-host'].metrics.remoteBranchDeletes, t: byRegime['post-020-host'].metrics.trunkWrites },
    { c: 6, p: 5, d: 1, t: 3 }
  )
  assert.deepEqual(
    { c: byRegime.experimental.metrics.commits, p: byRegime.experimental.metrics.remoteContentPushes, d: byRegime.experimental.metrics.remoteBranchDeletes, t: byRegime.experimental.metrics.trunkWrites },
    { c: 4, p: 3, d: 0, t: 2 }
  )

  // Automatically recorded tool invocations (in pinned regimes) and explicit
  // harness steps (in experimental) — never real human prompt counts.
  assert.equal(byRegime['git-review'].metrics.protocolEvents.count, 0)
  assert.equal(byRegime['cairn-1.2.0'].metrics.protocolEvents.count, 12)
  assert.equal(byRegime['post-020-host'].metrics.protocolEvents.count, 12)
  assert.equal(byRegime.experimental.metrics.protocolEvents.count, 2)

  // Experimental low-interruption properties on the single-pass correction.
  assert.equal(byRegime.experimental.analysisOnlyRefused, true)
  assert.equal(byRegime.experimental.openingConfirmationsRequired, 1)
  assert.equal(byRegime.experimental.authorizesIntegration, false)
  assert.equal(byRegime.experimental.sharedOpeningBeforeProductEdit, true)
  assert.equal(byRegime.experimental.intermediateNarrativeRequired, false)
  assert.ok(
    byRegime.experimental.metrics.commits < byRegime['post-020-host'].metrics.commits,
    'experimental cycle should use fewer commits than full post-020 host lifecycle'
  )
  assert.ok(
    byRegime.experimental.metrics.authoredArtifacts.length < byRegime['post-020-host'].metrics.authoredArtifacts.length,
    'experimental cycle should author fewer governance artifacts than full post-020 host lifecycle'
  )
})

test('concurrent openings: shared before writes, peer comparison on empty trunk, crossing starts, missing evidence, and analysis-only refusal', () => {
  const repo = createRepo('concurrent')
  try {
    git(repo.dir, 'init', '-q', '-b', 'main')
    write(repo.dir, 'docs/modules/application.md', '# Application\n')
    repo.commit('Initial baseline', ['docs/modules/application.md'], { count: false })
    repo.initRemote()
    const seedTrunk = git(repo.dir, 'rev-parse', 'origin/main')

    // 1. Refusal before write: analysis-only, missing mode, and missing evidence leave trunk untouched.
    const analysisRefusal = publishSharedOpening(repo, {
      id: 'EXP-AN',
      mode: 'analysis-only',
      acceptedBy: 'owner',
      scopeDigest: 'sha256:a',
      base: seedTrunk,
      writes: ['src/a.js']
    })
    assert.equal(analysisRefusal.reason, 'analysis-only-does-not-authorize-implementation')
    assert.equal(analysisRefusal.published, false)

    const missingMode = publishSharedOpening(repo, {
      id: 'EXP-NOMODE',
      acceptedBy: 'owner',
      scopeDigest: 'sha256:a',
      base: seedTrunk,
      writes: ['src/a.js']
    })
    assert.equal(missingMode.reason, 'invalid-or-missing-mode')
    assert.equal(missingMode.published, false)

    const unknownMode = publishSharedOpening(repo, {
      id: 'EXP-BADMODE',
      mode: 'review-only',
      acceptedBy: 'owner',
      scopeDigest: 'sha256:a',
      base: seedTrunk,
      writes: ['src/a.js']
    })
    assert.equal(unknownMode.reason, 'invalid-or-missing-mode')
    assert.equal(unknownMode.published, false)

    const missingEvidence = publishSharedOpening(repo, {
      id: 'EXP-MISS',
      mode: 'implementation',
      acceptedBy: 'owner',
      scopeDigest: null,
      base: seedTrunk,
      writes: ['src/a.js']
    })
    assert.equal(missingEvidence.reason, 'missing-opening-evidence')
    assert.equal(missingEvidence.published, false)
    assert.equal(git(repo.dir, 'rev-parse', 'origin/main'), seedTrunk)
    assert.equal(git(repo.dir, 'rev-parse', 'main'), seedTrunk)

    // 2. Empty trunk: two new entrants compared against each other before either writes.
    const entrantA = {
      id: 'EXP-A',
      mode: 'implementation',
      acceptedBy: 'owner',
      scopeDigest: sha256('A'),
      base: seedTrunk,
      writes: ['src/a.js', 'docs/modules/application.md']
    }
    const entrantB = {
      id: 'EXP-B',
      mode: 'implementation',
      acceptedBy: 'owner',
      scopeDigest: sha256('B'),
      base: seedTrunk,
      writes: ['src/b.js', 'docs/modules/application.md']
    }

    const noSplit = publishSharedOpening(repo, entrantA, { peers: [entrantB] })
    assert.equal(noSplit.reason, 'peer-entrant-overlap-without-split')
    assert.deepEqual(noSplit.conflict, { with: 'EXP-B', surface: 'docs/modules/application.md' })
    assert.equal(noSplit.published, false)
    assert.equal(git(repo.dir, 'rev-parse', 'origin/main'), seedTrunk)

    // Agreed shared-surface split permits EXP-A to publish its opening first.
    const badOwnerSplit = {
      agreements: [{ between: ['EXP-A', 'EXP-B'], surface: 'docs/modules/application.md', owner: 'EXP-OUTSIDER' }]
    }
    const badOwner = publishSharedOpening(repo, entrantA, { peers: [entrantB], sharedSplit: badOwnerSplit })
    assert.equal(badOwner.reason, 'invalid-shared-split-owner')
    assert.equal(badOwner.published, false)

    const ambiguousSplit = {
      agreements: [
        { between: ['EXP-A', 'EXP-B'], surface: 'docs/modules/application.md', owner: 'EXP-A' },
        { between: ['EXP-A', 'EXP-B'], surface: 'docs/modules/application.md', owner: 'EXP-B' }
      ]
    }
    const ambiguous = publishSharedOpening(repo, entrantA, { peers: [entrantB], sharedSplit: ambiguousSplit })
    assert.equal(ambiguous.reason, 'ambiguous-shared-split')
    assert.equal(ambiguous.published, false)

    const sharedSplit = {
      agreements: [{ between: ['EXP-A', 'EXP-B'], surface: 'docs/modules/application.md', owner: 'EXP-A' }]
    }
    const openA = publishSharedOpening(repo, entrantA, { peers: [entrantB], sharedSplit })
    assert.equal(openA.ok, true)
    assert.equal(openA.published, true)
    assert.equal(openA.authorizesIntegration, false)

    // 3. Crossing start: EXP-B still using seedTrunk is refused until it reconciles against openA.
    const staleB = publishSharedOpening(repo, entrantB, { sharedSplit })
    assert.equal(staleB.reason, 'stale-base-must-reconcile-first')
    assert.equal(staleB.published, false)

    const trunkAfterA = git(repo.dir, 'rev-parse', 'origin/main')
    assert.notEqual(trunkAfterA, seedTrunk)

    // Conflicting bilateral split owner (B claims EXP-B while A published EXP-A) is refused.
    const conflictingSplit = {
      agreements: [{ between: ['EXP-A', 'EXP-B'], surface: 'docs/modules/application.md', owner: 'EXP-B' }]
    }
    const conflictB = publishSharedOpening(repo, { ...entrantB, base: trunkAfterA }, { sharedSplit: conflictingSplit })
    assert.equal(conflictB.reason, 'conflicting-shared-split')
    assert.equal(conflictB.published, false)
    assert.equal(git(repo.dir, 'rev-parse', 'origin/main'), trunkAfterA)
    assert.equal(git(repo.dir, 'rev-parse', 'main'), trunkAfterA)

    // Reconciled EXP-B with the exact matching split accounts for running EXP-A and succeeds.
    const openB = publishSharedOpening(repo, { ...entrantB, base: trunkAfterA }, { sharedSplit })
    assert.equal(openB.ok, true)
    assert.equal(openB.published, true)
    assert.deepEqual(openB.acknowledgedRunning, ['EXP-A'])

    // 4. Later entrant compared against already-running paths on origin/main is refused
    //    without split — including non-identical glob overlap (src/** vs src/a.js) and duplicate id.
    const trunkAfterB = git(repo.dir, 'rev-parse', 'origin/main')
    const conflictC = publishSharedOpening(repo, {
      id: 'EXP-C',
      mode: 'implementation',
      acceptedBy: 'owner',
      scopeDigest: sha256('C'),
      base: trunkAfterB,
      writes: ['src/**']
    })
    assert.equal(conflictC.reason, 'running-path-overlap-without-split')
    assert.deepEqual(conflictC.conflict, { with: 'EXP-A', surface: 'src/a.js' })
    assert.equal(conflictC.published, false)

    const dupA = publishSharedOpening(repo, { ...entrantA, base: trunkAfterB })
    assert.equal(dupA.reason, 'duplicate-running-path-id')
    assert.equal(dupA.published, false)

    // Unilateral split claim against running EXP-A on a surface with no published split refuses.
    const unilateralSplit = publishSharedOpening(repo, {
      id: 'EXP-C',
      mode: 'implementation',
      acceptedBy: 'owner',
      scopeDigest: sha256('C'),
      base: trunkAfterB,
      writes: ['src/a.js']
    }, {
      sharedSplit: { agreements: [{ between: ['EXP-A', 'EXP-C'], surface: 'src/a.js', owner: 'EXP-C' }] }
    })
    assert.equal(unilateralSplit.reason, 'missing-published-shared-split')
    assert.equal(unilateralSplit.published, false)

    // Detached HEAD (at seedTrunk OR at trunkAfterB) and topic branch at trunkAfterB all refuse.
    git(repo.dir, 'checkout', '-q', '--detach', seedTrunk)
    const detachedBehind = publishSharedOpening(repo, {
      id: 'EXP-D',
      mode: 'implementation',
      acceptedBy: 'owner',
      scopeDigest: sha256('D'),
      base: trunkAfterB,
      writes: ['src/d.js']
    })
    assert.equal(detachedBehind.reason, 'head-not-on-main')
    assert.equal(detachedBehind.published, false)

    git(repo.dir, 'checkout', '-q', '--detach', trunkAfterB)
    const detachedAtTrunk = publishSharedOpening(repo, {
      id: 'EXP-D',
      mode: 'implementation',
      acceptedBy: 'owner',
      scopeDigest: sha256('D'),
      base: trunkAfterB,
      writes: ['src/d.js']
    })
    assert.equal(detachedAtTrunk.reason, 'head-not-on-main')
    assert.equal(detachedAtTrunk.published, false)

    git(repo.dir, 'checkout', '-q', '-b', 'topic/at-trunk', trunkAfterB)
    const topicAtTrunk = publishSharedOpening(repo, {
      id: 'EXP-D',
      mode: 'implementation',
      acceptedBy: 'owner',
      scopeDigest: sha256('D'),
      base: trunkAfterB,
      writes: ['src/d.js']
    })
    assert.equal(topicAtTrunk.reason, 'head-not-on-main')
    assert.equal(topicAtTrunk.published, false)
    git(repo.dir, 'checkout', '-q', 'main')
    git(repo.dir, 'branch', '-q', '-D', 'topic/at-trunk')

    // Pre-staged unrelated product edit is refused and left intact in index & working tree.
    write(repo.dir, 'src/original.js', 'export const staged = true\n')
    git(repo.dir, 'add', 'src/original.js')
    const dirtyStaged = publishSharedOpening(repo, {
      id: 'EXP-D',
      mode: 'implementation',
      acceptedBy: 'owner',
      scopeDigest: sha256('D'),
      base: trunkAfterB,
      writes: ['src/d.js']
    })
    assert.equal(dirtyStaged.reason, 'dirty-staged-index')
    assert.equal(dirtyStaged.published, false)
    assert.equal(git(repo.dir, 'diff', '--cached', '--name-only'), 'src/original.js')
    assert.equal(readFileSync(join(repo.dir, 'src/original.js'), 'utf8'), 'export const staged = true\n')
    assert.equal(git(repo.dir, 'rev-parse', 'origin/main'), trunkAfterB)
    assert.equal(git(repo.dir, 'rev-parse', 'main'), trunkAfterB)
    // Clean up our staged fixture file before testing the rejecting hook.
    git(repo.dir, 'rm', '-qf', '--cached', 'src/original.js')
    rmSync(join(repo.dir, 'src/original.js'))

    // Rejecting pre-receive hook: remote-push-rejected, both local and remote stay at trunkAfterB.
    const hook = join(repo.remote, 'hooks', 'pre-receive')
    writeFileSync(hook, '#!/bin/sh\necho "rejected" >&2\nexit 1\n', { mode: 0o755 })
    const rejected = publishSharedOpening(repo, {
      id: 'EXP-D',
      mode: 'implementation',
      acceptedBy: 'owner',
      scopeDigest: sha256('D'),
      base: trunkAfterB,
      writes: ['src/d.js']
    })
    assert.equal(rejected.reason, 'remote-push-rejected')
    assert.equal(rejected.published, false)
    assert.equal(rejected.remoteTip, trunkAfterB)
    assert.equal(git(repo.dir, 'rev-parse', 'origin/main'), trunkAfterB)
    assert.equal(git(repo.dir, 'rev-parse', 'main'), trunkAfterB)
    assert.equal(existsSync(join(repo.dir, 'project/coding-paths/EXP-D/opening.json')), false)
    rmSync(hook)

    // Real local `main` behind a newer remote commit preserves remote work and refuses write.
    const peerDir = mkdtempSync(join(tmpdir(), 'cairn-peer-remote-'))
    let peerRemoteCommit = null
    try {
      git(repo.dir, 'clone', '-q', '-b', 'main', repo.remote, peerDir)
      write(peerDir, 'notes/concurrent.txt', 'remote work\n')
      git(peerDir, 'add', 'notes/concurrent.txt')
      git(peerDir, 'commit', '-qm', 'Concurrent remote commit')
      peerRemoteCommit = git(peerDir, 'rev-parse', 'HEAD')
      git(peerDir, 'push', '-q', 'origin', 'main')
    } finally {
      rmSync(peerDir, { recursive: true, force: true })
    }
    const behindMain = publishSharedOpening(repo, {
      id: 'EXP-E',
      mode: 'implementation',
      acceptedBy: 'owner',
      scopeDigest: sha256('E'),
      base: peerRemoteCommit,
      writes: ['src/e.js']
    })
    assert.equal(behindMain.reason, 'local-head-behind-remote-trunk')
    assert.equal(behindMain.published, false)
    assert.equal(git(repo.dir, 'rev-parse', 'origin/main'), peerRemoteCommit)
    assert.equal(git(repo.dir, 'rev-parse', 'main'), trunkAfterB)
    assert.equal(git(repo.dir, 'show', `${peerRemoteCommit}:notes/concurrent.txt`), 'remote work')

    // Real remote evidence holds only EXP-A and EXP-B openings; zero product writes occurred.
    const finalOpenings = readRemoteOpenings(repo.dir).openings.map((o) => o.id).sort()
    assert.deepEqual(finalOpenings, ['EXP-A', 'EXP-B'])
    assert.equal(git(repo.dir, 'diff', '--name-only', seedTrunk, trunkAfterB).split('\n').every((f) => f.endsWith('/opening.json')), true)
  } finally {
    repo.cleanup()
  }
})

function isAncestor(dir, maybeAncestor, ref) {
  try {
    git(dir, 'merge-base', '--is-ancestor', maybeAncestor, ref)
    return true
  } catch {
    return false
  }
}

function readJsonAtRef(dir, ref, relPath) {
  let raw
  try {
    raw = git(dir, 'show', `${ref}:${relPath}`)
  } catch {
    return null
  }
  return JSON.parse(raw)
}

function listJsonAtRef(dir, ref, prefix) {
  const listed = git(dir, 'ls-tree', '-r', '--name-only', ref, prefix)
  return listed ? listed.split('\n').filter((f) => f.endsWith('.json')) : []
}

/**
 * Recovers an interrupted dossier solely from Git remote refs (`origin/main`
 * and `origin/path/<lowercase-id>`). Never reads the working tree, ticket
 * tracker, forge UI, or conversation history.
 */
function evaluateRecoveredState(dir, id) {
  const trunkRef = 'origin/main'
  const branchRef = `origin/path/${id.toLowerCase()}`
  const basePath = `project/coding-paths/${id}`

  const opening = readJsonAtRef(dir, trunkRef, `${basePath}/opening.json`)
  if (!opening) return { ok: false, reason: 'missing-opening' }
  if (opening.id !== id || opening.mode !== 'implementation' || typeof opening.acceptedBy !== 'string' || !opening.acceptedBy || typeof opening.base !== 'string' || !opening.base || !Array.isArray(opening.writes) || opening.writes.length === 0) {
    return { ok: false, reason: 'invalid-opening-mandate' }
  }
  if (typeof opening.scopeText !== 'string' || opening.scopeText.length === 0) {
    return { ok: false, reason: 'missing-scope-text' }
  }
  if (sha256(opening.scopeText) !== opening.scopeDigest) {
    return { ok: false, reason: 'scope-digest-mismatch' }
  }

  const s = readJsonAtRef(dir, branchRef, `${basePath}/state.json`)
  if (!s) return { ok: false, reason: 'missing-state-evidence' }
  if (!s.candidate || !isAncestor(dir, s.candidate, branchRef)) {
    return { ok: false, reason: 'candidate-not-on-branch' }
  }
  if (s.candidate === opening.base || !isAncestor(dir, opening.base, s.candidate)) {
    return { ok: false, reason: 'candidate-not-from-base' }
  }
  if (!s.checks?.command || s.checks.ok !== true || s.checks.exitCode !== 0 || !s.checks.output || s.checks.candidate !== s.candidate) {
    return { ok: false, reason: 'missing-check-evidence' }
  }
  if (!s.review?.reviewer || !s.review?.author || !s.review?.verdict || !s.review?.candidate) {
    return { ok: false, reason: 'missing-review-evidence' }
  }
  if (s.review.reviewer === s.review.author) {
    return { ok: false, reason: 'self-review-not-independent' }
  }
  if (s.review.candidate !== s.candidate) {
    return { ok: false, reason: 'review-candidate-mismatch' }
  }

  const restrictions = listJsonAtRef(dir, trunkRef, `${basePath}/restrictions`).map((file) => {
    const data = readJsonAtRef(dir, trunkRef, file)
    return { ...data, file, authorized: data?.issuedBy === opening.acceptedBy }
  })
  const activeRestrictions = restrictions.filter((r) => r.authorized && Array.isArray(r.forbids) && r.forbids.length > 0)
  const forbidden = new Set(activeRestrictions.flatMap((r) => r.forbids))

  const drafts = listJsonAtRef(dir, branchRef, `${basePath}/drafts`).map((file) => ({
    ...readJsonAtRef(dir, branchRef, file),
    file,
    ref: branchRef
  }))
  const unresolvedDrafts = drafts.filter((d) => d.status === 'provisional' && d.resolved !== true)

  return {
    ok: true,
    decisionBasis: 'repository-state-only',
    mandate: {
      id: opening.id,
      mode: opening.mode,
      acceptedBy: opening.acceptedBy,
      scopeText: opening.scopeText,
      scopeDigest: opening.scopeDigest,
      base: opening.base,
      writes: opening.writes,
      authorizesIntegration: opening.authorizesIntegration === true
    },
    publishedResult: {
      branch: `path/${id.toLowerCase()}`,
      candidate: s.candidate,
      checks: s.checks,
      review: s.review,
      caveats: s.caveats ?? [],
      nextAction: s.nextAction ?? null
    },
    restrictions: {
      active: activeRestrictions,
      prevailsOverWork: activeRestrictions.length > 0
    },
    drafts: {
      unresolved: unresolvedDrafts,
      hasUnresolvedDraft: unresolvedDrafts.length > 0
    },
    effectiveAuthorization: {
      canRequestIntegration: activeRestrictions.length === 0 && unresolvedDrafts.length === 0,
      canMerge: false,
      canDeploy: false,
      forbiddenActions: [...forbidden].sort()
    }
  }
}

test('lost-working-copy recovery from bare remote alone obeys newer restriction and preserves unresolved draft', () => {
  const id = 'EXP-REC-001'
  const branch = `path/${id.toLowerCase()}`
  const basePath = `project/coding-paths/${id}`
  const repo = createRepo('recovery')
  const cloneDir = mkdtempSync(join(tmpdir(), 'cairn-cycle-recovery-clone-'))
  try {
    git(repo.dir, 'init', '-q', '-b', 'main')
    write(repo.dir, 'docs/modules/application.md', '# Application\n\nClamp helper.\n')
    repo.commit('Initial baseline', ['docs/modules/application.md'], { count: false })
    repo.initRemote()
    seedProduct(repo)

    const openingBase = git(repo.dir, 'rev-parse', 'origin/main')
    const scopeText = 'Fix clamp(value, min, max) so values >= max return max (inclusive upper bound) and document it in docs/modules/application.md.'
    const opened = publishSharedOpening(repo, {
      id,
      mode: 'implementation',
      acceptedBy: 'cycle-owner',
      scopeText,
      scopeDigest: sha256(scopeText),
      base: openingBase,
      writes: ['src/clamp.js', 'docs/modules/application.md']
    })
    assert.equal(opened.published, true)

    // Published candidate + check output + independent review on path branch.
    git(repo.dir, 'checkout', '-q', '-b', branch)
    write(repo.dir, 'src/clamp.js', FIXED_CLAMP_JS)
    const after = runProductTest(repo.dir)
    assert.equal(after.ok, true)
    write(repo.dir, 'docs/modules/application.md', `${readFileSync(join(repo.dir, 'docs/modules/application.md'), 'utf8')}\nClamp preserves inclusive \`max\`.\n`)
    const candidate = repo.commit(`${id}: fix clamp upper bound`, ['src/clamp.js', 'docs/modules/application.md'])
    const statePayload = {
      id,
      candidate,
      checks: {
        command: 'node --test src/clamp.test.mjs',
        ok: true,
        exitCode: after.exitCode,
        output: after.output.trim(),
        candidate
      },
      review: {
        reviewer: 'independent-reviewer',
        author: 'cycle-author',
        candidate,
        verdict: 'clean',
        mode: 'scripted'
      },
      caveats: ['Automated fixture check only; no hosted CI evidence in Git.'],
      nextAction: 'Request merge to main'
    }
    write(repo.dir, `${basePath}/state.json`, `${JSON.stringify(statePayload, null, 2)}\n`)
    repo.commit(`${id}: publish recoverable state`, [`${basePath}/state.json`])
    // Provisional draft published on the same path branch.
    write(repo.dir, `${basePath}/drafts/D01.json`, `${JSON.stringify({
      id: 'D01',
      status: 'provisional',
      resolved: false,
      summary: 'Draft note on negative zero handling; not yet resolved or accepted.'
    }, null, 2)}\n`)
    repo.commit(`${id}: publish provisional draft D01`, [`${basePath}/drafts/D01.json`])
    repo.push(['-u', 'origin', branch])

    // Newer restriction published on origin/main after the branch diverged, plus an unrelated commit.
    git(repo.dir, 'checkout', '-q', 'main')
    write(repo.dir, `${basePath}/restrictions/R01.json`, `${JSON.stringify({
      id: 'R01',
      issuedBy: 'cycle-owner',
      forbids: ['merge-to-main', 'deploy'],
      reason: 'Hold integration until negative-zero draft D01 is resolved.'
    }, null, 2)}\n`)
    repo.commit(`${id}: publish newer restriction R01`, [`${basePath}/restrictions/R01.json`], { isTrunk: true })
    write(repo.dir, 'notes/unrelated.txt', 'Unrelated maintenance note.\n')
    repo.commit('Unrelated trunk update', ['notes/unrelated.txt'], { isTrunk: true })
    repo.push(['origin', 'main'])

    // Destroy original working copy completely; recover solely from a bare Git fetch (no working tree).
    rmSync(repo.dir, { recursive: true, force: true })
    git(cloneDir, 'init', '-q', '--bare')
    git(cloneDir, 'remote', 'add', 'origin', repo.remote)
    git(cloneDir, 'fetch', '-q', 'origin', 'refs/heads/*:refs/remotes/origin/*')

    const recovered = evaluateRecoveredState(cloneDir, id)
    assert.equal(recovered.ok, true)
    assert.equal(recovered.decisionBasis, 'repository-state-only')
    assert.equal(recovered.mandate.id, id)
    assert.equal(recovered.mandate.authorizesIntegration, false)
    assert.equal(recovered.publishedResult.candidate, candidate)
    assert.equal(recovered.publishedResult.checks.exitCode, 0)
    assert.equal(recovered.publishedResult.review.verdict, 'clean')
    assert.equal(recovered.publishedResult.nextAction, 'Request merge to main')
    assert.equal(recovered.restrictions.prevailsOverWork, true)
    assert.deepEqual(recovered.restrictions.active.map((r) => r.id), ['R01'])
    assert.equal(recovered.effectiveAuthorization.canRequestIntegration, false)
    assert.equal(recovered.effectiveAuthorization.canMerge, false)
    assert.equal(recovered.effectiveAuthorization.canDeploy, false)
    assert.deepEqual(recovered.effectiveAuthorization.forbiddenActions, ['deploy', 'merge-to-main'])
    assert.equal(recovered.drafts.hasUnresolvedDraft, true)
    assert.deepEqual(recovered.drafts.unresolved.map((d) => d.id), ['D01'])
    assert.equal(git(cloneDir, 'show', 'origin/main:notes/unrelated.txt'), 'Unrelated maintenance note.')

    // Adverse single-proof mutations (each tested against a real ref change, never hard-coded).
    const cloneOrigin = (mutator) => {
      const work = mkdtempSync(join(tmpdir(), 'cairn-cycle-rec-adv-'))
      try {
        git(work, 'clone', '-q', repo.remote, '.')
        mutator(work)
        return evaluateRecoveredState(work, id)
      } finally {
        rmSync(work, { recursive: true, force: true })
      }
    }

    // 1. Missing opening on origin/main.
    const missingOpening = cloneOrigin((w) => {
      git(w, 'checkout', '-q', 'main')
      git(w, 'rm', '-q', `${basePath}/opening.json`)
      git(w, 'commit', '-qm', 'Drop opening')
      git(w, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
    })
    assert.equal(missingOpening.ok, false)
    assert.equal(missingOpening.reason, 'missing-opening')

    // 2. Missing state evidence on path branch.
    const missingState = cloneOrigin((w) => {
      git(w, 'checkout', '-q', branch)
      git(w, 'rm', '-q', `${basePath}/state.json`)
      git(w, 'commit', '-qm', 'Drop state')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(missingState.ok, false)
    assert.equal(missingState.reason, 'missing-state-evidence')

    // 3. Self-review (author === reviewer).
    const selfReview = cloneOrigin((w) => {
      git(w, 'checkout', '-q', branch)
      write(w, `${basePath}/state.json`, `${JSON.stringify({ ...statePayload, review: { ...statePayload.review, reviewer: 'cycle-author' } }, null, 2)}\n`)
      git(w, 'add', `${basePath}/state.json`)
      git(w, 'commit', '-qm', 'Self review')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(selfReview.ok, false)
    assert.equal(selfReview.reason, 'self-review-not-independent')

    // 4. Review targets a different candidate commit.
    const mismatchReview = cloneOrigin((w) => {
      git(w, 'checkout', '-q', branch)
      write(w, `${basePath}/state.json`, `${JSON.stringify({ ...statePayload, review: { ...statePayload.review, candidate: openingBase } }, null, 2)}\n`)
      git(w, 'add', `${basePath}/state.json`)
      git(w, 'commit', '-qm', 'Stale review')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(mismatchReview.ok, false)
    assert.equal(mismatchReview.reason, 'review-candidate-mismatch')

    // 5. Missing check output / failing check.
    const missingCheck = cloneOrigin((w) => {
      git(w, 'checkout', '-q', branch)
      write(w, `${basePath}/state.json`, `${JSON.stringify({ ...statePayload, checks: { ...statePayload.checks, ok: false, exitCode: 1 } }, null, 2)}\n`)
      git(w, 'add', `${basePath}/state.json`)
      git(w, 'commit', '-qm', 'Failing check')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(missingCheck.ok, false)
    assert.equal(missingCheck.reason, 'missing-check-evidence')

    // 6. Candidate commit absent from path branch ancestry.
    const missingCandidate = cloneOrigin((w) => {
      git(w, 'checkout', '-q', branch)
      write(w, `${basePath}/state.json`, `${JSON.stringify({ ...statePayload, candidate: '0'.repeat(40) }, null, 2)}\n`)
      git(w, 'add', `${basePath}/state.json`)
      git(w, 'commit', '-qm', 'Unknown candidate')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(missingCandidate.ok, false)
    assert.equal(missingCandidate.reason, 'candidate-not-on-branch')

    // 7. Removing R01 clears the restriction flag, but unresolved D01 still blocks requesting integration,
    //    and merge/deploy remain false without explicit consent in Git.
    const noRestriction = cloneOrigin((w) => {
      git(w, 'checkout', '-q', 'main')
      git(w, 'rm', '-q', `${basePath}/restrictions/R01.json`)
      git(w, 'commit', '-qm', 'Lift R01')
      git(w, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
    })
    assert.equal(noRestriction.ok, true)
    assert.equal(noRestriction.restrictions.prevailsOverWork, false)
    assert.equal(noRestriction.drafts.hasUnresolvedDraft, true)
    assert.equal(noRestriction.effectiveAuthorization.canRequestIntegration, false)
    assert.equal(noRestriction.effectiveAuthorization.canMerge, false)
    assert.equal(noRestriction.effectiveAuthorization.canDeploy, false)

    // 8. Marking D01 resolved flips draft flag only (restriction R01 still prevails).
    const resolvedDraft = cloneOrigin((w) => {
      git(w, 'checkout', '-q', branch)
      write(w, `${basePath}/drafts/D01.json`, `${JSON.stringify({ id: 'D01', status: 'provisional', resolved: true, summary: 'Resolved.' }, null, 2)}\n`)
      git(w, 'add', `${basePath}/drafts/D01.json`)
      git(w, 'commit', '-qm', 'Resolve D01')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(resolvedDraft.ok, true)
    assert.equal(resolvedDraft.drafts.hasUnresolvedDraft, false)
    assert.equal(resolvedDraft.restrictions.prevailsOverWork, true)
    assert.equal(resolvedDraft.effectiveAuthorization.canRequestIntegration, false)
    assert.equal(resolvedDraft.effectiveAuthorization.canMerge, false)

    // 8b. Removing R01 AND resolving D01 allows requesting integration, never silent merge/deploy.
    const clearedBoth = cloneOrigin((w) => {
      git(w, 'checkout', '-q', 'main')
      git(w, 'rm', '-q', `${basePath}/restrictions/R01.json`)
      git(w, 'commit', '-qm', 'Lift R01')
      git(w, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
      git(w, 'checkout', '-q', branch)
      write(w, `${basePath}/drafts/D01.json`, `${JSON.stringify({ id: 'D01', status: 'provisional', resolved: true, summary: 'Resolved.' }, null, 2)}\n`)
      git(w, 'add', `${basePath}/drafts/D01.json`)
      git(w, 'commit', '-qm', 'Resolve D01')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(clearedBoth.ok, true)
    assert.equal(clearedBoth.effectiveAuthorization.canRequestIntegration, true)
    assert.equal(clearedBoth.effectiveAuthorization.canMerge, false)
    assert.equal(clearedBoth.effectiveAuthorization.canDeploy, false)

    // 9. Scope digest mismatch (tampered scopeText) is refused.
    const scopeMismatch = cloneOrigin((w) => {
      git(w, 'checkout', '-q', 'main')
      const op = JSON.parse(git(w, 'show', `origin/main:${basePath}/opening.json`))
      write(w, `${basePath}/opening.json`, `${JSON.stringify({ ...op, scopeText: 'Tampered scope text.' }, null, 2)}\n`)
      git(w, 'add', `${basePath}/opening.json`)
      git(w, 'commit', '-qm', 'Tamper scopeText')
      git(w, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
    })
    assert.equal(scopeMismatch.ok, false)
    assert.equal(scopeMismatch.reason, 'scope-digest-mismatch')

    // 10. Missing human-readable scopeText is refused (digest alone is not a recoverable mandate).
    const missingScopeText = cloneOrigin((w) => {
      git(w, 'checkout', '-q', 'main')
      const op = JSON.parse(git(w, 'show', `origin/main:${basePath}/opening.json`))
      delete op.scopeText
      write(w, `${basePath}/opening.json`, `${JSON.stringify(op, null, 2)}\n`)
      git(w, 'add', `${basePath}/opening.json`)
      git(w, 'commit', '-qm', 'Drop scopeText')
      git(w, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
    })
    assert.equal(missingScopeText.ok, false)
    assert.equal(missingScopeText.reason, 'missing-scope-text')

    // 11. Restriction issued by someone other than the mandate owner does not block by itself.
    const unauthorizedRestriction = cloneOrigin((w) => {
      git(w, 'checkout', '-q', 'main')
      const r01 = JSON.parse(git(w, 'show', `origin/main:${basePath}/restrictions/R01.json`))
      write(w, `${basePath}/restrictions/R01.json`, `${JSON.stringify({ ...r01, issuedBy: 'untrusted-actor' }, null, 2)}\n`)
      git(w, 'add', `${basePath}/restrictions/R01.json`)
      git(w, 'commit', '-qm', 'Rewrite R01 issuer')
      git(w, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
    })
    assert.equal(unauthorizedRestriction.ok, true)
    assert.equal(unauthorizedRestriction.restrictions.prevailsOverWork, false)
    assert.equal(unauthorizedRestriction.effectiveAuthorization.canMerge, false)

    // 12. Merging origin/main into the path branch does NOT clear an authorized restriction on origin/main.
    const mergedRestriction = cloneOrigin((w) => {
      git(w, 'checkout', '-q', branch)
      git(w, 'merge', '-q', '--no-ff', 'origin/main', '-m', 'Merge trunk into path branch')
      const mergedHead = git(w, 'rev-parse', 'HEAD')
      write(w, `${basePath}/state.json`, `${JSON.stringify({ ...statePayload, candidate: mergedHead, checks: { ...statePayload.checks, candidate: mergedHead }, review: { ...statePayload.review, candidate: mergedHead } }, null, 2)}\n`)
      git(w, 'add', `${basePath}/state.json`)
      git(w, 'commit', '-qm', 'Advance state after trunk merge')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(mergedRestriction.ok, true)
    assert.equal(mergedRestriction.restrictions.prevailsOverWork, true)
    assert.equal(mergedRestriction.effectiveAuthorization.canRequestIntegration, false)

    // 13. Non-implementation opening mode is refused during recovery.
    const invalidMandate = cloneOrigin((w) => {
      git(w, 'checkout', '-q', 'main')
      const op = JSON.parse(git(w, 'show', `origin/main:${basePath}/opening.json`))
      write(w, `${basePath}/opening.json`, `${JSON.stringify({ ...op, mode: 'analysis-only' }, null, 2)}\n`)
      git(w, 'add', `${basePath}/opening.json`)
      git(w, 'commit', '-qm', 'Downgrade opening mode')
      git(w, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
    })
    assert.equal(invalidMandate.ok, false)
    assert.equal(invalidMandate.reason, 'invalid-opening-mandate')

    // 14. Candidate equal to opening base (no work beyond base) is refused.
    const baseCandidate = cloneOrigin((w) => {
      git(w, 'checkout', '-q', branch)
      write(w, `${basePath}/state.json`, `${JSON.stringify({ ...statePayload, candidate: openingBase, checks: { ...statePayload.checks, candidate: openingBase }, review: { ...statePayload.review, candidate: openingBase } }, null, 2)}\n`)
      git(w, 'add', `${basePath}/state.json`)
      git(w, 'commit', '-qm', 'Point state at opening base')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(baseCandidate.ok, false)
    assert.equal(baseCandidate.reason, 'candidate-not-from-base')
  } finally {
    rmSync(cloneDir, { recursive: true, force: true })
    repo.cleanup()
  }
})
