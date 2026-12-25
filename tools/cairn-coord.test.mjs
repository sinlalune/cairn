/**
 * cairn-coord — minimal experimental skill-index fixture on disposable Git repos.
 *
 * Generates one common index directly from retained kit (`skills/*\/SKILL.md`)
 * and project `SKILL.md` frontmatter — no parallel catalogue, no personal
 * operator config, no automatic installation.
 *
 * All lookups in this suite are explicitly tagged `scripted-lookup`; actual
 * independent blind discovery is deferred to a later unit with fresh sessions.
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { test } from 'node:test'

const WORKSPACE = process.cwd()
const KIT_SKILLS_SRC = join(WORKSPACE, 'skills')
const PRECEDENCE_DECISIONS_REL = 'project/skill-precedence.json'
const INDEX_ARTIFACT_REL = 'project/skill-index.json'
const DEFAULT_PROJECT_SCOPE = 'disposable-project'

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 'coord-fixture',
  GIT_AUTHOR_EMAIL: 'coord@example.invalid',
  GIT_COMMITTER_NAME: 'coord-fixture',
  GIT_COMMITTER_EMAIL: 'coord@example.invalid'
}

function sha256(text) {
  return `sha256:${createHash('sha256').update(text).digest('hex')}`
}

function git(dir, ...args) {
  return execFileSync('git', args, {
    cwd: dir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: GIT_ENV
  }).trim()
}

function writeFile(dir, relPath, content) {
  mkdirSync(dirname(join(dir, relPath)), { recursive: true })
  writeFileSync(join(dir, relPath), content)
}

function commitAll(dir, message) {
  git(dir, 'add', '-A')
  git(dir, 'commit', '-m', message)
  return git(dir, 'rev-parse', 'HEAD')
}

function withDisposableRepo(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'cairn-coord-'))
  try {
    git(dir, 'init', '-b', 'main')
    cpSync(KIT_SKILLS_SRC, join(dir, 'skills'), { recursive: true })
    const baseCommit = commitAll(dir, 'seed retained kit skills')
    return fn({ dir, baseCommit })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * Parse YAML frontmatter fields needed for the shared skill index:
 * `name`, `description` (inline or folded `>`/`>-`/`>+` block scalar), and
 * optional inline `requires: [a, b]`.
 */
