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
 * live human timings, UX prompt counts, and hosted GitHub Pages deployments
 * are reported as `unavailable` rather than estimated or inferred.
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'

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

function runNode(dir, script, ...args) {
  return execFileSync(process.execPath, [script, ...args], {
    cwd: dir,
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
    authoredArtifactSet: new Set()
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

function gate(dir, ...args) {
  try {
    const out = runNode(dir, 'tools/cairn-check.mjs', '--json', ...args)
    const parsed = JSON.parse(out)
    return { ok: true, blocking: (parsed.findings ?? []).filter((f) => f.level === 'blocking').map((f) => f.rule) }
  } catch (error) {
    const parsed = error.stdout ? JSON.parse(error.stdout) : { findings: [] }
    return { ok: false, blocking: (parsed.findings ?? []).filter((f) => f.level === 'blocking').map((f) => f.rule) }
  }
}

function digestOf(dir, recordPath) {
  return runNode(dir, 'tools/cairn-check.mjs', '--scope-digest', `${recordPath}#definition-of-done`).trim()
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
        protocolPrompts: { count: 0, basis: 'measured-in-fixture' },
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
    write(repo.dir, recordPath, pathRecord({ id, branch, base, digest: digestOf(repo.dir, recordPath) }))
    runNode(repo.dir, 'tools/cairn-active.mjs')
    git(repo.dir, 'checkout', '-q', '-b', register)
    repo.commit(`Register ${id}`, [recordPath, 'project/coding-paths/ACTIVE.md'])
    repo.push(['-u', 'origin', register])
    assert.deepEqual(gate(repo.dir, '--base', 'origin/main'), { ok: true, blocking: [] }, `${regime}: registration gate`)

    git(repo.dir, 'checkout', '-q', 'main')
    repo.mergeNoFf(register, `Merge ${register}`, { isTrunk: true })
    repo.push(['origin', 'main'])
    repo.push(['origin', '--delete', register])
    git(repo.dir, 'branch', '-q', '-D', register)
    assert.deepEqual(gate(repo.dir, '--base', base), { ok: true, blocking: [] }, `${regime}: registration trunk gate`)

    // Implementation unit on path branch.
    git(repo.dir, 'checkout', '-q', '-b', branch)
    write(repo.dir, 'src/clamp.js', FIXED_CLAMP_JS)
    const after = runProductTest(repo.dir)
    assert.equal(after.ok, true, `${regime}: product test must pass after fix`)
    write(repo.dir, 'docs/modules/application.md', `${readFileSync(join(repo.dir, 'docs/modules/application.md'), 'utf8')}\nClamp preserves inclusive \`max\`.\n`)
    write(repo.dir, stepPath, stepRecord(id))
    write(repo.dir, recordPath, pathRecord({ id, branch, base, digest: digestOf(repo.dir, recordPath), stepLinked: true })
      .replace('Close the path.', 'Close the path on candidate S01.'))
    assert.deepEqual(gate(repo.dir), { ok: true, blocking: [] }, `${regime}: unit pre-commit gate`)
    const candidate = repo.commit(`${id} S01: fix clamp`, ['src/clamp.js', 'docs/modules/application.md', recordPath, stepPath])
    repo.push(['-u', 'origin', branch])

    // Audit & administrative closure commit.
    const audit = runNode(repo.dir, 'tools/cairn-audit.mjs', '--subject', candidate, '--branch', branch)
    assert.ok(audit.includes(candidate), `${regime}: cairn-audit names candidate`)
    write(repo.dir, recordPath, pathRecord({ id, branch, base, digest: digestOf(repo.dir, recordPath), status: 'ready', subject: candidate, stepLinked: true })
      .replace('Close the path.', 'Close the path on candidate S01.')
      .replace(`commit : ${base}\nunit   : 0`, `commit : ${candidate}\nunit   : 01`))
    runNode(repo.dir, 'tools/cairn-active.mjs')
    assert.deepEqual(gate(repo.dir, '--base', 'origin/main'), { ok: true, blocking: [] }, `${regime}: ready gate`)
    repo.commit(`Close ${id} candidate ${candidate.slice(0, 7)}`, [recordPath, 'project/coding-paths/ACTIVE.md'])
    repo.push(['origin', branch])

    // Integration merge + trunk done commit + journal entry.
    git(repo.dir, 'checkout', '-q', 'main')
    const merged = repo.mergeNoFf(branch, `Merge ${branch}`, { isTrunk: true })
    write(repo.dir, recordPath, readFileSync(join(repo.dir, recordPath), 'utf8')
      .replace('  status: ready\n', '  status: done\n')
      .replace('  resolution: null\n', '  resolution: completed\n'))
    runNode(repo.dir, 'tools/cairn-active.mjs')
    const journalPath = `project/log/${TODAY}-${id.toLowerCase()}.md`
    write(repo.dir, journalPath, journalEntry({ id, subject: candidate, merged }))
    assert.deepEqual(gate(repo.dir), { ok: true, blocking: [] }, `${regime}: integrating gate`)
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
        protocolPrompts: { count: 4, basis: 'measured-in-fixture' }, // register, unit, audit/ready, integrate
        publications: { local: 0, hostedPagesRuns: 'unavailable' }
      }
    }
  } finally {
    repo.cleanup()
  }
}

