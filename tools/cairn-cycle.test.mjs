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
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
    return { exists: false, data: null, error: null }
  }
  try {
    const data = JSON.parse(raw)
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { exists: true, data: null, error: 'non-object-json' }
    }
    return { exists: true, data, error: null }
  } catch (err) {
    return { exists: true, data: null, error: err.message }
  }
}

function listHistoryEvents(dir, ref, prefix) {
  const out = git(dir, 'log', '--no-renames', '-c', '--reverse', '--topo-order', '--diff-filter=AM', '--format=@@%H', '--name-only', ref, '--', prefix)
  const events = []
  let commit = null
  for (const raw of out.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    if (line.startsWith('@@')) {
      commit = line.slice(2)
    } else if (commit && line.endsWith('.json')) {
      events.push({ commit, file: line })
    }
  }
  return events
}

const VALID_DRAFT_DISPOSITIONS = new Set(['accepted', 'rejected', 'withdrawn', 'superseded'])

function readActiveRestrictions(dir, trunkRef, basePath, acceptedBy) {
  const holds = []
  const lifts = []
  const unreadable = []
  for (const { commit, file } of listHistoryEvents(dir, trunkRef, `${basePath}/restrictions`)) {
    const ev = readJsonAtRef(dir, commit, file)
    if (ev.error) {
      unreadable.push(file)
      continue
    }
    const d = ev.data
    if (d.kind === 'lift' && d.issuedBy === acceptedBy && isNonBlank(d.lifts)) {
      lifts.push({ lifts: d.lifts, commit })
    } else if (d.issuedBy === acceptedBy && isNonBlank(d.id) && Array.isArray(d.forbids) && d.forbids.length > 0) {
      holds.push({ ...d, file, commit })
    } else {
      unreadable.push(file)
    }
  }
  const active = []
  for (const r of holds) {
    if (lifts.some((l) => l.lifts === r.id && r.commit !== l.commit && isAncestor(dir, r.commit, l.commit))) continue
    const cur = readJsonAtRef(dir, trunkRef, r.file)
    let status = 'active'
    if (!cur.exists) status = 'missing-without-lift'
    else if (cur.error || cur.data?.id !== r.id || cur.data?.issuedBy !== acceptedBy || !Array.isArray(cur.data?.forbids) || cur.data.forbids.length === 0) {
      status = 'overwritten-without-lift'
    }
    active.push({ ...r, status })
  }
  return { active, unreadable }
}

function readOpening(dir, id) {
  const trunkRef = 'origin/main'
  const basePath = `project/coding-paths/${id}`
  const openingRead = readJsonAtRef(dir, trunkRef, `${basePath}/opening.json`)
  if (!openingRead.exists || openingRead.error) return { ok: false, reason: 'missing-opening' }
  const opening = openingRead.data
  if (opening.id !== id || opening.mode !== 'implementation' || !isNonBlank(opening.acceptedBy) || !isNonBlank(opening.base) || !Array.isArray(opening.writes) || opening.writes.length === 0) {
    return { ok: false, reason: 'invalid-opening-mandate' }
  }
  if (!isNonBlank(opening.scopeText)) return { ok: false, reason: 'missing-scope-text' }
  if (sha256(opening.scopeText) !== opening.scopeDigest) return { ok: false, reason: 'scope-digest-mismatch' }
  return { ok: true, trunkRef, basePath, opening }
}

function readOpeningAndState(dir, id, { branchRef = `origin/path/${id.toLowerCase()}` } = {}) {
  const op = readOpening(dir, id)
  if (!op.ok) return op
  const { trunkRef, basePath, opening } = op

  const stateRead = readJsonAtRef(dir, branchRef, `${basePath}/state.json`)
  if (!stateRead.exists || stateRead.error) return { ok: false, reason: 'missing-state-evidence' }
  const s = stateRead.data
  if (s.id !== id) return { ok: false, reason: 'missing-state-evidence' }
  if (!s.candidate || !isAncestor(dir, s.candidate, branchRef)) return { ok: false, reason: 'candidate-not-on-branch' }
  if (s.candidate === opening.base || !isAncestor(dir, opening.base, s.candidate)) return { ok: false, reason: 'candidate-not-from-base' }
  if (!s.checks?.command || s.checks.ok !== true || s.checks.exitCode !== 0 || !isNonBlank(s.checks.output) || s.checks.candidate !== s.candidate) {
    return { ok: false, reason: 'missing-check-evidence' }
  }
  return { ok: true, trunkRef, branchRef, basePath, opening, state: s }
}

function readUnresolvedDrafts(dir, branchRef, basePath) {
  const firstDraftByFile = new Map()
  for (const { commit, file } of listHistoryEvents(dir, branchRef, `${basePath}/drafts`)) {
    if (!firstDraftByFile.has(file)) firstDraftByFile.set(file, commit)
  }
  const unresolvedDrafts = []
  for (const [file, firstCommit] of firstDraftByFile) {
    const orig = readJsonAtRef(dir, firstCommit, file)
    const cur = readJsonAtRef(dir, branchRef, file)
    const origId = orig.data?.id ?? file
    if (!cur.exists) {
      unresolvedDrafts.push({ id: origId, file, status: 'missing-without-resolution', resolved: false })
    } else if (orig.error || !isNonBlank(orig.data?.id) || cur.error || cur.data?.id !== orig.data.id) {
      unresolvedDrafts.push({ id: origId, file, status: 'altered-without-resolution', resolved: false })
    } else if (cur.data.resolved === true && VALID_DRAFT_DISPOSITIONS.has(cur.data.disposition)) {
      continue
    } else {
      unresolvedDrafts.push({ ...cur.data, file })
    }
  }
  return unresolvedDrafts
}

const VALID_DELEGATION_EFFECTS = new Set(['merge', 'deploy', 'release', 'publish-site'])
const KNOWN_RESTRICTION_ACTIONS = new Set(['*', 'integrate', 'merge-to-main', ...VALID_DELEGATION_EFFECTS])

function isActionForbidden(forbidden, effect) {
  return forbidden.has('*') || forbidden.has('integrate') || forbidden.has(effect) ||
    (effect === 'merge' && forbidden.has('merge-to-main')) ||
    [...forbidden].some((a) => !KNOWN_RESTRICTION_ACTIONS.has(a))
}

/**
 * Recovers an interrupted dossier solely from Git remote refs (`origin/main`
 * and `origin/path/<lowercase-id>`). Replays Git history with `--no-renames -c`
 * so deleting, renaming, overwriting, or pre-lifting a published restriction
 * or draft never simulates clearance. Never infers authority from commit subjects
 * or timestamps.
 */