function parseSkillFrontmatter(raw, filePath) {
  if (!raw.startsWith('---\n')) throw new Error(`Missing frontmatter: ${filePath}`)
  const end = raw.indexOf('\n---', 4)
  if (end === -1) throw new Error(`Unterminated frontmatter: ${filePath}`)
  const lines = raw.slice(4, end).split('\n')

  const fields = { name: '', description: '', requires: [] }
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(/^(name|description|requires):\s*(.*)$/)
    if (!match) continue
    const [, key, rest] = match
    const value = rest.trim()

    if (key === 'name') {
      fields.name = value.replace(/^['"]|['"]$/g, '')
    } else if (key === 'description') {
      if (/^>[+-]?$/.test(value)) {
        const block = []
        while (i + 1 < lines.length && /^[ \t]+\S/.test(lines[i + 1])) {
          block.push(lines[++i].trim())
        }
        fields.description = block.join(' ')
      } else if (/^\|[+-]?$/.test(value)) {
        throw new Error(`Unsupported block scalar "${value}" in ${filePath}`)
      } else {
        fields.description = value.replace(/^['"]|['"]$/g, '')
      }
    } else if (key === 'requires' && value.startsWith('[') && value.endsWith(']')) {
      fields.requires = value
        .slice(1, -1)
        .split(',')
        .map((item) => item.trim().replace(/^['"]|['"]$/g, ''))
        .filter(Boolean)
    }
  }

  if (!fields.name || !fields.description) {
    throw new Error(`Skill frontmatter requires name and description: ${filePath}`)
  }
  return fields
}

function readSkillsFromDir(repoDir, skillsDir, layer, headCommit, availableTools) {
  if (!existsSync(skillsDir)) return []
  const entries = []
  for (const dirent of readdirSync(skillsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!dirent.isDirectory()) continue
    const skillPath = join(skillsDir, dirent.name, 'SKILL.md')
    if (!existsSync(skillPath)) continue
    const relPath = relative(repoDir, skillPath).replace(/\\/g, '/')
    const dirty = git(repoDir, 'status', '--porcelain', '--', relPath) !== ''
    const raw = readFileSync(skillPath, 'utf8')
    const meta = parseSkillFrontmatter(raw, skillPath)
    const missing = meta.requires.filter((tool) => !availableTools.has(tool))
    entries.push({
      name: meta.name,
      description: meta.description,
      provenance: {
        layer,
        path: relPath,
        sha256: sha256(raw),
        gitCommit: dirty ? null : headCommit
      },
      access: {
        prerequisites: meta.requires,
        status: missing.length === 0 ? 'available' : 'unavailable',
        missing
      }
    })
  }
  return entries
}

function loadRepoPrecedenceDecisions(repoDir) {
  const filePath = join(repoDir, PRECEDENCE_DECISIONS_REL)
  if (!existsSync(filePath)) return []
  const parsed = JSON.parse(readFileSync(filePath, 'utf8'))
  if (!Array.isArray(parsed)) throw new Error(`Expected array in ${PRECEDENCE_DECISIONS_REL}`)
  return parsed.map((d) => ({ ...d, decisionRef: PRECEDENCE_DECISIONS_REL }))
}

/**
 * Build one shared index directly from repository-local `SKILL.md` files.
 * Deliberately never reads `$HOME`, `$XDG_CONFIG_HOME`, or personal configs.
 */
function collisionResolution(candidates, decisionRef = null) {
  return { status: 'collision', winner: null, blocked: null, missing: [], decisionRef, candidates }
}

function entryResolution(entry, candidates, decisionRef = null) {
  const ok = entry.access.status === 'available'
  return {
    status: ok ? 'resolved' : 'unavailable',
    winner: ok ? entry : null,
    blocked: ok ? null : entry,
    missing: ok ? [] : entry.access.missing,
    decisionRef,
    candidates
  }
}

function assertValidScope(projectScope) {
  if (typeof projectScope !== 'string' || !projectScope.trim()) {
    throw new Error('Invalid projectScope: non-empty scope required')
  }
}

function buildSkillIndex(repoDir, { availableTools = [], projectScope = DEFAULT_PROJECT_SCOPE } = {}) {
  assertValidScope(projectScope)
  const tools = new Set(availableTools)
  const headCommit = git(repoDir, 'rev-parse', 'HEAD')
  const entries = [
    ...readSkillsFromDir(repoDir, join(repoDir, 'skills'), 'kit', headCommit, tools),
    ...readSkillsFromDir(repoDir, join(repoDir, 'project', 'skills'), 'project', headCommit, tools)
  ]
  const decisions = loadRepoPrecedenceDecisions(repoDir)

  const byName = new Map()
  for (const entry of entries) {
    if (!byName.has(entry.name)) byName.set(entry.name, [])
    byName.get(entry.name).push(entry)
  }

  const allNames = new Set(byName.keys())
  for (const d of decisions) {
    if (d.method && d.scope === projectScope) allNames.add(d.method)
  }

  const resolutions = {}
  for (const name of allNames) {
    const candidates = byName.get(name) ?? []
    const applicable = decisions.filter((d) => d.method === name && d.scope === projectScope)

    // Evaluate applicable precedence BEFORE single-candidate shortcut so deleting
    // a required project SKILL.md (with or without kit counterpart) never falls back.
    if (applicable.length === 0) {
      resolutions[name] = candidates.length === 1
        ? entryResolution(candidates[0], candidates)
        : collisionResolution(candidates)
      continue
    }

    if (applicable.length !== 1) {
      resolutions[name] = collisionResolution(candidates)
      continue
    }

    const decision = applicable[0]
    if (decision.winner !== 'kit' && decision.winner !== 'project') {
      resolutions[name] = collisionResolution(candidates, decision.decisionRef)
      continue
    }

    const matches = candidates.filter((c) => c.provenance.layer === decision.winner)
    if (matches.length === 0) {
      resolutions[name] = {
        status: 'unavailable',
        winner: null,
        blocked: null,
        missing: [`preferred-layer:${decision.winner}`],
        decisionRef: decision.decisionRef,
        candidates
      }
      continue
    }
    if (matches.length > 1) {
      // Refuses same-layer duplicate ambiguity (no alphabetical winner).
      resolutions[name] = collisionResolution(candidates, decision.decisionRef)
      continue
    }

    resolutions[name] = entryResolution(matches[0], candidates, decision.decisionRef)
  }

  return { discoveryMode: 'scripted-lookup', blindTrial: 'pending-later-unit', entries, resolutions }
}

/**
 * Single authoritative resolver: ALWAYS reads current SKILL.md files, exact
 * repo-scoped precedence decisions, and current availableTools.
 */
function resolveMethod(repoDir, name, surface, opts = {}) {
  const index = buildSkillIndex(repoDir, opts)
  const resolution = index.resolutions[name]
  if (!resolution) {
    return { status: 'missing', surface, discoveryMode: index.discoveryMode, winner: null, blocked: null, missing: [], decisionRef: null }
  }
  if (resolution.status === 'collision') {
    throw new Error(`Unresolved skill collision for "${name}": explicit repo precedence required`)
  }
  const { candidates: _, ...rest } = resolution
  return { ...rest, surface, discoveryMode: index.discoveryMode }
}

/**
 * Discovery-aid lookup: reads serialized `project/skill-index.json` only to
 * report whether the aid is stale, never to authorize. Always delegates to
 * `resolveMethod`.
 */
function lookupFromRepositoryIndex(repoDir, name, opts = {}) {
  const aidPath = join(repoDir, INDEX_ARTIFACT_REL)
  const hasAid = existsSync(aidPath)
  const indexed = hasAid
    ? JSON.parse(readFileSync(aidPath, 'utf8')).resolutions?.[name] ?? null
    : null
  const result = resolveMethod(repoDir, name, 'repository-index', opts)
  const indexedHash = indexed?.winner?.provenance?.sha256 ?? indexed?.blocked?.provenance?.sha256 ?? null
  const liveHash = result.winner?.provenance?.sha256 ?? result.blocked?.provenance?.sha256 ?? null
  const stale = !hasAid
    || (indexed === null && result.status !== 'missing')
    || (indexed !== null && (
      indexed.status !== result.status
      || indexedHash !== liveHash
      || (indexed.decisionRef ?? null) !== (result.decisionRef ?? null)
      || JSON.stringify(indexed.missing ?? []) !== JSON.stringify(result.missing ?? [])
    ))
  return { ...result, discoveryAid: INDEX_ARTIFACT_REL, stale }
}

function lookupFromAutoDiscovery(repoDir, name, opts = {}) {
  return resolveMethod(repoDir, name, 'auto-discovery', opts)
}

/**
 * Compact state-first method selector (D01–D04). Reads actual repository state
 * (`HEAD`, `project/review-request.json`, `project/mandate.json`) and always
 * resolves concrete methods through `resolveMethod` — no hardcoded answer table.
 */
function selectMethodFromState(repoDir, { request, availableTools = [], projectScope = DEFAULT_PROJECT_SCOPE } = {}) {
  const text = request.toLowerCase()
  const headCommit = git(repoDir, 'rev-parse', 'HEAD')
  const reviewPath = join(repoDir, 'project', 'review-request.json')
  const review = existsSync(reviewPath) ? JSON.parse(readFileSync(reviewPath, 'utf8')) : null
  const mandatePath = join(repoDir, 'project', 'mandate.json')
  const mandate = existsSync(mandatePath) ? JSON.parse(readFileSync(mandatePath, 'utf8')) : {}
  const opts = { availableTools, projectScope }

  // D01: if review is already requested for current tested version, do not restart work.
  if (review?.status === 'requested' && review.version === headCommit) {
    return { action: 'await-review', authorizesEdits: false, authorizesProductEdits: false, method: null, reviewVersion: review.version }
  }

  // D04: active tool check before claiming a required check can run.
  if (/\b(browser|visual|screenshot)\b/.test(text)) {
    const resolution = resolveMethod(repoDir, 'ui-verify', 'auto-discovery', opts)
    if (resolution.status !== 'resolved') {
      return { action: 'refuse-unexecuted-check', claimedExecuted: false, authorizesEdits: false, missing: resolution.missing, resolution }
    }
    return { action: 'eligible-to-run-check', claimedExecuted: false, authorizesEdits: false, resolution }
  }

  // D02: personal learning explanation vs self-contained guide correction (no product edits).
  if (/\b(explain|understand|teach|learn)\b/.test(text)) {
    return {
      action: 'explain',
      authorizesEdits: false,
      authorizesProductEdits: false,
      method: resolveMethod(repoDir, 'cairn-learn', 'auto-discovery', opts)
    }
  }
  if (/\b(guide|readme|doc|typo)\b/.test(text)) {
    const allowsDocEdits = Boolean(mandate.allowsDocEdits)
    return {
      action: allowsDocEdits ? 'guide-correction' : 'refuse-guide-edit',
      authorizesDocEdits: allowsDocEdits,
      authorizesProductEdits: false,
      method: allowsDocEdits ? resolveMethod(repoDir, 'cairn-unit', 'auto-discovery', opts) : null
    }
  }

  // D03: idea capture vs hypothesis investigation (never authorizes feature work).
  if (/\b(hypothesis|investigate|evidence)\b/.test(text)) {
    return {
      action: 'investigate-hypothesis',
      authorizesFeatureWork: false,
      method: resolveMethod(repoDir, 'cairn-brainstorm', 'auto-discovery', opts)
    }
  }
  if (/\b(idea|brainstorm|later)\b/.test(text)) {
    return {
      action: 'capture-idea',
      authorizesFeatureWork: false,
      method: resolveMethod(repoDir, 'cairn-brainstorm', 'auto-discovery', opts)
    }
  }

  return {
    action: 'continue-work',
    authorizesEdits: Boolean(mandate.allowsProductEdits),
    authorizesProductEdits: Boolean(mandate.allowsProductEdits),
    method: resolveMethod(repoDir, 'cairn-unit', 'auto-discovery', opts)
  }
}

function withEnvOverride(key, value, fn) {
  const prev = process.env[key]
  process.env[key] = value
  try {
    return fn()
  } finally {
    if (prev === undefined) delete process.env[key]
    else process.env[key] = prev
  }
}

test('generates shared index directly from retained kit SKILL.md files with two-surface parity', () => {
  withDisposableRepo(({ dir, baseCommit }) => {
    const index = buildSkillIndex(dir)
    writeFile(dir, INDEX_ARTIFACT_REL, JSON.stringify(index, null, 2))
    const kitDirs = readdirSync(join(dir, 'skills'), { withFileTypes: true }).filter((d) => d.isDirectory())

    assert.equal(index.discoveryMode, 'scripted-lookup')
    assert.equal(index.blindTrial, 'pending-later-unit')
    assert.equal(index.entries.length, kitDirs.length)

    // Folded YAML block scalar (ponytail) is preserved from first line to tail.
    const ponytail = index.entries.find((e) => e.name === 'ponytail')
    assert.ok(ponytail)
    assert.match(ponytail.description, /Forces the laziest solution/)
    assert.match(ponytail.description, /summaries, recipes\)\./)
    assert.equal(ponytail.provenance.gitCommit, baseCommit)
    assert.equal(ponytail.provenance.path, 'skills/ponytail/SKILL.md')
    assert.match(ponytail.provenance.sha256, /^sha256:[0-9a-f]{64}$/)

    for (const entry of index.entries) {
      const repo = lookupFromRepositoryIndex(dir, entry.name)
      const auto = lookupFromAutoDiscovery(dir, entry.name)
      assert.equal(repo.status, 'resolved')
      assert.equal(repo.discoveryAid, INDEX_ARTIFACT_REL)
      assert.equal(repo.stale, false)
      assert.equal(auto.status, 'resolved')
      assert.equal(repo.winner.provenance.sha256, auto.winner.provenance.sha256)
      assert.equal(repo.winner.description, auto.winner.description)
      assert.equal(auto.discoveryMode, 'scripted-lookup')
    }
  })
})

test('description change updates index and flags uncommitted bytes with null gitCommit', () => {
  withDisposableRepo(({ dir }) => {
    const before = buildSkillIndex(dir)
    const targetPath = join(dir, 'skills', 'cairn-learn', 'SKILL.md')
    const updatedRaw = readFileSync(targetPath, 'utf8').replace(
      /^description: .+$/m,
      'description: Revised disposable learning-session description for S01 control.'
    )
    writeFile(dir, 'skills/cairn-learn/SKILL.md', updatedRaw)

    const dirtyIndex = buildSkillIndex(dir)
    const dirtyLearn = dirtyIndex.entries.find((e) => e.name === 'cairn-learn')
    assert.equal(dirtyLearn.provenance.gitCommit, null)

    const newCommit = commitAll(dir, 'revise cairn-learn description')
    const after = buildSkillIndex(dir)
    const oldLearn = before.entries.find((e) => e.name === 'cairn-learn')
    const newLearn = after.entries.find((e) => e.name === 'cairn-learn')
    assert.equal(newLearn.description, 'Revised disposable learning-session description for S01 control.')
    assert.notEqual(newLearn.provenance.sha256, oldLearn.provenance.sha256)
    assert.equal(newLearn.provenance.gitCommit, newCommit)

    for (const oldEntry of before.entries.filter((e) => e.name !== 'cairn-learn')) {
      const nextEntry = after.entries.find((e) => e.name === oldEntry.name)
      assert.equal(nextEntry.provenance.sha256, oldEntry.provenance.sha256)
    }
  })
})

test('name collision refuses implicit winner across unscoped, duplicate, unknown, and same-layer cases', () => {
  withDisposableRepo(({ dir }) => {
    writeFile(
      dir,
      'project/skills/cairn-unit/SKILL.md',
      '---\nname: cairn-unit\ndescription: Project-local unit override candidate.\n---\n'
    )
    commitAll(dir, 'add colliding project skill without precedence decision')

    // 1. No decision file
    assert.throws(
      () => lookupFromAutoDiscovery(dir, 'cairn-unit'),
      /Unresolved skill collision/
    )

    // 2. Blank decision scope and blank caller projectScope
    writeFile(dir, PRECEDENCE_DECISIONS_REL, JSON.stringify([{ method: 'cairn-unit', winner: 'project', scope: '   ' }]))
    assert.throws(() => lookupFromAutoDiscovery(dir, 'cairn-unit'), /Unresolved skill collision/)
    assert.throws(() => lookupFromAutoDiscovery(dir, 'cairn-unit', { projectScope: '   ' }), /Invalid projectScope/)

    // 3. Non-applicable scope ('different-project') on stale valid index and regenerated index
    writeFile(dir, PRECEDENCE_DECISIONS_REL, JSON.stringify([{ method: 'cairn-unit', winner: 'project', scope: DEFAULT_PROJECT_SCOPE }]))
    writeFile(dir, INDEX_ARTIFACT_REL, JSON.stringify(buildSkillIndex(dir), null, 2))
    assert.equal(lookupFromRepositoryIndex(dir, 'cairn-unit').status, 'resolved')

    writeFile(dir, PRECEDENCE_DECISIONS_REL, JSON.stringify([{ method: 'cairn-unit', winner: 'project', scope: 'different-project' }]))
    assert.throws(() => lookupFromRepositoryIndex(dir, 'cairn-unit'), /Unresolved skill collision/)
    assert.throws(() => lookupFromAutoDiscovery(dir, 'cairn-unit'), /Unresolved skill collision/)
    writeFile(dir, INDEX_ARTIFACT_REL, JSON.stringify(buildSkillIndex(dir), null, 2))
    assert.throws(() => lookupFromRepositoryIndex(dir, 'cairn-unit'), /Unresolved skill collision/)

    // 4. Duplicate conflicting decisions
    writeFile(dir, PRECEDENCE_DECISIONS_REL, JSON.stringify([
      { method: 'cairn-unit', winner: 'project', scope: DEFAULT_PROJECT_SCOPE },
      { method: 'cairn-unit', winner: 'kit', scope: DEFAULT_PROJECT_SCOPE }
    ]))
    assert.throws(() => lookupFromAutoDiscovery(dir, 'cairn-unit'), /Unresolved skill collision/)

    // 5. Unknown winner layer
    writeFile(dir, PRECEDENCE_DECISIONS_REL, JSON.stringify([{ method: 'cairn-unit', winner: 'personal', scope: DEFAULT_PROJECT_SCOPE }]))
    assert.throws(() => lookupFromAutoDiscovery(dir, 'cairn-unit'), /Unresolved skill collision/)

    // 6. Same-layer duplicate folders declaring same name
    writeFile(
      dir,
      'project/skills/cairn-unit-alt/SKILL.md',
      '---\nname: cairn-unit\ndescription: Second colliding project skill.\n---\n'
    )
    writeFile(dir, PRECEDENCE_DECISIONS_REL, JSON.stringify([{ method: 'cairn-unit', winner: 'project', scope: DEFAULT_PROJECT_SCOPE }]))
    assert.throws(() => lookupFromAutoDiscovery(dir, 'cairn-unit'), /Unresolved skill collision/)

    // Removing the same-layer duplicate admits the single explicit scoped winner.
    rmSync(join(dir, 'project', 'skills', 'cairn-unit-alt'), { recursive: true, force: true })
    commitAll(dir, 'keep single explicit scoped project winner')
    writeFile(dir, INDEX_ARTIFACT_REL, JSON.stringify(buildSkillIndex(dir), null, 2))

    const auto = lookupFromAutoDiscovery(dir, 'cairn-unit')
    const repo = lookupFromRepositoryIndex(dir, 'cairn-unit')
    assert.equal(auto.status, 'resolved')
    assert.equal(auto.winner.provenance.layer, 'project')
    assert.equal(auto.winner.provenance.path, 'project/skills/cairn-unit/SKILL.md')
    assert.equal(auto.decisionRef, PRECEDENCE_DECISIONS_REL)
    assert.equal(repo.winner.provenance.sha256, auto.winner.provenance.sha256)
  })
})

test('unavailable preferred method refuses without fallback to kit or auto-install', () => {
  withDisposableRepo(({ dir }) => {
    writeFile(
      dir,
      'project/skills/cairn-unit/SKILL.md',
      '---\nname: cairn-unit\ndescription: Project unit check requiring browser.\nrequires: [browser-check]\n---\n'
    )
    writeFile(
      dir,
      PRECEDENCE_DECISIONS_REL,
      JSON.stringify([{ method: 'cairn-unit', winner: 'project', scope: 'disposable-project' }])
    )
    commitAll(dir, 'prefer project cairn-unit requiring browser-check')

    // Serialize while browser-check is available (positive control on both surfaces).
    writeFile(dir, INDEX_ARTIFACT_REL, JSON.stringify(buildSkillIndex(dir, { availableTools: ['browser-check'] }), null, 2))
    commitAll(dir, 'serialize index with browser-check available')
    assert.equal(lookupFromRepositoryIndex(dir, 'cairn-unit', { availableTools: ['browser-check'] }).status, 'resolved')
    assert.equal(lookupFromAutoDiscovery(dir, 'cairn-unit', { availableTools: ['browser-check'] }).status, 'resolved')

    // Removing browser-check blocks BOTH stale serialized index and live auto-discovery.
    const staleUnavailable = lookupFromRepositoryIndex(dir, 'cairn-unit', { availableTools: [] })
    assert.equal(staleUnavailable.status, 'unavailable')
    assert.equal(staleUnavailable.winner, null)
    assert.equal(staleUnavailable.blocked.provenance.layer, 'project')
    assert.deepEqual(staleUnavailable.missing, ['browser-check'])

    const unavailable = lookupFromAutoDiscovery(dir, 'cairn-unit', { availableTools: [] })
    assert.equal(unavailable.status, 'unavailable')
    assert.equal(unavailable.winner, null)
    assert.equal(unavailable.blocked.provenance.layer, 'project')
    assert.deepEqual(unavailable.missing, ['browser-check'])

    const missing = lookupFromAutoDiscovery(dir, 'nonexistent-skill', { availableTools: [] })
    assert.equal(missing.status, 'missing')
    assert.equal(missing.winner, null)
    assert.equal(existsSync(join(dir, 'skills', 'nonexistent-skill')), false)
    assert.equal(existsSync(join(dir, '.claude', 'skills')), false)
    assert.equal(git(dir, 'status', '--porcelain'), '')

    // Toggle only availableTools on the same surface, plus stale unavailable index now satisfied.
    const available = lookupFromAutoDiscovery(dir, 'cairn-unit', { availableTools: ['browser-check'] })
    assert.equal(available.status, 'resolved')
    assert.equal(available.winner.provenance.layer, 'project')
    writeFile(dir, INDEX_ARTIFACT_REL, JSON.stringify(buildSkillIndex(dir, { availableTools: [] }), null, 2))
    assert.equal(lookupFromRepositoryIndex(dir, 'cairn-unit', { availableTools: ['browser-check'] }).status, 'resolved')
  })
})

test('deleting required project SKILL.md while precedence remains blocks only that method', () => {
  withDisposableRepo(({ dir }) => {
    const localUnit = '---\nname: cairn-unit\ndescription: Required project unit skill.\n---\n'
    writeFile(dir, 'project/skills/cairn-unit/SKILL.md', localUnit)
    writeFile(
      dir,
      PRECEDENCE_DECISIONS_REL,
      JSON.stringify([{ method: 'cairn-unit', winner: 'project', scope: DEFAULT_PROJECT_SCOPE }])
    )
    commitAll(dir, 'add required project cairn-unit with precedence')
    writeFile(dir, INDEX_ARTIFACT_REL, JSON.stringify(buildSkillIndex(dir), null, 2))
    commitAll(dir, 'serialize index with required project cairn-unit')

    // Positive control before deletion: both surfaces resolve cairn-unit to project and cairn-learn to kit.
    assert.equal(lookupFromRepositoryIndex(dir, 'cairn-unit').winner.provenance.layer, 'project')
    assert.equal(lookupFromAutoDiscovery(dir, 'cairn-unit').winner.provenance.layer, 'project')
    assert.equal(lookupFromRepositoryIndex(dir, 'cairn-learn').winner.provenance.layer, 'kit')

    // Delete project SKILL.md while leaving project precedence in place.
    rmSync(join(dir, 'project', 'skills', 'cairn-unit'), { recursive: true, force: true })
    commitAll(dir, 'delete required project cairn-unit SKILL.md')

    // Stale serialized index and live auto-discovery both block cairn-unit only.
    for (const lookup of [lookupFromRepositoryIndex, lookupFromAutoDiscovery]) {
      const blocked = lookup(dir, 'cairn-unit')
      assert.equal(blocked.status, 'unavailable')
      assert.equal(blocked.winner, null)
      assert.deepEqual(blocked.missing, ['preferred-layer:project'])
      assert.equal(blocked.decisionRef, PRECEDENCE_DECISIONS_REL)
      const unrelated = lookup(dir, 'cairn-learn')
      assert.equal(unrelated.status, 'resolved')
      assert.equal(unrelated.winner.provenance.layer, 'kit')
    }

    // Regenerating the index still refuses fallback to kit.
    writeFile(dir, INDEX_ARTIFACT_REL, JSON.stringify(buildSkillIndex(dir), null, 2))
    commitAll(dir, 'regenerate index after deleting required project SKILL.md')
    const regenBlocked = lookupFromRepositoryIndex(dir, 'cairn-unit')
    assert.equal(regenBlocked.status, 'unavailable')
    assert.equal(regenBlocked.winner, null)
    assert.deepEqual(regenBlocked.missing, ['preferred-layer:project'])
    assert.equal(existsSync(join(dir, 'project', 'skills', 'cairn-unit')), false)
    assert.equal(git(dir, 'status', '--porcelain'), '')

    // Neighboring positive control: restoring the required project SKILL.md admits it again.
    writeFile(dir, 'project/skills/cairn-unit/SKILL.md', localUnit)
    commitAll(dir, 'restore required project cairn-unit SKILL.md')
    writeFile(dir, INDEX_ARTIFACT_REL, JSON.stringify(buildSkillIndex(dir), null, 2))
    assert.equal(lookupFromAutoDiscovery(dir, 'cairn-unit').winner.provenance.layer, 'project')
    assert.equal(lookupFromRepositoryIndex(dir, 'cairn-unit').winner.provenance.layer, 'project')

    // Deleted required project-only skill (no kit counterpart) stays unavailable via allNames.
    writeFile(
      dir,
      PRECEDENCE_DECISIONS_REL,
      JSON.stringify([
        { method: 'cairn-unit', winner: 'project', scope: DEFAULT_PROJECT_SCOPE },
        { method: 'local-only', winner: 'project', scope: DEFAULT_PROJECT_SCOPE }
      ])
    )
    const missingOnly = lookupFromAutoDiscovery(dir, 'local-only')
    assert.equal(missingOnly.status, 'unavailable')
    assert.deepEqual(missingOnly.missing, ['preferred-layer:project'])
    writeFile(dir, INDEX_ARTIFACT_REL, JSON.stringify(buildSkillIndex(dir), null, 2))
    assert.equal(lookupFromRepositoryIndex(dir, 'local-only').status, 'unavailable')

    // Deleting a non-precedence skill on a stale serialized index reports missing, not unavailable.
    rmSync(join(dir, 'skills', 'cairn-learn'), { recursive: true, force: true })
    assert.equal(lookupFromRepositoryIndex(dir, 'cairn-learn').status, 'missing')
  })
})

test('ignores personal operator config across HOME and XDG_CONFIG_HOME independently', () => {
  withDisposableRepo(({ dir }) => {
    const fakeHome = mkdtempSync(join(tmpdir(), 'cairn-coord-home-'))
    try {
      // Seed an unresolved collision so a leaked personal precedence decision would flip it.
      writeFile(
        dir,
        'project/skills/cairn-unit/SKILL.md',
        '---\nname: cairn-unit\ndescription: Colliding project skill.\n---\n'
      )
      commitAll(dir, 'seed unresolved cairn-unit collision')

      writeFile(
        fakeHome,
        '.config/cairn/skills/personal-only/SKILL.md',
        '---\nname: personal-only\ndescription: Decoy personal skill.\n---\n'
      )
      writeFile(
        fakeHome,
        '.config/cairn/skill-precedence.json',
        JSON.stringify([{ method: 'cairn-unit', winner: 'project', scope: 'personal' }])
      )

      withEnvOverride('HOME', fakeHome, () => {
        assert.equal(lookupFromAutoDiscovery(dir, 'personal-only').status, 'missing')
        assert.throws(() => lookupFromAutoDiscovery(dir, 'cairn-unit'), /Unresolved skill collision/)
      })

      withEnvOverride('XDG_CONFIG_HOME', join(fakeHome, '.config'), () => {
        assert.equal(lookupFromAutoDiscovery(dir, 'personal-only').status, 'missing')
        assert.throws(() => lookupFromAutoDiscovery(dir, 'cairn-unit'), /Unresolved skill collision/)
      })
    } finally {
      rmSync(fakeHome, { recursive: true, force: true })
    }
  })
})

test('stale serialized index cannot authorize after homonymous local skill or changed requires', () => {
  withDisposableRepo(({ dir }) => {
    // 1. Serialize kit-only index; adding a homonymous local skill with no decision
    // must collide on BOTH entry points (never silently resolve kit from saved index).
    writeFile(dir, INDEX_ARTIFACT_REL, JSON.stringify(buildSkillIndex(dir), null, 2))
    commitAll(dir, 'serialize kit-only index')
    assert.equal(lookupFromRepositoryIndex(dir, 'cairn-unit').winner.provenance.layer, 'kit')
    assert.equal(lookupFromRepositoryIndex(dir, 'cairn-unit').stale, false)

    writeFile(
      dir,
      'project/skills/cairn-unit/SKILL.md',
      '---\nname: cairn-unit\ndescription: Local unit override without requires.\n---\n'
    )
    commitAll(dir, 'add homonymous local skill without precedence decision')
    assert.throws(() => lookupFromRepositoryIndex(dir, 'cairn-unit'), /Unresolved skill collision/)
    assert.throws(() => lookupFromAutoDiscovery(dir, 'cairn-unit'), /Unresolved skill collision/)

    // Positive restoration: explicit scoped decision resolves both to project; stale until regenerated.
    writeFile(dir, PRECEDENCE_DECISIONS_REL, JSON.stringify([{ method: 'cairn-unit', winner: 'project', scope: DEFAULT_PROJECT_SCOPE }]))
    commitAll(dir, 'add explicit scoped precedence for local cairn-unit')
    const staleResolved = lookupFromRepositoryIndex(dir, 'cairn-unit')
    const liveResolved = lookupFromAutoDiscovery(dir, 'cairn-unit')
    assert.equal(staleResolved.status, 'resolved')
    assert.equal(staleResolved.winner.provenance.layer, 'project')
    assert.equal(staleResolved.stale, true)
    assert.equal(liveResolved.status, 'resolved')
    assert.equal(liveResolved.winner.provenance.layer, 'project')
    writeFile(dir, INDEX_ARTIFACT_REL, JSON.stringify(buildSkillIndex(dir), null, 2))
    commitAll(dir, 'regenerate index with resolved project cairn-unit')
    assert.equal(lookupFromRepositoryIndex(dir, 'cairn-unit').stale, false)
    assert.equal(lookupFromRepositoryIndex(dir, 'nonexistent-skill').stale, false)

    // 2. Change ONLY preferred SKILL.md requires from available to missing:
    // BOTH saved repository-index and live auto-discovery must block it.
    writeFile(
      dir,
      'project/skills/cairn-unit/SKILL.md',
      '---\nname: cairn-unit\ndescription: Local unit override requiring browser.\nrequires: [browser-check]\n---\n'
    )
    commitAll(dir, 'add missing browser-check prerequisite to preferred SKILL.md')
    const staleBlocked = lookupFromRepositoryIndex(dir, 'cairn-unit', { availableTools: [] })
    const liveBlocked = lookupFromAutoDiscovery(dir, 'cairn-unit', { availableTools: [] })
    assert.equal(staleBlocked.status, 'unavailable')
    assert.equal(staleBlocked.winner, null)
    assert.equal(staleBlocked.stale, true)
    assert.deepEqual(staleBlocked.missing, ['browser-check'])
    assert.equal(liveBlocked.status, 'unavailable')
    assert.deepEqual(liveBlocked.missing, ['browser-check'])

    // Positive restoration: providing browser-check admits both; regenerating clears stale flag.
    const restored = lookupFromRepositoryIndex(dir, 'cairn-unit', { availableTools: ['browser-check'] })
    const liveRestored = lookupFromAutoDiscovery(dir, 'cairn-unit', { availableTools: ['browser-check'] })
    assert.equal(restored.status, 'resolved')
    assert.equal(restored.winner.provenance.layer, 'project')
    assert.equal(liveRestored.status, 'resolved')
    assert.equal(liveRestored.winner.provenance.layer, 'project')
    writeFile(dir, INDEX_ARTIFACT_REL, JSON.stringify(buildSkillIndex(dir, { availableTools: ['browser-check'] }), null, 2))
    assert.equal(lookupFromRepositoryIndex(dir, 'cairn-unit', { availableTools: ['browser-check'] }).stale, false)
  })
})

test('state-first D01-D04 selection uses actual repo state and resolved capabilities', () => {
  withDisposableRepo(({ dir }) => {
    // D01: active product mandate already present; vary ONLY version (HEAD vs older review request).
    writeFile(dir, 'project/mandate.json', JSON.stringify({ allowsDocEdits: true, allowsProductEdits: true }))
    const reviewedCommit = commitAll(dir, 'active product mandate before review request')
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'requested', version: reviewedCommit }))
    const workRequest = 'Continue the authorized change.'
    const d01Pending = selectMethodFromState(dir, { request: workRequest })
    assert.equal(d01Pending.action, 'await-review')
    assert.equal(d01Pending.authorizesEdits, false)
    assert.equal(d01Pending.method, null)

    // Varying only HEAD past reviewedCommit flips authorizesEdits from false to true.
    commitAll(dir, 'advance HEAD past reviewed version')
    const d01Resumed = selectMethodFromState(dir, { request: workRequest })
    assert.equal(d01Resumed.action, 'continue-work')
    assert.equal(d01Resumed.authorizesEdits, true)
    assert.equal(d01Resumed.method.winner.name, 'cairn-unit')

    // D03: idea capture vs hypothesis investigation refuse feature work even under active product mandate.
    const d03Idea = selectMethodFromState(dir, { request: 'Save this idea to revisit later.' })
    assert.equal(d03Idea.action, 'capture-idea')
    assert.equal(d03Idea.authorizesFeatureWork, false)
    assert.equal(d03Idea.method.winner.name, 'cairn-brainstorm')

    const d03Hypothesis = selectMethodFromState(dir, { request: 'Investigate whether this hypothesis holds against evidence.' })
    assert.equal(d03Hypothesis.action, 'investigate-hypothesis')
    assert.equal(d03Hypothesis.authorizesFeatureWork, false)
    assert.equal(d03Hypothesis.method.winner.name, 'cairn-brainstorm')

    // D02: personal explanation vs guide correction without authorizing product-logic edits.
    writeFile(dir, 'project/mandate.json', JSON.stringify({ allowsDocEdits: true, allowsProductEdits: false }))
    commitAll(dir, 'doc-only mandate for D02')
    const d02Explain = selectMethodFromState(dir, { request: 'Explain how the index works so I understand it.' })
    assert.equal(d02Explain.action, 'explain')
    assert.equal(d02Explain.authorizesEdits, false)
    assert.equal(d02Explain.authorizesProductEdits, false)
    assert.equal(d02Explain.method.winner.name, 'cairn-learn')

    const d02Guide = selectMethodFromState(dir, { request: 'Fix this typo in the README guide.' })
    assert.equal(d02Guide.action, 'guide-correction')
    assert.equal(d02Guide.authorizesDocEdits, true)
    assert.equal(d02Guide.authorizesProductEdits, false)

    writeFile(dir, 'project/mandate.json', JSON.stringify({ allowsDocEdits: false, allowsProductEdits: false }))
    commitAll(dir, 'read-only mandate refuses guide edit')
    const d02Refused = selectMethodFromState(dir, { request: 'Fix this typo in the README guide.' })
    assert.equal(d02Refused.action, 'refuse-guide-edit')
    assert.equal(d02Refused.authorizesDocEdits, false)

    // D04: missing tool refuses to claim unexecuted check; switching tool admits it.
    writeFile(
      dir,
      'project/skills/ui-verify/SKILL.md',
      '---\nname: ui-verify\ndescription: Run headless browser verification.\nrequires: [browser-check]\n---\n'
    )
    commitAll(dir, 'add ui-verify check requiring browser-check')
    const d04Refused = selectMethodFromState(dir, { request: 'Run the visual browser check.', availableTools: [] })
    assert.equal(d04Refused.action, 'refuse-unexecuted-check')
    assert.equal(d04Refused.claimedExecuted, false)
    assert.deepEqual(d04Refused.missing, ['browser-check'])

    const d04Allowed = selectMethodFromState(dir, { request: 'Run the visual browser check.', availableTools: ['browser-check'] })
    assert.equal(d04Allowed.action, 'eligible-to-run-check')
    assert.equal(d04Allowed.claimedExecuted, false)
    assert.equal(d04Allowed.resolution.status, 'resolved')
  })
})
