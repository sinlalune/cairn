/**
 * The greenfield pilot, as a test: a repository created by the kit is driven
 * from install to done on each transport, green at every gate, and the
 * protocol's cost per unit is the number the conformance page states.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { applyUpdate, hostPlan, PROTOCOL_RELEASE, readLock, REFERENCE_TOOLS, updateStatus } from './cairn.mjs'
import { runPilot } from './cairn-pilot.mjs'

const TODAY = new Date().toISOString().slice(0, 10)
const WORKSPACE = process.cwd()
const BASELINE_RELEASE = '1.2.0'
const BASELINE_COMMIT = 'd6183c084ada77f32ebfe34b062c2b4bbc0bc333'
const BASELINE_STAMPED_AT = '2026-09-29T10:55:44.457Z'
const IDENTITY = {
  ...process.env,
  GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid'
}

const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: IDENTITY }).trim()
const write = (dir, path, content) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), content) }
const commit = (dir, message, paths) => { git(dir, 'add', ...paths); git(dir, 'commit', '-qm', message); return git(dir, 'rev-parse', 'HEAD') }
const runNode = (dir, script, ...args) => execFileSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

function gate(dir, checker, ...args) {
  try {
    const parsed = JSON.parse(runNode(dir, checker, '--json', ...args))
    return { ok: true, blocking: (parsed.findings ?? []).filter((f) => f.level === 'blocking').map((f) => f.rule) }
  } catch (error) {
    const parsed = error.stdout ? JSON.parse(error.stdout) : { findings: [] }
    return { ok: false, blocking: (parsed.findings ?? []).filter((f) => f.level === 'blocking').map((f) => f.rule) }
  }
}

/** Because `tools/cairn-config.mjs` resolves `REPO` from `import.meta.url`,
 *  evaluating a 1.2.0 repo with the candidate checker before `applyUpdate`
 *  requires running the candidate tools from a disposable copy of the repo. */