function evaluateRecoveredState(dir, id) {
  const loaded = readOpeningAndState(dir, id)
  if (!loaded.ok) return loaded
  const { trunkRef, branchRef, basePath, opening, state: s } = loaded
  if (!s.review?.reviewer || !s.review?.author || !s.review?.verdict || !s.review?.candidate) {
    return { ok: false, reason: 'missing-review-evidence' }
  }
  if (s.review.reviewer === s.review.author) {
    return { ok: false, reason: 'self-review-not-independent' }
  }
  if (s.review.candidate !== s.candidate) {
    return { ok: false, reason: 'review-candidate-mismatch' }
  }

  // Restrictions: collect A/M holds and lifts on origin/main (`--no-renames -c`).
  // An explicit owner-authored lift clears a hold only if the hold commit is a
  // strict ancestor of the lift commit, so no older or concurrent lift can clear it.
  const { active: activeRestrictions } = readActiveRestrictions(dir, trunkRef, basePath, opening.acceptedBy)
  const forbidden = new Set(activeRestrictions.flatMap((r) => r.forbids))

  // Drafts: inspect A/M history on origin/path/<id> (`--no-renames -c`).
  // Deleting, renaming, corrupting, or overwriting a provisional draft never resolves it.
  const unresolvedDrafts = readUnresolvedDrafts(dir, branchRef, basePath)

  // Review freshness on the recovered branch: metadata/draft updates alone do not
  // invalidate review; any product/doc/help edit after s.candidate does.
  const reviewClean = s.review.verdict === 'clean'
  const changedAfterCandidate = git(dir, 'diff', '--name-only', s.candidate, branchRef)
    .split('\n').map((f) => f.trim()).filter(Boolean)
  const unreviewedChangesAfterCandidate = changedAfterCandidate.filter(
    (f) => f !== `${basePath}/state.json` && !f.startsWith(`${basePath}/drafts/`)
  )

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
      reviewClean,
      unreviewedChangesAfterCandidate,
      canRequestIntegration:
        activeRestrictions.length === 0 &&
        unresolvedDrafts.length === 0 &&
        reviewClean &&
        unreviewedChangesAfterCandidate.length === 0,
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

    const liftR01 = (w, overrides = {}) => {
      git(w, 'checkout', '-q', 'main')
      write(w, `${basePath}/restrictions/R01-lift.json`, `${JSON.stringify({
        kind: 'lift',
        lifts: 'R01',
        issuedBy: 'cycle-owner',
        reason: 'Owner explicitly cleared hold.',
        ...overrides
      }, null, 2)}\n`)
      git(w, 'add', `${basePath}/restrictions/R01-lift.json`)
      git(w, 'commit', '-qm', 'Explicit lift record for R01')
      git(w, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
    }
    const resolveD01 = (w, overrides = {}) => {
      git(w, 'checkout', '-q', branch)
      write(w, `${basePath}/drafts/D01.json`, `${JSON.stringify({
        id: 'D01',
        status: 'provisional',
        resolved: true,
        disposition: 'withdrawn',
        summary: 'Withdrawn after owner review.',
        ...overrides
      }, null, 2)}\n`)
      git(w, 'add', `${basePath}/drafts/D01.json`)
      git(w, 'commit', '-qm', 'Explicit disposition for D01')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    }

    // 7. Explicit owner lift of R01 clears the restriction flag, but unresolved D01 still blocks requesting integration,
    //    and merge/deploy remain false without explicit consent in Git.
    const noRestriction = cloneOrigin((w) => liftR01(w))
    assert.equal(noRestriction.ok, true)
    assert.equal(noRestriction.restrictions.prevailsOverWork, false)
    assert.equal(noRestriction.drafts.hasUnresolvedDraft, true)
    assert.equal(noRestriction.effectiveAuthorization.canRequestIntegration, false)
    assert.equal(noRestriction.effectiveAuthorization.canMerge, false)
    assert.equal(noRestriction.effectiveAuthorization.canDeploy, false)

    // 7b. Deleting R01.json WITHOUT an explicit owner lift record leaves R01 active (missing-without-lift).
    const deletedRestriction = cloneOrigin((w) => {
      git(w, 'checkout', '-q', 'main')
      git(w, 'rm', '-q', `${basePath}/restrictions/R01.json`)
      git(w, 'commit', '-qm', 'Lift R01 by deletion')
      git(w, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
      resolveD01(w)
    })
    assert.equal(deletedRestriction.ok, true)
    assert.equal(deletedRestriction.restrictions.prevailsOverWork, true)
    assert.equal(deletedRestriction.restrictions.active[0].status, 'missing-without-lift')
    assert.equal(deletedRestriction.effectiveAuthorization.canRequestIntegration, false)

    // 7c. Renaming R01.json away from .json leaves R01 active (missing-without-lift).
    const renamedRestriction = cloneOrigin((w) => {
      git(w, 'checkout', '-q', 'main')
      git(w, 'mv', `${basePath}/restrictions/R01.json`, `${basePath}/restrictions/R01.txt`)
      git(w, 'commit', '-qm', 'Rename R01')
      git(w, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
      resolveD01(w)
    })
    assert.equal(renamedRestriction.ok, true)
    assert.equal(renamedRestriction.restrictions.prevailsOverWork, true)
    assert.equal(renamedRestriction.restrictions.active[0].status, 'missing-without-lift')
    assert.equal(renamedRestriction.effectiveAuthorization.canRequestIntegration, false)

    // 7d. Unauthorized lift or lift bound to a wrong restriction ID does NOT clear R01.
    const badLiftIssuer = cloneOrigin((w) => { liftR01(w, { issuedBy: 'untrusted-actor' }); resolveD01(w) })
    assert.equal(badLiftIssuer.restrictions.prevailsOverWork, true)
    assert.equal(badLiftIssuer.effectiveAuthorization.canRequestIntegration, false)

    const badLiftTarget = cloneOrigin((w) => { liftR01(w, { lifts: 'R99' }); resolveD01(w) })
    assert.equal(badLiftTarget.restrictions.prevailsOverWork, true)
    assert.equal(badLiftTarget.effectiveAuthorization.canRequestIntegration, false)

    // 7e. Overwriting R01.json's issuedBy or forbids does NOT clear the originally authorized R01.
    const overwrittenRestriction = cloneOrigin((w) => {
      git(w, 'checkout', '-q', 'main')
      const r01 = JSON.parse(git(w, 'show', `origin/main:${basePath}/restrictions/R01.json`))
      write(w, `${basePath}/restrictions/R01.json`, `${JSON.stringify({ ...r01, issuedBy: 'untrusted-actor', forbids: [] }, null, 2)}\n`)
      git(w, 'add', `${basePath}/restrictions/R01.json`)
      git(w, 'commit', '-qm', 'Overwrite R01')
      git(w, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
      resolveD01(w)
    })
    assert.equal(overwrittenRestriction.restrictions.prevailsOverWork, true)
    assert.equal(overwrittenRestriction.restrictions.active[0].status, 'overwritten-without-lift')
    assert.equal(overwrittenRestriction.effectiveAuthorization.canRequestIntegration, false)

    // 7f. Prior R01-lift.json does NOT pre-lift a newer R01 re-issued later on origin/main.
    const reissuedRestriction = cloneOrigin((w) => {
      liftR01(w)
      git(w, 'checkout', '-q', 'main')
      write(w, `${basePath}/restrictions/R01-reissued.json`, `${JSON.stringify({
        id: 'R01',
        issuedBy: 'cycle-owner',
        forbids: ['merge-to-main'],
        reason: 'New hold under same id after prior lift.'
      }, null, 2)}\n`)
      git(w, 'add', `${basePath}/restrictions/R01-reissued.json`)
      git(w, 'commit', '-qm', 'Re-issue R01 after lift')
      git(w, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
      resolveD01(w)
    })
    assert.equal(reissuedRestriction.restrictions.prevailsOverWork, true)
    assert.equal(reissuedRestriction.effectiveAuthorization.canRequestIntegration, false)

    // 7g. Clean --no-ff merge into origin/main after explicit lift does NOT resurrect R01.
    const mergedAfterLift = cloneOrigin((w) => {
      liftR01(w)
      git(w, 'checkout', '-q', '-b', 'unrelated-side', openingBase)
      write(w, 'notes/side.txt', 'Side branch note.\n')
      git(w, 'add', 'notes/side.txt')
      git(w, 'commit', '-qm', 'Unrelated side branch')
      git(w, 'checkout', '-q', 'main')
      git(w, 'merge', '-q', '--no-ff', 'unrelated-side', '-m', 'Merge unrelated side branch')
      git(w, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
      resolveD01(w)
    })
    assert.equal(mergedAfterLift.restrictions.prevailsOverWork, false)
    assert.equal(mergedAfterLift.effectiveAuthorization.canRequestIntegration, true)

    // 8. Explicit disposition of D01 flips draft flag only (restriction R01 still prevails).
    const resolvedDraft = cloneOrigin((w) => resolveD01(w))
    assert.equal(resolvedDraft.ok, true)
    assert.equal(resolvedDraft.drafts.hasUnresolvedDraft, false)
    assert.equal(resolvedDraft.restrictions.prevailsOverWork, true)
    assert.equal(resolvedDraft.effectiveAuthorization.canRequestIntegration, false)
    assert.equal(resolvedDraft.effectiveAuthorization.canMerge, false)

    // 8b. Explicit owner lift of R01 AND explicit disposition of D01 allows requesting integration,
    //     never silent merge/deploy; unrelated trunk change does not invalidate.
    const clearedBoth = cloneOrigin((w) => {
      liftR01(w)
      git(w, 'checkout', '-q', 'main')
      write(w, 'notes/unrelated-later.txt', 'More unrelated trunk work.\n')
      git(w, 'add', 'notes/unrelated-later.txt')
      git(w, 'commit', '-qm', 'Another unrelated trunk update')
      git(w, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
      resolveD01(w)
    })
    assert.equal(clearedBoth.ok, true)
    assert.equal(clearedBoth.effectiveAuthorization.canRequestIntegration, true)
    assert.equal(clearedBoth.effectiveAuthorization.canMerge, false)
    assert.equal(clearedBoth.effectiveAuthorization.canDeploy, false)

    // 8c. Deleting, renaming, or resolving D01 without explicit disposition keeps D01 unresolved.
    const deletedDraft = cloneOrigin((w) => {
      liftR01(w)
      git(w, 'checkout', '-q', branch)
      git(w, 'rm', '-q', `${basePath}/drafts/D01.json`)
      git(w, 'commit', '-qm', 'Delete D01')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(deletedDraft.drafts.hasUnresolvedDraft, true)
    assert.equal(deletedDraft.drafts.unresolved[0].status, 'missing-without-resolution')
    assert.equal(deletedDraft.effectiveAuthorization.canRequestIntegration, false)

    const renamedDraft = cloneOrigin((w) => {
      liftR01(w)
      git(w, 'checkout', '-q', branch)
      git(w, 'mv', `${basePath}/drafts/D01.json`, `${basePath}/drafts/D01.txt`)
      git(w, 'commit', '-qm', 'Rename D01')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(renamedDraft.drafts.hasUnresolvedDraft, true)
    assert.equal(renamedDraft.drafts.unresolved[0].status, 'missing-without-resolution')
    assert.equal(renamedDraft.effectiveAuthorization.canRequestIntegration, false)

    const bareResolvedDraft = cloneOrigin((w) => {
      liftR01(w)
      resolveD01(w, { disposition: undefined })
    })
    assert.equal(bareResolvedDraft.drafts.hasUnresolvedDraft, true)
    assert.equal(bareResolvedDraft.effectiveAuthorization.canRequestIntegration, false)

    const alteredDraft = cloneOrigin((w) => {
      liftR01(w)
      git(w, 'checkout', '-q', branch)
      write(w, `${basePath}/drafts/D01.json`, '[]\n')
      git(w, 'add', `${basePath}/drafts/D01.json`)
      git(w, 'commit', '-qm', 'Replace D01 with non-object JSON')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(alteredDraft.drafts.hasUnresolvedDraft, true)
    assert.equal(alteredDraft.drafts.unresolved[0].status, 'altered-without-resolution')
    assert.equal(alteredDraft.effectiveAuthorization.canRequestIntegration, false)

    // 8d. Non-clean review verdict blocks requesting integration even after explicit lift + disposition.
    const changesRequested = cloneOrigin((w) => {
      liftR01(w)
      git(w, 'checkout', '-q', branch)
      write(w, `${basePath}/state.json`, `${JSON.stringify({ ...statePayload, review: { ...statePayload.review, verdict: 'changes-requested' } }, null, 2)}\n`)
      git(w, 'add', `${basePath}/state.json`)
      git(w, 'commit', '-qm', 'Changes requested')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
      resolveD01(w)
    })
    assert.equal(changesRequested.effectiveAuthorization.reviewClean, false)
    assert.equal(changesRequested.effectiveAuthorization.canRequestIntegration, false)

    // 8e. Modifying docs/help after s.candidate blocks requesting integration; faithful state.json note alone does not.
    const docEditedAfterReview = cloneOrigin((w) => {
      liftR01(w)
      resolveD01(w)
      write(w, 'docs/modules/application.md', '# Application\n\nEdited after review.\n')
      git(w, 'add', 'docs/modules/application.md')
      git(w, 'commit', '-qm', 'Doc edit after candidate')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.deepEqual(docEditedAfterReview.effectiveAuthorization.unreviewedChangesAfterCandidate, ['docs/modules/application.md'])
    assert.equal(docEditedAfterReview.effectiveAuthorization.canRequestIntegration, false)

    const metadataOnlyUpdate = cloneOrigin((w) => {
      liftR01(w)
      resolveD01(w)
      write(w, `${basePath}/state.json`, `${JSON.stringify({ ...statePayload, caveats: [...statePayload.caveats, 'Faithful transcription note.'] }, null, 2)}\n`)
      git(w, 'add', `${basePath}/state.json`)
      git(w, 'commit', '-qm', 'Faithful metadata note')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.deepEqual(metadataOnlyUpdate.effectiveAuthorization.unreviewedChangesAfterCandidate, [])
    assert.equal(metadataOnlyUpdate.effectiveAuthorization.canRequestIntegration, true)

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

    // 11. A restriction originally issued by an untrusted actor does not block by itself.
    const unauthorizedRestriction = cloneOrigin((w) => {
      liftR01(w)
      git(w, 'checkout', '-q', 'main')
      write(w, `${basePath}/restrictions/R02-untrusted.json`, `${JSON.stringify({
        id: 'R02',
        issuedBy: 'untrusted-actor',
        forbids: ['merge-to-main'],
        reason: 'Unauthorized hold.'
      }, null, 2)}\n`)
      git(w, 'add', `${basePath}/restrictions/R02-untrusted.json`)
      git(w, 'commit', '-qm', 'Add untrusted restriction')
      git(w, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
      resolveD01(w)
    })
    assert.equal(unauthorizedRestriction.ok, true)
    assert.equal(unauthorizedRestriction.restrictions.prevailsOverWork, false)
    assert.equal(unauthorizedRestriction.effectiveAuthorization.canRequestIntegration, true)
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

const VALID_REVIEW_VERDICTS = new Set(['clean', 'changes-requested'])
const ALLOWED_STATE_KEYS = new Set(['id', 'candidate', 'checks', 'review', 'decision'])
const ALLOWED_CHECKS_KEYS = new Set(['command', 'ok', 'exitCode', 'output', 'candidate'])
const ALLOWED_REVIEW_KEYS = new Set(['requestId', 'candidate', 'diffDigest', 'author', 'reviewer', 'verdict', 'mode'])
const ALLOWED_REQUEST_KEYS = new Set(['kind', 'requestId', 'status', 'candidate', 'diffDigest', 'author', 'reviewer', 'mode'])
const ALLOWED_VERDICT_KEYS = new Set(['kind', ...ALLOWED_REVIEW_KEYS])
const ALLOWED_DECISION_KEYS = new Set(['kind', 'candidate', 'decidedBy', 'decision', 'mode'])
const ALLOWED_DECISION_TRANSCRIPT_KEYS = new Set(['candidate', 'decidedBy', 'decision'])

function computeDiffDigest(dir, base, candidate, basePath) {
  return sha256(git(dir, 'diff', base, candidate, '--', '.',
    `:!${basePath}/state.json`, `:!${basePath}/reviews`, `:!${basePath}/decisions`))
}

function hasOnlyKeys(obj, allowed) {
  return Boolean(obj) && typeof obj === 'object' && !Array.isArray(obj) && Object.keys(obj).every((k) => allowed.has(k))
}

function blobShaAt(dir, ref, file) {
  try {
    return git(dir, 'rev-parse', `${ref}:${file}`)
  } catch {
    return null
  }
}

function isNonBlank(v) {
  return typeof v === 'string' && v.trim().length > 0
}

function isValidDecision(d, acceptedBy) {
  return hasOnlyKeys(d, ALLOWED_DECISION_KEYS) &&
    d.kind === 'decision' && isNonBlank(d.candidate) &&
    d.decidedBy === acceptedBy && isNonBlank(d.decision)
}

function matchesRequest(v, req) {
  return Boolean(req) &&
    v.requestId === req.requestId &&
    v.candidate === req.candidate &&
    v.diffDigest === req.diffDigest &&
    v.author === req.author &&
    v.reviewer === req.reviewer
}

function isValidReviewFields(d) {
  return isNonBlank(d.requestId) && isNonBlank(d.candidate) &&
    isNonBlank(d.diffDigest) && isNonBlank(d.author) && isNonBlank(d.reviewer)
}

function orderFromAncestry(dir, reqCommit, verCommit) {
  if (reqCommit !== verCommit && isAncestor(dir, reqCommit, verCommit)) return 'proven'
  if (reqCommit !== verCommit && isAncestor(dir, verCommit, reqCommit)) return 'reversed'
  return 'inconclusive'
}

/**
 * Proves request-before-verdict commit order from real Git ancestry only —
 * never timestamps, filenames, or self-reported sequence fields.
 * - strict-ancestor: req.commit is a strict ancestor of ver.commit on the branch.
 * - grouped-publication: same commit on the branch backed by a separately fetched
 *   reviewer-side receipt ref (`origin/receipts/<id>/<reqId>`) whose own history
 *   holds matching `req.json` strictly before `ver.json`.
 * Never claims Git JSON fields cryptographically authenticate identities.
 */
function checkOrderProof(dir, id, req, ver) {
  if (req.commit !== ver.commit) {
    return { status: orderFromAncestry(dir, req.commit, ver.commit), variant: 'strict-ancestor' }
  }
  const receiptRef = `origin/receipts/${id.toLowerCase()}/${req.requestId}`
  try {
    git(dir, 'rev-parse', '--verify', receiptRef)
  } catch {
    return { status: 'inconclusive', variant: 'unproven-same-commit' }
  }
  const events = listHistoryEvents(dir, receiptRef, '.')
  const reqEv = events.find((e) => e.file === 'req.json')
  const verEv = events.find((e) => e.file === 'ver.json')
  if (!reqEv || !verEv) return { status: 'inconclusive', variant: 'grouped-publication' }
  const rReq = readJsonAtRef(dir, receiptRef, 'req.json')
  const rVer = readJsonAtRef(dir, receiptRef, 'ver.json')
  if (
    !rReq.exists || rReq.error || !hasOnlyKeys(rReq.data, ALLOWED_REQUEST_KEYS) || !isValidReviewFields(rReq.data) ||
    !rVer.exists || rVer.error || !hasOnlyKeys(rVer.data, ALLOWED_VERDICT_KEYS) || !isValidReviewFields(rVer.data) ||
    blobShaAt(dir, reqEv.commit, 'req.json') !== blobShaAt(dir, receiptRef, 'req.json') ||
    blobShaAt(dir, verEv.commit, 'ver.json') !== blobShaAt(dir, receiptRef, 'ver.json') ||
    rReq.data.kind !== 'request' || rVer.data.kind !== 'verdict' ||
    !matchesRequest(rReq.data, req) || !matchesRequest(rVer.data, ver) || rVer.data.verdict !== ver.verdict
  ) {
    return { status: 'inconclusive', variant: 'grouped-publication' }
  }
  return { status: orderFromAncestry(dir, reqEv.commit, verEv.commit), variant: 'grouped-publication' }
}

/**
 * Evaluates the review lifecycle solely from fetched Git refs (`origin/main`,
 * `origin/path/<lowercase-id>`, and optional `origin/receipts/<id>/<reqId>`).
 * Enforces unique unambiguous requests, nonblank distinct participants, exact
 * five-field request-to-verdict matching (including transcripts), and commit-order
 * proof without claiming Git authenticates real-world actors.
 */
function evaluateReviewLifecycle(dir, id, { branchRef = `origin/path/${id.toLowerCase()}` } = {}) {
  const trunkRef = 'origin/main'
  const basePath = `project/coding-paths/${id}`

  const openingRead = readJsonAtRef(dir, trunkRef, `${basePath}/opening.json`)
  if (!openingRead.exists || openingRead.error) return { ok: false, reason: 'missing-opening' }
  const opening = openingRead.data
  if (!isNonBlank(opening.base) || !isNonBlank(opening.acceptedBy)) {
    return { ok: false, reason: 'invalid-opening-mandate' }
  }

  const stateRead = readJsonAtRef(dir, branchRef, `${basePath}/state.json`)
  if (!stateRead.exists || stateRead.error) return { ok: false, reason: 'missing-state-evidence' }
  const s = stateRead.data
  if (!s.candidate || !isAncestor(dir, s.candidate, branchRef)) return { ok: false, reason: 'candidate-not-on-branch' }
  if (s.candidate === opening.base || !isAncestor(dir, opening.base, s.candidate)) return { ok: false, reason: 'candidate-not-from-base' }

  const diffDigest = computeDiffDigest(dir, opening.base, s.candidate, basePath)
  const firstReviewBlob = new Map()
  const requests = []
  const requestsById = new Map()
  const duplicateRequestIds = new Set()
  const verdicts = []
  const invalidMetadataFiles = []

  for (const { commit, file } of listHistoryEvents(dir, branchRef, `${basePath}/reviews`)) {
    const sha = blobShaAt(dir, commit, file)
    if (!firstReviewBlob.has(file)) firstReviewBlob.set(file, sha)
    const ev = readJsonAtRef(dir, commit, file)
    if (ev.error) {
      invalidMetadataFiles.push(file)
      continue
    }
    const d = ev.data
    if (d.kind === 'request' && hasOnlyKeys(d, ALLOWED_REQUEST_KEYS) && isValidReviewFields(d) && d.status === 'in-flight' && d.reviewer.trim() !== d.author.trim()) {
      const entry = { ...d, file, commit }
      requests.push(entry)
      if (requestsById.has(d.requestId)) {
        duplicateRequestIds.add(d.requestId)
        invalidMetadataFiles.push(requestsById.get(d.requestId).file, file)
      } else {
        requestsById.set(d.requestId, entry)
      }
    } else if (d.kind === 'verdict' && hasOnlyKeys(d, ALLOWED_VERDICT_KEYS) && isValidReviewFields(d)) {
      verdicts.push({ ...d, file, commit })
    } else {
      invalidMetadataFiles.push(file)
    }
  }

  // Review records are append-only: deletion or in-place overwrite invalidates them.
  for (const [file, firstSha] of firstReviewBlob) {
    if (!firstSha || blobShaAt(dir, branchRef, file) !== firstSha) invalidMetadataFiles.push(file)
  }

  const decisions = []
  const currentDecisionFiles = new Set()
  const firstDecisionBlob = new Map()
  for (const { commit, file } of listHistoryEvents(dir, branchRef, `${basePath}/decisions`)) {
    if (!firstDecisionBlob.has(file)) firstDecisionBlob.set(file, blobShaAt(dir, commit, file))
  }
  for (const [file, firstSha] of firstDecisionBlob) {
    const tip = readJsonAtRef(dir, branchRef, file)
    if (!firstSha || blobShaAt(dir, branchRef, file) !== firstSha || !tip.exists || tip.error || !isValidDecision(tip.data, opening.acceptedBy) || !isAncestor(dir, tip.data.candidate, s.candidate)) {
      invalidMetadataFiles.push(file)
    } else if (tip.data.candidate === s.candidate) {
      decisions.push(tip.data)
      currentDecisionFiles.add(file)
    }
  }

  const selfReviews = verdicts.filter((v) => v.reviewer.trim() === v.author.trim() && v.candidate === s.candidate)
  const invalidDigestVerdicts = verdicts.filter((v) => v.candidate === s.candidate && v.diffDigest !== diffDigest)
  const staleOrLateVerdicts = verdicts
    .filter((v) => v.candidate !== s.candidate)
    .map((v) => ({ ...v, stale: true, late: !isAncestor(dir, v.commit, s.candidate) }))
  const currentIndepVerdicts = verdicts.filter((v) => v.candidate === s.candidate && v.reviewer.trim() !== v.author.trim() && v.diffDigest === diffDigest)

  // Strict five-field binding to a unique, unambiguous recorded request.
  const matchedCurrentVerdicts = []
  const unmatchedCurrentVerdicts = []
  for (const v of currentIndepVerdicts) {
    const req = duplicateRequestIds.has(v.requestId) ? null : requestsById.get(v.requestId)
    if (matchesRequest(v, req)) {
      matchedCurrentVerdicts.push({ ...v, orderProof: checkOrderProof(dir, id, req, v) })
    } else {
      unmatchedCurrentVerdicts.push(v)
    }
  }

  const latestCurrent = matchedCurrentVerdicts.at(-1) ?? null
  const provenMatchedVerdicts = matchedCurrentVerdicts.filter((v) => v.orderProof.status === 'proven')
  const answeredIds = new Set(provenMatchedVerdicts.filter((v) => VALID_REVIEW_VERDICTS.has(v.verdict)).map((v) => v.requestId))
  const inFlightRequests = requests.filter((r) =>
    !duplicateRequestIds.has(r.requestId) &&
    r.candidate === s.candidate && r.reviewer.trim() !== r.author.trim() && r.diffDigest === diffDigest &&
    r.status === 'in-flight' && !answeredIds.has(r.requestId)
  )

  // Transcript fidelity: state.json review must faithfully match a MATCHED, proven verdict on all 5 fields + verdict.
  let transcriptError = null
  if ('review' in s) {
    if (!hasOnlyKeys(s.review, ALLOWED_REVIEW_KEYS)) {
      transcriptError = 'fabricated-review-transcript'
    } else if (isNonBlank(s.review.reviewer) && s.review.reviewer.trim() === s.review.author?.trim()) {
      transcriptError = 'self-review-not-independent'
    } else {
      const match = provenMatchedVerdicts.findLast((v) => v.requestId === s.review.requestId)
      if (!match) {
        transcriptError = 'fabricated-review-transcript'
      } else if (!matchesRequest(s.review, match) || match.verdict !== s.review.verdict) {
        transcriptError = 'altered-review-transcript'
      }
    }
  }
  if (!transcriptError && 'decision' in s) {
    const matchDec = hasOnlyKeys(s.decision, ALLOWED_DECISION_TRANSCRIPT_KEYS)
      ? decisions.findLast((d) => d.candidate === s.decision.candidate && d.decidedBy === s.decision.decidedBy && d.decision === s.decision.decision)
      : null
    if (!matchDec || s.decision.candidate !== s.candidate) {
      transcriptError = 'altered-decision-transcript'
    }
  }

  // Strict post-candidate diff check: no blanket exemption for project/coding-paths/<id>/**.
  const changedAfterCandidate = git(dir, 'diff', '--name-only', s.candidate, branchRef)
    .split('\n').map((f) => f.trim()).filter(Boolean)
  const unreviewedChangesAfterCandidate = []
  for (const file of changedAfterCandidate) {
    if (file === `${basePath}/state.json`) {
      if (!hasOnlyKeys(s, ALLOWED_STATE_KEYS) || !hasOnlyKeys(s.checks, ALLOWED_CHECKS_KEYS) || s.checks.ok !== true || s.checks.candidate !== s.candidate) {
        unreviewedChangesAfterCandidate.push(file)
      }
      continue
    }
    if (file.startsWith(`${basePath}/reviews/`) && file.endsWith('.json')) {
      if (!invalidMetadataFiles.includes(file)) continue
    }
    if (file.startsWith(`${basePath}/decisions/`) && file.endsWith('.json')) {
      if (!invalidMetadataFiles.includes(file) && currentDecisionFiles.has(file)) continue
    }
    unreviewedChangesAfterCandidate.push(file)
  }

  const nextRequestNum = requests.reduce((max, r) => {
    const m = /^REQ-(\d+)$/.exec(r.requestId)
    return m ? Math.max(max, Number(m[1])) : max
  }, 0) + 1

  let status
  let canOrderReview = false
  let reviewCurrent = false

  if (transcriptError === 'self-review-not-independent') {
    status = 'self-review-not-independent'
  } else if (unreviewedChangesAfterCandidate.length > 0 || invalidMetadataFiles.length > 0) {
    status = 'review-invalidated-by-change'
  } else if (selfReviews.length > 0) {
    status = 'self-review-not-independent'
  } else if (invalidDigestVerdicts.length > 0) {
    status = 'review-digest-mismatch'
  } else if (latestCurrent?.orderProof.status === 'reversed') {
    status = 'reversed-review-order'
  } else if (latestCurrent?.orderProof.status === 'inconclusive') {
    status = 'inconclusive-review-order'
  } else if (latestCurrent && !VALID_REVIEW_VERDICTS.has(latestCurrent.verdict)) {
    status = 'unknown-review-status'
  } else if (transcriptError) {
    status = transcriptError
  } else if (inFlightRequests.length > 0) {
    status = 'review-already-in-flight'
  } else if (latestCurrent?.verdict === 'clean') {
    status = 'review-already-current'
    reviewCurrent = true
  } else if (latestCurrent?.verdict === 'changes-requested') {
    status = 'changes-requested'
  } else if (unmatchedCurrentVerdicts.length > 0) {
    status = 'unmatched-review-verdict'
    canOrderReview = true
  } else if (staleOrLateVerdicts.length > 0) {
    status = staleOrLateVerdicts.some((v) => v.late) ? 'late-review-verdict' : 'stale-review-verdict'
    canOrderReview = true
  } else {
    status = 'review-required'
    canOrderReview = true
  }

  return {
    ok: true,
    candidate: s.candidate,
    diffDigest,
    status,
    canOrderReview,
    reviewCurrent,
    orderProof: latestCurrent?.orderProof ?? null,
    requestsOrdered: requests.length,
    duplicateRequestIds: [...duplicateRequestIds],
    nextRequestNum,
    inFlightRequests,
    invalidDigestVerdicts,
    unmatchedCurrentVerdicts,
    staleOrLateVerdicts,
    selfReviews,
    transcriptError,
    unreviewedChangesAfterCandidate,
    invalidMetadataFiles
  }
}

/**
 * Fetches origin fresh before deciding whether to order a new review request.
 * Prevents duplicate in-flight orders, skips retriggering on faithful verdicts
 * or decision transcriptions, refuses self-review, and verifies branch/index
 * cleanliness before committing a new request.
 */
function requestIndependentReview(repo, id, { author, reviewer, mode = 'scripted' }) {
  const branch = `path/${id.toLowerCase()}`
  git(repo.dir, 'fetch', '-q', 'origin', 'refs/heads/*:refs/remotes/origin/*')
  if (!isNonBlank(author) || !isNonBlank(reviewer)) return { ordered: false, reason: 'invalid-review-participants' }
  if (reviewer.trim() === author.trim()) return { ordered: false, reason: 'self-review-not-independent' }
  const state = evaluateReviewLifecycle(repo.dir, id)
  if (!state.ok) return { ordered: false, reason: state.reason, state }
  if (!state.canOrderReview) return { ordered: false, reason: state.status, state }
  if (git(repo.dir, 'rev-parse', '--abbrev-ref', 'HEAD') !== branch) return { ordered: false, reason: 'head-not-on-path-branch' }
  if (git(repo.dir, 'diff', '--cached', '--name-only')) return { ordered: false, reason: 'dirty-staged-index' }
  if (git(repo.dir, 'rev-parse', 'HEAD') !== git(repo.dir, 'rev-parse', `origin/${branch}`)) return { ordered: false, reason: 'local-head-not-at-remote' }

  const basePath = `project/coding-paths/${id}`
  const requestId = `REQ-${String(state.nextRequestNum).padStart(2, '0')}`
  const file = `${basePath}/reviews/${requestId}.json`
  write(repo.dir, file, `${JSON.stringify({
    kind: 'request',
    requestId,
    status: 'in-flight',
    candidate: state.candidate,
    diffDigest: state.diffDigest,
    author,
    reviewer,
    mode
  }, null, 2)}\n`)
  git(repo.dir, 'add', file)
  git(repo.dir, 'commit', '-qm', `${id}: request independent review ${requestId}`)
  git(repo.dir, 'push', '-q', 'origin', branch)
  return { ordered: true, requestId, candidate: state.candidate, diffDigest: state.diffDigest, file, state }
}

test('review lifecycle: single review, duplicate in-flight guard, faithful transcription, invalidations, and adverse verdicts', (t) => {
  const id = 'EXP-REV-001'
  const branch = `path/${id.toLowerCase()}`
  const basePath = `project/coding-paths/${id}`
  const repo = createRepo('review-lifecycle')
  const peerDir = mkdtempSync(join(tmpdir(), 'cairn-cycle-rev-peer-'))
  try {
    git(repo.dir, 'init', '-q', '-b', 'main')
    write(repo.dir, 'docs/modules/application.md', '# Application\n\nClamp helper.\n')
    write(repo.dir, 'src/help.txt', 'Usage: clamp(value, min, max)\n')
    repo.commit('Initial baseline', ['docs/modules/application.md', 'src/help.txt'], { count: false })
    repo.initRemote()
    seedProduct(repo)

    const openingBase = git(repo.dir, 'rev-parse', 'origin/main')
    const scopeText = 'Fix clamp upper bound, keep help text and docs aligned.'
    const opened = publishSharedOpening(repo, {
      id,
      mode: 'implementation',
      acceptedBy: 'cycle-owner',
      scopeText,
      scopeDigest: sha256(scopeText),
      base: openingBase,
      writes: ['src/clamp.js', 'src/help.txt', 'docs/modules/application.md']
    })
    assert.equal(opened.published, true)

    git(repo.dir, 'checkout', '-q', '-b', branch)
    write(repo.dir, 'src/clamp.js', FIXED_CLAMP_JS)
    const after = runProductTest(repo.dir)
    assert.equal(after.ok, true)
    const candidate1 = repo.commit(`${id}: fix clamp`, ['src/clamp.js'])
    const baseState1 = {
      id,
      candidate: candidate1,
      checks: { command: 'node --test src/clamp.test.mjs', ok: true, exitCode: after.exitCode, output: after.output.trim(), candidate: candidate1 }
    }
    write(repo.dir, `${basePath}/state.json`, `${JSON.stringify(baseState1, null, 2)}\n`)
    repo.commit(`${id}: publish candidate1 state`, [`${basePath}/state.json`])
    repo.push(['-u', 'origin', branch])

    // Clone peerDir BEFORE req1 is ordered so its remote-tracking ref is genuinely stale.
    git(repo.dir, 'clone', '-q', '-b', branch, repo.remote, peerDir)

    // 1. Self-review request refused.
    assert.deepEqual(
      requestIndependentReview(repo, id, { author: 'cycle-author', reviewer: 'cycle-author' }),
      { ordered: false, reason: 'self-review-not-independent' }
    )

    // 2. First independent review ordered.
    const req1 = requestIndependentReview(repo, id, { author: 'cycle-author', reviewer: 'independent-reviewer' })
    assert.equal(req1.ordered, true)
    assert.equal(req1.requestId, 'REQ-01')

    // 3. Stale peerDir sees no REQ-01 pre-fetch; fresh fetch inside requestIndependentReview blocks duplicate.
    assert.equal(evaluateReviewLifecycle(peerDir, id).requestsOrdered, 0)
    const dupOrder = requestIndependentReview({ dir: peerDir }, id, { author: 'cycle-author', reviewer: 'second-reviewer' })
    assert.equal(dupOrder.ordered, false)
    assert.equal(dupOrder.reason, 'review-already-in-flight')
    assert.equal(evaluateReviewLifecycle(peerDir, id).requestsOrdered, 1)

    const cloneBranch = (mutator) => {
      const work = mkdtempSync(join(tmpdir(), 'cairn-cycle-rev-adv-'))
      try {
        git(work, 'clone', '-q', '-b', branch, repo.remote, '.')
        git(work, 'fetch', '-q', 'origin', 'refs/heads/*:refs/remotes/origin/*')
        mutator(work)
        return evaluateReviewLifecycle(work, id)
      } finally {
        rmSync(work, { recursive: true, force: true })
      }
    }

    // 4a. Unknown verdict status is refused and never treated as clean.
    const unknownVerdict = cloneBranch((w) => {
      write(w, `${basePath}/reviews/VER-01-unknown.json`, `${JSON.stringify({
        kind: 'verdict', requestId: 'REQ-01', candidate: candidate1, diffDigest: req1.diffDigest, author: 'cycle-author', reviewer: 'independent-reviewer', verdict: 'looks-fine-ish', mode: 'scripted'
      }, null, 2)}\n`)
      git(w, 'add', `${basePath}/reviews/VER-01-unknown.json`)
      git(w, 'commit', '-qm', 'Unknown verdict status')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(unknownVerdict.status, 'unknown-review-status')
    assert.equal(unknownVerdict.reviewCurrent, false)
    assert.equal(unknownVerdict.canOrderReview, false)

    // 4b. Self-review verdict committed directly does not satisfy REQ-01.
    const selfVerdict = cloneBranch((w) => {
      write(w, `${basePath}/reviews/VER-01-self.json`, `${JSON.stringify({
        kind: 'verdict', requestId: 'REQ-01', candidate: candidate1, diffDigest: req1.diffDigest, author: 'cycle-author', reviewer: 'cycle-author', verdict: 'clean', mode: 'scripted'
      }, null, 2)}\n`)
      git(w, 'add', `${basePath}/reviews/VER-01-self.json`)
      git(w, 'commit', '-qm', 'Self review verdict')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(selfVerdict.selfReviews.length, 1)
    assert.equal(selfVerdict.status, 'self-review-not-independent')
    assert.equal(selfVerdict.reviewCurrent, false)

    // 4c. Fabricated transcript (and malformed missing reviewer/author) caught; cannot reorder stale candidate.
    const fabricated = cloneBranch((w) => {
      write(w, `${basePath}/state.json`, `${JSON.stringify({
        ...baseState1,
        review: { requestId: 'REQ-01', candidate: candidate1, diffDigest: req1.diffDigest, author: 'cycle-author', reviewer: 'independent-reviewer', verdict: 'clean' }
      }, null, 2)}\n`)
      git(w, 'add', `${basePath}/state.json`)
      git(w, 'commit', '-qm', 'Fabricated review transcript')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(fabricated.status, 'fabricated-review-transcript')
    assert.equal(fabricated.canOrderReview, false)

    const malformedReview = cloneBranch((w) => {
      write(w, `${basePath}/state.json`, `${JSON.stringify({ ...baseState1, review: { verdict: 'clean' } }, null, 2)}\n`)
      git(w, 'add', `${basePath}/state.json`)
      git(w, 'commit', '-qm', 'Malformed review transcript')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(malformedReview.status, 'fabricated-review-transcript')

    const selfTranscript = cloneBranch((w) => {
      write(w, `${basePath}/state.json`, `${JSON.stringify({
        ...baseState1,
        review: { requestId: 'REQ-01', candidate: candidate1, diffDigest: req1.diffDigest, author: 'cycle-author', reviewer: 'cycle-author', verdict: 'clean' }
      }, null, 2)}\n`)
      git(w, 'add', `${basePath}/state.json`)
      git(w, 'commit', '-qm', 'Self-review transcript')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(selfTranscript.status, 'self-review-not-independent')

    // 4d. changes-requested verdict blocks reordering on unchanged candidate; unrelated clean verdict cannot displace it.
    const changesReq = cloneBranch((w) => {
      write(w, `${basePath}/reviews/VER-01-cr.json`, `${JSON.stringify({
        kind: 'verdict', requestId: 'REQ-01', candidate: candidate1, diffDigest: req1.diffDigest, author: 'cycle-author', reviewer: 'independent-reviewer', verdict: 'changes-requested', mode: 'scripted'
      }, null, 2)}\n`)
      git(w, 'add', `${basePath}/reviews/VER-01-cr.json`)
      git(w, 'commit', '-qm', 'Changes requested')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(changesReq.status, 'changes-requested')
    assert.equal(changesReq.canOrderReview, false)

    const displacedAttempt = cloneBranch((w) => {
      write(w, `${basePath}/reviews/VER-01-cr.json`, `${JSON.stringify({
        kind: 'verdict', requestId: 'REQ-01', candidate: candidate1, diffDigest: req1.diffDigest, author: 'cycle-author', reviewer: 'independent-reviewer', verdict: 'changes-requested', mode: 'scripted'
      }, null, 2)}\n`)
      git(w, 'add', `${basePath}/reviews/VER-01-cr.json`)
      git(w, 'commit', '-qm', 'Changes requested')
      write(w, `${basePath}/reviews/VER-99-clean.json`, `${JSON.stringify({
        kind: 'verdict', requestId: 'REQ-99', candidate: candidate1, diffDigest: req1.diffDigest, author: 'other-author', reviewer: 'other-reviewer', verdict: 'clean', mode: 'scripted'
      }, null, 2)}\n`)
      git(w, 'add', `${basePath}/reviews/VER-99-clean.json`)
      git(w, 'commit', '-qm', 'Unrelated clean verdict')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(displacedAttempt.status, 'changes-requested')
    assert.equal(displacedAttempt.reviewCurrent, false)
    assert.equal(displacedAttempt.unmatchedCurrentVerdicts.length, 1)

    // 4e. S07 five-field request binding regressions (unassigned reviewer, empty reviewer, spoofed author, phantom REQ-99).
    for (const [label, verdictOverrides, expectedStatus] of [
      ['unassigned-reviewer', { reviewer: 'unassigned-person' }, 'review-already-in-flight'],
      ['empty-reviewer', { reviewer: '' }, 'review-invalidated-by-change'],
      ['author-spoofed-to-other', { reviewer: 'cycle-author', author: 'other' }, 'review-already-in-flight'],
      ['phantom-REQ-99', { requestId: 'REQ-99' }, 'review-already-in-flight']
    ]) {
      const res = cloneBranch((w) => {
        write(w, `${basePath}/reviews/VER-01-bad.json`, `${JSON.stringify({
          kind: 'verdict', requestId: 'REQ-01', candidate: candidate1, diffDigest: req1.diffDigest, author: 'cycle-author', reviewer: 'independent-reviewer', verdict: 'clean', mode: 'scripted',
          ...verdictOverrides
        }, null, 2)}\n`)
        git(w, 'add', `${basePath}/reviews/VER-01-bad.json`)
        git(w, 'commit', '-qm', `Adverse verdict: ${label}`)
        git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
      })
      assert.equal(res.reviewCurrent, false, `${label}: must not set reviewCurrent true`)
      assert.equal(res.status, expectedStatus, `${label}: unexpected status`)
    }

    // Transcript matching: state.json referencing an unmatched verdict is rejected as fabricated.
    const unmatchedTranscript = cloneBranch((w) => {
      write(w, `${basePath}/reviews/VER-99.json`, `${JSON.stringify({
        kind: 'verdict', requestId: 'REQ-99', candidate: candidate1, diffDigest: req1.diffDigest, author: 'cycle-author', reviewer: 'independent-reviewer', verdict: 'clean', mode: 'scripted'
      }, null, 2)}\n`)
      write(w, `${basePath}/state.json`, `${JSON.stringify({
        ...baseState1,
        review: { requestId: 'REQ-99', candidate: candidate1, diffDigest: req1.diffDigest, author: 'cycle-author', reviewer: 'independent-reviewer', verdict: 'clean' }
      }, null, 2)}\n`)
      git(w, 'add', `${basePath}/reviews/VER-99.json`, `${basePath}/state.json`)
      git(w, 'commit', '-qm', 'Unmatched verdict transcript')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(unmatchedTranscript.status, 'fabricated-review-transcript')
    assert.equal(unmatchedTranscript.reviewCurrent, false)

    // 5. Faithful independent verdict recorded + transcribed into state.json: NO retrigger.
    const ver1 = {
      kind: 'verdict',
      requestId: 'REQ-01',
      candidate: candidate1,
      diffDigest: req1.diffDigest,
      author: 'cycle-author',
      reviewer: 'independent-reviewer',
      verdict: 'clean',
      mode: 'scripted'
    }
    write(repo.dir, `${basePath}/reviews/VER-01.json`, `${JSON.stringify(ver1, null, 2)}\n`)
    repo.commit(`${id}: record independent verdict VER-01`, [`${basePath}/reviews/VER-01.json`])
    repo.push(['origin', branch])

    write(repo.dir, `${basePath}/state.json`, `${JSON.stringify({
      ...baseState1,
      review: { requestId: ver1.requestId, candidate: ver1.candidate, diffDigest: ver1.diffDigest, author: ver1.author, reviewer: ver1.reviewer, verdict: ver1.verdict }
    }, null, 2)}\n`)
    repo.commit(`${id}: faithfully transcribe VER-01`, [`${basePath}/state.json`])
    repo.push(['origin', branch])

    const afterVerdictTranscribe = requestIndependentReview(repo, id, { author: 'cycle-author', reviewer: 'independent-reviewer' })
    assert.equal(afterVerdictTranscribe.ordered, false)
    assert.equal(afterVerdictTranscribe.reason, 'review-already-current')

    // 5b. Altered verdict transcript, deleted verdict file, and newer unknown verdict are all caught.
    const altered = cloneBranch((w) => {
      write(w, `${basePath}/state.json`, `${JSON.stringify({
        ...baseState1,
        review: { requestId: ver1.requestId, candidate: ver1.candidate, diffDigest: ver1.diffDigest, author: ver1.author, reviewer: 'other-reviewer', verdict: ver1.verdict }
      }, null, 2)}\n`)
      git(w, 'add', `${basePath}/state.json`)
      git(w, 'commit', '-qm', 'Alter reviewer in transcript')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(altered.status, 'altered-review-transcript')
    assert.equal(altered.canOrderReview, false)

    const alteredCand = cloneBranch((w) => {
      write(w, `${basePath}/state.json`, `${JSON.stringify({
        ...baseState1,
        review: { requestId: ver1.requestId, candidate: openingBase, diffDigest: ver1.diffDigest, author: ver1.author, reviewer: ver1.reviewer, verdict: ver1.verdict }
      }, null, 2)}\n`)
      git(w, 'add', `${basePath}/state.json`)
      git(w, 'commit', '-qm', 'Alter candidate in transcript')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(alteredCand.status, 'altered-review-transcript')

    const deletedVerdict = cloneBranch((w) => {
      git(w, 'rm', '-q', `${basePath}/reviews/VER-01.json`)
      git(w, 'commit', '-qm', 'Delete VER-01')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(deletedVerdict.status, 'review-invalidated-by-change')
    assert.equal(deletedVerdict.reviewCurrent, false)

    const overwrittenVerdict = cloneBranch((w) => {
      write(w, `${basePath}/reviews/VER-01.json`, `${JSON.stringify({ ...ver1, verdict: 'changes-requested' }, null, 2)}\n`)
      git(w, 'add', `${basePath}/reviews/VER-01.json`)
      git(w, 'commit', '-qm', 'Overwrite VER-01 in place')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(overwrittenVerdict.status, 'review-invalidated-by-change')
    assert.equal(overwrittenVerdict.reviewCurrent, false)

    const shadowedUnknown = cloneBranch((w) => {
      write(w, `${basePath}/reviews/VER-02-unknown.json`, `${JSON.stringify({
        kind: 'verdict', requestId: 'REQ-01', candidate: candidate1, diffDigest: req1.diffDigest, author: 'cycle-author', reviewer: 'independent-reviewer', verdict: 'unclear', mode: 'scripted'
      }, null, 2)}\n`)
      git(w, 'add', `${basePath}/reviews/VER-02-unknown.json`)
      git(w, 'commit', '-qm', 'Newer unknown verdict after clean')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(shadowedUnknown.status, 'unknown-review-status')
    assert.equal(shadowedUnknown.reviewCurrent, false)

    // 6. Post-presentation decision recorded + faithfully transcribed: NO retrigger; altered/unauthorized decision caught.
    const dec1 = { kind: 'decision', candidate: candidate1, decidedBy: 'cycle-owner', decision: 'approve-for-next-step', mode: 'scripted' }
    write(repo.dir, `${basePath}/decisions/DEC-01.json`, `${JSON.stringify(dec1, null, 2)}\n`)
    write(repo.dir, `${basePath}/state.json`, `${JSON.stringify({
      ...baseState1,
      review: { requestId: ver1.requestId, candidate: ver1.candidate, diffDigest: ver1.diffDigest, author: ver1.author, reviewer: ver1.reviewer, verdict: ver1.verdict },
      decision: { candidate: dec1.candidate, decidedBy: dec1.decidedBy, decision: dec1.decision }
    }, null, 2)}\n`)
    repo.commit(`${id}: record and transcribe decision DEC-01`, [`${basePath}/decisions/DEC-01.json`, `${basePath}/state.json`])
    repo.push(['origin', branch])

    const afterDecision = requestIndependentReview(repo, id, { author: 'cycle-author', reviewer: 'independent-reviewer' })
    assert.equal(afterDecision.ordered, false)
    assert.equal(afterDecision.reason, 'review-already-current')
    assert.equal(evaluateReviewLifecycle(repo.dir, id).requestsOrdered, 1)

    const alteredDecision = cloneBranch((w) => {
      write(w, `${basePath}/state.json`, `${JSON.stringify({
        ...baseState1,
        review: { requestId: ver1.requestId, candidate: ver1.candidate, diffDigest: ver1.diffDigest, author: ver1.author, reviewer: ver1.reviewer, verdict: ver1.verdict },
        decision: { candidate: dec1.candidate, decidedBy: dec1.decidedBy, decision: 'deploy-prod' }
      }, null, 2)}\n`)
      git(w, 'add', `${basePath}/state.json`)
      git(w, 'commit', '-qm', 'Alter decision transcript')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(alteredDecision.status, 'altered-decision-transcript')

    const unauthorizedDecision = cloneBranch((w) => {
      write(w, `${basePath}/decisions/DEC-02-bad.json`, `${JSON.stringify({ ...dec1, decidedBy: 'random-actor' }, null, 2)}\n`)
      git(w, 'add', `${basePath}/decisions/DEC-02-bad.json`)
      git(w, 'commit', '-qm', 'Unauthorized decision')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(unauthorizedDecision.status, 'review-invalidated-by-change')

    // 7. Invalidations: product, help, docs, AND unclassified metadata (no blanket exemption; must advance candidate first).
    for (const [label, file, content] of [
      ['product', 'src/clamp.js', `${FIXED_CLAMP_JS}// tweak\n`],
      ['help', 'src/help.txt', 'Usage: clamp(value, min, max) — inclusive\n'],
      ['docs', 'docs/modules/application.md', '# Application\n\nClamp helper (inclusive).\n'],
      ['unclassified-metadata', `${basePath}/notes.md`, 'Unclassified side note.\n'],
      ['extra-state-key', `${basePath}/state.json`, `${JSON.stringify({ ...baseState1, review: { requestId: ver1.requestId, candidate: ver1.candidate, diffDigest: ver1.diffDigest, author: ver1.author, reviewer: ver1.reviewer, verdict: ver1.verdict }, extra: true }, null, 2)}\n`]
    ]) {
      const inv = cloneBranch((w) => {
        write(w, file, content)
        git(w, 'add', file)
        git(w, 'commit', '-qm', `Modify ${label} after review`)
        git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
      })
      assert.equal(inv.status, 'review-invalidated-by-change', `${label}: must invalidate prior review`)
      assert.equal(inv.reviewCurrent, false, `${label}: reviewCurrent must be false`)
      assert.equal(inv.canOrderReview, false, `${label}: must advance state.candidate before ordering`)
      assert.deepEqual(inv.unreviewedChangesAfterCandidate, [file], `${label}: exact changed file reported`)
    }

    // 8. Move candidate to candidate2 (help text update); stale, mismatched-digest, and late verdicts cannot satisfy it.
    write(repo.dir, 'src/help.txt', 'Usage: clamp(value, min, max) — inclusive upper bound\n')
    const candidate2 = repo.commit(`${id}: update help text`, ['src/help.txt'])
    write(repo.dir, `${basePath}/state.json`, `${JSON.stringify({
      id,
      candidate: candidate2,
      checks: { command: 'node --test src/clamp.test.mjs', ok: true, exitCode: after.exitCode, output: after.output.trim(), candidate: candidate2 }
    }, null, 2)}\n`)
    repo.commit(`${id}: advance state to candidate2`, [`${basePath}/state.json`])
    repo.push(['origin', branch])

    const staleState = evaluateReviewLifecycle(repo.dir, id)
    assert.equal(staleState.status, 'stale-review-verdict')
    assert.equal(staleState.reviewCurrent, false)
    assert.equal(staleState.canOrderReview, true)

    const lateVerdict = cloneBranch((w) => {
      write(w, `${basePath}/reviews/VER-01-late.json`, `${JSON.stringify({
        kind: 'verdict', requestId: 'REQ-01', candidate: candidate1, diffDigest: req1.diffDigest, author: 'cycle-author', reviewer: 'independent-reviewer', verdict: 'clean', mode: 'scripted'
      }, null, 2)}\n`)
      git(w, 'add', `${basePath}/reviews/VER-01-late.json`)
      git(w, 'commit', '-qm', 'Late verdict for candidate1')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(lateVerdict.status, 'late-review-verdict')
    assert.equal(lateVerdict.staleOrLateVerdicts.some((v) => v.late), true)

    const wrongDigest = cloneBranch((w) => {
      write(w, `${basePath}/reviews/VER-02-wrong-digest.json`, `${JSON.stringify({
        kind: 'verdict', requestId: 'REQ-02', candidate: candidate2, diffDigest: 'sha256:bad', author: 'cycle-author', reviewer: 'independent-reviewer', verdict: 'clean', mode: 'scripted'
      }, null, 2)}\n`)
      git(w, 'add', `${basePath}/reviews/VER-02-wrong-digest.json`)
      git(w, 'commit', '-qm', 'Mismatched digest verdict')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(wrongDigest.status, 'review-digest-mismatch')
    assert.equal(wrongDigest.invalidDigestVerdicts.length, 1)
    assert.equal(wrongDigest.canOrderReview, false)
    assert.equal(wrongDigest.reviewCurrent, false)

    // Dirty staged index refuses requestIndependentReview without committing.
    write(repo.dir, 'src/staged.tmp', 'staged\n')
    git(repo.dir, 'add', 'src/staged.tmp')
    assert.equal(requestIndependentReview(repo, id, { author: 'cycle-author', reviewer: 'independent-reviewer' }).reason, 'dirty-staged-index')
    git(repo.dir, 'rm', '-qf', '--cached', 'src/staged.tmp')
    rmSync(join(repo.dir, 'src/staged.tmp'))

    // Reusing REQ-01 across candidate1 and candidate2 is flagged as duplicate metadata (requestsOrdered === 2).
    const dupReqId = cloneBranch((w) => {
      write(w, `${basePath}/reviews/REQ-01-dup.json`, `${JSON.stringify({
        kind: 'request', requestId: 'REQ-01', status: 'in-flight', candidate: candidate2, diffDigest: evaluateReviewLifecycle(w, id).diffDigest, author: 'cycle-author', reviewer: 'independent-reviewer', mode: 'scripted'
      }, null, 2)}\n`)
      git(w, 'add', `${basePath}/reviews/REQ-01-dup.json`)
      git(w, 'commit', '-qm', 'Reuse REQ-01 on candidate2')
      git(w, 'update-ref', `refs/remotes/origin/${branch}`, 'HEAD')
    })
    assert.equal(dupReqId.status, 'review-invalidated-by-change')
    assert.deepEqual(dupReqId.duplicateRequestIds, ['REQ-01'])
    assert.equal(dupReqId.requestsOrdered, 2)
    assert.equal(dupReqId.reviewCurrent, false)

    // Ordering review on candidate2 succeeds as REQ-02 (one new request).
    const req2 = requestIndependentReview(repo, id, { author: 'cycle-author', reviewer: 'independent-reviewer' })
    assert.equal(req2.ordered, true)
    assert.equal(req2.requestId, 'REQ-02')
    assert.equal(evaluateReviewLifecycle(repo.dir, id).requestsOrdered, 2)

    // Honest contrast with the simple runExperimental() baseline.
    const simpleBaseline = runExperimental()
    assert.equal(simpleBaseline.metrics.protocolEvents.names.includes('review-recorded'), true)
    t.diagnostic(JSON.stringify({
      comparison: {
        simpleExperimental: {
          reviewEvents: simpleBaseline.metrics.protocolEvents.names,
          decisionBasis: simpleBaseline.metrics.requiredHumanDecisions,
          realHumanPrompts: simpleBaseline.metrics.realHumanPrompts
        },
        reviewLifecycleS06: {
          requestsOrdered: 2,
          duplicateInFlightBlockedAfterFreshFetch: true,
          retriggerBlockedOnVerdictAndDecision: true,
          invalidationsProven: ['product', 'help', 'docs', 'unclassified-metadata', 'extra-state-key'],
          actors: 'scripted',
          realHumanPrompts: { count: null, basis: 'unavailable' }
        }
      }
    }))
  } finally {
    rmSync(peerDir, { recursive: true, force: true })
    repo.cleanup()
  }
})

test('review order-proof variants: strict ancestor vs grouped publication with side receipt ref, reversed order, and inconclusive cases', (t) => {
  const id = 'EXP-ORD-001'
  const branch = `path/${id.toLowerCase()}`
  const basePath = `project/coding-paths/${id}`

  const setup = (label) => {
    const repo = createRepo(label)
    git(repo.dir, 'init', '-q', '-b', 'main')
    write(repo.dir, 'src/clamp.js', SEED_CLAMP_JS)
    repo.commit('Seed', ['src/clamp.js'], { count: false })
    repo.initRemote()
    const base = git(repo.dir, 'rev-parse', 'origin/main')
    const scopeText = 'Fix clamp upper bound.'
    publishSharedOpening(repo, { id, mode: 'implementation', acceptedBy: 'cycle-owner', scopeText, scopeDigest: sha256(scopeText), base, writes: ['src/clamp.js'] })
    git(repo.dir, 'checkout', '-q', '-b', branch)
    write(repo.dir, 'src/clamp.js', FIXED_CLAMP_JS)
    const candidate = repo.commit(`${id}: fix clamp`, ['src/clamp.js'])
    const diffDigest = computeDiffDigest(repo.dir, base, candidate, basePath)
    const req = { kind: 'request', requestId: 'REQ-01', status: 'in-flight', candidate, diffDigest, author: 'cycle-author', reviewer: 'independent-reviewer', mode: 'scripted' }
    const ver = { kind: 'verdict', requestId: 'REQ-01', candidate, diffDigest, author: 'cycle-author', reviewer: 'independent-reviewer', verdict: 'clean', mode: 'scripted' }
    const state = { id, candidate, checks: { command: 'test', ok: true, exitCode: 0, output: 'ok', candidate } }
    return { repo, base, candidate, diffDigest, req, ver, state }
  }

  const pushSideReceipt = (remote, { sameCommit = false, reverse = false, req, ver }) => {
    const rDir = mkdtempSync(join(tmpdir(), 'cairn-cycle-receipt-'))
    const ref = `receipts/${id.toLowerCase()}/${req.requestId}`
    let commits = 0
    try {
      git(rDir, 'init', '-q', '-b', 'receipt')
      git(rDir, 'remote', 'add', 'origin', remote)
      if (sameCommit) {
        write(rDir, 'req.json', `${JSON.stringify(req, null, 2)}\n`)
        write(rDir, 'ver.json', `${JSON.stringify(ver, null, 2)}\n`)
        git(rDir, 'add', 'req.json', 'ver.json')
        git(rDir, 'commit', '-qm', 'Same-commit receipt')
        commits = 1
      } else if (reverse) {
        write(rDir, 'ver.json', `${JSON.stringify(ver, null, 2)}\n`)
        git(rDir, 'add', 'ver.json')
        git(rDir, 'commit', '-qm', 'Receipt verdict first (reversed)')
        write(rDir, 'req.json', `${JSON.stringify(req, null, 2)}\n`)
        git(rDir, 'add', 'req.json')
        git(rDir, 'commit', '-qm', 'Receipt request second')
        commits = 2
      } else {
        write(rDir, 'req.json', `${JSON.stringify(req, null, 2)}\n`)
        git(rDir, 'add', 'req.json')
        git(rDir, 'commit', '-qm', 'Receipt request first')
        write(rDir, 'ver.json', `${JSON.stringify(ver, null, 2)}\n`)
        git(rDir, 'add', 'ver.json')
        git(rDir, 'commit', '-qm', 'Receipt verdict second')
        commits = 2
      }
      git(rDir, 'push', '-q', 'origin', `HEAD:refs/heads/${ref}`)
      return { ref, commits, pushes: 1 }
    } finally {
      rmSync(rDir, { recursive: true, force: true })
    }
  }

  const fetchAll = (dir) => {
    git(dir, 'fetch', '-q', 'origin', 'refs/heads/*:refs/remotes/origin/*')
  }

  const runVariant = (label, fn) => {
    const v = setup(label)
    try {
      const receipt = fn(v) ?? null
      fetchAll(v.repo.dir)
      return { ev: evaluateReviewLifecycle(v.repo.dir, id), receipt }
    } finally {
      v.repo.cleanup()
    }
  }

  // Phantom REQ-99 with NO request exists at all -> unmatched-review-verdict (never reviewCurrent: true).
  const { ev: phantom } = runVariant('ord-phantom', (p) => {
    write(p.repo.dir, `${basePath}/state.json`, `${JSON.stringify(p.state, null, 2)}\n`)
    write(p.repo.dir, `${basePath}/reviews/VER-99.json`, `${JSON.stringify({ ...p.ver, requestId: 'REQ-99' }, null, 2)}\n`)
    git(p.repo.dir, 'add', `${basePath}/state.json`, `${basePath}/reviews/VER-99.json`)
    git(p.repo.dir, 'commit', '-qm', 'Phantom verdict')
    git(p.repo.dir, 'push', '-q', '-u', 'origin', branch)
  })
  assert.equal(phantom.status, 'unmatched-review-verdict')
  assert.equal(phantom.reviewCurrent, false)
  assert.equal(phantom.requestsOrdered, 0)

  // Variant A1: strict-ancestor (2 ordered commits, 2 pushes).
  const { ev: evA1 } = runVariant('ord-a1', (a1) => {
    write(a1.repo.dir, `${basePath}/state.json`, `${JSON.stringify(a1.state, null, 2)}\n`)
    write(a1.repo.dir, `${basePath}/reviews/REQ-01.json`, `${JSON.stringify(a1.req, null, 2)}\n`)
    git(a1.repo.dir, 'add', `${basePath}/state.json`, `${basePath}/reviews/REQ-01.json`)
    git(a1.repo.dir, 'commit', '-qm', 'REQ-01')
    git(a1.repo.dir, 'push', '-q', '-u', 'origin', branch)
    write(a1.repo.dir, `${basePath}/reviews/VER-01.json`, `${JSON.stringify(a1.ver, null, 2)}\n`)
    git(a1.repo.dir, 'add', `${basePath}/reviews/VER-01.json`)
    git(a1.repo.dir, 'commit', '-qm', 'VER-01')
    git(a1.repo.dir, 'push', '-q', 'origin', branch)
  })
  assert.equal(evA1.status, 'review-already-current')
  assert.equal(evA1.reviewCurrent, true)
  assert.equal(evA1.orderProof.variant, 'strict-ancestor')
  assert.equal(evA1.orderProof.status, 'proven')

  // Variant A2: strict-ancestor (2 ordered commits, 1 push).
  const { ev: evA2 } = runVariant('ord-a2', (a2) => {
    write(a2.repo.dir, `${basePath}/state.json`, `${JSON.stringify(a2.state, null, 2)}\n`)
    write(a2.repo.dir, `${basePath}/reviews/REQ-01.json`, `${JSON.stringify(a2.req, null, 2)}\n`)
    git(a2.repo.dir, 'add', `${basePath}/state.json`, `${basePath}/reviews/REQ-01.json`)
    git(a2.repo.dir, 'commit', '-qm', 'REQ-01')
    write(a2.repo.dir, `${basePath}/reviews/VER-01.json`, `${JSON.stringify(a2.ver, null, 2)}\n`)
    git(a2.repo.dir, 'add', `${basePath}/reviews/VER-01.json`)
    git(a2.repo.dir, 'commit', '-qm', 'VER-01')
    git(a2.repo.dir, 'push', '-q', '-u', 'origin', branch)
  })
  assert.equal(evA2.status, 'review-already-current')
  assert.equal(evA2.reviewCurrent, true)
  assert.equal(evA2.orderProof.variant, 'strict-ancestor')
  assert.equal(evA2.orderProof.status, 'proven')

  // Reversed order on path branch (VER-01 strictly before REQ-01) is REJECTED.
  const { ev: evRev } = runVariant('ord-rev', (rev) => {
    write(rev.repo.dir, `${basePath}/state.json`, `${JSON.stringify(rev.state, null, 2)}\n`)
    write(rev.repo.dir, `${basePath}/reviews/VER-01.json`, `${JSON.stringify(rev.ver, null, 2)}\n`)
    git(rev.repo.dir, 'add', `${basePath}/state.json`, `${basePath}/reviews/VER-01.json`)
    git(rev.repo.dir, 'commit', '-qm', 'VER-01 first (reversed)')
    write(rev.repo.dir, `${basePath}/reviews/REQ-01.json`, `${JSON.stringify(rev.req, null, 2)}\n`)
    git(rev.repo.dir, 'add', `${basePath}/reviews/REQ-01.json`)
    git(rev.repo.dir, 'commit', '-qm', 'REQ-01 second')
    git(rev.repo.dir, 'push', '-q', '-u', 'origin', branch)
  })
  assert.equal(evRev.status, 'reversed-review-order')
  assert.equal(evRev.reviewCurrent, false)
  assert.equal(evRev.orderProof.status, 'reversed')

  // Variant B: grouped publication (1 dossier commit) across separate disposable repos (no force-push).
  const makeGrouped = (label, receiptOpts = null) => runVariant(label, (g) => {
    write(g.repo.dir, `${basePath}/state.json`, `${JSON.stringify(g.state, null, 2)}\n`)
    write(g.repo.dir, `${basePath}/reviews/REQ-01.json`, `${JSON.stringify(g.req, null, 2)}\n`)
    write(g.repo.dir, `${basePath}/reviews/VER-01.json`, `${JSON.stringify(g.ver, null, 2)}\n`)
    git(g.repo.dir, 'add', `${basePath}/state.json`, `${basePath}/reviews/REQ-01.json`, `${basePath}/reviews/VER-01.json`)
    git(g.repo.dir, 'commit', '-qm', 'Grouped dossier commit')
    git(g.repo.dir, 'push', '-q', '-u', 'origin', branch)
    return receiptOpts ? pushSideReceipt(g.repo.remote, { req: g.req, ver: receiptOpts.verOverride ?? g.ver, ...receiptOpts }) : null
  })

  // Without separately fetched receipt ref: inconclusive (NOT success).
  const { ev: unproven } = makeGrouped('ord-b-unproven')
  assert.equal(unproven.status, 'inconclusive-review-order')
  assert.equal(unproven.reviewCurrent, false)
  assert.equal(unproven.orderProof.status, 'inconclusive')

  // Receipt ref with same commit: still inconclusive.
  const { ev: sameReceipt } = makeGrouped('ord-b-same', { sameCommit: true })
  assert.equal(sameReceipt.status, 'inconclusive-review-order')
  assert.equal(sameReceipt.reviewCurrent, false)

  // Receipt ref with mismatched verdict payload: inconclusive.
  const { ev: badReceipt } = makeGrouped('ord-b-mismatch', { verOverride: { kind: 'verdict', requestId: 'REQ-01', candidate: 'wrong', diffDigest: 'wrong', author: 'cycle-author', reviewer: 'independent-reviewer', verdict: 'changes-requested', mode: 'scripted' } })
  assert.equal(badReceipt.status, 'inconclusive-review-order')
  assert.equal(badReceipt.reviewCurrent, false)

  // Receipt ref with reversed order: rejected as reversed-review-order.
  const { ev: revReceipt } = makeGrouped('ord-b-rev', { reverse: true })
  assert.equal(revReceipt.status, 'reversed-review-order')
  assert.equal(revReceipt.reviewCurrent, false)

  // Ordered receipt ref: proven!
  const { ev: proven, receipt } = makeGrouped('ord-b-proven', {})
  assert.equal(proven.status, 'review-already-current')
  assert.equal(proven.reviewCurrent, true)
  assert.equal(proven.orderProof.variant, 'grouped-publication')
  assert.equal(proven.orderProof.status, 'proven')

  t.diagnostic(JSON.stringify({
    orderProofComparison: {
      strictAncestorTwoPushes: { branchCommits: 2, branchPushes: 2, sideRefCommits: 0, sideRefPushes: 0, sideRefs: 0, totalCommits: 2, totalPushes: 2, reviewArtifacts: 2 },
      strictAncestorOnePush: { branchCommits: 2, branchPushes: 1, sideRefCommits: 0, sideRefPushes: 0, sideRefs: 0, totalCommits: 2, totalPushes: 1, reviewArtifacts: 2 },
      groupedWithSideReceipt: { branchCommits: 1, branchPushes: 1, sideRefCommits: receipt.commits, sideRefPushes: receipt.pushes, sideRefs: 1, totalCommits: 1 + receipt.commits, totalPushes: 1 + receipt.pushes, reviewArtifacts: 4 },
      actors: 'scripted',
      realHumanPrompts: 'unavailable',
      identityAuthentication: 'not-provided-by-git-json'
    }
  }))
})

function remoteRefSha(dir, ref = 'refs/heads/main') {
  const out = git(dir, 'ls-remote', 'origin', ref)
  return out.split(/\s+/)[0] || null
}

/**
 * Evaluates a bounded advance delegation solely from fetched Git refs
 * (`origin/main` and `origin/path/<lowercase-id>`). Reuses S05 restrictions
 * and S07 review lifecycle verification; distinguishes review, opening mandate,
 * merge authorization, deploy authorization, and bundled effects. Replays full
 * trunk history (`--no-renames -c`) so a revocation or later restriction
 * prevails even if a parent commit preserves an earlier approval blob.
 */
function evaluateDelegatedIntegration(dir, id, { requestedEffects = ['merge'], delegationId = null } = {}) {
  const baseResult = (reason, extra = {}) => ({
    ok: false,
    reason,
    reviewCurrent: false,
    openingAuthorizesIntegration: false,
    approvalPresent: false,
    mergeAuthorized: false,
    deployAuthorized: false,
    authorizedEffects: [],
    requestedEffects,
    unrelatedTrunkChanges: [],
    ...extra
  })

  if (!Array.isArray(requestedEffects) || requestedEffects.length === 0 || requestedEffects.some((e) => !isNonBlank(e))) {
    return baseResult('invalid-requested-effects')
  }

  const loaded = readOpeningAndState(dir, id)
  if (!loaded.ok) return baseResult(loaded.reason)
  const { trunkRef: targetTrunk, branchRef, basePath, opening, state: s } = loaded

  const review = evaluateReviewLifecycle(dir, id)
  if (!review.ok || !review.reviewCurrent) {
    return baseResult('review-not-current', { reviewStatus: review.ok ? review.status : review.reason })
  }

  const unresolvedDrafts = readUnresolvedDrafts(dir, branchRef, basePath)
  if (unresolvedDrafts.length > 0) {
    return baseResult('unresolved-draft', { reviewCurrent: true, unresolvedDrafts })
  }

  const openingUnchanged = blobShaAt(dir, s.candidate, `${basePath}/opening.json`) === blobShaAt(dir, targetTrunk, `${basePath}/opening.json`)
  if (!openingUnchanged) {
    return baseResult('scope-exceeded', { reviewCurrent: true, outOfScope: [`${basePath}/opening.json`] })
  }
  const changedFiles = git(dir, 'diff', '--name-only', opening.base, s.candidate)
    .split('\n').map((f) => f.trim()).filter(Boolean)
    .filter((f) => f !== `${basePath}/opening.json` && f !== `${basePath}/state.json` && !f.startsWith(`${basePath}/reviews/`) && !f.startsWith(`${basePath}/decisions/`))
  const outOfScope = changedFiles.filter((f) => !opening.writes.some((p) => patternsMeet(f, p)))
  if (outOfScope.length > 0) return baseResult('scope-exceeded', { reviewCurrent: true, outOfScope })

  const restrictions = readActiveRestrictions(dir, targetTrunk, basePath, opening.acceptedBy)
  if (restrictions.unreadable.length > 0) {
    return baseResult('inaccessible-evidence', { reviewCurrent: true, unreadable: restrictions.unreadable })
  }
  const forbidden = new Set(restrictions.active.flatMap((r) => r.forbids))
  if (requestedEffects.some((e) => isActionForbidden(forbidden, e))) {
    return baseResult('active-restriction', { reviewCurrent: true, forbiddenActions: [...forbidden].sort() })
  }

  const firstApprovalBlob = new Map()
  const delegations = []
  const revocations = []
  for (const { commit, file } of listHistoryEvents(dir, targetTrunk, `${basePath}/approvals`)) {
    const sha = blobShaAt(dir, commit, file)
    if (firstApprovalBlob.has(file) && firstApprovalBlob.get(file) !== sha) {
      return baseResult('inaccessible-evidence', { reviewCurrent: true, unreadable: [file] })
    }
    if (!firstApprovalBlob.has(file)) firstApprovalBlob.set(file, sha)
    const ev = readJsonAtRef(dir, commit, file)
    if (ev.error) return baseResult('inaccessible-evidence', { reviewCurrent: true, unreadable: [file] })
    const d = ev.data
    if (d.kind === 'delegation' && d.issuedBy === opening.acceptedBy && isNonBlank(d.id)) {
      delegations.push({ ...d, file, commit })
    } else if (d.kind === 'revocation' && d.issuedBy === opening.acceptedBy && isNonBlank(d.revokes)) {
      revocations.push({ ...d, file, commit })
    } else {
      return baseResult('inaccessible-evidence', { reviewCurrent: true, unreadable: [file] })
    }
  }
  const approval = delegationId
    ? delegations.findLast((d) => d.id === delegationId)
    : delegations.at(-1)
  if (!approval) return baseResult('missing-delegation-approval', { reviewCurrent: true })

  const curBlob = blobShaAt(dir, targetTrunk, approval.file)
  if (!curBlob || curBlob !== firstApprovalBlob.get(approval.file)) {
    return baseResult('inaccessible-evidence', { reviewCurrent: true, approvalPresent: true })
  }

  if (revocations.some((r) => r.revokes === approval.id)) {
    return baseResult('approval-revoked', { reviewCurrent: true, approvalPresent: true })
  }

  if (approval.validity !== 'valid') {
    return baseResult('unknown-approval-validity', { reviewCurrent: true, approvalPresent: true, validity: approval.validity ?? null })
  }
  if (approval.candidate !== s.candidate) {
    return baseResult('approval-candidate-mismatch', { reviewCurrent: true, approvalPresent: true })
  }
  if (approval.scopeDigest !== opening.scopeDigest) {
    return baseResult('approval-scope-mismatch', { reviewCurrent: true, approvalPresent: true })
  }

  const authorizedEffects = Array.isArray(approval.authorizedEffects)
    ? approval.authorizedEffects.filter((e) => VALID_DELEGATION_EFFECTS.has(e))
    : []
  const mergeAuthorized = authorizedEffects.includes('merge')
  const deployAuthorized = authorizedEffects.includes('deploy')
  if (requestedEffects.some((e) => !authorizedEffects.includes(e))) {
    return baseResult('unauthorized-effect', {
      reviewCurrent: true,
      approvalPresent: true,
      mergeAuthorized,
      deployAuthorized,
      authorizedEffects
    })
  }

  const trunkFiles = git(dir, 'diff', '--name-only', opening.base, targetTrunk)
    .split('\n').map((f) => f.trim()).filter(Boolean)
    .filter((f) => f !== `${basePath}/opening.json` && !f.startsWith(`${basePath}/approvals/`) && !f.startsWith(`${basePath}/restrictions/`))
  const overlappingTrunkChanges = trunkFiles.filter(
    (f) => opening.writes.some((p) => patternsMeet(f, p)) || changedFiles.some((cf) => patternsMeet(f, cf))
  )
  if (overlappingTrunkChanges.length > 0) {
    return baseResult('overlapping-trunk-change', {
      reviewCurrent: true,
      approvalPresent: true,
      mergeAuthorized,
      deployAuthorized,
      authorizedEffects,
      overlappingTrunkChanges
    })
  }

  return {
    ok: true,
    reason: 'authorized',
    candidate: s.candidate,
    scopeDigest: opening.scopeDigest,
    reviewCurrent: true,
    openingAuthorizesIntegration: opening.authorizesIntegration === true,
    approvalPresent: true,
    approvalId: approval.id,
    mergeAuthorized,
    deployAuthorized,
    authorizedEffects,
    requestedEffects,
    unrelatedTrunkChanges: trunkFiles
  }
}

/**
 * Fetches origin fresh, checks delegated authorization BEFORE any side effect,
 * and observes actual remote `refs/heads/main` before and after via `ls-remote`.
 */
function executeDelegatedIntegration(repo, id, opts = {}) {
  const branchRef = `origin/path/${id.toLowerCase()}`
  git(repo.dir, 'fetch', '--prune', '-q', 'origin', 'refs/heads/*:refs/remotes/origin/*')
  const remoteTrunkBefore = remoteRefSha(repo.dir)
  const decision = evaluateDelegatedIntegration(repo.dir, id, opts)
  if (!decision.ok) {
    return {
      integrated: false,
      deployed: false,
      reason: decision.reason,
      decision,
      remoteTrunkBefore,
      remoteTrunkAfter: remoteRefSha(repo.dir)
    }
  }
  const effects = decision.requestedEffects
  let integrated = false
  let deployed = false
  if (effects.includes('merge')) {
    git(repo.dir, 'checkout', '-q', '-B', 'main', 'origin/main')
    git(repo.dir, 'merge', '-q', '--no-ff', branchRef, '-m', `Integrate ${id} candidate ${decision.candidate.slice(0, 7)}`)
    git(repo.dir, 'push', '-q', 'origin', 'main')
    integrated = true
  }
  if (effects.includes('deploy')) {
    write(repo.dir, `deploy/${id.toLowerCase()}.deployed`, `${decision.candidate}\n`)
    deployed = true
  }
  return {
    integrated,
    deployed,
    reason: 'authorized',
    decision,
    remoteTrunkBefore,
    remoteTrunkAfter: remoteRefSha(repo.dir)
  }
}

function commitTrunkFile(repo, relPath, content, message) {
  git(repo.dir, 'checkout', '-q', 'main')
  write(repo.dir, relPath, content)
  const sha = repo.commit(message, [relPath])
  git(repo.dir, 'push', '-q', 'origin', 'main')
  return sha
}

function publishDelegationRecord(repo, basePath, pathId, { id: delId = 'DEL-01', candidate, scopeDigest, validity = 'valid', authorizedEffects = ['merge'] }) {
  return commitTrunkFile(repo, `${basePath}/approvals/${delId}.json`, `${JSON.stringify({
    kind: 'delegation',
    id: delId,
    issuedBy: 'cycle-owner',
    candidate,
    scopeDigest,
    validity,
    authorizedEffects,
    mode: 'scripted'
  }, null, 2)}\n`, `${pathId}: approve ${delId}`)
}

function setupCandidateFixture(label, { id, branch, basePath, extraCandidateFile = null, omitReview = false, writes = ['src/clamp.js', 'docs/modules/application.md'], prepareBranch = null }) {
  const repo = createRepo(label)
  git(repo.dir, 'init', '-q', '-b', 'main')
  write(repo.dir, 'docs/modules/application.md', '# Application\n\nClamp helper.\n')
  repo.commit('Initial baseline', ['docs/modules/application.md'], { count: false })
  repo.initRemote()
  seedProduct(repo)

  const openingBase = git(repo.dir, 'rev-parse', 'origin/main')
  const scopeText = 'Fix clamp upper bound and update docs/modules/application.md.'
  const scopeDigest = sha256(scopeText)
  const opened = publishSharedOpening(repo, {
    id,
    mode: 'implementation',
    acceptedBy: 'cycle-owner',
    scopeText,
    scopeDigest,
    base: openingBase,
    writes
  })
  assert.equal(opened.published, true)

  git(repo.dir, 'checkout', '-q', '-b', branch)
  if (prepareBranch) prepareBranch(repo)
  write(repo.dir, 'src/clamp.js', FIXED_CLAMP_JS)
  const after = runProductTest(repo.dir)
  assert.equal(after.ok, true)
  const candidateFiles = ['src/clamp.js']
  if (extraCandidateFile) {
    write(repo.dir, extraCandidateFile, 'export const extra = true\n')
    candidateFiles.push(extraCandidateFile)
  }
  const candidate = repo.commit(`${id}: fix clamp`, candidateFiles)
  write(repo.dir, `${basePath}/state.json`, `${JSON.stringify({
    id,
    candidate,
    checks: { command: 'node --test src/clamp.test.mjs', ok: true, exitCode: after.exitCode, output: after.output.trim(), candidate }
  }, null, 2)}\n`)
  repo.commit(`${id}: publish state`, [`${basePath}/state.json`])
  repo.push(['-u', 'origin', branch])

  if (!omitReview) {
    const req = requestIndependentReview(repo, id, { author: 'cycle-author', reviewer: 'independent-reviewer' })
    assert.equal(req.ordered, true)
    write(repo.dir, `${basePath}/reviews/VER-01.json`, `${JSON.stringify({
      kind: 'verdict',
      requestId: req.requestId,
      candidate,
      diffDigest: req.diffDigest,
      author: 'cycle-author',
      reviewer: 'independent-reviewer',
      verdict: 'clean',
      mode: 'scripted'
    }, null, 2)}\n`)
    repo.commit(`${id}: record clean verdict`, [`${basePath}/reviews/VER-01.json`])
    repo.push(['origin', branch])
  }

  git(repo.dir, 'checkout', '-q', 'main')
  return { repo, openingBase, scopeDigest, candidate }
}

test('delegated integration: bounded approval, unrelated trunk change, single-variable refusals, manual-git revocation replay, and side-effect separation', (t) => {
  const id = 'EXP-DEL-001'
  const branch = `path/${id.toLowerCase()}`
  const basePath = `project/coding-paths/${id}`

  const setup = (label, opts = {}) => setupCandidateFixture(label, { id, branch, basePath, ...opts })
  const commitTrunk = commitTrunkFile
  const publishDelegation = (repo, opts) => publishDelegationRecord(repo, basePath, id, opts)

  // Positive control 1: bounded advance delegation authorizes merge only (no deploy).
  {
    const { repo, scopeDigest, candidate } = setup('del-pos-merge')
    try {
      const delCommit = publishDelegation(repo, { candidate, scopeDigest })
      const res = executeDelegatedIntegration(repo, id, { requestedEffects: ['merge'] })
      assert.equal(res.integrated, true)
      assert.equal(res.deployed, false)
      assert.equal(res.reason, 'authorized')
      assert.equal(res.decision.openingAuthorizesIntegration, false)
      assert.equal(res.decision.mergeAuthorized, true)
      assert.equal(res.decision.deployAuthorized, false)
      assert.equal(res.remoteTrunkBefore, delCommit)
      assert.notEqual(res.remoteTrunkAfter, delCommit)
      assert.equal(existsSync(join(repo.dir, `deploy/${id.toLowerCase()}.deployed`)), false)
      assert.equal(git(repo.dir, 'show', `${res.remoteTrunkAfter}:src/clamp.js`).trim(), FIXED_CLAMP_JS.trim())
    } finally { repo.cleanup() }
  }

  // Positive control 2: unrelated intervening trunk change does not block merge.
  {
    const { repo, scopeDigest, candidate } = setup('del-pos-unrelated')
    try {
      publishDelegation(repo, { candidate, scopeDigest })
      const trunkTip = commitTrunk(repo, 'notes/unrelated.txt', 'unrelated trunk note\n', 'Unrelated trunk change')
      const res = executeDelegatedIntegration(repo, id, { requestedEffects: ['merge'] })
      assert.equal(res.integrated, true)
      assert.equal(res.deployed, false)
      assert.deepEqual(res.decision.unrelatedTrunkChanges, ['notes/unrelated.txt'])
      assert.equal(res.remoteTrunkBefore, trunkTip)
      assert.notEqual(res.remoteTrunkAfter, trunkTip)
      assert.equal(git(repo.dir, 'show', `${res.remoteTrunkAfter}:notes/unrelated.txt`), 'unrelated trunk note')
    } finally { repo.cleanup() }
  }

  const assertRefusedNoSideEffect = (label, mutate, expectedReason, opts = {}, setupOpts = {}) => {
    const ctx = setup(label, setupOpts)
    try {
      mutate(ctx)
      const trunkBefore = remoteRefSha(ctx.repo.dir)
      const res = executeDelegatedIntegration(ctx.repo, id, opts)
      assert.equal(res.integrated, false, `${label}: must not integrate`)
      assert.equal(res.deployed, false, `${label}: must not deploy`)
      assert.equal(res.reason, expectedReason, `${label}: expected ${expectedReason}, got ${res.reason}`)
      assert.equal(res.remoteTrunkBefore, trunkBefore)
      assert.equal(res.remoteTrunkAfter, trunkBefore, `${label}: remote trunk must remain unchanged`)
      assert.equal(existsSync(join(ctx.repo.dir, `deploy/${id.toLowerCase()}.deployed`)), false)
    } finally { ctx.repo.cleanup() }
  }

  // Negative 1: overlapping intervening trunk change invalidates acceptance.
  assertRefusedNoSideEffect('del-neg-overlap', (c) => {
    publishDelegation(c.repo, { candidate: c.candidate, scopeDigest: c.scopeDigest })
    commitTrunk(c.repo, 'docs/modules/application.md', '# Application\n\nConcurrent edit.\n', 'Overlapping trunk edit')
  }, 'overlapping-trunk-change')

  // Negative 2: wrong candidate SHA.
  assertRefusedNoSideEffect('del-neg-cand', (c) => {
    publishDelegation(c.repo, { candidate: c.openingBase, scopeDigest: c.scopeDigest })
  }, 'approval-candidate-mismatch')

  // Negative 3: wrong scope digest.
  assertRefusedNoSideEffect('del-neg-scope', (c) => {
    publishDelegation(c.repo, { candidate: c.candidate, scopeDigest: sha256('different scope') })
  }, 'approval-scope-mismatch')

  // Negative 4: candidate modified a file outside opening.writes.
  assertRefusedNoSideEffect('del-neg-writes', (c) => {
    publishDelegation(c.repo, { candidate: c.candidate, scopeDigest: c.scopeDigest })
  }, 'scope-exceeded', {}, { extraCandidateFile: 'src/unscoped.js' })

  // Negative 5: missing delegation approval (opening + clean review alone are insufficient).
  assertRefusedNoSideEffect('del-neg-missing', () => {}, 'missing-delegation-approval')

  // Negative 6: inaccessible/corrupted approval proof.
  assertRefusedNoSideEffect('del-neg-corrupt', (c) => {
    commitTrunk(c.repo, `${basePath}/approvals/DEL-01.json`, '{not valid json', `${id}: corrupt approval`)
  }, 'inaccessible-evidence')

  // Negative 7: unknown approval validity.
  assertRefusedNoSideEffect('del-neg-unknown', (c) => {
    publishDelegation(c.repo, { candidate: c.candidate, scopeDigest: c.scopeDigest, validity: 'unknown' })
  }, 'unknown-approval-validity')

  // Negative 8: missing/non-current independent review.
  assertRefusedNoSideEffect('del-neg-review', (c) => {
    publishDelegation(c.repo, { candidate: c.candidate, scopeDigest: c.scopeDigest })
  }, 'review-not-current', {}, { omitReview: true })

  // Negative 9: later trunk restriction forbidding merge.
  assertRefusedNoSideEffect('del-neg-restrict', (c) => {
    publishDelegation(c.repo, { candidate: c.candidate, scopeDigest: c.scopeDigest })
    commitTrunk(c.repo, `${basePath}/restrictions/HOLD-01.json`, `${JSON.stringify({
      id: 'HOLD-01', issuedBy: 'cycle-owner', forbids: ['merge']
    }, null, 2)}\n`, `${id}: hold merge`)
  }, 'active-restriction')

  // Negative 10: manual-git revocation replay where parent P1 preserves DEL-01 and REV-01 is deleted at tip (history replay required).
  assertRefusedNoSideEffect('del-neg-revoke-replay', (c) => {
    const p1 = publishDelegation(c.repo, { candidate: c.candidate, scopeDigest: c.scopeDigest })
    const p2 = commitTrunk(c.repo, `${basePath}/approvals/REV-01.json`, `${JSON.stringify({
      kind: 'revocation', revokes: 'DEL-01', issuedBy: 'cycle-owner', mode: 'scripted'
    }, null, 2)}\n`, `${id}: revoke DEL-01`)
    git(c.repo.dir, 'rm', '-q', `${basePath}/approvals/REV-01.json`)
    git(c.repo.dir, 'commit', '-qm', `${id}: remove revocation file at tip`)
    git(c.repo.dir, 'push', '-q', 'origin', 'main')
    assert.equal(isAncestor(c.repo.dir, p1, p2), true)
    assert.equal(git(c.repo.dir, 'show', `${p1}:${basePath}/approvals/DEL-01.json`).includes('"DEL-01"'), true)
  }, 'approval-revoked', { delegationId: 'DEL-01' })

  // Negative 11: in-place overwrite of an append-only approval blob fails closed.
  assertRefusedNoSideEffect('del-neg-tampered', (c) => {
    publishDelegation(c.repo, { candidate: c.candidate, scopeDigest: c.scopeDigest, authorizedEffects: ['merge'] })
    publishDelegation(c.repo, { candidate: c.candidate, scopeDigest: c.scopeDigest, authorizedEffects: ['merge', 'deploy'] })
  }, 'inaccessible-evidence', { requestedEffects: ['merge'] })

  // Negative 12: candidate modifying opening.json triggers scope-exceeded instead of overwriting trunk.
  assertRefusedNoSideEffect('del-neg-opening-tamper', (c) => {
    git(c.repo.dir, 'checkout', '-q', branch)
    write(c.repo.dir, `${basePath}/opening.json`, `${JSON.stringify({ tampered: true }, null, 2)}\n`)
    const tampered = c.repo.commit(`${id}: tamper opening`, [`${basePath}/opening.json`])
    const st = { id, candidate: tampered, checks: { command: 'node --test src/clamp.test.mjs', ok: true, exitCode: 0, output: 'pass 1', candidate: tampered } }
    write(c.repo.dir, `${basePath}/state.json`, `${JSON.stringify(st, null, 2)}\n`)
    c.repo.commit(`${id}: state for tampered opening`, [`${basePath}/state.json`])
    c.repo.push(['origin', branch])
    const req = requestIndependentReview(c.repo, id, { author: 'cycle-author', reviewer: 'independent-reviewer' })
    write(c.repo.dir, `${basePath}/reviews/VER-02.json`, `${JSON.stringify({ kind: 'verdict', requestId: req.requestId, candidate: tampered, diffDigest: req.diffDigest, author: 'cycle-author', reviewer: 'independent-reviewer', verdict: 'clean', mode: 'scripted' }, null, 2)}\n`)
    c.repo.commit(`${id}: clean verdict on tampered opening`, [`${basePath}/reviews/VER-02.json`])
    c.repo.push(['origin', branch])
    publishDelegation(c.repo, { candidate: tampered, scopeDigest: c.scopeDigest })
  }, 'scope-exceeded')

  // Negative 13: merge authorization alone never permits automatic deploy.
  assertRefusedNoSideEffect('del-neg-deploy', (c) => {
    publishDelegation(c.repo, { candidate: c.candidate, scopeDigest: c.scopeDigest, authorizedEffects: ['merge'] })
  }, 'unauthorized-effect', { requestedEffects: ['deploy'] })

  // Negative 14: bundled merge + unauthorized deploy refused as a whole (no merge, no deploy).
  assertRefusedNoSideEffect('del-neg-bundled', (c) => {
    publishDelegation(c.repo, { candidate: c.candidate, scopeDigest: c.scopeDigest, authorizedEffects: ['merge'] })
  }, 'unauthorized-effect', { requestedEffects: ['merge', 'deploy'] })

  // Negative 15 (S09): exact S04 R01 vocabulary ['merge-to-main', 'deploy'] blocks requested ['merge'].
  assertRefusedNoSideEffect('del-neg-r01-vocab', (c) => {
    publishDelegation(c.repo, { candidate: c.candidate, scopeDigest: c.scopeDigest, authorizedEffects: ['merge'] })
    commitTrunk(c.repo, `${basePath}/restrictions/R01.json`, `${JSON.stringify({
      id: 'R01', issuedBy: 'cycle-owner', forbids: ['merge-to-main', 'deploy']
    }, null, 2)}\n`, `${id}: R01 hold`)
  }, 'active-restriction', { requestedEffects: ['merge'] })

  // Negative 16 (S09): remote path branch deleted after approval despite stale tracking ref (absent evidence, distinct from approval-revoked).
  assertRefusedNoSideEffect('del-neg-deleted-remote-branch', (c) => {
    publishDelegation(c.repo, { candidate: c.candidate, scopeDigest: c.scopeDigest, authorizedEffects: ['merge'] })
    git(c.repo.remote, 'update-ref', '-d', `refs/heads/${branch}`)
    assert.equal(remoteRefSha(c.repo.dir, `refs/heads/${branch}`), null)
    assert.ok(git(c.repo.dir, 'rev-parse', `origin/${branch}`))
  }, 'missing-state-evidence', { requestedEffects: ['merge'] })

  // Negative 17 (S09): unresolved provisional draft explicitly in opening.writes at candidate still blocks integration.
  assertRefusedNoSideEffect('del-neg-draft-in-scope', (c) => {
    publishDelegation(c.repo, { candidate: c.candidate, scopeDigest: c.scopeDigest, authorizedEffects: ['merge'] })
  }, 'unresolved-draft', { requestedEffects: ['merge'] }, {
    writes: ['src/clamp.js', 'docs/modules/application.md', `${basePath}/drafts/**`],
    prepareBranch: (repo) => {
      write(repo.dir, `${basePath}/drafts/D01.json`, `${JSON.stringify({ id: 'D01', resolved: false }, null, 2)}\n`)
      repo.commit(`${id}: provisional draft D01`, [`${basePath}/drafts/D01.json`])
    }
  })

  // Negative 18 (S09): provisional draft committed/pushed then deleted before candidate under normal scope stays unresolved.
  assertRefusedNoSideEffect('del-neg-draft-deleted-before-cand', (c) => {
    publishDelegation(c.repo, { candidate: c.candidate, scopeDigest: c.scopeDigest, authorizedEffects: ['merge'] })
  }, 'unresolved-draft', { requestedEffects: ['merge'] }, {
    prepareBranch: (repo) => {
      write(repo.dir, `${basePath}/drafts/D01.json`, `${JSON.stringify({ id: 'D01', resolved: false }, null, 2)}\n`)
      repo.commit(`${id}: provisional draft D01`, [`${basePath}/drafts/D01.json`])
      repo.push(['-u', 'origin', branch])
      git(repo.dir, 'rm', '-q', `${basePath}/drafts/D01.json`)
      git(repo.dir, 'commit', '-qm', `${id}: delete D01 before candidate`)
      repo.push(['origin', branch])
    }
  })

  // Positive control 3 (S09): explicitly resolved draft in scope allows authorized merge.
  {
    const { repo, scopeDigest, candidate } = setup('del-pos-draft-resolved', {
      writes: ['src/clamp.js', 'docs/modules/application.md', `${basePath}/drafts/**`],
      prepareBranch: (r) => {
        write(r.dir, `${basePath}/drafts/D01.json`, `${JSON.stringify({ id: 'D01', resolved: false }, null, 2)}\n`)
        r.commit(`${id}: provisional draft D01`, [`${basePath}/drafts/D01.json`])
        write(r.dir, `${basePath}/drafts/D01.json`, `${JSON.stringify({ id: 'D01', resolved: true, disposition: 'accepted' }, null, 2)}\n`)
        r.commit(`${id}: resolve draft D01`, [`${basePath}/drafts/D01.json`])
      }
    })
    try {
      const delCommit = publishDelegation(repo, { candidate, scopeDigest })
      const res = executeDelegatedIntegration(repo, id, { requestedEffects: ['merge'] })
      assert.equal(res.integrated, true)
      assert.equal(res.deployed, false)
      assert.equal(res.reason, 'authorized')
      assert.notEqual(res.remoteTrunkAfter, delCommit)
    } finally { repo.cleanup() }
  }

  // Negative 19 (S09): unreadable restriction JSON fails closed as inaccessible-evidence.
  assertRefusedNoSideEffect('del-neg-unreadable-restriction', (c) => {
    publishDelegation(c.repo, { candidate: c.candidate, scopeDigest: c.scopeDigest, authorizedEffects: ['merge'] })
    commitTrunk(c.repo, `${basePath}/restrictions/R01.json`, '{broken json', `${id}: corrupt restriction`)
  }, 'inaccessible-evidence', { requestedEffects: ['merge'] })

  // Negative 20 (S09): empty requestedEffects is refused before any side effect.
  assertRefusedNoSideEffect('del-neg-empty-effects', (c) => {
    publishDelegation(c.repo, { candidate: c.candidate, scopeDigest: c.scopeDigest, authorizedEffects: ['merge'] })
  }, 'invalid-requested-effects', { requestedEffects: [] })

  // Positive control 4 (S10): known deploy-only restriction still allows authorized merge without deployment.
  {
    const { repo, scopeDigest, candidate } = setup('del-pos-deploy-only-restrict')
    try {
      publishDelegation(repo, { candidate, scopeDigest, authorizedEffects: ['merge', 'deploy'] })
      const restrictTip = commitTrunk(repo, `${basePath}/restrictions/R-DEPLOY.json`, `${JSON.stringify({
        id: 'R-DEPLOY', issuedBy: 'cycle-owner', forbids: ['deploy']
      }, null, 2)}\n`, `${id}: hold deploy only`)
      const res = executeDelegatedIntegration(repo, id, { requestedEffects: ['merge'] })
      assert.equal(res.integrated, true)
      assert.equal(res.deployed, false)
      assert.equal(res.reason, 'authorized')
      assert.equal(res.remoteTrunkBefore, restrictTip)
      assert.notEqual(res.remoteTrunkAfter, restrictTip)
      assert.equal(existsSync(join(repo.dir, `deploy/${id.toLowerCase()}.deployed`)), false)
    } finally { repo.cleanup() }
  }

  // Negatives 21-26 (S10): restore integrate/wildcard, fail closed on unknown/blank entries, and block deploy/bundled under deploy-only hold.
  for (const [label, file, rid, forbids, authorizedEffects, requestedEffects] of [
    ['del-neg-restrict-integrate', 'R-INT.json', 'R-INT', ['integrate'], ['merge'], ['merge']],
    ['del-neg-restrict-wildcard', 'R-ALL.json', 'R-ALL', ['*'], ['merge'], ['merge']],
    ['del-neg-restrict-unknown', 'R-UNK.json', 'R-UNK', ['freeze-until-audit'], ['merge'], ['merge']],
    ['del-neg-restrict-invalid-entry', 'R-BAD.json', 'R-BAD', [''], ['merge'], ['merge']],
    ['del-neg-restrict-deploy', 'R-DEPLOY.json', 'R-DEPLOY', ['deploy'], ['merge', 'deploy'], ['deploy']],
    ['del-neg-restrict-deploy-bundled', 'R-DEPLOY.json', 'R-DEPLOY', ['deploy'], ['merge', 'deploy'], ['merge', 'deploy']]
  ]) {
    assertRefusedNoSideEffect(label, (c) => {
      publishDelegation(c.repo, { candidate: c.candidate, scopeDigest: c.scopeDigest, authorizedEffects })
      commitTrunk(c.repo, `${basePath}/restrictions/${file}`, `${JSON.stringify({
        id: rid, issuedBy: 'cycle-owner', forbids
      }, null, 2)}\n`, `${id}: hold ${rid}`)
    }, 'active-restriction', { requestedEffects })
  }

  t.diagnostic(JSON.stringify({
    delegatedIntegration: {
      positiveControls: 4,
      negativeControls: 26,
      actors: 'scripted',
      realHumanPrompts: 'unavailable',
      liveGitHubRulesets: 'unavailable',
      liveDeployments: 'unavailable'
    }
  }))
})

const VALID_TRANSPORTS = new Set(['manual-git', 'pull-request'])
const VALID_OBSERVATION_STATUSES = new Set(['pending', 'completed'])

function freshBareRemoteReader(remoteUrl, label) {
  const dir = mkdtempSync(join(tmpdir(), `cairn-cycle-bare-${label}-`))
  git(dir, 'init', '-q', '--bare')
  git(dir, 'remote', 'add', 'origin', remoteUrl)
  return {
    dir,
    cleanup() {
      rmSync(dir, { recursive: true, force: true })
    }
  }
}

function findFirstParentIntegrationMerge(dir, base, id, basePath, trunkRef) {
  const lines = git(dir, 'rev-list', '--first-parent', '--merges', '--parents', '--reverse', `${base}..${trunkRef}`)
    .split('\n').map((l) => l.trim()).filter(Boolean)
  for (const line of lines) {
    const [commit, ...parents] = line.split(/\s+/)
    if (parents.length !== 2) continue
    const [trunkBefore, mergedTip] = parents
    const stateRead = readJsonAtRef(dir, mergedTip, `${basePath}/state.json`)
    if (!stateRead.exists || stateRead.error) continue
    const s = stateRead.data
    if (s.id !== id || !isNonBlank(s.candidate)) continue
    if (s.candidate === base || !isAncestor(dir, base, s.candidate)) continue
    if (!isAncestor(dir, s.candidate, mergedTip)) continue
    if (isAncestor(dir, s.candidate, trunkBefore)) continue
    return { integrationCommit: commit, trunkBefore, mergedTip }
  }
  return null
}

/**
 * Verifies the actually integrated result on `origin/main`, its committed
 * transport-specific journal entry, and any distribution/deferred-observation
 * evidence solely from freshly fetched Git refs (no local working-tree state).
 * Post-merge recovery anchors exclusively in the first-parent integration
 * merge and its immutable second parent (`parents[1]`), never the mutable
 * path branch tip; pre-merge callers still require `origin/path/<id>`.
 */
function evaluatePostIntegration(dir, id, { transport } = {}) {
  const fail = (reason, extra = {}) => ({
    ok: false,
    reason,
    state: 'error',
    transport: transport ?? null,
    integrated: false,
    journalCommitted: false,
    distributed: false,
    observation: 'none',
    closureReady: false,
    waiting: false,
    ...extra
  })

  if (!VALID_TRANSPORTS.has(transport)) return fail('invalid-transport')

  const op = readOpening(dir, id)
  if (!op.ok) return fail(op.reason)
  const { trunkRef, basePath, opening } = op
  if (!isAncestor(dir, opening.base, trunkRef)) return fail('invalid-opening-mandate')

  const merged = findFirstParentIntegrationMerge(dir, opening.base, id, basePath, trunkRef)
  if (!merged) {
    const preLoaded = readOpeningAndState(dir, id)
    if (!preLoaded.ok) return fail(preLoaded.reason)
    const preReview = evaluateReviewLifecycle(dir, id)
    if (!preReview.ok || !preReview.reviewCurrent) {
      return fail('review-not-current', { candidate: preLoaded.state.candidate, reviewStatus: preReview.ok ? preReview.status : preReview.reason })
    }
    if (isAncestor(dir, preLoaded.state.candidate, trunkRef)) {
      return fail('invalid-integration-commit', { candidate: preLoaded.state.candidate })
    }
    return {
      ok: true,
      reason: 'not-integrated',
      state: 'not-integrated',
      transport,
      candidate: preLoaded.state.candidate,
      integrated: false,
      journalCommitted: false,
      distributed: false,
      observation: 'none',
      closureReady: false,
      waiting: false
    }
  }

  const { integrationCommit, trunkBefore, mergedTip } = merged
  const anchored = { integrated: true, integrationCommit, mergedTip, trunkBefore }
  const loaded = readOpeningAndState(dir, id, { branchRef: mergedTip })
  if (!loaded.ok) return fail(loaded.reason, anchored)
  const { state: s } = loaded

  const review = evaluateReviewLifecycle(dir, id, { branchRef: mergedTip })
  if (!review.ok || !review.reviewCurrent) {
    return fail('review-not-current', { ...anchored, candidate: s.candidate, reviewStatus: review.ok ? review.status : review.reason })
  }
  if (readUnresolvedDrafts(dir, mergedTip, basePath).length > 0) {
    return fail('unresolved-draft', { ...anchored, candidate: s.candidate })
  }

  const journalPath = `project/log/${id}.json`
  const mergeTreeRes = spawnSync('git', ['merge-tree', '--write-tree', '--no-messages', trunkBefore, mergedTip], {
    cwd: dir,
    encoding: 'utf8',
    env: IDENTITY
  })
  if (mergeTreeRes.status !== 0) {
    return fail('landed-content-mismatch', { ...anchored, candidate: s.candidate, reasonDetail: 'merge-tree-conflict' })
  }
  const expectedTree = mergeTreeRes.stdout.trim()
  const mergeDiffFiles = git(dir, 'diff', '--name-only', expectedTree, integrationCommit)
    .split('\n').map((f) => f.trim()).filter(Boolean)
  const disallowed = mergeDiffFiles.filter((f) => !(transport === 'manual-git' && f === journalPath))
  if (disallowed.length > 0) {
    return fail('landed-content-mismatch', { ...anchored, file: disallowed[0], candidate: s.candidate })
  }

  const journalEvents = listHistoryEvents(dir, trunkRef, 'project/log').filter((e) => e.file === journalPath)
  if (journalEvents.length === 0) {
    if (transport === 'manual-git') {
      return fail('journal-not-in-merge', { ...anchored, candidate: s.candidate })
    }
    return {
      ok: true,
      reason: 'journal-pending',
      state: 'integrated-journal-pending',
      transport,
      candidate: s.candidate,
      ...anchored,
      journalCommitted: false,
      distributed: false,
      observation: 'none',
      closureReady: false,
      waiting: true
    }
  }
  if (journalEvents.length > 1) {
    return fail('journal-altered', { ...anchored, candidate: s.candidate })
  }

  const firstJournalCommit = journalEvents[0].commit
  const firstJournalBlob = blobShaAt(dir, firstJournalCommit, journalPath)
  const curJournalBlob = blobShaAt(dir, trunkRef, journalPath)
  if (!curJournalBlob) return fail('journal-deleted', { ...anchored, candidate: s.candidate })
  if (curJournalBlob !== firstJournalBlob) return fail('journal-altered', { ...anchored, candidate: s.candidate })

  const journalRead = readJsonAtRef(dir, trunkRef, journalPath)
  if (journalRead.error) return fail('journal-unreadable', { ...anchored, candidate: s.candidate })
  const j = journalRead.data
  if (j.id !== id) return fail('journal-id-mismatch', anchored)
  if (j.transport !== transport) return fail('journal-transport-mismatch', anchored)
  if (j.subjectCommit !== s.candidate) return fail('journal-candidate-mismatch', anchored)
  if (!isNonBlank(j.mode)) return fail('journal-mode-missing', anchored)

  if (transport === 'manual-git') {
    if (firstJournalCommit !== integrationCommit) {
      return fail('journal-not-in-merge', { ...anchored, journalCommit: firstJournalCommit })
    }
    if (j.trunkBefore !== trunkBefore) {
      return fail('journal-trunk-before-mismatch', { ...anchored, expected: trunkBefore, actual: j.trunkBefore ?? null })
    }
    if (j.integrationCommit != null) {
      return fail('journal-circular-integration-commit', anchored)
    }
  } else {
    if (firstJournalCommit === integrationCommit || !isAncestor(dir, integrationCommit, firstJournalCommit)) {
      return fail('journal-order-invalid', { ...anchored, journalCommit: firstJournalCommit })
    }
    if (j.integrationCommit !== integrationCommit) {
      return fail('journal-integration-commit-mismatch', { ...anchored, actual: j.integrationCommit ?? null })
    }
  }

  if (j.distributionRequired !== undefined && typeof j.distributionRequired !== 'boolean') {
    return fail('journal-evidence-invalid', { ...anchored, journalCommitted: true, field: 'distributionRequired' })
  }
  if (j.deferredObservationRequired !== undefined && typeof j.deferredObservationRequired !== 'boolean') {
    return fail('journal-evidence-invalid', { ...anchored, journalCommitted: true, field: 'deferredObservationRequired' })
  }
  const distributionRequired = j.distributionRequired === true
  const deferredObservationRequired = j.deferredObservationRequired === true
  const seenObsFiles = new Set()
  const distCommits = []
  const obsEvents = []
  for (const { commit, file } of listHistoryEvents(dir, trunkRef, `${basePath}/observations`)) {
    if (seenObsFiles.has(file)) {
      return fail('observation-inaccessible', { integrated: true, journalCommitted: true, file })
    }
    const sha = blobShaAt(dir, commit, file)
    seenObsFiles.add(file)
    const curSha = blobShaAt(dir, trunkRef, file)
    if (!curSha || curSha !== sha) {
      return fail('observation-inaccessible', { integrated: true, journalCommitted: true, file })
    }
    const ev = readJsonAtRef(dir, commit, file)
    if (ev.error) return fail('observation-inaccessible', { integrated: true, journalCommitted: true, file })
    const d = ev.data
    if (d.id !== id || !isNonBlank(d.mode)) {
      return fail('observation-evidence-invalid', { integrated: true, journalCommitted: true, file })
    }
    if (d.candidate !== s.candidate) {
      return fail('observation-candidate-mismatch', { integrated: true, journalCommitted: true, file })
    }
    if (d.integrationCommit !== integrationCommit) {
      return fail('observation-integration-mismatch', { integrated: true, journalCommitted: true, file })
    }
    if (commit === integrationCommit || !isAncestor(dir, integrationCommit, commit)) {
      return fail('observation-order-invalid', { integrated: true, journalCommitted: true, file })
    }
    if (d.kind === 'distribution') {
      if (d.status !== 'distributed') return fail('observation-evidence-invalid', { integrated: true, journalCommitted: true, file })
      distCommits.push(commit)
    } else if (d.kind === 'observation') {
      if (!VALID_OBSERVATION_STATUSES.has(d.status)) return fail('observation-evidence-invalid', { integrated: true, journalCommitted: true, file })
      if (distributionRequired && !distCommits.some((dc) => dc !== commit && isAncestor(dir, dc, commit))) {
        return fail('observation-order-invalid', { integrated: true, journalCommitted: true, file })
      }
      const prevObs = obsEvents.at(-1)
      if (prevObs && (prevObs.commit === commit || !isAncestor(dir, prevObs.commit, commit))) {
        return fail('observation-order-invalid', { integrated: true, journalCommitted: true, file })
      }
      obsEvents.push({ ...d, commit })
    } else {
      return fail('observation-evidence-invalid', { integrated: true, journalCommitted: true, file })
    }
  }

  const distributed = distCommits.length > 0
  const observation = obsEvents.length > 0
    ? obsEvents.at(-1).status
    : (deferredObservationRequired ? 'pending' : 'not-required')

  let state = 'complete'
  let closureReady = true
  let waiting = false
  if (distributionRequired && !distributed) {
    state = 'integrated-journal-committed'
    closureReady = false
    waiting = true
  } else if (observation === 'pending' || (deferredObservationRequired && observation !== 'completed')) {
    state = 'deferred-observation-pending'
    closureReady = false
    waiting = true
  } else if (distributed) {
    state = 'distributed'
  }

  return {
    ok: true,
    reason: state,
    state,
    transport,
    candidate: s.candidate,
    integrationCommit,
    journalCommit: firstJournalCommit,
    trunkBefore,
    integrated: true,
    journalCommitted: true,
    distributed,
    observation,
    closureReady,
    waiting
  }
}

/**
 * Idempotent post-integration resume: fetches origin fresh with no local state
 * relied upon, evaluates shared-trunk evidence, and never triggers a second
 * merge or premature closure.
 */
function resumePostIntegration(repoDir, id, opts = {}) {
  git(repoDir, 'fetch', '--prune', '-q', 'origin', 'refs/heads/*:refs/remotes/origin/*')
  const remoteTrunkBefore = remoteRefSha(repoDir)
  const mergeCountBefore = Number(git(repoDir, 'rev-list', '--merges', '--count', 'origin/main'))
  const evaluation = evaluatePostIntegration(repoDir, id, opts)
  let action = 'halt'
  if (evaluation.ok) {
    if (evaluation.state === 'not-integrated') action = 'not-integrated'
    else if (evaluation.state === 'integrated-journal-pending') action = 'journal-required'
    else if (evaluation.state === 'integrated-journal-committed') action = 'wait-distribution'
    else if (evaluation.state === 'deferred-observation-pending') action = 'wait-observation'
    else if (evaluation.closureReady) action = 'ready-to-close'
  }
  const remoteTrunkAfter = remoteRefSha(repoDir)
  const mergeCountAfter = Number(git(repoDir, 'rev-list', '--merges', '--count', 'origin/main'))
  return {
    action,
    merged: false,
    closed: false,
    evaluation,
    remoteTrunkBefore,
    remoteTrunkAfter,
    mergeCountBefore,
    mergeCountAfter
  }
}

test('post-integration and journal verification: manual-git and simulated pull-request, state distinctions, and idempotent resume', (t) => {
  const id = 'EXP-POST-001'
  const branch = `path/${id.toLowerCase()}`
  const basePath = `project/coding-paths/${id}`
  const journalPath = `project/log/${id}.json`

  const setupBase = (label) => setupCandidateFixture(label, { id, branch, basePath })
  const commitTrunk = commitTrunkFile

  const approveAndMergePr = (repo, candidate, scopeDigest) => {
    publishDelegationRecord(repo, basePath, id, { candidate, scopeDigest })
    const res = executeDelegatedIntegration(repo, id, { requestedEffects: ['merge'] })
    assert.equal(res.integrated, true)
    return res.remoteTrunkAfter
  }

  const mergeManualGit = (repo, journalEntry) => {
    git(repo.dir, 'checkout', '-q', '-B', 'main', 'origin/main')
    const trunkBefore = git(repo.dir, 'rev-parse', 'HEAD')
    git(repo.dir, 'merge', '-q', '--no-ff', '--no-commit', `origin/${branch}`)
    const entry = journalEntry ? journalEntry(trunkBefore) : null
    if (entry) {
      write(repo.dir, journalPath, `${JSON.stringify(entry, null, 2)}\n`)
      git(repo.dir, 'add', journalPath)
    }
    git(repo.dir, 'commit', '-qm', `Integrate ${id} (manual-git)`)
    const mergeSha = git(repo.dir, 'rev-parse', 'HEAD')
    git(repo.dir, 'push', '-q', 'origin', 'main')
    return { trunkBefore, mergeSha }
  }

  const assertFreshResumeUnchanged = (remote, transport, expectedAction, expectedReasonOrState) => {
    const reader = freshBareRemoteReader(remote, `resume-${expectedAction}`)
    try {
      const r1 = resumePostIntegration(reader.dir, id, { transport })
      const r2 = resumePostIntegration(reader.dir, id, { transport })
      for (const r of [r1, r2]) {
        assert.equal(r.action, expectedAction)
        assert.equal(r.merged, false)
        assert.equal(r.closed, false)
        assert.equal(r.remoteTrunkAfter, r.remoteTrunkBefore)
        assert.equal(r.mergeCountAfter, r.mergeCountBefore)
        assert.equal(r.evaluation.ok ? r.evaluation.state : r.evaluation.reason, expectedReasonOrState)
      }
      return r1
    } finally { reader.cleanup() }
  }

  // Positive 1: manual-git non-circular journal inside merge commit + unrelated later trunk commit.
  {
    const { repo, candidate } = setupBase('post-pos-manual-git')
    try {
      const { trunkBefore, mergeSha } = mergeManualGit(repo, (tb) => ({
        id,
        transport: 'manual-git',
        subjectCommit: candidate,
        trunkBefore: tb,
        mode: 'simulated'
      }))
      const r = assertFreshResumeUnchanged(repo.remote, 'manual-git', 'ready-to-close', 'complete')
      assert.equal(r.evaluation.integrationCommit, mergeSha)
      assert.equal(r.evaluation.trunkBefore, trunkBefore)
      assert.equal(r.evaluation.closureReady, true)
      assert.equal(r.mergeCountAfter, 1)

      commitTrunk(repo, 'docs/other.md', '# Unrelated\n', 'unrelated trunk commit')
      const afterUnrelated = assertFreshResumeUnchanged(repo.remote, 'manual-git', 'ready-to-close', 'complete')
      assert.equal(afterUnrelated.evaluation.integrationCommit, mergeSha)
      assert.equal(afterUnrelated.mergeCountAfter, 1)
    } finally { repo.cleanup() }
  }

  // Positive 2: manual-git distinguishing integrated-journal-committed, deferred-observation-pending, and distributed.
  {
    const { repo, candidate } = setupBase('post-pos-manual-dist-obs')
    try {
      const { mergeSha } = mergeManualGit(repo, (tb) => ({
        id,
        transport: 'manual-git',
        subjectCommit: candidate,
        trunkBefore: tb,
        distributionRequired: true,
        deferredObservationRequired: true,
        mode: 'simulated'
      }))
      assertFreshResumeUnchanged(repo.remote, 'manual-git', 'wait-distribution', 'integrated-journal-committed')

      commitTrunk(repo, `${basePath}/observations/DIST-01.json`, `${JSON.stringify({
        kind: 'distribution',
        id,
        candidate,
        integrationCommit: mergeSha,
        target: 'simulated-channel',
        status: 'distributed',
        mode: 'simulated'
      }, null, 2)}\n`, `${id}: record distribution`)
      const waiting = assertFreshResumeUnchanged(repo.remote, 'manual-git', 'wait-observation', 'deferred-observation-pending')
      assert.equal(waiting.evaluation.distributed, true)
      assert.equal(waiting.evaluation.observation, 'pending')
      assert.equal(waiting.evaluation.closureReady, false)

      commitTrunk(repo, `${basePath}/observations/OBS-01.json`, `${JSON.stringify({
        kind: 'observation',
        id,
        candidate,
        integrationCommit: mergeSha,
        status: 'completed',
        mode: 'simulated'
      }, null, 2)}\n`, `${id}: complete deferred observation`)
      const done = assertFreshResumeUnchanged(repo.remote, 'manual-git', 'ready-to-close', 'distributed')
      assert.equal(done.evaluation.distributed, true)
      assert.equal(done.evaluation.observation, 'completed')
      assert.equal(done.evaluation.closureReady, true)
      assert.equal(done.mergeCountAfter, 1)
    } finally { repo.cleanup() }
  }

  // Positive 3: simulated pull-request (journal-pending -> repeated resume -> journal committed -> unrelated trunk commit).
  {
    const { repo, scopeDigest, candidate } = setupBase('post-pos-pr')
    try {
      const integrationCommit = approveAndMergePr(repo, candidate, scopeDigest)
      const pending = assertFreshResumeUnchanged(repo.remote, 'pull-request', 'journal-required', 'integrated-journal-pending')
      assert.equal(pending.evaluation.integrated, true)
      assert.equal(pending.evaluation.journalCommitted, false)
      assert.equal(pending.mergeCountAfter, 1)

      commitTrunk(repo, journalPath, `${JSON.stringify({
        id,
        transport: 'pull-request',
        subjectCommit: candidate,
        integrationCommit,
        mode: 'simulated'
      }, null, 2)}\n`, `${id}: commit PR journal`)
      const ok = assertFreshResumeUnchanged(repo.remote, 'pull-request', 'ready-to-close', 'complete')
      assert.equal(ok.evaluation.journalCommitted, true)
      assert.equal(ok.evaluation.closureReady, true)
      assert.equal(ok.mergeCountAfter, 1)

      commitTrunk(repo, 'docs/later.md', '# Later unrelated\n', 'later unrelated trunk work')
      assertFreshResumeUnchanged(repo.remote, 'pull-request', 'ready-to-close', 'complete')
    } finally { repo.cleanup() }
  }

  // Positive 4: simulated pull-request deferred observation pending -> completed.
  {
    const { repo, scopeDigest, candidate } = setupBase('post-pos-pr-obs')
    try {
      const integrationCommit = approveAndMergePr(repo, candidate, scopeDigest)
      commitTrunk(repo, journalPath, `${JSON.stringify({
        id,
        transport: 'pull-request',
        subjectCommit: candidate,
        integrationCommit,
        deferredObservationRequired: true,
        mode: 'simulated'
      }, null, 2)}\n`, `${id}: commit PR journal requiring observation`)
      commitTrunk(repo, `${basePath}/observations/OBS-01.json`, `${JSON.stringify({
        kind: 'observation',
        id,
        candidate,
        integrationCommit,
        status: 'pending',
        mode: 'simulated'
      }, null, 2)}\n`, `${id}: observation pending`)
      assertFreshResumeUnchanged(repo.remote, 'pull-request', 'wait-observation', 'deferred-observation-pending')

      commitTrunk(repo, `${basePath}/observations/OBS-02.json`, `${JSON.stringify({
        kind: 'observation',
        id,
        candidate,
        integrationCommit,
        status: 'completed',
        mode: 'simulated'
      }, null, 2)}\n`, `${id}: observation completed`)
      const done = assertFreshResumeUnchanged(repo.remote, 'pull-request', 'ready-to-close', 'complete')
      assert.equal(done.evaluation.observation, 'completed')
      assert.equal(done.mergeCountAfter, 1)
    } finally { repo.cleanup() }
  }

  // Negative 1: not-integrated candidate.
  {
    const { repo } = setupBase('post-neg-not-integrated')
    try {
      assertFreshResumeUnchanged(repo.remote, 'pull-request', 'not-integrated', 'not-integrated')
    } finally { repo.cleanup() }
  }

  // Negative 2: invalid transport.
  {
    const { repo } = setupBase('post-neg-invalid-transport')
    try {
      assertFreshResumeUnchanged(repo.remote, 'ftp', 'halt', 'invalid-transport')
    } finally { repo.cleanup() }
  }

  // Negatives 3-5: manual-git journal errors (separate commit, wrong trunkBefore, circular integrationCommit).
  for (const [label, expected, makeJournal, afterMerge] of [
    ['post-neg-manual-separate', 'journal-not-in-merge', () => null, (repo, candidate, tb) => {
      commitTrunk(repo, journalPath, `${JSON.stringify({ id, transport: 'manual-git', subjectCommit: candidate, trunkBefore: tb, mode: 'simulated' }, null, 2)}\n`, `${id}: late journal`)
    }],
    ['post-neg-manual-trunk-before', 'journal-trunk-before-mismatch', (candidate) => ({ id, transport: 'manual-git', subjectCommit: candidate, trunkBefore: '0'.repeat(40), mode: 'simulated' }), null],
    ['post-neg-manual-circular', 'journal-circular-integration-commit', (candidate, tb) => ({ id, transport: 'manual-git', subjectCommit: candidate, trunkBefore: tb, integrationCommit: '1'.repeat(40), mode: 'simulated' }), null]
  ]) {
    const { repo, candidate } = setupBase(label)
    try {
      const { trunkBefore } = mergeManualGit(repo, (tb) => makeJournal(candidate, tb))
      if (afterMerge) {
        assertFreshResumeUnchanged(repo.remote, 'manual-git', 'halt', expected)
        afterMerge(repo, candidate, trunkBefore)
      }
      assertFreshResumeUnchanged(repo.remote, 'manual-git', 'halt', expected)
    } finally { repo.cleanup() }
  }

  // Negatives 6-11: pull-request journal errors (wrong integrationCommit, transport, candidate, altered, deleted, corrupt).
  for (const [label, expected, mutate] of [
    ['post-neg-pr-wrong-integration', 'journal-integration-commit-mismatch', (repo, candidate) => {
      commitTrunk(repo, journalPath, `${JSON.stringify({ id, transport: 'pull-request', subjectCommit: candidate, integrationCommit: '0'.repeat(40), mode: 'simulated' }, null, 2)}\n`, `${id}: wrong integration`)
    }],
    ['post-neg-pr-wrong-transport', 'journal-transport-mismatch', (repo, candidate, ic) => {
      commitTrunk(repo, journalPath, `${JSON.stringify({ id, transport: 'manual-git', subjectCommit: candidate, integrationCommit: ic, mode: 'simulated' }, null, 2)}\n`, `${id}: wrong transport`)
    }],
    ['post-neg-pr-wrong-candidate', 'journal-candidate-mismatch', (repo, _candidate, ic) => {
      commitTrunk(repo, journalPath, `${JSON.stringify({ id, transport: 'pull-request', subjectCommit: '0'.repeat(40), integrationCommit: ic, mode: 'simulated' }, null, 2)}\n`, `${id}: wrong candidate`)
    }],
    ['post-neg-pr-altered', 'journal-altered', (repo, candidate, ic) => {
      commitTrunk(repo, journalPath, `${JSON.stringify({ id, transport: 'pull-request', subjectCommit: candidate, integrationCommit: ic, mode: 'simulated' }, null, 2)}\n`, `${id}: commit journal`)
      commitTrunk(repo, journalPath, `${JSON.stringify({ id, transport: 'pull-request', subjectCommit: candidate, integrationCommit: ic, mode: 'tampered' }, null, 2)}\n`, `${id}: tamper journal`)
    }],
    ['post-neg-pr-deleted', 'journal-deleted', (repo, candidate, ic) => {
      commitTrunk(repo, journalPath, `${JSON.stringify({ id, transport: 'pull-request', subjectCommit: candidate, integrationCommit: ic, mode: 'simulated' }, null, 2)}\n`, `${id}: commit journal`)
      git(repo.dir, 'checkout', '-q', 'main')
      git(repo.dir, 'rm', '-q', journalPath)
      git(repo.dir, 'commit', '-qm', `${id}: delete journal`)
      git(repo.dir, 'push', '-q', 'origin', 'main')
    }],
    ['post-neg-pr-corrupt', 'journal-unreadable', (repo) => {
      commitTrunk(repo, journalPath, '{broken json', `${id}: corrupt journal`)
    }]
  ]) {
    const { repo, scopeDigest, candidate } = setupBase(label)
    try {
      const ic = approveAndMergePr(repo, candidate, scopeDigest)
      mutate(repo, candidate, ic)
      assertFreshResumeUnchanged(repo.remote, 'pull-request', 'halt', expected)
    } finally { repo.cleanup() }
  }

  // Negative 12: silent product edit during merge commit -> landed-content-mismatch.
  {
    const { repo } = setupBase('post-neg-landed-edit')
    try {
      git(repo.dir, 'checkout', '-q', '-B', 'main', 'origin/main')
      git(repo.dir, 'merge', '-q', '--no-ff', '--no-commit', `origin/${branch}`)
      write(repo.dir, 'src/clamp.js', `${FIXED_CLAMP_JS}// silent edit during merge\n`)
      git(repo.dir, 'add', 'src/clamp.js')
      git(repo.dir, 'commit', '-qm', `Integrate ${id} with silent edit`)
      git(repo.dir, 'push', '-q', 'origin', 'main')
      assertFreshResumeUnchanged(repo.remote, 'pull-request', 'halt', 'landed-content-mismatch')
    } finally { repo.cleanup() }
  }

  // Negative 13: pull-request journal committed inside merge commit -> landed-content-mismatch (merge-tree refuses extra file in PR merge).
  {
    const { repo, candidate } = setupBase('post-neg-pr-journal-in-merge')
    try {
      mergeManualGit(repo, () => ({ id, transport: 'pull-request', subjectCommit: candidate, integrationCommit: '0'.repeat(40), mode: 'simulated' }))
      assertFreshResumeUnchanged(repo.remote, 'pull-request', 'halt', 'landed-content-mismatch')
    } finally { repo.cleanup() }
  }

  // Negatives 14-18: observation evidence errors (wrong candidate, wrong integrationCommit, invalid status, altered, before distribution).
  for (const [label, expected, writeObs, distributionRequired = false] of [
    ['post-neg-obs-candidate', 'observation-candidate-mismatch', (repo, _candidate, ic) => {
      commitTrunk(repo, `${basePath}/observations/OBS-01.json`, `${JSON.stringify({ kind: 'observation', id, candidate: '0'.repeat(40), integrationCommit: ic, status: 'completed', mode: 'simulated' }, null, 2)}\n`, `${id}: obs wrong candidate`)
    }],
    ['post-neg-obs-integration', 'observation-integration-mismatch', (repo, candidate) => {
      commitTrunk(repo, `${basePath}/observations/OBS-01.json`, `${JSON.stringify({ kind: 'observation', id, candidate, integrationCommit: '0'.repeat(40), status: 'completed', mode: 'simulated' }, null, 2)}\n`, `${id}: obs wrong integration`)
    }],
    ['post-neg-obs-status', 'observation-evidence-invalid', (repo, candidate, ic) => {
      commitTrunk(repo, `${basePath}/observations/OBS-01.json`, `${JSON.stringify({ kind: 'observation', id, candidate, integrationCommit: ic, status: 'done-maybe', mode: 'simulated' }, null, 2)}\n`, `${id}: obs invalid status`)
    }],
    ['post-neg-obs-altered', 'observation-inaccessible', (repo, candidate, ic) => {
      commitTrunk(repo, `${basePath}/observations/OBS-01.json`, `${JSON.stringify({ kind: 'observation', id, candidate, integrationCommit: ic, status: 'pending', mode: 'simulated' }, null, 2)}\n`, `${id}: obs pending`)
      commitTrunk(repo, `${basePath}/observations/OBS-01.json`, `${JSON.stringify({ kind: 'observation', id, candidate, integrationCommit: ic, status: 'completed', mode: 'simulated' }, null, 2)}\n`, `${id}: obs overwrite`)
    }],
    ['post-neg-obs-before-dist', 'observation-order-invalid', (repo, candidate, ic) => {
      commitTrunk(repo, `${basePath}/observations/OBS-01.json`, `${JSON.stringify({ kind: 'observation', id, candidate, integrationCommit: ic, status: 'completed', mode: 'simulated' }, null, 2)}\n`, `${id}: obs before dist`)
    }, true]
  ]) {
    const { repo, scopeDigest, candidate } = setupBase(label)
    try {
      const ic = approveAndMergePr(repo, candidate, scopeDigest)
      commitTrunk(repo, journalPath, `${JSON.stringify({ id, transport: 'pull-request', subjectCommit: candidate, integrationCommit: ic, distributionRequired, deferredObservationRequired: true, mode: 'simulated' }, null, 2)}\n`, `${id}: commit PR journal`)
      writeObs(repo, candidate, ic)
      assertFreshResumeUnchanged(repo.remote, 'pull-request', 'halt', expected)
    } finally { repo.cleanup() }
  }

  // Positive 5 (S12): manual-git remains integrated and waiting after remote path branch deletion.
  {
    const { repo, candidate } = setupBase('post-pos-deleted-branch-manual')
    try {
      mergeManualGit(repo, (tb) => ({
        id, transport: 'manual-git', subjectCommit: candidate, trunkBefore: tb, deferredObservationRequired: true, mode: 'simulated'
      }))
      git(repo.dir, 'push', '-q', 'origin', '--delete', branch)
      const res = assertFreshResumeUnchanged(repo.remote, 'manual-git', 'wait-observation', 'deferred-observation-pending')
      assert.equal(res.evaluation.integrated, true)
      assert.equal(res.evaluation.closureReady, false)
    } finally { repo.cleanup() }
  }

  // Positive 6 (S12): PR remains integrated after remote path branch deletion (both journal-pending and waiting).
  {
    const { repo, scopeDigest, candidate } = setupBase('post-pos-deleted-branch-pr')
    try {
      const ic = approveAndMergePr(repo, candidate, scopeDigest)
      git(repo.dir, 'push', '-q', 'origin', '--delete', branch)
      const pending = assertFreshResumeUnchanged(repo.remote, 'pull-request', 'journal-required', 'integrated-journal-pending')
      assert.equal(pending.evaluation.integrated, true)
      assert.equal(pending.evaluation.closureReady, false)

      commitTrunk(repo, journalPath, `${JSON.stringify({
        id, transport: 'pull-request', subjectCommit: candidate, integrationCommit: ic, deferredObservationRequired: true, mode: 'simulated'
      }, null, 2)}\n`, `${id}: commit PR journal after branch delete`)
      const waiting = assertFreshResumeUnchanged(repo.remote, 'pull-request', 'wait-observation', 'deferred-observation-pending')
      assert.equal(waiting.evaluation.integrated, true)
      assert.equal(waiting.evaluation.closureReady, false)
    } finally { repo.cleanup() }
  }

  // Positive 7 (S12): later unrelated note on mutable path branch does not lose integrated:true or wait state.
  {
    const { repo, scopeDigest, candidate } = setupBase('post-pos-moved-branch-pr')
    try {
      const ic = approveAndMergePr(repo, candidate, scopeDigest)
      commitTrunk(repo, journalPath, `${JSON.stringify({
        id, transport: 'pull-request', subjectCommit: candidate, integrationCommit: ic, deferredObservationRequired: true, mode: 'simulated'
      }, null, 2)}\n`, `${id}: commit PR journal`)
      git(repo.dir, 'checkout', '-q', branch)
      write(repo.dir, 'notes/post-merge.txt', 'Unrelated later branch note.\n')
      repo.commit('post-merge branch note', ['notes/post-merge.txt'])
      repo.push(['origin', branch])
      const waiting = assertFreshResumeUnchanged(repo.remote, 'pull-request', 'wait-observation', 'deferred-observation-pending')
      assert.equal(waiting.evaluation.integrated, true)
      assert.equal(waiting.evaluation.closureReady, false)
    } finally { repo.cleanup() }
  }

  // Negatives 19-22 (S12): non-boolean requirement flags fail closed in both transports.
  for (const [transport, flag] of [
    ['manual-git', 'deferredObservationRequired'],
    ['manual-git', 'distributionRequired'],
    ['pull-request', 'deferredObservationRequired'],
    ['pull-request', 'distributionRequired']
  ]) {
    const { repo, scopeDigest, candidate } = setupBase(`post-neg-nonbool-${transport}-${flag}`)
    try {
      if (transport === 'manual-git') {
        mergeManualGit(repo, (tb) => ({
          id, transport, subjectCommit: candidate, trunkBefore: tb, [flag]: 'true', mode: 'simulated'
        }))
      } else {
        const ic = approveAndMergePr(repo, candidate, scopeDigest)
        commitTrunk(repo, journalPath, `${JSON.stringify({
          id, transport, subjectCommit: candidate, integrationCommit: ic, [flag]: 'true', mode: 'simulated'
        }, null, 2)}\n`, `${id}: non-boolean ${flag}`)
      }
      const res = assertFreshResumeUnchanged(repo.remote, transport, 'halt', 'journal-evidence-invalid')
      assert.equal(res.evaluation.integrated, true)
      assert.equal(res.evaluation.closureReady, false)
    } finally { repo.cleanup() }
  }

  // Negatives 23-26 (S12): stripping state.json or VER-01.json separately at merge fails closed as landed-content-mismatch.
  for (const [transport, stripped] of [
    ['manual-git', `${basePath}/state.json`],
    ['manual-git', `${basePath}/reviews/VER-01.json`],
    ['pull-request', `${basePath}/state.json`],
    ['pull-request', `${basePath}/reviews/VER-01.json`]
  ]) {
    const { repo, candidate } = setupBase(`post-neg-strip-${transport}-${stripped.split('/').pop()}`)
    try {
      git(repo.dir, 'checkout', '-q', '-B', 'main', 'origin/main')
      const tb = git(repo.dir, 'rev-parse', 'HEAD')
      git(repo.dir, 'merge', '-q', '--no-ff', '--no-commit', `origin/${branch}`)
      git(repo.dir, 'rm', '-qf', stripped)
      if (transport === 'manual-git') {
        write(repo.dir, journalPath, `${JSON.stringify({ id, transport, subjectCommit: candidate, trunkBefore: tb, mode: 'simulated' }, null, 2)}\n`)
        git(repo.dir, 'add', journalPath)
      }
      git(repo.dir, 'commit', '-qm', `Integrate ${id} missing ${stripped}`)
      const ic = git(repo.dir, 'rev-parse', 'HEAD')
      git(repo.dir, 'push', '-q', 'origin', 'main')
      if (transport === 'pull-request') {
        commitTrunk(repo, journalPath, `${JSON.stringify({ id, transport, subjectCommit: candidate, integrationCommit: ic, mode: 'simulated' }, null, 2)}\n`, `${id}: PR journal`)
      }
      const res = assertFreshResumeUnchanged(repo.remote, transport, 'halt', 'landed-content-mismatch')
      assert.equal(res.evaluation.integrated, true)
      assert.equal(res.evaluation.closureReady, false)
    } finally { repo.cleanup() }
  }

  // Negative 27 (S12): deleting path branch BEFORE integration still fails closed with integrated:false (S09 guard preserved).
  {
    const { repo } = setupBase('post-neg-premerge-missing-branch')
    try {
      git(repo.dir, 'push', '-q', 'origin', '--delete', branch)
      const res = assertFreshResumeUnchanged(repo.remote, 'pull-request', 'halt', 'missing-state-evidence')
      assert.equal(res.evaluation.integrated, false)
      assert.equal(res.evaluation.closureReady, false)
    } finally { repo.cleanup() }
  }

  t.diagnostic(JSON.stringify({
    postIntegration: {
      positiveControls: 7,
      negativeControls: 27,
      transports: ['manual-git', 'pull-request(simulated)'],
      actors: 'scripted',
      liveGitHubPullRequest: 'unavailable',
      liveDeployments: 'unavailable'
    }
  }))
})

// ---------------------------------------------------------------------------
// S13: Protected-trunk closure variant comparison (DoD items 7 & 8)
// ---------------------------------------------------------------------------

/** Install a bare-remote pre-receive hook refusing non-merge pushes to main. */
function installPrOnlyTrunkHook(remoteDir) {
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

/** Negative test proving a direct non-merge push to refs/heads/main is refused. */
function assertDirectPushRejected(repo, relPath, content, label) {
  const beforeRemote = remoteRefSha(repo.dir)
  const prevHead = git(repo.dir, 'rev-parse', 'HEAD')
  git(repo.dir, 'checkout', '-q', '-B', 'tmp-direct-push', 'origin/main')
  write(repo.dir, relPath, content)
  git(repo.dir, 'add', relPath)
  git(repo.dir, 'commit', '-qm', `Direct push attempt (${label})`)
  const res = spawnSync('git', ['push', 'origin', 'HEAD:refs/heads/main'], {
    cwd: repo.dir,
    encoding: 'utf8',
    env: IDENTITY
  })
  assert.notEqual(res.status, 0, `${label}: direct push to protected main must fail`)
  assert.match(res.stderr ?? '', /protected-trunk: direct push to refs\/heads\/main refused/)
  assert.equal(remoteRefSha(repo.dir), beforeRemote, `${label}: remote main must stay unchanged after refused push`)
  git(repo.dir, 'checkout', '-q', prevHead)
  git(repo.dir, 'branch', '-q', '-D', 'tmp-direct-push')
}

/**
 * Extract genuine pinned `cairn-check.mjs` + `cairn-config.mjs` from git archive
 * without touching the target repo's working tree.
 */
function preparePinnedChecker(commit, label) {
  assert.equal(git(WORKSPACE, 'rev-parse', '--verify', commit), commit)
  const runnerDir = mkdtempSync(join(tmpdir(), `cairn-checker-${label}-`))
  const archive = execFileSync('git', ['archive', commit, '--', 'tools/cairn-check.mjs', 'tools/cairn-config.mjs'], {
    cwd: WORKSPACE,
    maxBuffer: 16 * 1024 * 1024
  })
  execFileSync('tar', ['-x', '-C', runnerDir], { input: archive })
  const cfgPath = join(runnerDir, 'tools/cairn-config.mjs')
  const orig = readFileSync(cfgPath, 'utf8')
  const needle = "export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..')"
  assert.ok(orig.includes(needle), `${label}: expected REPO export in tools/cairn-config.mjs`)
  writeFileSync(cfgPath, orig.replace(needle, 'export const REPO = resolve(process.env.TARGET_REPO_DIR)'))
  const cleanEnv = Object.fromEntries(
    Object.entries(IDENTITY).filter(([k]) => !k.startsWith('GITHUB_') && !k.startsWith('CAIRN_'))
  )
  return {
    commit,
    run(targetDir, ...args) {
      const res = spawnSync(process.execPath, [join(runnerDir, 'tools/cairn-check.mjs'), '--json', ...args], {
        cwd: targetDir,
        encoding: 'utf8',
        env: { ...cleanEnv, TARGET_REPO_DIR: targetDir }
      })
      const parsed = res.stdout ? JSON.parse(res.stdout) : { findings: [] }
      const blocking = (parsed.findings ?? []).filter((f) => f.level === 'blocking')
      return {
        ok: res.status === 0,
        exitCode: res.status,
        blocking: blocking.map((f) => f.rule),
        messages: blocking.map((f) => `${f.rule}: ${f.message}`)
      }
    },
    cleanup() {
      rmSync(runnerDir, { recursive: true, force: true })
    }
  }
}

test('protected-trunk closure variants (S13): PR evidence-only (1.2.0 refusal vs 42be70f admission) vs derived-from-merge on direct-push-rejecting bare remote', async (t) => {
  const checker120 = preparePinnedChecker(PINNED_120_COMMIT, '120')
  const checker42b = preparePinnedChecker(POST_020_COMMIT, '42b')
  const variantAControls = { positive: 0, negative: 0 }
  const variantBControls = { positive: 0, negative: 0 }

  try {
    // -----------------------------------------------------------------------
    // Variant A: protected evidence-only closure PR (1.2.0 vs post-020-host)
    // -----------------------------------------------------------------------
    const makeVariantARepo = async (label) => {
      const id = 'CP-PROT-021'
      const branch = 'path/cp-prot-021'
      const regBranch = 'register/cp-prot-021'
      const closeBranch = 'close/cp-prot-021'
      const rec = `project/coding-paths/${id}/index.md`
      const step = `project/coding-paths/${id}/steps/S01.md`
      const journal = `project/log/${TODAY}-${id.toLowerCase()}.md`
      const repo = createRepo(`s13-a-${label}`)
      git(repo.dir, 'init', '-q', '-b', 'main')
      await installPinnedKit(repo.dir, { commit: POST_020_COMMIT, release: POST_020_RELEASE })
      write(repo.dir, 'docs/modules/application.md', '# Application\n\nClamp helper.\n')
      repo.commit('Initial baseline and post-020 kit', ['.'], { count: false })
      repo.initRemote()
      const base = seedProduct(repo)
      const kitBase = git(repo.dir, 'rev-parse', 'HEAD')
      installPrOnlyTrunkHook(repo.remote)
      // Negative test: direct push of a plain commit to protected main is refused.
      assertDirectPushRejected(repo, 'direct-probe.txt', 'must be refused\n', `variantA-${label}-probe`)

      // Non-bypass opening via metadata-only register/* merge onto main.
      git(repo.dir, 'checkout', '-q', '-b', regBranch, kitBase)
      write(repo.dir, rec, pathRecord({ id, branch, base: kitBase, digest: `sha256:${'0'.repeat(64)}` }))
      write(repo.dir, rec, pathRecord({ id, branch, base: kitBase, digest: digestOf(repo, rec) }))
      runTool(repo, 'tools/cairn-active.mjs')
      repo.commit(`Register ${id}`, [rec, 'project/coding-paths/ACTIVE.md'])
      repo.push(['origin', regBranch])
      git(repo.dir, 'checkout', '-q', 'main')
      const regMerge = repo.mergeNoFf(regBranch, `Merge ${regBranch}`, { isTrunk: true })
      repo.push(['origin', 'main'])

      // Implementation on path/* branch with failing-before / passing-after clamp test.
      git(repo.dir, 'checkout', '-q', '-b', branch, regMerge)
      assert.equal(runProductTest(repo.dir).ok, false, 'product test must fail before fix')
      write(repo.dir, 'src/clamp.js', FIXED_CLAMP_JS)
      write(repo.dir, 'docs/modules/application.md', '# Application\n\nClamp preserves inclusive max.\n')
      write(repo.dir, step, stepRecord(id))
      const digest = digestOf(repo, rec)
      write(repo.dir, rec, pathRecord({ id, branch, base: kitBase, digest, stepLinked: true }))
      const candidate = repo.commit(`${id} S01: fix clamp upper bound`, ['src/clamp.js', 'docs/modules/application.md', rec, step])
      assert.equal(runProductTest(repo.dir).ok, true, 'product test must pass after fix')
      write(repo.dir, rec, pathRecord({ id, branch, base: kitBase, digest, status: 'ready', subject: candidate, stepLinked: true }))
      runTool(repo, 'tools/cairn-active.mjs')
      repo.commit(`Ready ${id} candidate ${candidate.slice(0, 7)}`, [rec, 'project/coding-paths/ACTIVE.md'])
      repo.push(['origin', branch])
      git(repo.dir, 'checkout', '-q', 'main')
      const merged = repo.mergeNoFf(branch, `Merge ${branch}`, { isTrunk: true })
      repo.push(['origin', 'main'])

      return { repo, id, branch, closeBranch, rec, step, journal, base: kitBase, digest, candidate, merged, seedBase: base }
    }

    const makeIsolatedClose = (ctx, mutate = null) => {
      const { repo, id, branch, closeBranch, rec, journal, base, digest, candidate, merged } = ctx
      git(repo.dir, 'checkout', '-q', '-b', closeBranch, merged)
      const doneText = pathRecord({ id, branch, base, digest, status: 'done', subject: candidate, stepLinked: true })
        .replace('  resolution: null', '  resolution: completed')
      write(repo.dir, rec, doneText)
      write(repo.dir, journal, journalEntry({ id, subject: candidate, merged }))
      runTool(repo, 'tools/cairn-active.mjs')
      if (mutate) mutate(ctx)
      const touched = git(repo.dir, 'status', '--porcelain', '-uall').split('\n').filter(Boolean).map((l) => l.replace(/^\s*\S+\s+/, ''))
      const closeCommit = repo.commit(`Close ${id} candidate ${candidate.slice(0, 7)}`, touched)
      repo.push(['origin', closeBranch])
      return closeCommit
    }

    // Variant A: build base state up to integration merge M once, then clone for A1–A6.
    const ctxABase = await makeVariantARepo('base')
    const cloneVariantA = (label) => {
      const dir = mkdtempSync(join(tmpdir(), `cairn-cycle-s13-a-${label}-`))
      const remote = `${dir}.git`
      execFileSync('git', ['clone', '--quiet', '--bare', ctxABase.repo.remote, remote], { env: IDENTITY })
      execFileSync('git', ['clone', '--quiet', '--branch', 'main', `file://${remote}`, dir], { env: IDENTITY })
      installPrOnlyTrunkHook(remote)
      const repo = {
        dir, remote, metrics: { commits: 0, remoteContentPushes: 0, remoteBranchDeletes: 0, trunkWrites: 0, authoredArtifactSet: new Set(), protocolEvents: [] },
        cleanup: () => { rmSync(dir, { recursive: true, force: true }); rmSync(remote, { recursive: true, force: true }) },
        commit: (msg, paths) => { git(dir, 'add', ...paths); git(dir, 'commit', '-qm', msg); return git(dir, 'rev-parse', 'HEAD') },
        mergeNoFf: (b, msg) => { git(dir, 'merge', '-q', '--no-ff', '-m', msg, b); return git(dir, 'rev-parse', 'HEAD') },
        push: (args) => git(dir, 'push', '-q', ...args),
        event: () => {}
      }
      return { ...ctxABase, repo }
    }
    let variantAMetrics
    let v120Verdict
    let v42bVerdict
    try {
      // Negative test: direct push of plain closure commit to protected main is refused.
      assertDirectPushRejected(ctxABase.repo, ctxABase.journal, 'plain closure refused\n', 'variantA-direct-done')

      const ctxA = cloneVariantA('main')
      ctxA.repo.metrics = {
        commits: ctxABase.repo.metrics.commits,
        remoteContentPushes: ctxABase.repo.metrics.remoteContentPushes,
        remoteBranchDeletes: ctxABase.repo.metrics.remoteBranchDeletes,
        trunkWrites: ctxABase.repo.metrics.trunkWrites,
        authoredArtifactSet: new Set(ctxABase.repo.metrics.authoredArtifactSet),
        protocolEvents: []
      }
      try {
        const closeCommit = makeIsolatedClose(ctxA)
        ctxA.repo.metrics.commits += 1
        ctxA.repo.metrics.remoteContentPushes += 1
        ctxA.repo.metrics.authoredArtifactSet.add(ctxA.journal)
        git(ctxA.repo.dir, 'checkout', '-q', 'main')
        const closureMerge = ctxA.repo.mergeNoFf(ctxA.closeBranch, `Merge ${ctxA.closeBranch}`)
        ctxA.repo.metrics.commits += 1
        ctxA.repo.metrics.trunkWrites += 1
        ctxA.repo.push(['origin', 'main'])
        ctxA.repo.metrics.remoteContentPushes += 1

        // Run BOTH genuine pinned checkers against the exact same landed commit and base.
        v120Verdict = checker120.run(ctxA.repo.dir, '--branch', 'main', '--base', ctxA.merged)
        v42bVerdict = checker42b.run(ctxA.repo.dir, '--branch', 'main', '--base', ctxA.merged)

        assert.equal(v120Verdict.ok, false, 'pinned 1.2.0 must refuse pull-request closure merge carrying done')
        assert.ok(v120Verdict.blocking.includes('acceptance'), `expected 1.2.0 acceptance refusal, got: ${v120Verdict.messages.join('; ')}`)
        assert.equal(v42bVerdict.ok, true, `post-020 host 42be70f must admit faithful closure merge, got: ${v42bVerdict.messages.join('; ')}`)
        variantAControls.positive += 1

        // Fresh bare-remote concordance check (no path branch/worktree needed).
        const reader = freshBareRemoteReader(ctxA.repo.remote, 's13-fresh-a')
        try {
          git(reader.dir, 'fetch', '--prune', '-q', 'origin', 'refs/heads/*:refs/remotes/origin/*')
          assert.equal(git(reader.dir, 'rev-parse', 'origin/main'), closureMerge)
          assert.equal(git(reader.dir, 'rev-parse', 'origin/main^1'), ctxA.merged)
          assert.equal(git(reader.dir, 'rev-parse', 'origin/main^2'), closeCommit)
          assert.equal(git(reader.dir, 'rev-parse', `${closureMerge}^{tree}`), git(reader.dir, 'rev-parse', `${closeCommit}^{tree}`))
          assert.equal(isAncestor(reader.dir, ctxA.candidate, ctxA.merged), true)
          assert.equal(git(reader.dir, 'show', 'origin/main:project/coding-paths/ACTIVE.md').includes(ctxA.id), false)
        } finally {
          reader.cleanup()
        }

        variantAMetrics = {
          commits: ctxA.repo.metrics.commits,
          remoteContentPushes: ctxA.repo.metrics.remoteContentPushes,
          remoteBranchDeletes: ctxA.repo.metrics.remoteBranchDeletes,
          trunkWrites: ctxA.repo.metrics.trunkWrites,
          authoredArtifacts: ctxA.repo.metrics.authoredArtifactSet.size
        }
        assert.deepEqual(variantAMetrics, { commits: 7, remoteContentPushes: 6, remoteBranchDeletes: 0, trunkWrites: 3, authoredArtifacts: 4 })
      } finally { ctxA.repo.cleanup() }

      // Adverse A1–A6 on cloned base state (single-variable mutations).
      const checkVariantAAdverse = (label, expectedRule, fn) => {
        const c = cloneVariantA(label)
        try {
          const baseRef = fn(c) ?? c.merged
          const v = checker42b.run(c.repo.dir, '--branch', 'main', '--base', baseRef)
          assert.equal(v.ok, false, `${label}: expected refusal`)
          assert.ok(v.blocking.includes(expectedRule), `${label}: expected ${expectedRule}, got: ${v.messages.join('; ')}`)
          variantAControls.negative += 1
        } finally { c.repo.cleanup() }
      }

      checkVariantAAdverse('hidden-prod', 'acceptance', (c) => {
        makeIsolatedClose(c, (x) => { write(x.repo.dir, 'src/clamp.js', SEED_CLAMP_JS) })
        git(c.repo.dir, 'checkout', '-q', 'main')
        c.repo.mergeNoFf(c.closeBranch, `Merge ${c.closeBranch}`)
      })
      checkVariantAAdverse('absent-cand', 'journal-entry', (c) => {
        makeIsolatedClose(c, (x) => { write(x.repo.dir, x.journal, journalEntry({ id: x.id, subject: x.seedBase, merged: x.merged })) })
        git(c.repo.dir, 'checkout', '-q', 'main')
        c.repo.mergeNoFf(c.closeBranch, `Merge ${c.closeBranch}`)
      })
      checkVariantAAdverse('withdrawn', 'acceptance', (c) => {
        git(c.repo.dir, 'checkout', '-q', '-b', 'withdraw-ready', c.merged)
        write(c.repo.dir, c.rec, pathRecord({
          id: c.id, branch: c.branch, base: c.base, digest: c.digest, status: 'running', subject: c.candidate, stepLinked: true
        }))
        runTool(c.repo, 'tools/cairn-active.mjs')
        c.repo.commit('Withdraw ready', [c.rec, 'project/coding-paths/ACTIVE.md'])
        git(c.repo.dir, 'checkout', '-q', 'main')
        const withdrawnBase = c.repo.mergeNoFf('withdraw-ready', 'Merge withdrawal')
        c.merged = withdrawnBase
        makeIsolatedClose(c)
        git(c.repo.dir, 'checkout', '-q', 'main')
        c.repo.mergeNoFf(c.closeBranch, `Merge ${c.closeBranch}`)
        return withdrawnBase
      })
      checkVariantAAdverse('tree-tamper', 'acceptance', (c) => {
        makeIsolatedClose(c)
        git(c.repo.dir, 'checkout', '-q', 'main')
        git(c.repo.dir, 'merge', '-q', '--no-ff', '--no-commit', c.closeBranch)
        write(c.repo.dir, 'docs/modules/application.md', '# Application\n\nSilent merge-time edit.\n')
        git(c.repo.dir, 'add', 'docs/modules/application.md')
        git(c.repo.dir, 'commit', '-qm', 'Tampered closure merge')
      })
      checkVariantAAdverse('writer-tamper', 'acceptance', (c) => {
        makeIsolatedClose(c, (x) => {
          const tampered = pathRecord({ id: x.id, branch: x.branch, base: x.base, digest: x.digest, status: 'done', subject: x.candidate, stepLinked: true })
            .replace('  resolution: null', '  resolution: completed')
            .replace('  assigned_writer: cycle-author', '  assigned_writer: other-writer')
          write(x.repo.dir, x.rec, tampered)
        })
        git(c.repo.dir, 'checkout', '-q', 'main')
        c.repo.mergeNoFf(c.closeBranch, `Merge ${c.closeBranch}`)
      })
      checkVariantAAdverse('journal-ic-mismatch', 'journal-entry', (c) => {
        makeIsolatedClose(c, (x) => { write(x.repo.dir, x.journal, journalEntry({ id: x.id, subject: x.candidate, merged: x.base })) })
        git(c.repo.dir, 'checkout', '-q', 'main')
        c.repo.mergeNoFf(c.closeBranch, `Merge ${c.closeBranch}`)
      })
    } finally { ctxABase.repo.cleanup() }

    // -----------------------------------------------------------------------
    // Variant B: closure derived from integration merge + durable evidence
    //            (hook installed BEFORE opening; every push/commit counted)
    // -----------------------------------------------------------------------
    const idB = 'CP-S13-B01'
    const branchB = 'path/cp-s13-b01'
    const basePathB = `project/coding-paths/${idB}`
    const journalPathB = `project/log/${idB}.json`
    const setupB = (label, { omitReview = false, extraBranchFile = null } = {}) => {
      const repo = createRepo(`s13-b-${label}`)
      git(repo.dir, 'init', '-q', '-b', 'main')
      write(repo.dir, 'docs/modules/application.md', '# Application\n\nClamp helper.\n')
      repo.commit('Initial baseline', ['docs/modules/application.md'], { count: false })
      repo.initRemote()
      const base = seedProduct(repo)
      installPrOnlyTrunkHook(repo.remote)
      assertDirectPushRejected(repo, 'opening-probe.txt', 'must be refused\n', `variantB-${label}-opening-probe`)

      // Non-bypass opening via register/* merge onto protected main.
      const regBranch = `register/${idB.toLowerCase()}`
      const scopeText = `${idB}: fix clamp inclusive max and update docs/modules/application.md`
      const scopeDigest = sha256(scopeText)
      git(repo.dir, 'checkout', '-q', '-b', regBranch, base)
      write(repo.dir, `${basePathB}/opening.json`, `${JSON.stringify({
        id: idB, base, mode: 'implementation', acceptedBy: 'cycle-owner', scopeText, scopeDigest, writes: ['src/clamp.js', 'docs/modules/application.md'], authorizesIntegration: false
      }, null, 2)}\n`)
      repo.commit(`${idB}: open via register branch`, [`${basePathB}/opening.json`])
      repo.push(['origin', regBranch])
      git(repo.dir, 'checkout', '-q', 'main')
      const regMerge = repo.mergeNoFf(regBranch, `Merge ${regBranch}`, { isTrunk: true })
      repo.push(['origin', 'main'])

      // Implementation on path/* branch matching Variant A (src/clamp.js + docs/modules/application.md).
      git(repo.dir, 'checkout', '-q', '-b', branchB, regMerge)
      assert.equal(runProductTest(repo.dir).ok, false, 'product test must fail before fix')
      write(repo.dir, 'src/clamp.js', FIXED_CLAMP_JS)
      write(repo.dir, 'docs/modules/application.md', '# Application\n\nClamp preserves inclusive max.\n')
      const candidateFiles = ['src/clamp.js', 'docs/modules/application.md']
      if (extraBranchFile) {
        write(repo.dir, extraBranchFile.path, extraBranchFile.content)
        candidateFiles.push(extraBranchFile.path)
      }
      const candidate = repo.commit(`${idB}: fix clamp`, candidateFiles)
      const after = runProductTest(repo.dir)
      assert.equal(after.ok, true, 'product test must pass after fix')
      write(repo.dir, `${basePathB}/state.json`, `${JSON.stringify({
        id: idB, candidate, checks: { command: 'node --test src/clamp.test.mjs', ok: true, exitCode: after.exitCode, output: after.output.trim(), candidate }
      }, null, 2)}\n`)
      repo.commit(`${idB}: publish state`, [`${basePathB}/state.json`])
      if (!omitReview) {
        const diffDigest = computeDiffDigest(repo.dir, base, candidate, basePathB)
        write(repo.dir, `${basePathB}/reviews/REQ-01.json`, `${JSON.stringify({
          kind: 'request', requestId: 'REQ-01', status: 'in-flight', candidate, diffDigest, author: 'cycle-author', reviewer: 'independent-reviewer', mode: 'scripted'
        }, null, 2)}\n`)
        repo.commit(`${idB}: request independent review REQ-01`, [`${basePathB}/reviews/REQ-01.json`])
        write(repo.dir, `${basePathB}/reviews/VER-01.json`, `${JSON.stringify({
          kind: 'verdict', requestId: 'REQ-01', candidate, diffDigest, author: 'cycle-author', reviewer: 'independent-reviewer', verdict: 'clean', mode: 'scripted'
        }, null, 2)}\n`)
        repo.commit(`${idB}: record clean verdict`, [`${basePathB}/reviews/VER-01.json`])
      }
      repo.push(['-u', 'origin', branchB])
      git(repo.dir, 'checkout', '-q', 'main')
      return { repo, base, scopeDigest, candidate }
    }
    const publishDelegationViaMerge = (repo, { id: delId = 'DEL-01', candidate, scopeDigest, validity = 'valid', authorizedEffects = ['merge'] }) => {
      const dBranch = `delegation/${idB.toLowerCase()}-${delId.toLowerCase()}`
      const rel = `${basePathB}/approvals/${delId}.json`
      git(repo.dir, 'checkout', '-q', '-b', dBranch, 'origin/main')
      write(repo.dir, rel, `${JSON.stringify({
        kind: 'delegation',
        id: delId,
        issuedBy: 'cycle-owner',
        candidate,
        scopeDigest,
        validity,
        authorizedEffects,
        mode: 'scripted'
      }, null, 2)}\n`)
      repo.commit(`${idB}: ${delId} (${validity})`, [rel])
      repo.push(['origin', dBranch])
      git(repo.dir, 'checkout', '-q', '-B', 'main', 'origin/main')
      repo.mergeNoFf(dBranch, `Merge ${dBranch}`, { isTrunk: true })
      repo.push(['origin', 'main'])
    }

    // Main Variant B (pull-request on PR-only trunk): direct plain journal push is refused,
    // so durable journal lands via a --no-ff merge commit (no separate `done` closure PR).
    let variantBPrMetrics
    {
      const { repo, scopeDigest, candidate } = setupB('pr-main')
      try {
        assertDirectPushRejected(repo, journalPathB, '{}\n', 'variantB-pr-direct-journal')
        publishDelegationViaMerge(repo, { candidate, scopeDigest })
        const integ = executeDelegatedIntegration(repo, idB, { requestedEffects: ['merge'] })
        assert.equal(integ.integrated, true, `expected delegated integration to succeed, got: ${integ.reason}`)
        repo.metrics.commits += 1
        repo.metrics.trunkWrites += 1
        repo.metrics.remoteContentPushes += 1
        const ic = remoteRefSha(repo.dir)
        // Land PR journal via non-bypass --no-ff merge commit.
        const jBranch = `journal/${idB.toLowerCase()}`
        git(repo.dir, 'checkout', '-q', '-b', jBranch, 'origin/main')
        write(repo.dir, journalPathB, `${JSON.stringify({
          id: idB, transport: 'pull-request', subjectCommit: candidate, integrationCommit: ic, mode: 'simulated'
        }, null, 2)}\n`)
        repo.commit(`${idB}: PR journal`, [journalPathB])
        repo.push(['origin', jBranch])
        git(repo.dir, 'checkout', '-q', '-B', 'main', 'origin/main')
        repo.mergeNoFf(jBranch, `Merge ${jBranch}`, { isTrunk: true })
        repo.push(['origin', 'main'])

        const reader = freshBareRemoteReader(repo.remote, 's13-b-pr-reader')
        try {
          const { evaluation: ev } = resumePostIntegration(reader.dir, idB, { transport: 'pull-request' })
          assert.equal(ev.ok, true, `derived closure must succeed, got: ${ev.reason}`)
          assert.equal(ev.state, 'complete')
          assert.equal(ev.integrated, true)
          assert.equal(ev.journalCommitted, true)
          assert.equal(ev.closureReady, true)
        } finally { reader.cleanup() }
        variantBControls.positive += 1
        variantBPrMetrics = {
          commits: repo.metrics.commits,
          remoteContentPushes: repo.metrics.remoteContentPushes,
          remoteBranchDeletes: repo.metrics.remoteBranchDeletes,
          trunkWrites: repo.metrics.trunkWrites,
          authoredArtifacts: repo.metrics.authoredArtifactSet.size
        }
        assert.deepEqual(variantBPrMetrics, { commits: 11, remoteContentPushes: 8, remoteBranchDeletes: 0, trunkWrites: 4, authoredArtifacts: 6 })
      } finally { repo.cleanup() }
    }

    // Main Variant B (manual-git on PR-only trunk): journal lands inside the single --no-ff merge.
    let variantBManualMetrics
    {
      const { repo, candidate } = setupB('manual-main')
      try {
        git(repo.dir, 'checkout', '-q', '-B', 'main', 'origin/main')
        const tb = git(repo.dir, 'rev-parse', 'HEAD')
        git(repo.dir, 'merge', '-q', '--no-ff', '--no-commit', `origin/${branchB}`)
        write(repo.dir, journalPathB, `${JSON.stringify({
          id: idB, transport: 'manual-git', subjectCommit: candidate, trunkBefore: tb, mode: 'simulated'
        }, null, 2)}\n`)
        git(repo.dir, 'add', journalPathB)
        git(repo.dir, 'commit', '-qm', `Integrate ${idB} (manual-git)`)
        repo.metrics.commits += 1
        repo.metrics.trunkWrites += 1
        repo.metrics.authoredArtifactSet.add(journalPathB)
        repo.push(['origin', 'main'])
        const reader = freshBareRemoteReader(repo.remote, 's13-b-manual-reader')
        try {
          const { evaluation: ev } = resumePostIntegration(reader.dir, idB, { transport: 'manual-git' })
          assert.equal(ev.ok, true)
          assert.equal(ev.state, 'complete')
          assert.equal(ev.integrated, true)
          assert.equal(ev.closureReady, true)
        } finally { reader.cleanup() }
        variantBControls.positive += 1
        variantBManualMetrics = {
          commits: repo.metrics.commits,
          remoteContentPushes: repo.metrics.remoteContentPushes,
          remoteBranchDeletes: repo.metrics.remoteBranchDeletes,
          trunkWrites: repo.metrics.trunkWrites,
          authoredArtifacts: repo.metrics.authoredArtifactSet.size
        }
        assert.deepEqual(variantBManualMetrics, { commits: 7, remoteContentPushes: 4, remoteBranchDeletes: 0, trunkWrites: 2, authoredArtifacts: 5 })
      } finally { repo.cleanup() }
    }

    // Adverse B1–B7 via one shared runner helper.
    const checkVariantBAdverse = (label, opts, fn) => {
      const ctx = setupB(label, opts)
      try {
        fn(ctx)
        variantBControls.negative += 1
      } finally { ctx.repo.cleanup() }
    }

    checkVariantBAdverse('hidden-prod', {}, ({ repo, scopeDigest, candidate }) => {
      publishDelegationViaMerge(repo, { candidate, scopeDigest })
      git(repo.dir, 'checkout', '-q', '-B', 'main', 'origin/main')
      git(repo.dir, 'merge', '-q', '--no-ff', '--no-commit', `origin/${branchB}`)
      write(repo.dir, 'src/clamp.js', SEED_CLAMP_JS)
      git(repo.dir, 'add', 'src/clamp.js')
      git(repo.dir, 'commit', '-qm', `Tampered merge ${idB}`)
      git(repo.dir, 'push', '-q', 'origin', 'main')
      const reader = freshBareRemoteReader(repo.remote, 's13-b-tamper')
      try {
        const { evaluation: ev } = resumePostIntegration(reader.dir, idB, { transport: 'pull-request' })
        assert.equal(ev.ok, false)
        assert.equal(ev.reason, 'landed-content-mismatch')
        assert.equal(ev.integrated, true)
        assert.equal(ev.closureReady, false)
      } finally { reader.cleanup() }
    })

    checkVariantBAdverse('absent-cand', {}, ({ repo }) => {
      const reader = freshBareRemoteReader(repo.remote, 's13-b-absent')
      try {
        const { evaluation: ev } = resumePostIntegration(reader.dir, idB, { transport: 'pull-request' })
        assert.equal(ev.ok, true)
        assert.equal(ev.state, 'not-integrated')
        assert.equal(ev.integrated, false)
        assert.equal(ev.closureReady, false)
      } finally { reader.cleanup() }
    })

    checkVariantBAdverse('withdrawn', {}, ({ repo, scopeDigest, candidate }) => {
      publishDelegationViaMerge(repo, { candidate, scopeDigest })
      const rBranch = `revoke/${idB.toLowerCase()}-rev-01`
      const revPath = `${basePathB}/approvals/REV-01.json`
      git(repo.dir, 'checkout', '-q', '-b', rBranch, 'origin/main')
      write(repo.dir, revPath, `${JSON.stringify({ kind: 'revocation', revokes: 'DEL-01', issuedBy: 'cycle-owner', mode: 'scripted' }, null, 2)}\n`)
      repo.commit(`${idB}: revoke DEL-01`, [revPath])
      repo.push(['origin', rBranch])
      git(repo.dir, 'checkout', '-q', '-B', 'main', 'origin/main')
      repo.mergeNoFf(rBranch, `Merge ${rBranch}`, { isTrunk: true })
      repo.push(['origin', 'main'])
      const res = executeDelegatedIntegration(repo, idB, { requestedEffects: ['merge'], delegationId: 'DEL-01' })
      assert.equal(res.integrated, false)
      assert.equal(res.reason, 'approval-revoked')
    })

    checkVariantBAdverse('draft', {
      extraBranchFile: {
        path: `${basePathB}/drafts/DRF-01.json`,
        content: `${JSON.stringify({ id: 'DRF-01', status: 'provisional', note: 'open question' }, null, 2)}\n`
      }
    }, ({ repo, candidate }) => {
      git(repo.dir, 'checkout', '-q', '-B', 'main', 'origin/main')
      const tb = git(repo.dir, 'rev-parse', 'HEAD')
      git(repo.dir, 'merge', '-q', '--no-ff', '--no-commit', `origin/${branchB}`)
      write(repo.dir, journalPathB, `${JSON.stringify({ id: idB, transport: 'manual-git', subjectCommit: candidate, trunkBefore: tb, mode: 'simulated' }, null, 2)}\n`)
      git(repo.dir, 'add', journalPathB)
      git(repo.dir, 'commit', '-qm', `Integrate ${idB} with unresolved draft`)
      git(repo.dir, 'push', '-q', 'origin', 'main')
      const reader = freshBareRemoteReader(repo.remote, 's13-b-draft')
      try {
        const { evaluation: ev } = resumePostIntegration(reader.dir, idB, { transport: 'manual-git' })
        assert.equal(ev.ok, false)
        assert.equal(ev.reason, 'unresolved-draft')
        assert.equal(ev.integrated, true)
        assert.equal(ev.closureReady, false)
      } finally { reader.cleanup() }
    })

    for (const [flag, expectedState] of [
      ['deferredObservationRequired', 'deferred-observation-pending'],
      ['distributionRequired', 'integrated-journal-committed']
    ]) {
      checkVariantBAdverse(`pending-${flag}`, {}, ({ repo, candidate }) => {
        git(repo.dir, 'checkout', '-q', '-B', 'main', 'origin/main')
        const tb = git(repo.dir, 'rev-parse', 'HEAD')
        git(repo.dir, 'merge', '-q', '--no-ff', '--no-commit', `origin/${branchB}`)
        write(repo.dir, journalPathB, `${JSON.stringify({
          id: idB, transport: 'manual-git', subjectCommit: candidate, trunkBefore: tb, [flag]: true, mode: 'simulated'
        }, null, 2)}\n`)
        git(repo.dir, 'add', journalPathB)
        git(repo.dir, 'commit', '-qm', `Integrate ${idB} with ${flag}`)
        git(repo.dir, 'push', '-q', 'origin', 'main')
        const reader = freshBareRemoteReader(repo.remote, `s13-b-${flag}`)
        try {
          const { evaluation: ev } = resumePostIntegration(reader.dir, idB, { transport: 'manual-git' })
          assert.equal(ev.ok, true)
          assert.equal(ev.state, expectedState)
          assert.equal(ev.integrated, true)
          assert.equal(ev.closureReady, false)
          assert.equal(ev.waiting, true)
        } finally { reader.cleanup() }
      })
    }

    checkVariantBAdverse('self-review', { omitReview: true }, ({ repo, base, candidate }) => {
      git(repo.dir, 'checkout', '-q', branchB)
      const diffDigest = computeDiffDigest(repo.dir, base, candidate, basePathB)
      write(repo.dir, `${basePathB}/reviews/REQ-01.json`, `${JSON.stringify({
        kind: 'request', requestId: 'REQ-01', status: 'in-flight', candidate, diffDigest, author: 'author-a', reviewer: 'author-a', mode: 'scripted'
      }, null, 2)}\n`)
      repo.commit('self-review request', [`${basePathB}/reviews/REQ-01.json`])
      write(repo.dir, `${basePathB}/reviews/VER-01.json`, `${JSON.stringify({
        kind: 'verdict', requestId: 'REQ-01', candidate, diffDigest, author: 'author-a', reviewer: 'author-a', verdict: 'clean', mode: 'scripted'
      }, null, 2)}\n`)
      repo.commit('self-review verdict', [`${basePathB}/reviews/VER-01.json`])
      repo.push(['origin', branchB])
      const reader = freshBareRemoteReader(repo.remote, 's13-b-self-review')
      try {
        const { evaluation: ev } = resumePostIntegration(reader.dir, idB, { transport: 'pull-request' })
        assert.equal(ev.ok, false)
        assert.equal(ev.reason, 'review-not-current')
        assert.equal(ev.closureReady, false)
      } finally { reader.cleanup() }
    })

    t.diagnostic(JSON.stringify({
      protectedClosureComparison: {
        directPushHookRefusal: 'proven',
        upfrontOpeningViaMerge: 'feasible-non-bypass',
        variantA: {
          mode: 'evidence-only-closure-pr',
          pinned120: { commit: PINNED_120_COMMIT, ok: v120Verdict.ok, blocking: v120Verdict.blocking, bypassRequired: true },
          post020Host: { commit: POST_020_COMMIT, ok: v42bVerdict.ok, blocking: v42bVerdict.blocking, bypassRequired: false },
          controls: variantAControls,
          metrics: { ...variantAMetrics, humanDecisions: 'scripted', protocolPrompts: 'unavailable', publications: 'unavailable' }
        },
        variantB: {
          mode: 'derived-from-merge-plus-durable-evidence',
          controls: variantBControls,
          pullRequestJournalMerge: { ...variantBPrMetrics, note: 'direct plain journal push rejected by hook; landed via --no-ff merge', bypassRequired: false },
          manualGitSingleMerge: { ...variantBManualMetrics, bypassRequired: false },
          humanDecisions: 'scripted',
          protocolPrompts: 'unavailable',
          publications: 'unavailable'
        },
        limits: {
          localHookSimulation: 'simulated',
          liveGitHubRulesets: 'unavailable',
          requiredChecks: 'unavailable',
          mergeButtonSemantics: 'unavailable',
          humanTimeSavings: 'unavailable'
        }
      }
    }))
  } finally {
    checker120.cleanup()
    checker42b.cleanup()
  }
})

// ---------------------------------------------------------------------------
// S14: Reproduced Variant B safeguard failures (no prototype repair)
//      Per owner decision: record the failures and conclude the synthesis.
// ---------------------------------------------------------------------------

test('S14 reproduced Variant B safeguard failures: clean control vs journal revert and post-revocation external merge', (t) => {
  const id = 'CP-S14-B01'
  const branch = 'path/cp-s14-b01'
  const basePath = `project/coding-paths/${id}`
  const journalPath = `project/log/${id}.json`

  const setup = (label) => {
    const repo = createRepo(`s14-b-${label}`)
    git(repo.dir, 'init', '-q', '-b', 'main')
    write(repo.dir, 'docs/modules/application.md', '# Application\n\nClamp helper.\n')
    repo.commit('Initial baseline', ['docs/modules/application.md'], { count: false })
    repo.initRemote()
    const base = seedProduct(repo)
    installPrOnlyTrunkHook(repo.remote)
    assertDirectPushRejected(repo, 'opening-probe.txt', 'must be refused\n', `s14-${label}-probe`)

    const regBranch = `register/${id.toLowerCase()}`
    const scopeText = `${id}: fix clamp inclusive max and update docs/modules/application.md`
    const scopeDigest = sha256(scopeText)
    git(repo.dir, 'checkout', '-q', '-b', regBranch, base)
    write(repo.dir, `${basePath}/opening.json`, `${JSON.stringify({
      id, base, mode: 'implementation', acceptedBy: 'cycle-owner', scopeText, scopeDigest,
      writes: ['src/clamp.js', 'docs/modules/application.md'], authorizesIntegration: false
    }, null, 2)}\n`)
    repo.commit(`${id}: open via register branch`, [`${basePath}/opening.json`])
    repo.push(['origin', regBranch])
    git(repo.dir, 'checkout', '-q', 'main')
    const regMerge = repo.mergeNoFf(regBranch, `Merge ${regBranch}`, { isTrunk: true })
    repo.push(['origin', 'main'])

    git(repo.dir, 'checkout', '-q', '-b', branch, regMerge)
    assert.equal(runProductTest(repo.dir).ok, false, 'product test must fail before fix')
    write(repo.dir, 'src/clamp.js', FIXED_CLAMP_JS)
    write(repo.dir, 'docs/modules/application.md', '# Application\n\nClamp preserves inclusive max.\n')
    const candidate = repo.commit(`${id}: fix clamp`, ['src/clamp.js', 'docs/modules/application.md'])
    const after = runProductTest(repo.dir)
    assert.equal(after.ok, true, 'product test must pass after fix')
    write(repo.dir, `${basePath}/state.json`, `${JSON.stringify({
      id, candidate, checks: { command: 'node --test src/clamp.test.mjs', ok: true, exitCode: after.exitCode, output: after.output.trim(), candidate }
    }, null, 2)}\n`)
    repo.commit(`${id}: publish state`, [`${basePath}/state.json`])
    const diffDigest = computeDiffDigest(repo.dir, base, candidate, basePath)
    write(repo.dir, `${basePath}/reviews/REQ-01.json`, `${JSON.stringify({
      kind: 'request', requestId: 'REQ-01', status: 'in-flight', candidate, diffDigest, author: 'cycle-author', reviewer: 'independent-reviewer', mode: 'scripted'
    }, null, 2)}\n`)
    repo.commit(`${id}: request review REQ-01`, [`${basePath}/reviews/REQ-01.json`])
    write(repo.dir, `${basePath}/reviews/VER-01.json`, `${JSON.stringify({
      kind: 'verdict', requestId: 'REQ-01', candidate, diffDigest, author: 'cycle-author', reviewer: 'independent-reviewer', verdict: 'clean', mode: 'scripted'
    }, null, 2)}\n`)
    repo.commit(`${id}: record clean verdict`, [`${basePath}/reviews/VER-01.json`])
    repo.push(['-u', 'origin', branch])

    // Publish valid delegation DEL-01 via non-bypass merge.
    const dBranch = `delegation/${id.toLowerCase()}-del-01`
    const delPath = `${basePath}/approvals/DEL-01.json`
    git(repo.dir, 'checkout', '-q', '-b', dBranch, 'origin/main')
    write(repo.dir, delPath, `${JSON.stringify({
      kind: 'delegation', id: 'DEL-01', issuedBy: 'cycle-owner', candidate, scopeDigest, validity: 'valid', authorizedEffects: ['merge'], mode: 'scripted'
    }, null, 2)}\n`)
    repo.commit(`${id}: DEL-01 (valid)`, [delPath])
    repo.push(['origin', dBranch])
    git(repo.dir, 'checkout', '-q', '-B', 'main', 'origin/main')
    repo.mergeNoFf(dBranch, `Merge ${dBranch}`, { isTrunk: true })
    repo.push(['origin', 'main'])

    return { repo, candidate }
  }

  const landJournal = (repo, candidate, ic, { revertProduct = false } = {}) => {
    const jBranch = `journal/${id.toLowerCase()}`
    git(repo.dir, 'checkout', '-q', '-b', jBranch, 'origin/main')
    write(repo.dir, journalPath, `${JSON.stringify({
      id, transport: 'pull-request', subjectCommit: candidate, integrationCommit: ic, mode: 'simulated'
    }, null, 2)}\n`)
    const files = [journalPath]
    if (revertProduct) {
      write(repo.dir, 'src/clamp.js', SEED_CLAMP_JS)
      files.push('src/clamp.js')
    }
    repo.commit(revertProduct ? `${id}: PR journal + revert clamp to SEED_DEFECT` : `${id}: PR journal`, files)
    repo.push(['origin', jBranch])
    git(repo.dir, 'checkout', '-q', '-B', 'main', 'origin/main')
    repo.mergeNoFf(jBranch, `Merge ${jBranch}`, { isTrunk: true })
    repo.push(['origin', 'main'])
  }

  const inspectFresh = (repo, label) => {
    const reader = freshBareRemoteReader(repo.remote, `s14-reader-${label}`)
    const work = createRepo(`s14-work-${label}`)
    try {
      const { evaluation: ev } = resumePostIntegration(reader.dir, id, { transport: 'pull-request' })
      git(work.dir, 'clone', '-q', '--branch', 'main', repo.remote, work.dir)
      const landedClamp = readFileSync(join(work.dir, 'src/clamp.js'), 'utf8')
      const productCheck = runProductTest(work.dir)
      const revRead = readJsonAtRef(reader.dir, 'origin/main', `${basePath}/approvals/REV-01.json`)
      return { ev, landedClamp, productCheck, revOnTrunk: revRead.error ? null : revRead.data }
    } finally {
      reader.cleanup()
      work.cleanup()
    }
  }

  // Clean control: valid unrevoked DEL-01, normal integration, clean PR journal.
  let cleanResult
  {
    const { repo, candidate } = setup('clean')
    try {
      const integ = executeDelegatedIntegration(repo, id, { requestedEffects: ['merge'] })
      assert.equal(integ.integrated, true, `clean control must integrate, got: ${integ.reason}`)
      const ic = remoteRefSha(repo.dir)
      landJournal(repo, candidate, ic)
      const { ev, landedClamp, productCheck, revOnTrunk } = inspectFresh(repo, 'clean')
      assert.equal(landedClamp, FIXED_CLAMP_JS, 'clean control trunk must keep fixed clamp')
      assert.equal(productCheck.ok, true, 'clean control product test must pass on trunk')
      assert.equal(revOnTrunk, null, 'clean control must have no revocation on trunk')
      assert.equal(ev.ok, true)
      assert.equal(ev.state, 'complete')
      assert.equal(ev.closureReady, true)
      cleanResult = { closureReady: ev.closureReady, productTestOk: productCheck.ok, status: 'clean-control' }
    } finally { repo.cleanup() }
  }

  // Failed-safeguard negative 1: PR journal merge also reverts src/clamp.js to SEED_DEFECT.
  let journalRevertResult
  {
    const { repo, candidate } = setup('journal-revert')
    try {
      const integ = executeDelegatedIntegration(repo, id, { requestedEffects: ['merge'] })
      assert.equal(integ.integrated, true, `expected initial integration to succeed, got: ${integ.reason}`)
      const ic = remoteRefSha(repo.dir)
      landJournal(repo, candidate, ic, { revertProduct: true })
      const { ev, landedClamp, productCheck } = inspectFresh(repo, 'journal-revert')
      // Independent proof of violation on origin/main:
      assert.equal(landedClamp, SEED_CLAMP_JS, 'journal merge reverted src/clamp.js to SEED_DEFECT on origin/main')
      assert.equal(productCheck.ok, false, 'product test must fail on reverted origin/main')
      // Observed prototype failure (false green — NOT a passing guarantee):
      assert.equal(ev.ok, true)
      assert.equal(ev.state, 'complete')
      assert.equal(ev.integrated, true)
      assert.equal(ev.journalCommitted, true)
      assert.equal(ev.closureReady, true)
      journalRevertResult = {
        failedSafeguard: true,
        violation: 'journal-commit-reverted-src-clamp-to-seed-defect',
        landedMatchesSeedDefect: landedClamp === SEED_CLAMP_JS,
        productTestOkOnTrunk: productCheck.ok,
        observedResumeClosureReady: ev.closureReady,
        observedResumeState: ev.state
      }
    } finally { repo.cleanup() }
  }

  // Failed-safeguard negative 2: DEL-01 revoked before integration; normal execution refuses,
  // simulated external merge lands branch anyway, then clean PR journal follows.
  let revokedExternalMergeResult
  {
    const { repo, candidate } = setup('revoked-ext')
    try {
      const rBranch = `revoke/${id.toLowerCase()}-rev-01`
      const revPath = `${basePath}/approvals/REV-01.json`
      git(repo.dir, 'checkout', '-q', '-b', rBranch, 'origin/main')
      write(repo.dir, revPath, `${JSON.stringify({ kind: 'revocation', revokes: 'DEL-01', issuedBy: 'cycle-owner', mode: 'scripted' }, null, 2)}\n`)
      repo.commit(`${id}: revoke DEL-01`, [revPath])
      repo.push(['origin', rBranch])
      git(repo.dir, 'checkout', '-q', '-B', 'main', 'origin/main')
      repo.mergeNoFf(rBranch, `Merge ${rBranch}`, { isTrunk: true })
      repo.push(['origin', 'main'])

      // Independent proof that normal delegated execution refuses:
      const refused = executeDelegatedIntegration(repo, id, { requestedEffects: ['merge'], delegationId: 'DEL-01' })
      assert.equal(refused.integrated, false)
      assert.equal(refused.reason, 'approval-revoked')

      // Simulated external merge lands the path branch despite revocation, then clean journal merges.
      git(repo.dir, 'checkout', '-q', '-B', 'main', 'origin/main')
      const externalMerge = repo.mergeNoFf(`origin/${branch}`, `External merge ${id} despite REV-01`, { isTrunk: true })
      repo.push(['origin', 'main'])
      landJournal(repo, candidate, externalMerge)

      const { ev, revOnTrunk } = inspectFresh(repo, 'revoked-ext')
      // Independent proof that revocation is present on origin/main:
      assert.ok(revOnTrunk, 'REV-01.json must exist on origin/main')
      assert.equal(revOnTrunk.revokes, 'DEL-01')
      // Observed prototype failure (false green — NOT a passing guarantee):
      assert.equal(ev.ok, true)
      assert.equal(ev.state, 'complete')
      assert.equal(ev.integrated, true)
      assert.equal(ev.journalCommitted, true)
      assert.equal(ev.closureReady, true)
      revokedExternalMergeResult = {
        failedSafeguard: true,
        violation: 'revoked-del-01-external-merge-then-clean-journal',
        normalExecutionRefused: refused.reason,
        revocationPresentOnTrunk: true,
        observedResumeClosureReady: ev.closureReady,
        observedResumeState: ev.state
      }
    } finally { repo.cleanup() }
  }

  t.diagnostic(JSON.stringify({
    s14VariantBFailureRecord: {
      ownerDecision: 'Consigner l’échec et terminer le bilan',
      prototypeRepaired: false,
      retainedClosureApproach: 'evidence-only-closure-pr (ADR-048 / 42be70f0)',
      cleanControl: cleanResult,
      failedSafeguards: [journalRevertResult, revokedExternalMergeResult],
      note: 'Both negative cases assert observed false-green closureReady:true as failed safeguards, not passing guarantees.'
    }
  }))
})
