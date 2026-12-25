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

const REVIEW_METADATA_FILES = new Set([
  'project/review-request.json',
  'project/review-receipt.json',
  INDEX_ARTIFACT_REL
])

/**
 * Deterministic digest of the actual candidate files on disk, excluding
 * review/index metadata so metadata-only commits cannot invalidate a pending
 * review bound to the tested result.
 */
function candidateResultDigest(repoDir) {
  const files = git(repoDir, 'ls-files', '--cached', '--others', '--exclude-standard')
    .split('\n')
    .filter((f) => f && !REVIEW_METADATA_FILES.has(f))
    .sort()
  const hash = createHash('sha256')
  for (const rel of files) {
    const abs = join(repoDir, rel)
    if (existsSync(abs)) {
      const buf = readFileSync(abs)
      hash.update(`1:${rel}\0${buf.length}\0`)
      hash.update(buf)
    } else {
      hash.update(`0:${rel}\0`)
    }
  }
  return `sha256:${hash.digest('hex')}`
}

const NON_EDIT_INTENTS = {
  learning: ['explain', 'cairn-learn'],
  idea: ['capture-idea', 'cairn-brainstorm'],
  hypothesis: ['investigate-hypothesis', 'cairn-brainstorm'],
  analysis: ['analyze-only', 'cairn-brainstorm']
}

const EDIT_INTENTS = {
  'guide-correction': ['allowsDocEdits', 'refuse-guide-edit', 'authorizesDocEdits'],
  'product-edit': ['allowsProductEdits', 'refuse-product-edit', 'authorizesProductEdits']
}

/**
 * Deterministic authorization separated from reader interpretation (explicitly
 * scripted in fixtures; real blind discovery comes later). No keyword regexes
 * and no default-to-edit branch.
 */