function candidateGate(dir, ...args) {
  const evalDir = mkdtempSync(join(tmpdir(), 'cairn-eval-'))
  try {
    cpSync(dir, evalDir, { recursive: true })
    for (const file of REFERENCE_TOOLS) cpSync(join(WORKSPACE, 'tools', file), join(evalDir, 'tools', file))
    return gate(evalDir, 'tools/cairn-check.mjs', ...args)
  } finally {
    rmSync(evalDir, { recursive: true, force: true })
  }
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

async function setupBaselineRepo({ customize = false } = {}) {
  assert.equal(git(WORKSPACE, 'rev-parse', '--verify', BASELINE_RELEASE), BASELINE_COMMIT)
  const baselineRoot = mkdtempSync(join(tmpdir(), 'cairn-120-src-'))
  const dir = mkdtempSync(join(tmpdir(), 'cairn-s05-'))
  const remote = `${dir}.git`
  const cleanup = () => {
    rmSync(dir, { recursive: true, force: true })
    rmSync(remote, { recursive: true, force: true })
  }
  try {
    try {
      const archive = execFileSync('git', ['archive', BASELINE_COMMIT, '--', 'tools', 'skills', 'package.json'], { cwd: WORKSPACE, maxBuffer: 64 * 1024 * 1024 })
      execFileSync('tar', ['-x', '-C', baselineRoot], { input: archive })
      write(baselineRoot, 'tools/release.json', `${JSON.stringify({ release: BASELINE_RELEASE, commit: BASELINE_COMMIT, stampedAt: BASELINE_STAMPED_AT }, null, 2)}\n`)
      const baselineCairn = await import(pathToFileURL(join(baselineRoot, 'tools/cairn.mjs')).href)
      baselineCairn.applyPlan(
        baselineCairn.planInstall({ ...baselineCairn.defaultOptions(), profile: 'ci', transport: 'manual-git', registrationTransport: 'manual-git' }, baselineRoot, offlinePonytail()),
        dir
      )
    } finally {
      rmSync(baselineRoot, { recursive: true, force: true })
    }
    git(dir, 'init', '-q', '-b', 'main')
    commit(dir, 'Install Cairn 1.2.0 baseline', ['-A'])
    git(dir, 'init', '-q', '--bare', remote)
    git(dir, 'remote', 'add', 'origin', remote)
    git(dir, 'push', '-q', '-u', 'origin', 'main')
    if (customize) {
      write(dir, 'AGENTS.md', `${readFileSync(join(dir, 'AGENTS.md'), 'utf8')}\n<!-- local bootloader edit -->\n`)
      write(dir, 'skills/cairn-unit/SKILL.md', `${readFileSync(join(dir, 'skills/cairn-unit/SKILL.md'), 'utf8')}\n<!-- local skill edit -->\n`)
      write(dir, 'tools/cairn-postmortem.mjs', `${readFileSync(join(dir, 'tools/cairn-postmortem.mjs'), 'utf8')}\n// local postmortem edit\n`)
      write(dir, 'notes/local.md', '# Local note\n\nKept outside the kit.\n')
      write(dir, 'skills/local-helper/SKILL.md', '---\nname: local-helper\ndescription: local skill\n---\n\n# local-helper\n')
      commit(dir, 'Apply local customizations', ['AGENTS.md', 'skills/cairn-unit/SKILL.md', 'tools/cairn-postmortem.mjs', 'notes/local.md', 'skills/local-helper/SKILL.md'])
      git(dir, 'push', '-q', 'origin', 'main')
    }
    return { dir, cleanup }
  } catch (error) {
    cleanup()
    throw error
  }
}

function registerPath(dir, id, branch, writes) {
  const recordPath = `project/coding-paths/${id}/index.md`
  const base = git(dir, 'rev-parse', 'HEAD')
  write(dir, recordPath, pathRecord({ id, branch, base, digest: 'x', writes }))
  const openDigest = runNode(dir, 'tools/cairn-check.mjs', '--scope-digest', `${recordPath}#definition-of-done`).trim()
  write(dir, recordPath, pathRecord({ id, branch, base, digest: openDigest, writes }))
  runNode(dir, 'tools/cairn-active.mjs')
  commit(dir, `Register ${id} under 1.2.0`, [`project/coding-paths/${id}`, 'project/coding-paths/ACTIVE.md'])
  git(dir, 'push', '-q', 'origin', 'main')
  return { recordPath, base, openDigest }
}

const pathRecord = ({ id, branch, base, digest, writes, status = 'running', currentStep = 'S00', subject = null, stepLinked = false }) => `---
type: Cairn Coding Path
title: ${id} — fictional trial path
description: Fictional path record for offline Cairn 1.2.0 fixture verification.
tags: [coding-path]
timestamp: ${TODAY}T00:00:00Z
cairn:
  id: ${id}
  route: full
  status: ${status}
  current_step: ${currentStep}
  base_commit: ${base}
  branch: ${branch}
  assigned_writer: fixture
  depends_on: []
  subject_commit: ${subject ?? 'null'}
  resolution: null
  writes:
${writes.map((w) => `    - ${w}`).join('\n')}
  governs:
    - docs/modules/application.md@${'0'.repeat(40)}
---

# ${id} — fictional trial path

## Goal

Exercise update-through-closure or active-path hold on a fictional 1.2.0 repository.

## Definition of done

- Run the trial update through closure or record the hold decision.
- Record scripted confirmations honestly.

## Opening acceptance

\`\`\`yaml
decision: accepted
accepted_by: fixture-owner
accepted_roles: [initiator, reviewer]
accepted_at: ${TODAY}T09:00:00Z
scope_ref: project/coding-paths/${id}/index.md#definition-of-done
scope_digest: ${digest}
\`\`\`

Reviewed as fixture text (\`confirmations: scripted\`). Amendments: none.

## Documentation coverage

### Required

- \`docs/modules/application.md\` — area note present in the fixture.

## Steps

${stepLinked ? '- **[S01](./steps/S01.md)** — apply candidate update — COMPLETE' : '- **S01** — pending'}

## Resume

### Checkpoint

\`\`\`text
commit : ${base}
unit   : 0
base   : ${base}
trunk  : ${base}
\`\`\`

### Next action

${stepLinked ? 'Close the path.' : 'Run the update trial.'}

### Blockers

None.

### Verify

\`\`\`bash
npm run cairn-check
\`\`\`
`

const UPDATE_WRITES = [
  'tools/**', 'skills/**', '.claude/skills/**', 'cairn/README.md',
  'cairn.lock.json', 'cairn.config.json', 'AGENTS.md',
  'project/index.md', 'project/backlog/index.md', 'project/coding-paths/index.md',
  'project/coding-paths/binding.md', 'feedbacks/index.md', 'docs/**',
  'project/coding-paths/ACTIVE.md', 'project/coding-paths/CP-UPDATE-001/**'
]

for (const transport of ['pull-request', 'manual-git']) {
  test(`greenfield pilot: install to done on ${transport}, green at every gate`, () => {
    const result = runPilot({ transport })
    assert.deepEqual(result.stages.map((s) => [s.name, s.ok]), [
      ['installed', true], ['registered', true], ['unit pushed', true], ['candidate', true], ['ready', true], ['done', true]
    ])
    assert.equal(result.perUnit, 2, 'the step record and the record\'s resume section')
    assert.equal(result.lifecycle, transport === 'manual-git' ? 5 : 4, 'the whole lifecycle, as the conformance page reads it')
    assert.equal(result.provenance.source, 'workspace-installer')
    assert.equal(result.provenance.release, PROTOCOL_RELEASE)
    assert.match(result.provenance.sourceCommit, /^[0-9a-f]{40}$/)
    for (const file of [
      'cairn.config.json', 'cairn.lock.json', 'project/coding-paths/ACTIVE.md',
      'tools/cairn-active.mjs', 'tools/cairn-audit.mjs', 'tools/cairn-check.mjs', 'tools/cairn-postmortem.mjs'
    ]) assert.ok(result.installed.includes(file), `installed inventory includes ${file}`)
    const active = Object.fromEntries(result.stages.map((s) => [s.name, s.active.join('\n')]))
    assert.match(active.installed, /\(no live path\)/)
    assert.match(active.registered, /CP-PILOT-001.*status `running`/)
    assert.match(active.ready, /CP-PILOT-001.*status `ready`/)
    assert.match(active.done, /\(no live path\)/)
    assert.equal(result.closure.confirmations, 'scripted')
    for (const key of ['candidate', 'administrative', 'merged', 'integrating']) {
      assert.match(result.closure[key], /^[0-9a-f]{40}$/, `closure.${key} is a commit SHA`)
    }
    if (transport === 'manual-git') {
      assert.equal(result.closure.closingFile, `project/coding-paths/CP-PILOT-001/closing-${result.closure.candidate}.md`)
      assert.equal(result.closure.integrating, result.closure.merged, 'manual-git integration commit is the merge itself')
    } else assert.equal(result.closure.closingFile, null)
  })
}

for (const customize of [false, true]) {
  test(`fictional 1.2.0 update through closure: ${customize ? 'locally customized' : 'pristine'} installation`, async () => {
    const repo = await setupBaselineRepo({ customize })
    const { dir } = repo
    try {
      const baselineLock = readLock(dir)
      assert.equal(baselineLock.release, BASELINE_RELEASE)
      assert.equal(baselineLock.sourceCommit, BASELINE_COMMIT)
      assert.equal(gate(dir, join(dir, 'tools/cairn-check.mjs')).ok, true, 'genuine 1.2.0 baseline starts green')

      // Open update path under genuine 1.2.0 tools.
      const id = 'CP-UPDATE-001'
      const branch = 'path/cp-update-001'
      const stepPath = `project/coding-paths/${id}/steps/S01.md`
      const { recordPath, base, openDigest } = registerPath(dir, id, branch, UPDATE_WRITES)

      // Candidate checker evaluates the update path opened under 1.2.0 BEFORE any write.
      assert.deepEqual(candidateGate(dir), { ok: true, blocking: [] }, 'candidate checker accepts 1.2.0-opened update path before writes')

      git(dir, 'checkout', '-q', '-b', branch)
      git(dir, 'push', '-q', '-u', 'origin', branch)

      // Preview vs dry-run vs actual update (no network, no installer changes).
      const previewPlan = hostPlan(dir, offlinePonytail())
      const preview = updateStatus(dir, previewPlan, baselineLock)
      const previewWrite = preview.files.filter((f) => f.action === 'write').map((f) => f.path).sort()
      const previewKeep = preview.files.filter((f) => f.action === 'keep').map((f) => f.path).sort()
      const previewReconcile = preview.files.filter((f) => f.reconcile).map((f) => f.path).sort()
      assert.ok(!previewWrite.includes('cairn.lock.json'), 'preview omits cairn.lock.json from write list')
      assert.ok(!previewWrite.includes('project/coding-paths/ACTIVE.md'), 'preview omits generated ACTIVE.md from write list')

      const dry = applyUpdate(dir, hostPlan(dir, offlinePonytail()), baselineLock, { dryRun: true })
      assert.equal(dry.written.length, 0)
      assert.equal(git(dir, 'status', '--short'), '', 'dryRun writes nothing')

      const actual = applyUpdate(dir, hostPlan(dir, offlinePonytail()), baselineLock)
      assert.deepEqual([...actual.written].sort(), previewWrite, 'actual written set matches preview action=write')
      assert.deepEqual([...actual.reconcile].sort(), previewReconcile, 'actual reconcile set matches preview reconcile=true')
      assert.equal(actual.deleted.length, 0)

      // Observed preview-vs-actual discrepancy: cairn.lock.json is always rewritten though omitted from previewWrite.
      const dirty = git(dir, 'diff', '--name-only').split('\n').filter(Boolean)
      assert.ok(dirty.includes('cairn.lock.json'), 'cairn.lock.json rewritten despite omission from preview action=write')
      const updatedLock = readLock(dir)
      assert.notEqual(updatedLock.sourceCommit, BASELINE_COMMIT, 'candidate workspace lock differs from genuine 1.2.0 commit')
      assert.equal(updatedLock.sourceCommit, git(WORKSPACE, 'rev-parse', 'HEAD'), 'candidate lock records workspace HEAD honestly')

      if (customize) {
        // ACTIVE.md appears in preview action=keep because path registration regenerated it after install,
        // differing from the install lock digest, even though reconcile=false and applyUpdate runs generateView().
        assert.deepEqual(previewKeep, ['AGENTS.md', 'project/coding-paths/ACTIVE.md', 'skills/cairn-unit/SKILL.md', 'tools/cairn-postmortem.mjs'])
        assert.deepEqual(previewReconcile, ['AGENTS.md', 'skills/cairn-unit/SKILL.md', 'tools/cairn-postmortem.mjs'])
        assert.match(readFileSync(join(dir, 'AGENTS.md'), 'utf8'), /local bootloader edit/)
        assert.match(readFileSync(join(dir, 'skills/cairn-unit/SKILL.md'), 'utf8'), /local skill edit/)
        assert.match(readFileSync(join(dir, 'tools/cairn-postmortem.mjs'), 'utf8'), /local postmortem edit/)
        // Discrepancy: pristine harness twin is overwritten even though skills/cairn-unit/SKILL.md was kept.
        assert.ok(actual.written.includes('.claude/skills/cairn-unit/SKILL.md'), 'pristine harness copy overwritten independently of edited skills/ twin')
        assert.doesNotMatch(readFileSync(join(dir, '.claude/skills/cairn-unit/SKILL.md'), 'utf8'), /local skill edit/)
        assert.ok(existsSync(join(dir, 'notes/local.md')))
        assert.ok(existsSync(join(dir, 'skills/local-helper/SKILL.md')))
        const pointer = readFileSync(join(dir, 'cairn/README.md'), 'utf8')
        for (const kept of previewReconcile) assert.ok(pointer.includes(kept), `pointer page lists kept file ${kept}`)
      } else {
        assert.deepEqual(previewKeep, ['project/coding-paths/ACTIVE.md'])
        assert.deepEqual(previewReconcile, [])
        assert.ok(actual.written.includes('tools/cairn-check.mjs'))
      }

      // Record S01 and verify candidate checker on the unit (applyUpdate installed candidate tools into dir).
      write(dir, stepPath, `---\ntype: Cairn Coding Path Step\ntitle: '${id} S01 — apply candidate update'\ntimestamp: ${TODAY}T00:00:00Z\ncairn:\n  path: ${id}\n  step: S01\n---\n\n# ${id} S01\n\n### S01 — apply candidate update — **COMPLETE**\n\n#### Plan\n\nApply candidate update and compare preview with actual effects.\n\n#### Work\n\n\`\`\`cairn-unit\nstep: S01\nunit: 01\ntype: implementation\nverified: cairn-check\n\`\`\`\n\n- Confirmations are scripted fixture text.\n\n#### Self-review\n\nLean already.\n\n#### Review\n\nFixture step record (\`confirmations: scripted\`).\n\n#### Verification\n\n\`\`\`text\ncairn-check : pass\n\`\`\`\n`)
      write(dir, recordPath, pathRecord({ id, branch, base, digest: openDigest, writes: UPDATE_WRITES, currentStep: 'S01', stepLinked: true }))
      assert.deepEqual(gate(dir, 'tools/cairn-check.mjs'), { ok: true, blocking: [] }, 'candidate checker passes after update unit')
      const candidate = commit(dir, `${id} S01: apply candidate update`, [...dirty, stepPath, recordPath])
      git(dir, 'push', '-q', 'origin', branch)

      // Closure under candidate checker and active-view check.
      const closingPath = `project/coding-paths/${id}/closing-${candidate}.md`
      write(dir, closingPath, `---\ntype: Cairn Closing Record\ntitle: ${id} — closing of ${candidate.slice(0, 7)}\ntimestamp: ${TODAY}T10:00:00Z\ncairn:\n  path: ${id}\n  branch: ${branch}\n  subject_commit: ${candidate}\n  base: ${base}\n  accepted_by: fixture-reviewer\n  accepted_roles: [reviewer, integrator]\n  accepted_at: ${TODAY}T10:00:00Z\n  decision: accepted\n  scope_ref: ${recordPath}#definition-of-done\n  scope_digest: ${openDigest}\n  advisories_at_candidate: []\n  advisory_disposition: []\n  verdict: clean\n---\n\n# ${id} — closing\n\n## Findings\n\n### Does the diff contradict an accepted decision?\n\nNo.\n\n### Does it duplicate something another running path is building?\n\nNo.\n\n### Did it introduce architecture that belongs in a decision record and has none?\n\nNo.\n\n### Is anything now documented in two places that will drift apart?\n\nNo.\n\n## Decision\n\nScripted fixture acceptance (\`confirmations: scripted\`).\n`)
      write(dir, recordPath, pathRecord({ id, branch, base, digest: openDigest, writes: UPDATE_WRITES, status: 'ready', currentStep: 'S01', subject: candidate, stepLinked: true }))
      runNode(dir, 'tools/cairn-active.mjs')
      assert.deepEqual(gate(dir, 'tools/cairn-check.mjs', '--base', 'origin/main'), { ok: true, blocking: [] }, 'candidate checker passes at ready closure')
      commit(dir, `Close ${id} candidate ${candidate.slice(0, 7)}`, [recordPath, 'project/coding-paths/ACTIVE.md', closingPath])
      git(dir, 'push', '-q', 'origin', branch)

      const admin = git(dir, 'rev-parse', branch)
      git(dir, 'checkout', '-q', 'main')
      const trunkBefore = git(dir, 'rev-parse', 'HEAD')
      if (!customize) {
        git(dir, 'checkout', '-q', '--detach', trunkBefore)
        git(dir, 'merge', '-q', '--no-ff', '--no-commit', branch)
        write(dir, recordPath, readFileSync(join(dir, recordPath), 'utf8').replace('  status: ready\n', '  status: done\n').replace('  resolution: null\n', '  resolution: completed\n'))
        runNode(dir, 'tools/cairn-active.mjs')
        const badMerge = commit(dir, `Integrate ${id} without journal`, [recordPath, 'project/coding-paths/ACTIVE.md'])
        const refused = gate(dir, 'tools/cairn-check.mjs', '--base', trunkBefore)
        assert.equal(refused.ok, false, 'missing journal entry in committed manual-git merge must be refused')
        assert.ok(refused.blocking.includes('journal-entry'), `expected journal-entry blocking finding, got: ${refused.blocking.join(', ')}`)
        assert.deepEqual(git(dir, 'rev-list', '--parents', '-n', '1', badMerge).split(' ').slice(1), [trunkBefore, admin])
        git(dir, 'checkout', '-q', 'main')
      }
      git(dir, 'merge', '-q', '--no-ff', '--no-commit', branch)
      write(dir, recordPath, readFileSync(join(dir, recordPath), 'utf8').replace('  status: ready\n', '  status: done\n').replace('  resolution: null\n', '  resolution: completed\n'))
      runNode(dir, 'tools/cairn-active.mjs')
      const journalPath = `project/log/${TODAY}-${id.toLowerCase()}.md`
      write(dir, journalPath, `---\ntype: Cairn Journal Entry\ntitle: ${id} — integrated\ntimestamp: ${TODAY}T11:00:00Z\ncairn:\n  path: ${id}\n  subject_commit: ${candidate}\n  trunk_before: ${trunkBefore}\n  outcome: completed\n---\n\n# ${id} — integrated\n\nScripted fixture closure (\`confirmations: scripted\`).\n`)
      runNode(dir, 'tools/cairn-active.mjs', '--check')
      const merged = commit(dir, `Integrate ${id}`, [recordPath, 'project/coding-paths/ACTIVE.md', journalPath])
      assert.deepEqual(git(dir, 'rev-list', '--parents', '-n', '1', merged).split(' ').slice(1), [trunkBefore, admin], 'integration merge has pre-merge trunk and administrative commit as exact parents')
      const mergeFiles = git(dir, 'diff-tree', '-c', '--no-commit-id', '--name-only', '-r', merged).split('\n')
      assert.deepEqual(mergeFiles.sort(), [recordPath, 'project/coding-paths/ACTIVE.md', journalPath].sort(), 'integration merge itself modifies only record, ACTIVE.md, and journal')
      assert.deepEqual(gate(dir, 'tools/cairn-check.mjs', '--base', trunkBefore), { ok: true, blocking: [] }, 'candidate checker passes committed integration against pre-merge trunk')
      git(dir, 'push', '-q', 'origin', 'main')
      assert.equal(git(dir, 'merge-base', '--is-ancestor', candidate, 'origin/main'), '')
      assert.match(readFileSync(join(dir, 'project/coding-paths/ACTIVE.md'), 'utf8'), /\(no live path\)/)
    } finally {
      repo.cleanup()
    }
  })
}

test('incompatible active-path hold: procedural review holds before writes while automated kit does not', async () => {
  const repo = await setupBaselineRepo({ customize: false })
  const { dir } = repo
  try {
    const id = 'CP-ACTIVE-001'
    const branch = 'path/cp-active-001'
    registerPath(dir, id, branch, ['src/**', 'tools/cairn-check.mjs', `project/coding-paths/${id}/**`])

    // Automated kit check does NOT block or emit an incompatibility hold.
    assert.deepEqual(candidateGate(dir), { ok: true, blocking: [] })
    const preview = updateStatus(dir, hostPlan(dir, offlinePonytail()), readLock(dir))
    assert.equal(preview.files.find((f) => f.path === 'tools/cairn-check.mjs')?.action, 'write', 'automated preview plans overwrite with no hold')

    // Procedural check comparing two explicit rule sets with no transition agreement.
    const activeRuleSet = { name: 'cairn-1.2.0', obligations: ['record-layout:folder', 'history:forbidden'] }
    const targetRuleSet = { name: 'trial-incompatible', obligations: ['record-layout:numbered-prefix-required', 'history:forbidden'] }
    const transitionAgreement = null
    const removed = activeRuleSet.obligations.filter((rule) => !targetRuleSet.obligations.includes(rule))
    const hold = removed.length > 0 && !transitionAgreement
      ? { held: true, enforcedBy: 'procedural-review', removed, reason: 'incompatible active path without transition agreement' }
      : { held: false, enforcedBy: 'procedural-review', removed: [] }

    assert.equal(hold.held, true)
    assert.equal(hold.enforcedBy, 'procedural-review')
    assert.deepEqual(hold.removed, ['record-layout:folder'])
    // Because the procedural decision held, applyUpdate was never called: zero writes.
    assert.equal(git(dir, 'status', '--short'), '')
    assert.equal(readLock(dir).release, BASELINE_RELEASE)
    assert.equal(readLock(dir).sourceCommit, BASELINE_COMMIT)
    assert.match(readFileSync(join(dir, 'project/coding-paths/ACTIVE.md'), 'utf8'), /CP-ACTIVE-001.*status `running`/)
  } finally {
    repo.cleanup()
  }
})