/**
 * Minimal prototype evaluator for the experimental low-interruption cycle.
 * Lives only inside this test suite; never modifies active kit tools.
 */
function evaluateExperimentalMandate(mandate) {
  if (mandate.mode === 'analysis-only') {
    return { ok: false, reason: 'analysis-only-does-not-authorize-implementation' }
  }
  if (!mandate.acceptedBy || !mandate.scopeDigest) {
    return { ok: false, reason: 'missing-single-opening-acceptance' }
  }
  return { ok: true, openingConfirmationsRequired: 1 }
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

    // Negative check: analysis-only request must NOT authorize implementation.
    const analysisOnly = evaluateExperimentalMandate({ mode: 'analysis-only', acceptedBy: 'cycle-owner', scopeDigest: 'sha256:x' })
    assert.deepEqual(analysisOnly, { ok: false, reason: 'analysis-only-does-not-authorize-implementation' })

    const before = runProductTest(repo.dir)
    assert.equal(before.ok, false, 'experimental: product test must fail before fix')

    // One opening acceptance authorizes execution (no redundant second opening confirmation).
    const base = git(repo.dir, 'rev-parse', 'HEAD')
    const mandate = {
      id: 'EXP-CLAMP-001',
      mode: 'implementation',
      acceptedBy: 'cycle-owner',
      author: 'cycle-author',
      scopeDigest: sha256('Fix clamp so value === max returns max; pass src/clamp.test.mjs.'),
      base
    }
    const auth = evaluateExperimentalMandate(mandate)
    assert.deepEqual(auth, { ok: true, openingConfirmationsRequired: 1 })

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
    write(repo.dir, dossierPath, `${JSON.stringify({ mandate, productTest: { before, after }, review, status: 'ready' }, null, 2)}\n`)
    repo.commit('EXP-CLAMP-001: record compact dossier and single review', [dossierPath])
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
      openingConfirmationsRequired: auth.openingConfirmationsRequired,
      intermediateNarrativeRequired: false,
      metrics: {
        commits: repo.metrics.commits,
        remoteContentPushes: repo.metrics.remoteContentPushes,
        remoteBranchDeletes: repo.metrics.remoteBranchDeletes,
        trunkWrites: repo.metrics.trunkWrites,
        authoredArtifacts: [...repo.metrics.authoredArtifactSet].sort(),
        requiredHumanDecisions: { count: 1, basis: 'scripted' },
        protocolPrompts: { count: 1, basis: 'measured-in-fixture' },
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
    t.diagnostic(`${r.regime}: commits=${r.metrics.commits} contentPushes=${r.metrics.remoteContentPushes} branchDeletes=${r.metrics.remoteBranchDeletes} trunkWrites=${r.metrics.trunkWrites} protocolArtifacts=${r.metrics.authoredArtifacts.length} decisions=${r.metrics.requiredHumanDecisions.count}(${r.metrics.requiredHumanDecisions.basis}) prompts=${r.metrics.protocolPrompts.count} pages=${r.metrics.publications.hostedPagesRuns}`)
  }

  const byRegime = Object.fromEntries(results.map((r) => [r.regime, r]))

  // Zero stamp leakage from live workspace HEAD into pinned regimes.
  assert.equal(byRegime['cairn-1.2.0'].provenance.sourceCommit, PINNED_120_COMMIT)
  assert.equal(byRegime['post-020-host'].provenance.sourceCommit, POST_020_COMMIT)
  assert.notEqual(byRegime['cairn-1.2.0'].provenance.sourceCommit, workspaceHead)
  assert.notEqual(byRegime['post-020-host'].provenance.sourceCommit, workspaceHead)
  assert.notEqual(byRegime['cairn-1.2.0'].provenance.sourceCommit, byRegime['post-020-host'].provenance.sourceCommit)

  // Exact post-seed action counts (unprotected pull-request baseline; protected-trunk
  // integrate/ closure-variant divergence between 1.2.0 and post-020-host is S02+).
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
    { c: 3, p: 2, d: 0, t: 1 }
  )

  // Experimental low-interruption properties on the single-pass correction.
  assert.equal(byRegime.experimental.analysisOnlyRefused, true)
  assert.equal(byRegime.experimental.openingConfirmationsRequired, 1)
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