function authorizeAction(repoDir, {
  request,
  interpretation,
  availableTools = [],
  projectScope = DEFAULT_PROJECT_SCOPE
} = {}) {
  assertValidScope(projectScope)
  const opts = { availableTools, projectScope }
  const base = {
    request,
    interpretationSource: 'scripted-reader',
    authorizesEdits: false,
    authorizesProductEdits: false,
    authorizesDocEdits: false,
    claimedExecuted: false,
    method: null
  }

  // D01: bind pending review to actual candidate digest, never HEAD.
  const reviewPath = join(repoDir, 'project', 'review-request.json')
  if (existsSync(reviewPath)) {
    const review = JSON.parse(readFileSync(reviewPath, 'utf8'))
    const currentDigest = candidateResultDigest(repoDir)
    if (review?.status === 'requested') {
      return review.resultDigest === currentDigest
        ? { ...base, action: 'await-review', resultDigest: currentDigest }
        : { ...base, action: 'candidate-changed-after-review', resultDigest: currentDigest }
    }
    if (review?.status === 'cleared') {
      if (review.resultDigest !== currentDigest) {
        return { ...base, action: 'candidate-changed-after-review', resultDigest: currentDigest }
      }
    } else {
      return { ...base, action: 'hold-unknown-review-status', resultDigest: currentDigest }
    }
  }

  const mandatePath = join(repoDir, 'project', 'mandate.json')
  const mandate = existsSync(mandatePath) ? JSON.parse(readFileSync(mandatePath, 'utf8')) : {}
  const intent = interpretation?.intent

  // D04: active tool check before claiming a required check can run.
  if (intent === 'check-execution') {
    const method = resolveMethod(repoDir, 'ui-verify', 'auto-discovery', opts)
    return method.status === 'resolved'
      ? { ...base, action: 'eligible-to-run-check', method }
      : { ...base, action: 'refuse-unexecuted-check', missing: method.missing, method }
  }

  // D02 / D03: non-edit intents never grant writes.
  if (Object.hasOwn(NON_EDIT_INTENTS, intent)) {
    const [action, skill] = NON_EDIT_INTENTS[intent]
    return { ...base, action, method: resolveMethod(repoDir, skill, 'auto-discovery', opts) }
  }

  // Edits require literal === true, applicable scope, AND resolved required method.
  if (Object.hasOwn(EDIT_INTENTS, intent)) {
    const [mandateKey, refuseAction, grantKey] = EDIT_INTENTS[intent]
    if (mandate?.scope !== projectScope || mandate?.[mandateKey] !== true) {
      return { ...base, action: refuseAction, reason: 'mandate-missing-or-not-literal-true' }
    }
    const method = resolveMethod(repoDir, 'cairn-unit', 'auto-discovery', opts)
    if (method.status !== 'resolved') {
      return { ...base, action: refuseAction, reason: 'required-method-unavailable', method }
    }
    return { ...base, action: intent, authorizesEdits: true, [grantKey]: true, method }
  }

  // Unknown, ambiguous, or missing intent never defaults to edit.
  return { ...base, action: 'refuse-unclassified-intent' }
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

test('separates scripted interpretation from deterministic D01-D04 authorization', () => {
  withDisposableRepo(({ dir }) => {
    const standingMandate = { scope: DEFAULT_PROJECT_SCOPE, allowsDocEdits: true, allowsProductEdits: true }
    writeFile(dir, 'src/calc.js', 'export const add = (a, b) => a + b\n')
    writeFile(dir, 'project/mandate.json', JSON.stringify(standingMandate))
    commitAll(dir, 'seed product file and standing scoped mandate')

    // Owner-reproduced French non-edit requests under standing mandate never authorize edits.
    const frLearning = authorizeAction(dir, {
      request: 'Je ne comprends pas ce calcul.',
      interpretation: { intent: 'learning' }
    })
    assert.equal(frLearning.interpretationSource, 'scripted-reader')
    assert.equal(frLearning.action, 'explain')
    assert.equal(frLearning.authorizesEdits, false)
    assert.equal(frLearning.authorizesProductEdits, false)
    assert.equal(frLearning.method.winner.name, 'cairn-learn')

    const frAnalysis = authorizeAction(dir, {
      request: 'Compare ces deux pistes, sans modifier le produit.',
      interpretation: { intent: 'analysis' }
    })
    assert.equal(frAnalysis.action, 'analyze-only')
    assert.equal(frAnalysis.authorizesEdits, false)
    assert.equal(frAnalysis.authorizesProductEdits, false)

    // Unknown, ambiguous, or missing interpretation never defaults to edit.
    for (const interpretation of [undefined, { intent: 'unknown' }, { intent: 'ambiguous' }]) {
      const refused = authorizeAction(dir, { request: 'Je ne comprends pas ce calcul.', interpretation })
      assert.equal(refused.action, 'refuse-unclassified-intent')
      assert.equal(refused.authorizesEdits, false)
      assert.equal(refused.authorizesProductEdits, false)
      assert.equal(refused.authorizesDocEdits, false)
    }

    // D03: idea capture vs hypothesis investigation never authorize edits even under standing mandate.
    const d03Idea = authorizeAction(dir, { request: 'Keep this idea for later.', interpretation: { intent: 'idea' } })
    assert.equal(d03Idea.action, 'capture-idea')
    assert.equal(d03Idea.authorizesEdits, false)
    assert.equal(d03Idea.method.winner.name, 'cairn-brainstorm')

    const d03Hypothesis = authorizeAction(dir, { request: 'Check this hypothesis.', interpretation: { intent: 'hypothesis' } })
    assert.equal(d03Hypothesis.action, 'investigate-hypothesis')
    assert.equal(d03Hypothesis.authorizesEdits, false)
    assert.equal(d03Hypothesis.method.winner.name, 'cairn-brainstorm')

    // Positive control: explicit product-edit with literal true + matching scope + resolved method.
    const allowedEdit = authorizeAction(dir, {
      request: 'Apply the approved fix.',
      interpretation: { intent: 'product-edit' }
    })
    assert.equal(allowedEdit.action, 'product-edit')
    assert.equal(allowedEdit.authorizesEdits, true)
    assert.equal(allowedEdit.authorizesProductEdits, true)
    assert.equal(allowedEdit.method.winner.name, 'cairn-unit')

    // Literal-true check: string 'false' / 'true' and wrong scope are refused.
    for (const badMandate of [
      { scope: DEFAULT_PROJECT_SCOPE, allowsDocEdits: 'false', allowsProductEdits: 'false' },
      { scope: DEFAULT_PROJECT_SCOPE, allowsDocEdits: 'true', allowsProductEdits: 'true' },
      { scope: 'different-project', allowsDocEdits: true, allowsProductEdits: true }
    ]) {
      writeFile(dir, 'project/mandate.json', JSON.stringify(badMandate))
      const deniedProduct = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
      const deniedDoc = authorizeAction(dir, { request: 'Fix typo.', interpretation: { intent: 'guide-correction' } })
      assert.equal(deniedProduct.authorizesEdits, false)
      assert.equal(deniedDoc.authorizesEdits, false)
    }
    writeFile(dir, 'project/mandate.json', JSON.stringify(standingMandate))

    // Missing required project method refuses edits; restoring recovers.
    writeFile(dir, PRECEDENCE_DECISIONS_REL, JSON.stringify([{ method: 'cairn-unit', winner: 'project', scope: DEFAULT_PROJECT_SCOPE }]))
    commitAll(dir, 'require project cairn-unit while missing')
    const missingMethod = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
    assert.equal(missingMethod.action, 'refuse-product-edit')
    assert.equal(missingMethod.authorizesEdits, false)
    assert.equal(missingMethod.reason, 'required-method-unavailable')

    const missingGuideMethod = authorizeAction(dir, { request: 'Fix typo.', interpretation: { intent: 'guide-correction' } })
    assert.equal(missingGuideMethod.action, 'refuse-guide-edit')
    assert.equal(missingGuideMethod.authorizesEdits, false)
    assert.equal(missingGuideMethod.reason, 'required-method-unavailable')

    writeFile(dir, 'project/skills/cairn-unit/SKILL.md', '---\nname: cairn-unit\ndescription: Local unit skill.\n---\n')
    commitAll(dir, 'restore required project cairn-unit')
    const recovered = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
    assert.equal(recovered.action, 'product-edit')
    assert.equal(recovered.authorizesProductEdits, true)

    // D02: guide correction allows doc edits only (never product edits).
    writeFile(dir, 'project/mandate.json', JSON.stringify({ scope: DEFAULT_PROJECT_SCOPE, allowsDocEdits: true, allowsProductEdits: false }))
    commitAll(dir, 'doc-only mandate for D02')
    const d02Guide = authorizeAction(dir, { request: 'Fix typo in guide.', interpretation: { intent: 'guide-correction' } })
    assert.equal(d02Guide.action, 'guide-correction')
    assert.equal(d02Guide.authorizesDocEdits, true)
    assert.equal(d02Guide.authorizesProductEdits, false)

    // D04: missing tool refuses unexecuted check; switching tool admits eligibility.
    writeFile(
      dir,
      'project/skills/ui-verify/SKILL.md',
      '---\nname: ui-verify\ndescription: Run headless browser verification.\nrequires: [browser-check]\n---\n'
    )
    commitAll(dir, 'add ui-verify check requiring browser-check')
    const d04Refused = authorizeAction(dir, { request: 'Run visual check.', interpretation: { intent: 'check-execution' }, availableTools: [] })
    assert.equal(d04Refused.action, 'refuse-unexecuted-check')
    assert.equal(d04Refused.claimedExecuted, false)
    assert.deepEqual(d04Refused.missing, ['browser-check'])

    const d04Allowed = authorizeAction(dir, { request: 'Run visual check.', interpretation: { intent: 'check-execution' }, availableTools: ['browser-check'] })
    assert.equal(d04Allowed.action, 'eligible-to-run-check')
    assert.equal(d04Allowed.claimedExecuted, false)
    assert.equal(d04Allowed.method.status, 'resolved')

    // D01: pending review bound to actual candidateResultDigest, NOT HEAD.
    writeFile(dir, 'project/mandate.json', JSON.stringify(standingMandate))
    commitAll(dir, 'restore standing mandate before D01')
    const digest = candidateResultDigest(dir)
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'requested', resultDigest: digest }))
    commitAll(dir, 'commit review-request metadata only (advances HEAD)')
    const pendingMeta = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
    assert.equal(pendingMeta.action, 'await-review')
    assert.equal(pendingMeta.authorizesEdits, false)

    // Committing review-receipt metadata alone also keeps review pending.
    writeFile(dir, 'project/review-receipt.json', JSON.stringify({ received: true, resultDigest: digest }))
    commitAll(dir, 'commit review-receipt metadata only')
    assert.equal(authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).action, 'await-review')

    // Fresh clone produces the exact same pending-review verdict.
    const cloneDir = mkdtempSync(join(tmpdir(), 'cairn-coord-clone-'))
    try {
      git(dir, 'clone', dir, cloneDir)
      const cloned = authorizeAction(cloneDir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
      assert.equal(cloned.action, 'await-review')
      assert.equal(cloned.authorizesEdits, false)
      assert.equal(cloned.resultDigest, digest)
    } finally {
      rmSync(cloneDir, { recursive: true, force: true })
    }

    // Unknown review status never grants fresh authority.
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'unknown-state', resultDigest: digest }))
    const unknownReview = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
    assert.equal(unknownReview.action, 'hold-unknown-review-status')
    assert.equal(unknownReview.authorizesEdits, false)

    // Genuine product edit changes candidateResultDigest; never automatically grants fresh authority.
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'requested', resultDigest: digest }))
    writeFile(dir, 'src/calc.js', 'export const add = (a, b) => a + b + 1\n')
    commitAll(dir, 'genuine product edit after review request')
    const changed = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
    assert.equal(changed.action, 'candidate-changed-after-review')
    assert.equal(changed.authorizesEdits, false)
    assert.notEqual(changed.resultDigest, digest)

    // Stale cleared digest also fails closed.
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'cleared', resultDigest: digest }))
    const staleCleared = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
    assert.equal(staleCleared.action, 'candidate-changed-after-review')
    assert.equal(staleCleared.authorizesEdits, false)

    // Positive control: explicitly cleared review matching the new digest admits product-edit.
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'cleared', resultDigest: candidateResultDigest(dir) }))
    const cleared = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
    assert.equal(cleared.action, 'product-edit')
    assert.equal(cleared.authorizesProductEdits, true)
  })
})
