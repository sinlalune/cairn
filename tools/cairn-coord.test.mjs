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
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import {
  closeSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { test } from 'node:test'
import { isDeepStrictEqual } from 'node:util'

const WORKSPACE = process.cwd()
const KIT_SKILLS_SRC = join(WORKSPACE, 'skills')
const PRECEDENCE_DECISIONS_REL = 'project/skill-precedence.json'
const INDEX_ARTIFACT_REL = 'project/skill-index.json'
const VALIDATION_HOLDS_REL = 'project/validation-holds.json'
const VALIDATION_CHECKS_REL = 'project/validation-checks.json'
const DEFAULT_PROJECT_SCOPE = 'disposable-project'
const COMMON_GUARANTEES = new Set(['independent-review'])
const REQUIRED_GUARANTEES_BY_METHOD = new Map([['cairn-unit', ['independent-review']]])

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

  const fields = { name: '', description: '', requires: [], guarantees: [], drops_guarantees: [] }
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(/^(name|description|requires|guarantees|drops_guarantees):\s*(.*)$/)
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
    } else if (key === 'requires' || key === 'guarantees' || key === 'drops_guarantees') {
      if (!value.startsWith('[') || !value.endsWith(']')) {
        throw new Error(`Unsupported non-inline list for "${key}" in ${filePath}`)
      }
      fields[key] = value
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
      },
      guarantees: meta.guarantees,
      drops_guarantees: meta.drops_guarantees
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

function entryResolution(entry, candidates, decisionRef = null, composedProviders = null) {
  const weakened = entry.drops_guarantees?.filter((g) => COMMON_GUARANTEES.has(g)) ?? []
  if (weakened.length > 0) {
    return { status: 'refused', reason: 'weakens-common-guarantee', weakened, winner: null, blocked: entry, missing: [], decisionRef, candidates }
  }
  // Never trust absence of drops_guarantees on a project override: require positive coverage
  // or an explicitly authorized, scoped, currently available composition supplement.
  let composedBy = null
  if (entry.provenance?.layer === 'project') {
    const declared = Array.isArray(entry.guarantees) ? entry.guarantees : []
    const required = REQUIRED_GUARANTEES_BY_METHOD.get(entry.name) ?? []
    const missingGuarantees = []
    for (const g of required) {
      if (declared.includes(g)) continue
      const sup = composedProviders?.get(g)
      if (sup) {
        if (!composedBy) composedBy = {}
        composedBy[g] = sup
      } else {
        missingGuarantees.push(g)
      }
    }
    if (missingGuarantees.length > 0) {
      return {
        status: 'refused',
        reason: 'missing-required-guarantee',
        missingGuarantees,
        winner: null,
        blocked: entry,
        missing: [],
        decisionRef,
        candidates
      }
    }
  }
  const ok = entry.access.status === 'available'
  return {
    status: ok ? 'resolved' : 'unavailable',
    winner: ok ? entry : null,
    blocked: ok ? null : entry,
    missing: ok ? [] : entry.access.missing,
    ...(composedBy ? { composedBy, checksPerformed: [] } : {}),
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

  // Second pass: permit explicitly authorized, scoped, currently available composition
  // for a project override that omitted (never dropped) a required guarantee.
  for (const [name, res] of Object.entries(resolutions)) {
    if (res.status !== 'refused' || res.reason !== 'missing-required-guarantee' || !res.blocked) continue
    const composedProviders = new Map()
    for (const g of res.missingGuarantees) {
      const sup = Object.values(resolutions).find((cand) => (
        cand.status === 'resolved'
        && cand.winner?.name !== name
        && cand.winner?.guarantees?.includes(g)
        && decisions.some((d) => (
          d.scope === projectScope
          && d.method === cand.winner.name
          && d.winner === cand.winner.provenance.layer
          && Array.isArray(d.authorizesGuarantees)
          && d.authorizesGuarantees.includes(g)
        ))
      ))
      if (sup) composedProviders.set(g, sup.winner.name)
    }
    if (composedProviders.size > 0) {
      resolutions[name] = entryResolution(res.blocked, res.candidates, res.decisionRef, composedProviders)
    }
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

function missingTrackedSkillFiles(repoDir) {
  const skillFileRe = /^(?:project\/)?skills\/[^/]+\/SKILL\.md$/
  const tracked = new Set([
    ...git(repoDir, 'ls-files', '--cached', '--', 'skills', 'project/skills').split('\n'),
    ...git(repoDir, 'ls-tree', '-r', '--name-only', 'HEAD', '--', 'skills', 'project/skills').split('\n')
  ].filter((rel) => skillFileRe.test(rel)))
  return [...tracked].sort().filter((rel) => !existsSync(join(repoDir, rel)))
}

function descriptionsSnapshotDigest(entries) {
  return sha256(JSON.stringify(
    entries
      .map((e) => [e.name, e.provenance.layer, e.provenance.path, e.provenance.sha256, e.description])
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
  ))
}

/**
 * D09/M02: derive a minimal, read-only suggestion from an EXPLICIT owner-reported
 * recurrence signal (no mining, no automatic threshold, no new registry, no fuzzy
 * classifier). Before proposing a local skill, requires:
 *   1. complete sources (no uncommitted deleted tracked `SKILL.md`), AND
 *   2. an explicit `readerAssessment` bound to the exact live `descriptionsSnapshotDigest`.
 * Never writes, activates, installs, or authorizes anything.
 */
function suggestFromOwnerRecurrence(repoDir, {
  signal,
  interpretation = null,
  readerAssessment = null,
  availableTools = [],
  projectScope = DEFAULT_PROJECT_SCOPE
} = {}) {
  const base = {
    interpretationSource: readerAssessment?.source === 'fresh-blind-reader' ? 'fresh-blind-reader' : 'scripted-reader',
    sourceLookup: 'live-project-and-kit',
    mutatesRepo: false,
    activatesSkill: false,
    authorizesEdits: false
  }
  if (!signal || signal.explicitRecurrence !== true) {
    return { ...base, action: 'no-suggestion', reason: 'no-explicit-recurrence' }
  }
  const missingFiles = missingTrackedSkillFiles(repoDir)
  if (missingFiles.length > 0) {
    return {
      ...base,
      action: 'fix-incomplete-sources',
      missingFiles,
      reason: 'missing-tracked-skill-file'
    }
  }
  const isSlug = (s) => typeof s === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s)
  const report = typeof signal.report === 'string' ? signal.report.trim() : ''
  const index = buildSkillIndex(repoDir, { availableTools, projectScope })
  const snapshotSha256 = descriptionsSnapshotDigest(index.entries)

  let method = typeof interpretation?.method === 'string' ? interpretation.method.trim() : ''
  if (readerAssessment !== null) {
    if (!readerAssessment || typeof readerAssessment !== 'object' || Array.isArray(readerAssessment)) {
      return { ...base, action: 'read-descriptions-first', reason: 'malformed-reader-assessment', snapshotSha256 }
    }
    if (!report || readerAssessment.evaluatedReport !== signal.report) {
      return { ...base, action: 'read-descriptions-first', reason: 'procedure-mismatch-reader-assessment', snapshotSha256 }
    }
    if (readerAssessment.evaluatedIndexSha256 !== snapshotSha256) {
      return { ...base, action: 're-read-stale-sources', reason: 'stale-reader-assessment', snapshotSha256 }
    }
    if (!Array.isArray(readerAssessment.matchedMethods)) {
      return { ...base, action: 'read-descriptions-first', reason: 'malformed-reader-assessment', snapshotSha256 }
    }
    const exactNames = readerAssessment.matchedMethods.map((raw) => {
      if (typeof raw !== 'string') return null
      const exact = index.entries.find((e) => e.name === raw || `${e.name} (${e.provenance.path})` === raw)
      return exact ? exact.name : null
    })
    if (exactNames.some((n) => !n)) {
      return { ...base, action: 'read-descriptions-first', reason: 'malformed-reader-assessment', snapshotSha256 }
    }
    if (readerAssessment.verdict === 'uncertain') {
      return { ...base, action: 'clarify-with-owner', reason: 'uncertain-reader-assessment', snapshotSha256 }
    }
    if (readerAssessment.verdict === 'absent') {
      if (exactNames.length > 0) {
        return { ...base, action: 'read-descriptions-first', reason: 'malformed-reader-assessment', snapshotSha256 }
      }
    } else if (readerAssessment.verdict === 'match') {
      if (exactNames.length === 0) {
        return { ...base, action: 'read-descriptions-first', reason: 'malformed-reader-assessment', snapshotSha256 }
      }
      if (exactNames.length > 1) {
        return {
          ...base,
          action: 'resolve-ambiguity-first',
          candidates: exactNames,
          reason: 'ambiguous-existing-method',
          snapshotSha256
        }
      }
      method = exactNames[0]
    } else {
      return { ...base, action: 'read-descriptions-first', reason: 'malformed-reader-assessment', snapshotSha256 }
    }
  }

  if (!isSlug(method)) {
    return { ...base, action: 'no-suggestion', reason: 'unclassified-method', snapshotSha256 }
  }
  const res = Object.hasOwn(index.resolutions, method) ? index.resolutions[method] : undefined
  if (!res) {
    if (!readerAssessment) {
      return {
        ...base,
        action: 'read-descriptions-first',
        method,
        snapshotSha256,
        reason: 'reader-assessment-required'
      }
    }
    return {
      ...base,
      action: 'propose-local-skill',
      method,
      target: `project/skill-proposals/${method}.md`,
      reason: 'absent-in-project-and-kit',
      snapshotSha256
    }
  }
  if (res.status === 'collision') {
    return {
      ...base,
      action: 'resolve-ambiguity-first',
      method,
      candidates: res.candidates.map((c) => c.provenance.path),
      reason: 'ambiguous-existing-method',
      snapshotSha256
    }
  }
  if (res.status === 'unavailable' || res.status === 'refused') {
    return {
      ...base,
      action: 'fix-existing-method-access',
      method,
      target: res.blocked?.provenance?.path ?? null,
      missing: res.missing ?? [],
      reason: res.status === 'unavailable' ? 'unavailable-existing-method' : (res.reason ?? 'refused-existing-method'),
      snapshotSha256
    }
  }
  return {
    ...base,
    action: 'improve-description',
    method,
    target: res.winner.provenance.path,
    reason: 'existing-method-missed',
    snapshotSha256
  }
}

const REVIEW_METADATA_FILES = new Set([
  'project/review-request.json',
  'project/review-receipt.json',
  INDEX_ARTIFACT_REL,
  VALIDATION_HOLDS_REL,
  VALIDATION_CHECKS_REL
])

/**
 * Deterministic digest of the actual candidate files on disk, excluding
 * review/index metadata so metadata-only commits cannot invalidate a pending
 * review bound to the tested result.
 */
function candidateResultDigest(repoDir, ref = null) {
  const files = (ref
    ? git(repoDir, 'ls-tree', '-r', '--name-only', ref)
    : git(repoDir, 'ls-files', '--cached', '--others', '--exclude-standard'))
    .split('\n')
    .filter((f) => f && !REVIEW_METADATA_FILES.has(f))
    .sort()
  const hash = createHash('sha256')
  for (const rel of files) {
    if (ref) {
      const shown = spawnSync('git', ['show', `${ref}:${rel}`], { cwd: repoDir, maxBuffer: 50 * 1024 * 1024 })
      if (shown.status === 0) {
        hash.update(`1:${rel}\0${shown.stdout.length}\0`)
        hash.update(shown.stdout)
      } else {
        hash.update(`0:${rel}\0`)
      }
      continue
    }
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

function parseReviewJson(raw, isReceipt = false) {
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    if (isReceipt ? parsed.received !== true : (parsed.status !== 'requested' && parsed.status !== 'cleared')) {
      return null
    }
    if (typeof parsed.resultDigest !== 'string' || !parsed.resultDigest.trim()) return null
    if (parsed.requestId !== undefined && (typeof parsed.requestId !== 'string' || !parsed.requestId.trim())) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

function reviewKey(blob) {
  return `${blob.requestId ?? ''}\0${blob.resultDigest}`
}

function isStrictAncestor(repoDir, ancestor, descendant) {
  if (ancestor === descendant) return false
  const res = spawnSync('git', ['merge-base', '--is-ancestor', ancestor, descendant], {
    cwd: repoDir,
    stdio: 'ignore'
  })
  if (res.status === 0) return true
  if (res.status === 1) return false
  throw new Error(`git merge-base --is-ancestor failed (exit ${res.status})`)
}

/**
 * Inspect actual Git blobs and strict Git ancestry (never commit subjects,
 * timestamps, or log order). Working-tree files may only restrict or support
 * preparation, NEVER release a pending review. Only a causally valid
 * Git-recorded originated clearance (`isStrictAncestor`) releases a request.
 * Strictly offline: returns `'none' | 'committed-local'`.
 * Legacy ID-less records key on `('', resultDigest)`.
 */
function readReviewGate(repoDir) {
  const currentDigest = candidateResultDigest(repoDir)
  const requestPath = join(repoDir, 'project', 'review-request.json')
  const receiptPath = join(repoDir, 'project', 'review-receipt.json')
  const hasRequest = existsSync(requestPath)
  const hasReceipt = existsSync(receiptPath)
  const isShallow = git(repoDir, 'rev-parse', '--is-shallow-repository') === 'true'

  const requestedCommits = new Map()
  const clearedCommits = new Map()
  const digestsByRequestId = new Map()
  const trackDigest = (blob) => {
    if (!blob?.requestId) return
    if (!digestsByRequestId.has(blob.requestId)) digestsByRequestId.set(blob.requestId, new Set())
    digestsByRequestId.get(blob.requestId).add(blob.resultDigest)
  }

  const commits = git(repoDir, 'log', '--full-history', '--format=%H %P', '--', 'project/review-request.json')
    .split('\n')
    .filter(Boolean)

  for (const line of commits) {
    const [sha, ...parents] = line.split(' ')
    const oid = git(repoDir, 'ls-tree', '--format=%(objectname)', sha, '--', 'project/review-request.json')
    if (!oid) continue
    const blob = parseReviewJson(git(repoDir, 'cat-file', '-p', oid))
    if (!blob) return { action: 'hold-unknown-review-status', resultDigest: currentDigest }
    trackDigest(blob)
    const key = reviewKey(blob)
    if (blob.status === 'requested') {
      if (!requestedCommits.has(key)) requestedCommits.set(key, new Set())
      requestedCommits.get(key).add(sha)
    } else {
      // Only record a clearance commit if it actually originated the blob
      // (no parent already carried the same oid — prevents merge-inherited clearances).
      const inherited = parents.some((p) =>
        git(repoDir, 'ls-tree', '--format=%(objectname)', p, '--', 'project/review-request.json') === oid
      )
      if (!inherited) {
        if (!clearedCommits.has(key)) clearedCommits.set(key, new Set())
        clearedCommits.get(key).add(sha)
      }
    }
  }

  let receipt = null
  if (hasReceipt) {
    receipt = parseReviewJson(readFileSync(receiptPath, 'utf8'), true)
    if (!receipt) return { action: 'hold-unknown-review-status', resultDigest: currentDigest }
    trackDigest(receipt)
  }

  if (hasRequest) {
    const review = parseReviewJson(readFileSync(requestPath, 'utf8'))
    if (!review) return { action: 'hold-unknown-review-status', resultDigest: currentDigest }
    trackDigest(review)
    if ([...digestsByRequestId.values()].some((d) => d.size > 1)) {
      return { action: 'hold-ambiguous-review-request', resultDigest: currentDigest }
    }
    if (review.status === 'requested') {
      return review.resultDigest === currentDigest
        ? { action: 'await-review', resultDigest: currentDigest }
        : { action: 'candidate-changed-after-review', resultDigest: currentDigest }
    }
    if (review.resultDigest !== currentDigest) {
      return { action: 'candidate-changed-after-review', resultDigest: currentDigest }
    }
    if (review.requestId && !requestedCommits.has(reviewKey(review))) {
      return { action: 'hold-mismatched-review-clearance', resultDigest: currentDigest }
    }
  } else {
    if (hasReceipt) return { action: 'hold-orphan-review-receipt', resultDigest: currentDigest }
    if ([...digestsByRequestId.values()].some((d) => d.size > 1)) {
      return { action: 'hold-ambiguous-review-request', resultDigest: currentDigest }
    }
  }

  // Only causally valid Git-recorded originated clearances may release a request.
  // Local check works offline: never trusts stale `refs/remotes/*` cache.
  let anyCleared = false
  for (const [key, reqShas] of requestedCommits.entries()) {
    const clrShas = clearedCommits.get(key) ?? new Set()
    for (const reqSha of reqShas) {
      if (![...clrShas].some((clrSha) => isStrictAncestor(repoDir, reqSha, clrSha))) {
        return { action: 'hold-unresolved-review-request', resultDigest: currentDigest }
      }
      anyCleared = true
    }
  }
  if (receipt?.requestId && !requestedCommits.has(reviewKey(receipt))) {
    return { action: 'hold-unresolved-review-request', resultDigest: currentDigest }
  }
  if (isShallow) return { action: 'hold-incomplete-review-history', resultDigest: currentDigest }
  const proof = []
  for (const [key, shas] of requestedCommits.entries()) {
    for (const sha of shas) proof.push(`requested:${key}\0${sha}`)
  }
  for (const [key, shas] of clearedCommits.entries()) {
    for (const sha of shas) proof.push(`cleared:${key}\0${sha}`)
  }
  proof.sort()
  return { action: null, clearanceSource: anyCleared ? 'committed-local' : 'none', proof }
}

/**
 * Execute a real deterministic local validation subprocess in `repoDir` and
 * record its observed exit/output metadata in `project/validation-checks.json`.
 * Note: records `provenance: 'cooperative-local-subprocess'` — this is NOT
 * cryptographic execution or actor authentication.
 */
function runObservedValidationCheck(repoDir, {
  guarantee,
  provider,
  command,
  args = [],
  supersedesFailureSha = null,
  supersedesFailureShas = null
}) {
  if (supersedesFailureSha !== null && supersedesFailureShas !== null) {
    throw new Error('Conflicting failure links: pass either supersedesFailureSha or supersedesFailureShas, not both')
  }
  if (supersedesFailureShas !== null && !Array.isArray(supersedesFailureShas)) {
    throw new Error('Invalid supersedesFailureShas: array required')
  }
  const resultDigest = candidateResultDigest(repoDir)
  const res = spawnSync(command, args, { cwd: repoDir, encoding: 'utf8' })
  const stdout = res.stdout ?? ''
  const stderr = res.stderr ?? ''
  const exitCode = typeof res.status === 'number' ? res.status : -1
  const outputSha256 = sha256(`${stdout}${stderr}`)
  const checksPath = join(repoDir, VALIDATION_CHECKS_REL)
  const existing = existsSync(checksPath) ? JSON.parse(readFileSync(checksPath, 'utf8')) : []
  const list = Array.isArray(existing) ? [...existing] : []
  const runId = randomUUID()
  const record = {
    runId,
    guarantee,
    provider,
    resultDigest,
    status: exitCode === 0 ? 'passed' : 'failed',
    observed: true,
    exitCode,
    outputSha256,
    provenance: 'cooperative-local-subprocess',
    ...(Array.isArray(supersedesFailureShas)
      ? { supersedesFailureShas }
      : (supersedesFailureSha ? { supersedesFailureSha } : {}))
  }
  list.push(record)
  writeFile(repoDir, VALIDATION_CHECKS_REL, JSON.stringify(list))
  return { record, exitCode, stdout, stderr }
}

/**
 * Single affected-validation boundary: availability alone never clears a held
 * validation. Preserves obligations across Git history (committed deletion or
 * empty replacement never satisfies a hold), and requires a causally newer,
 * non-replayed observed subprocess `passed` proof linked to any prior failure
 * on the exact current candidate digest.
 */
function evaluateAffectedValidation(repoDir, { availableTools = [], projectScope = DEFAULT_PROJECT_SCOPE, intent = null } = {}) {
  if (git(repoDir, 'rev-parse', '--is-shallow-repository') === 'true') {
    return { ok: false, reason: 'incomplete-validation-history', missingGuarantees: [], checksPerformed: [] }
  }
  const holdSources = []
  const holdCommits = git(repoDir, 'log', '--full-history', '--format=%H', '--', VALIDATION_HOLDS_REL)
    .split('\n').filter(Boolean)
  for (const sha of holdCommits) {
    const shown = spawnSync('git', ['show', `${sha}:${VALIDATION_HOLDS_REL}`], { cwd: repoDir, encoding: 'utf8' })
    if (shown.status === 0) holdSources.push(shown.stdout)
  }
  const workingHoldsPath = join(repoDir, VALIDATION_HOLDS_REL)
  if (existsSync(workingHoldsPath)) holdSources.push(readFileSync(workingHoldsPath, 'utf8'))
  if (holdSources.length === 0) return { ok: true, reason: null, missingGuarantees: [], checksPerformed: [] }

  // Union historical and working-tree holds so deletions/empty replacements can never clear an obligation.
  const active = new Set()
  for (const raw of holdSources) {
    let holdDoc
    try {
      holdDoc = JSON.parse(raw)
    } catch {
      return { ok: false, reason: 'invalid-validation-holds', missingGuarantees: [], checksPerformed: [] }
    }
    if (holdDoc?.scope !== projectScope || !Array.isArray(holdDoc.held)) continue
    for (const h of holdDoc.held) {
      if (!h?.guarantee) continue
      if (intent !== null && h.affectedIntent && h.affectedIntent !== intent) continue
      active.add(h.guarantee)
    }
  }
  if (active.size === 0) return { ok: true, reason: null, missingGuarantees: [], checksPerformed: [] }

  const currentDigest = candidateResultDigest(repoDir)
  const index = buildSkillIndex(repoDir, { availableTools, projectScope })
  const decisions = loadRepoPrecedenceDecisions(repoDir)
  if (git(repoDir, 'status', '--porcelain', '--', VALIDATION_CHECKS_REL)) {
    return { ok: false, reason: 'uncommitted-validation-checks', missingGuarantees: [...active], checksPerformed: [] }
  }

  // Collect all originating check-record entries from full Git history (oldest -> newest order not assumed).
  const checkCommits = git(repoDir, 'log', '--full-history', '--format=%H %P', '--', VALIDATION_CHECKS_REL)
    .split('\n').filter(Boolean)
  const observedEntries = []
  const seenRunIds = new Map()
  for (const line of checkCommits) {
    const [sha, ...parents] = line.split(' ')
    const oid = git(repoDir, 'ls-tree', '--format=%(objectname)', sha, '--', VALIDATION_CHECKS_REL)
    if (!oid) continue
    const inherited = parents.some((p) =>
      git(repoDir, 'ls-tree', '--format=%(objectname)', p, '--', VALIDATION_CHECKS_REL) === oid
    )
    if (inherited) continue
    const parentRunIds = new Set()
    for (const p of parents) {
      const pOid = git(repoDir, 'ls-tree', '--format=%(objectname)', p, '--', VALIDATION_CHECKS_REL)
      if (!pOid) continue
      try {
        const pParsed = JSON.parse(git(repoDir, 'cat-file', '-p', pOid))
        if (Array.isArray(pParsed)) {
          for (const r of pParsed) if (typeof r?.runId === 'string' && r.runId) parentRunIds.add(r.runId)
        }
      } catch { /* ignore malformed parent blob */ }
    }
    let parsed
    try {
      parsed = JSON.parse(git(repoDir, 'cat-file', '-p', oid))
    } catch {
      continue
    }
    if (!Array.isArray(parsed)) continue
    for (const rec of parsed) {
      if (!rec || typeof rec !== 'object') continue
      if (typeof rec.runId === 'string' && rec.runId && parentRunIds.has(rec.runId)) continue
      if (typeof rec.runId === 'string' && rec.runId) {
        seenRunIds.set(rec.runId, (seenRunIds.get(rec.runId) ?? 0) + 1)
      }
      observedEntries.push({ sha, rec })
    }
  }

  const isRealObservedRecord = (r) => (
    r?.observed === true
    && r?.provenance === 'cooperative-local-subprocess'
    && typeof r?.runId === 'string' && r.runId.length > 0
    && typeof r?.exitCode === 'number'
    && typeof r?.outputSha256 === 'string' && /^sha256:[0-9a-f]{64}$/.test(r.outputSha256)
  )

  const missingGuarantees = []
  const checksPerformed = []
  let firstReason = null
  for (const g of active) {
    const provider = findAuthorizedSupplementProvider(index, decisions, g, projectScope)
    if (!provider) {
      missingGuarantees.push(g)
      if (!firstReason) firstReason = 'missing-validation-provider'
      continue
    }
    const matching = observedEntries.filter(({ rec }) => rec.guarantee === g && rec.provider === provider.name && isRealObservedRecord(rec))
    const exact = matching.filter(({ rec }) => rec.resultDigest === currentDigest)
    const exactFailures = exact.filter(({ rec }) => rec.status === 'failed' || rec.exitCode !== 0)
    const exactPasses = exact.filter(({ rec }) => rec.status === 'passed' && rec.exitCode === 0)

    if (exactPasses.length === 0) {
      missingGuarantees.push(g)
      if (!firstReason) {
        firstReason = exactFailures.length > 0
          ? 'failed-validation-proof'
          : (matching.length > 0 ? 'stale-validation-proof' : 'missing-validation-proof')
      }
      continue
    }

    // Reject replayed/duplicated runIds (within a commit or across originating commits)
    // and require any pass after failures to be strictly newer AND cite the exact leaf-failure set.
    const linkedFailures = (r) => {
      if (r.supersedesFailureSha !== undefined && r.supersedesFailureShas !== undefined) return null
      if (r.supersedesFailureShas !== undefined) {
        return Array.isArray(r.supersedesFailureShas) && r.supersedesFailureShas.every((s) => typeof s === 'string' && s)
          ? r.supersedesFailureShas
          : null
      }
      if (r.supersedesFailureSha !== undefined) {
        return typeof r.supersedesFailureSha === 'string' && r.supersedesFailureSha ? [r.supersedesFailureSha] : null
      }
      return []
    }
    const leafFailures = exactFailures.filter((f) => !exactFailures.some((other) => isStrictAncestor(repoDir, f.sha, other.sha)))
    const leafSet = new Set(leafFailures.map((f) => f.sha))
    const validPass = exactPasses.find(({ sha, rec }) => {
      if ((seenRunIds.get(rec.runId) ?? 0) !== 1) return false
      const cited = linkedFailures(rec)
      if (cited === null) return false
      if (exactFailures.length === 0) return cited.length === 0
      return exactFailures.every((f) => isStrictAncestor(repoDir, f.sha, sha))
        && cited.length === leafSet.size
        && [...leafSet].every((s) => cited.includes(s))
    })
    if (!validPass) {
      missingGuarantees.push(g)
      if (!firstReason) firstReason = exactFailures.length > 0 ? 'failed-validation-proof' : 'replayed-validation-proof'
      continue
    }
    checksPerformed.push({
      guarantee: g,
      provider: provider.name,
      resultDigest: currentDigest,
      status: 'passed',
      runId: validPass.rec.runId,
      exitCode: validPass.rec.exitCode,
      outputSha256: validPass.rec.outputSha256,
      provenance: validPass.rec.provenance
    })
  }
  return missingGuarantees.length === 0
    ? { ok: true, reason: null, missingGuarantees: [], checksPerformed }
    : { ok: false, reason: firstReason ?? 'hold-missing-validation', missingGuarantees, checksPerformed }
}

/**
 * Bounded handoff verification (not writer transfer; authorizesWrites is always false).
 * Checks the designated remote + exact mission ref live via `git ls-remote` and
 * clones an independent single-branch recipient to recover the causal decision
 * for the exact candidate digest. Unknown remote != denied local work.
 */
function verifyHandoff(repoDir, { remote = 'origin', missionRef = 'refs/heads/main', availableTools = [], projectScope = DEFAULT_PROJECT_SCOPE } = {}) {
  const refuse = (reason, extra = {}) => ({
    status: 'refused',
    authorizesHandoff: false,
    authorizesWrites: false,
    reason,
    ...extra
  })
  const sharedHold = (holdReason, remoteTip, resultDigest) => ({
    status: 'shared-hold',
    authorizesHandoff: false,
    authorizesResumption: false,
    authorizesWrites: false,
    readOnlyConsultation: true,
    clearanceSource: 'none',
    holdReason,
    reason: holdReason,
    remote,
    missionRef,
    remoteTip,
    resultDigest
  })
  if (
    !missionRef.startsWith('refs/heads/')
    || spawnSync('git', ['check-ref-format', missionRef], { cwd: repoDir, stdio: 'ignore' }).status !== 0
  ) {
    return refuse('invalid-mission-ref')
  }
  const lsRemote = spawnSync('git', ['ls-remote', '--heads', '--refs', '--exit-code', remote, missionRef], {
    cwd: repoDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: GIT_ENV
  })
  const exactLine = lsRemote.status === 0
    ? lsRemote.stdout.split('\n').find((line) => line.endsWith(`\t${missionRef}`))
    : null
  if (!exactLine) {
    return { status: 'unknown-remote', authorizesHandoff: false, authorizesWrites: false, reason: 'remote-ref-missing-or-unreachable' }
  }
  const remoteTip = exactLine.split('\t')[0]
  const branch = missionRef.slice('refs/heads/'.length)
  const remoteUrl = git(repoDir, 'ls-remote', '--get-url', remote)
  const localDigest = candidateResultDigest(repoDir)
  const localClearance = readValidatedClearance(repoDir)
  if (!localClearance.ok && localClearance.proof === null && localClearance.reason !== 'await-review') {
    return refuse(localClearance.reason)
  }

  const recipientDir = mkdtempSync(join(tmpdir(), 'cairn-coord-recipient-'))
  try {
    git(repoDir, 'clone', '--single-branch', '--branch', branch, remoteUrl, recipientDir)
    const recipientHead = git(recipientDir, 'rev-parse', 'HEAD')
    if (recipientHead !== remoteTip) return refuse('remote-tip-moved')
    const recipientClearance = readValidatedClearance(recipientDir)
    if (localClearance.reason === 'await-review') {
      if (recipientClearance.reason !== 'await-review') {
        return refuse(recipientClearance.reason ?? 'review-proof-mismatch', { remoteTip })
      }
      if (candidateResultDigest(recipientDir) !== localDigest) {
        return refuse('candidate-digest-mismatch', { remoteTip })
      }
      if (
        git(repoDir, 'rev-parse', '--is-shallow-repository') === 'true'
        || git(recipientDir, 'rev-parse', '--is-shallow-repository') === 'true'
      ) {
        return refuse('hold-incomplete-review-history', { remoteTip })
      }
      // Compare clean HEAD request bytes (incl. designation) and full `--full-history` SHAs — never two null proofs.
      const localRaw = readCleanHeadFile(repoDir, 'project/review-request.json')
      const remoteRaw = readCleanHeadFile(recipientDir, 'project/review-request.json')
      const localReqHist = git(repoDir, 'log', '--full-history', '--format=%H', '--', 'project/review-request.json')
      const remoteReqHist = git(recipientDir, 'log', '--full-history', '--format=%H', '--', 'project/review-request.json')
      if (!localRaw || !remoteRaw || localRaw !== remoteRaw || !localReqHist || localReqHist !== remoteReqHist) {
        return refuse('review-proof-mismatch', { remoteTip })
      }
      return sharedHold('await-review', remoteTip, localDigest)
    }
    if (!recipientClearance.ok && recipientClearance.proof === null) return refuse(recipientClearance.reason, { remoteTip })
    if (candidateResultDigest(recipientDir) !== localDigest) return refuse('candidate-digest-mismatch', { remoteTip })
    if (!isDeepStrictEqual(localClearance.proof, recipientClearance.proof)) return refuse('review-proof-mismatch', { remoteTip })
    // Matching shared record with incomplete/adverse evidence: allow read-only consultation, block resumption/writes.
    if (!localClearance.ok || !recipientClearance.ok) {
      if (
        localClearance.ok || recipientClearance.ok
        || localClearance.reason !== recipientClearance.reason
        || localClearance.reason === 'uncommitted-review-request'
      ) {
        return refuse(!recipientClearance.ok ? recipientClearance.reason : localClearance.reason, { remoteTip })
      }
      return sharedHold(recipientClearance.reason, remoteTip, localDigest)
    }
    const localValidation = evaluateAffectedValidation(repoDir, { availableTools, projectScope })
    const remoteValidation = evaluateAffectedValidation(recipientDir, { availableTools, projectScope })
    if (!localValidation.ok || !remoteValidation.ok) {
      if (
        localValidation.ok !== remoteValidation.ok
        || localValidation.reason !== remoteValidation.reason
        || !isDeepStrictEqual(localValidation.missingGuarantees, remoteValidation.missingGuarantees)
        || !isDeepStrictEqual(localValidation.checksPerformed, remoteValidation.checksPerformed)
      ) {
        return refuse(!remoteValidation.ok ? remoteValidation.reason : localValidation.reason, { remoteTip })
      }
      return sharedHold(remoteValidation.reason, remoteTip, localDigest)
    }
    if (!isDeepStrictEqual(localValidation.checksPerformed, remoteValidation.checksPerformed)) {
      return refuse('validation-proof-mismatch', { remoteTip })
    }
    return {
      status: 'verified-shared',
      authorizesHandoff: true,
      authorizesResumption: true,
      authorizesWrites: false,
      readOnlyConsultation: true,
      clearanceSource: recipientClearance.clearanceSource === 'committed-local' ? 'proven-shared' : 'none',
      clearanceMode: recipientClearance.mode,
      checksPerformed: remoteValidation.checksPerformed,
      remote,
      missionRef,
      remoteTip,
      resultDigest: localDigest
    }
  } finally {
    rmSync(recipientDir, { recursive: true, force: true })
  }
}

/**
 * Deterministic authorization separated from reader interpretation (explicitly
 * scripted in fixtures; real blind discovery comes later). No keyword regexes
 * and no default-to-edit branch. Distinguishes standing mandate from immediate
 * action authorization.
 */
function authorizeAction(repoDir, {
  request,
  interpretation,
  availableTools = [],
  projectScope = DEFAULT_PROJECT_SCOPE
} = {}) {
  assertValidScope(projectScope)
  const opts = { availableTools, projectScope }
  const mandatePath = join(repoDir, 'project', 'mandate.json')
  const mandate = existsSync(mandatePath) ? JSON.parse(readFileSync(mandatePath, 'utf8')) : {}
  const standingAllows = mandate?.scope === projectScope
    && (mandate?.allowsProductEdits === true || mandate?.allowsDocEdits === true)
  const base = {
    request,
    interpretationSource: 'scripted-reader',
    standingMandateAllowsEdits: standingAllows,
    authorizesEdits: false,
    authorizesProductEdits: false,
    authorizesDocEdits: false,
    claimedExecuted: false,
    method: null
  }

  // D01: bind action eligibility to the single validated clearance decision (never bare/adverse cleared).
  const clearance = readValidatedClearance(repoDir)
  if (!clearance.ok) {
    return { ...base, action: clearance.reason, resultDigest: clearance.resultDigest }
  }
  base.clearanceSource = clearance.clearanceSource
  base.clearanceMode = clearance.mode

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
  // In-mandate preparation proceeds consistently with guardedScopedWrite even while an
  // affected validation is held; validationStatus surfaces the hold without claiming pass.
  if (Object.hasOwn(EDIT_INTENTS, intent)) {
    const [mandateKey, refuseAction, grantKey] = EDIT_INTENTS[intent]
    if (mandate?.scope !== projectScope || mandate?.[mandateKey] !== true) {
      return { ...base, action: refuseAction, reason: 'mandate-missing-or-not-literal-true' }
    }
    const method = resolveMethod(repoDir, 'cairn-unit', 'auto-discovery', opts)
    if (method.status !== 'resolved') {
      return { ...base, action: refuseAction, reason: 'required-method-unavailable', method }
    }
    const validation = evaluateAffectedValidation(repoDir, { ...opts, intent })
    return {
      ...base,
      action: intent,
      authorizesEdits: true,
      [grantKey]: true,
      validationStatus: validation.ok ? 'clear' : 'held',
      ...(validation.ok ? {} : { heldValidations: validation.missingGuarantees, validationReason: validation.reason }),
      checksPerformed: validation.checksPerformed,
      method
    }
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
      '---\nname: cairn-unit\ndescription: Project-local unit override candidate.\nguarantees: [independent-review]\n---\n'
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
      '---\nname: cairn-unit\ndescription: Project unit check requiring browser.\nguarantees: [independent-review]\nrequires: [browser-check]\n---\n'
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
    const localUnit = '---\nname: cairn-unit\ndescription: Required project unit skill.\nguarantees: [independent-review]\n---\n'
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
      '---\nname: cairn-unit\ndescription: Local unit override without requires.\nguarantees: [independent-review]\n---\n'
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
      '---\nname: cairn-unit\ndescription: Local unit override requiring browser.\nguarantees: [independent-review]\nrequires: [browser-check]\n---\n'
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

    writeFile(dir, 'project/skills/cairn-unit/SKILL.md', '---\nname: cairn-unit\ndescription: Local unit skill.\nguarantees: [independent-review]\n---\n')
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

    // Positive control: explicitly clearing the prior published digest resolves it;
    // clearing the new digest then admits product-edit.
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'cleared', resultDigest: digest }))
    commitAll(dir, 'clear prior pending review request')
    assert.equal(authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).action, 'candidate-changed-after-review')
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'cleared', resultDigest: candidateResultDigest(dir) }))
    commitAll(dir, 'clear new digest')
    const cleared = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
    assert.equal(cleared.action, 'product-edit')
    assert.equal(cleared.authorizesProductEdits, true)
  })
})

test('lost review request, orphan receipt, and truncated history hold edits without false clearance', () => {
  withDisposableRepo(({ dir }) => {
    const standingMandate = { scope: DEFAULT_PROJECT_SCOPE, allowsDocEdits: true, allowsProductEdits: true }
    writeFile(dir, 'src/calc.js', 'export const add = (a, b) => a + b\n')
    writeFile(dir, 'project/mandate.json', JSON.stringify(standingMandate))
    commitAll(dir, 'seed product and standing mandate')

    // Positive control: legitimate never-requested repo admits edits.
    const neverReq = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
    assert.equal(neverReq.standingMandateAllowsEdits, true)
    assert.equal(neverReq.action, 'product-edit')
    assert.equal(neverReq.authorizesProductEdits, true)

    // Orphan receipt alone (no request ever on disk) holds both product and doc edits.
    const d0 = candidateResultDigest(dir)
    writeFile(dir, 'project/review-receipt.json', JSON.stringify({ received: true, resultDigest: d0 }))
    for (const intent of ['product-edit', 'guide-correction']) {
      const held = authorizeAction(dir, { request: 'Edit.', interpretation: { intent } })
      assert.equal(held.standingMandateAllowsEdits, true)
      assert.equal(held.action, 'hold-orphan-review-receipt')
      assert.equal(held.authorizesEdits, false)
    }

    // Publish request + receipt, commit, then delete request (neutral commit subject — Git blob evidence only).
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'requested', resultDigest: d0 }))
    commitAll(dir, 'chore: sync metadata')
    rmSync(join(dir, 'project', 'review-request.json'))

    // Uncommitted deletion holds both product and doc edits.
    assert.equal(authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).action, 'hold-orphan-review-receipt')
    assert.equal(authorizeAction(dir, { request: 'Fix.', interpretation: { intent: 'guide-correction' } }).action, 'hold-orphan-review-receipt')

    // Committed deletion with receipt remaining still holds.
    commitAll(dir, 'chore: cleanup')
    const committedOrphan = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
    assert.equal(committedOrphan.action, 'hold-orphan-review-receipt')
    assert.equal(committedOrphan.authorizesEdits, false)

    // Deleting BOTH request and receipt still holds because Git history has unresolved published request.
    rmSync(join(dir, 'project', 'review-receipt.json'))
    assert.equal(authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).action, 'hold-unresolved-review-request')
    commitAll(dir, 'chore: housekeeping')
    const bothDeleted = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
    assert.equal(bothDeleted.standingMandateAllowsEdits, true)
    assert.equal(bothDeleted.action, 'hold-unresolved-review-request')
    assert.equal(bothDeleted.authorizesEdits, false)

    // Fresh clone reproduces the exact hold.
    const cloneDir = mkdtempSync(join(tmpdir(), 'cairn-coord-clone-'))
    try {
      git(dir, 'clone', dir, cloneDir)
      const cloned = authorizeAction(cloneDir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
      assert.equal(cloned.action, 'hold-unresolved-review-request')
      assert.equal(cloned.authorizesEdits, false)
    } finally {
      rmSync(cloneDir, { recursive: true, force: true })
    }

    // Shallow/truncated clone with no request on disk cannot treat absent history as never-requested.
    const shallowDir = mkdtempSync(join(tmpdir(), 'cairn-coord-shallow-'))
    try {
      git(dir, 'clone', '--depth', '1', `file://${dir}`, shallowDir)
      const shallowHold = authorizeAction(shallowDir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
      assert.equal(shallowHold.action, 'hold-incomplete-review-history')
      assert.equal(shallowHold.authorizesEdits, false)
    } finally {
      rmSync(shallowDir, { recursive: true, force: true })
    }

    // Positive control: explicit matching clearance resolves the pending request.
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'cleared', resultDigest: candidateResultDigest(dir) }))
    commitAll(dir, 'chore: record result')
    const cleared = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
    assert.equal(cleared.action, 'product-edit')
    assert.equal(cleared.authorizesProductEdits, true)

    // Stale clearance after a new pending request holds edits (no duplicate review needed).
    writeFile(dir, 'src/calc.js', 'export const add = (a, b) => a + b + 2\n')
    commitAll(dir, 'update product')
    const d1 = candidateResultDigest(dir)
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'requested', resultDigest: d1 }))
    commitAll(dir, 'chore: publish new pending')
    // Attempting to reuse old clearance digest d0 fails closed.
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'cleared', resultDigest: d0 }))
    const staleClear = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
    assert.equal(staleClear.action, 'candidate-changed-after-review')
    assert.equal(staleClear.authorizesEdits, false)

    // Reverting product back to d0 while d1 remains unresolved in history also fails closed.
    writeFile(dir, 'src/calc.js', 'export const add = (a, b) => a + b\n')
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'cleared', resultDigest: d0 }))
    const unresolvedOther = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
    assert.equal(unresolvedOther.action, 'hold-unresolved-review-request')
    assert.equal(unresolvedOther.authorizesEdits, false)

    // Shallow clone with cleared d0 on disk cannot mask truncated unresolved history.
    const shallowClearedDir = mkdtempSync(join(tmpdir(), 'cairn-coord-shallow-clear-'))
    try {
      commitAll(dir, 'chore: revert with cleared d0')
      git(dir, 'clone', '--depth', '1', `file://${dir}`, shallowClearedDir)
      const shallowCleared = authorizeAction(shallowClearedDir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
      assert.equal(shallowCleared.action, 'hold-incomplete-review-history')
      assert.equal(shallowCleared.authorizesEdits, false)
    } finally {
      rmSync(shallowClearedDir, { recursive: true, force: true })
    }

    // Malformed JSON on disk and malformed blob (missing resultDigest) in Git history both hold.
    writeFile(dir, 'project/review-request.json', '{not valid json')
    assert.equal(authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).action, 'hold-unknown-review-status')
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'requested' }))
    commitAll(dir, 'chore: malformed blob without digest')
    rmSync(join(dir, 'project', 'review-request.json'))
    assert.equal(authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).action, 'hold-unknown-review-status')
  })
})

test('requestId binds clearance to specific pending request on same resultDigest', () => {
  withDisposableRepo(({ dir }) => {
    const standingMandate = { scope: DEFAULT_PROJECT_SCOPE, allowsDocEdits: true, allowsProductEdits: true }
    writeFile(dir, 'src/calc.js', 'export const add = (a, b) => a + b\n')
    writeFile(dir, 'project/mandate.json', JSON.stringify(standingMandate))
    commitAll(dir, 'seed product and standing mandate')
    const digest = candidateResultDigest(dir)

    // R1 requested -> R1 cleared -> R2 requested (same resultDigest throughout).
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'requested', requestId: 'R1', resultDigest: digest }))
    commitAll(dir, 'chore: req R1')
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'cleared', requestId: 'R1', resultDigest: digest }))
    const r1ClearedCommit = commitAll(dir, 'chore: clear R1')
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'requested', requestId: 'R2', resultDigest: digest }))
    writeFile(dir, 'project/review-receipt.json', JSON.stringify({ received: true, requestId: 'R2', resultDigest: digest }))
    commitAll(dir, 'chore: req R2 with receipt')

    // Restore old R1 clearance via git restore --source=<prior>.
    rmSync(join(dir, 'project', 'review-request.json'))
    git(dir, 'restore', `--source=${r1ClearedCommit}`, '--', 'project/review-request.json')

    // Uncommitted restoration must hold both product and guide edits.
    for (const intent of ['product-edit', 'guide-correction']) {
      const held = authorizeAction(dir, { request: 'Edit.', interpretation: { intent } })
      assert.equal(held.standingMandateAllowsEdits, true)
      assert.equal(held.action, 'hold-unresolved-review-request')
      assert.equal(held.authorizesEdits, false)
    }

    // Committed restoration still holds (including fresh clone).
    commitAll(dir, 'chore: restore prior clearance')
    assert.equal(authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).action, 'hold-unresolved-review-request')
    const cloneDir = mkdtempSync(join(tmpdir(), 'cairn-coord-r1r2-clone-'))
    try {
      git(dir, 'clone', dir, cloneDir)
      assert.equal(authorizeAction(cloneDir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).action, 'hold-unresolved-review-request')
    } finally {
      rmSync(cloneDir, { recursive: true, force: true })
    }

    // Missing receipt does NOT allow old R1 clearance to clear R2.
    rmSync(join(dir, 'project', 'review-receipt.json'))
    assert.equal(authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).action, 'hold-unresolved-review-request')

    // Mismatched / never-requested clearance ID fails closed.
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'cleared', requestId: 'R999', resultDigest: digest }))
    assert.equal(authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).action, 'hold-mismatched-review-clearance')

    // Legacy ID-less clearance cannot clear ID-bearing R2.
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'cleared', resultDigest: digest }))
    assert.equal(authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).action, 'hold-unresolved-review-request')

    // Positive control: explicitly committed matching R2 clearance resolves R2 and admits edits.
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'cleared', requestId: 'R2', resultDigest: digest }))
    commitAll(dir, 'record matching R2 clearance')
    const r2Cleared = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
    assert.equal(r2Cleared.action, 'product-edit')
    assert.equal(r2Cleared.authorizesProductEdits, true)
    assert.equal(r2Cleared.clearanceSource, 'committed-local')

    // Even with R2 cleared, malformed receipts or a receipt naming an uncleared requestId hold.
    for (const badReceipt of ['{bad json', JSON.stringify({}), JSON.stringify({ received: true, requestId: 'R3' })]) {
      writeFile(dir, 'project/review-receipt.json', badReceipt)
      assert.equal(authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).action, 'hold-unknown-review-status')
    }
    writeFile(dir, 'project/review-receipt.json', JSON.stringify({ received: true, requestId: 'R3', resultDigest: digest }))
    assert.equal(authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).action, 'hold-unresolved-review-request')
  })
})

function planComplementaryChecks(methods, { resultDigest, conditions, executed = [] }) {
  const done = new Set(
    executed
      .filter((e) => e.resultDigest === resultDigest && isDeepStrictEqual(e.conditions, conditions))
      .map((e) => e.id)
  )
  return [...new Set(methods.flat())].filter((id) => !done.has(id))
}

function findAuthorizedSupplementProvider(index, decisions, guarantee, projectScope = DEFAULT_PROJECT_SCOPE) {
  for (const res of Object.values(index.resolutions)) {
    if (res.status !== 'resolved' || !res.winner?.guarantees?.includes(guarantee)) continue
    if (res.winner.provenance?.layer === 'kit') return res.winner
    const isRequiredOwnFloor = REQUIRED_GUARANTEES_BY_METHOD.get(res.winner.name)?.includes(guarantee) ?? false
    const authorized = decisions.some((d) => (
      d.scope === projectScope
      && d.method === res.winner.name
      && d.winner === res.winner.provenance.layer
      && (isRequiredOwnFloor || (Array.isArray(d.authorizesGuarantees) && d.authorizesGuarantees.includes(guarantee)))
    ))
    if (authorized) return res.winner
  }
  return null
}

function applyExperimentalUpdate(repoDir, {
  incomingKitFiles,
  baselineKitHashes = {},
  newGuarantee = null,
  availableTools = [],
  projectScope = DEFAULT_PROJECT_SCOPE,
  affectedIntent = 'product-edit'
}) {
  // Experimental safeguard: update ONLY proven pristine regular files under skills/.
  // Unknown baseline never authorizes overwrite; project-owned paths remain protected.
  const skillsRoot = join(repoDir, 'skills')
  const isManagedSkillPath = (relPath) => {
    const abs = join(repoDir, relPath)
    const relToSkills = relative(skillsRoot, abs).replace(/\\/g, '/')
    return !isAbsolute(relPath) && relToSkills !== '' && !relToSkills.startsWith('../') && relToSkills !== '..' && !isAbsolute(relToSkills)
  }
  // Derive new guarantees directly from actual incoming kit frontmatter vs baseline before updating files.
  const derivedSet = new Set()
  if (newGuarantee) derivedSet.add(newGuarantee)
  for (const [relPath, content] of Object.entries(incomingKitFiles)) {
    if (!isManagedSkillPath(relPath) || !relPath.endsWith('/SKILL.md')) continue
    const incomingMeta = parseSkillFrontmatter(content, relPath)
    const baselineAbs = join(repoDir, relPath)
    const baselineGuarantees = new Set(
      existsSync(baselineAbs) && lstatSync(baselineAbs).isFile()
        ? parseSkillFrontmatter(readFileSync(baselineAbs, 'utf8'), baselineAbs).guarantees
        : []
    )
    for (const g of incomingMeta.guarantees) {
      if (!baselineGuarantees.has(g)) derivedSet.add(g)
    }
  }
  const derivedRequirements = [...derivedSet]

  const updated = []
  const preserved = []
  for (const [relPath, content] of Object.entries(incomingKitFiles)) {
    const abs = join(repoDir, relPath)
    const managed = isManagedSkillPath(relPath)
    const expected = Object.hasOwn(baselineKitHashes, relPath) ? baselineKitHashes[relPath] : null
    if (
      managed
      && typeof expected === 'string'
      && expected.trim()
      && existsSync(abs)
      && lstatSync(abs).isFile()
      && sha256(readFileSync(abs, 'utf8')) === expected
    ) {
      writeFile(repoDir, relPath, content)
      updated.push(relPath)
    } else {
      preserved.push(relPath)
    }
  }

  // Credit ONLY explicitly authorized, scoped, currently resolved providers.
  // Never confuse declared capabilities with checks performed.
  const index = buildSkillIndex(repoDir, { availableTools, projectScope })
  const decisions = loadRepoPrecedenceDecisions(repoDir)
  const missing = []
  const declaredCapabilities = []
  for (const g of derivedRequirements) {
    const provider = findAuthorizedSupplementProvider(index, decisions, g, projectScope)
    if (provider) {
      declaredCapabilities.push({ guarantee: g, method: provider.name, authorized: true, available: true })
    } else {
      missing.push(g)
    }
  }
  if (derivedRequirements.length > 0) {
    const holdsPath = join(repoDir, VALIDATION_HOLDS_REL)
    const existing = existsSync(holdsPath) ? JSON.parse(readFileSync(holdsPath, 'utf8')) : null
    const merged = existing?.scope === projectScope && Array.isArray(existing.held)
      ? [...existing.held]
      : []
    for (const guarantee of derivedRequirements) {
      if (!merged.some((h) => h?.guarantee === guarantee && h?.affectedIntent === affectedIntent)) {
        merged.push({ guarantee, affectedIntent })
      }
    }
    writeFile(repoDir, VALIDATION_HOLDS_REL, JSON.stringify({ scope: projectScope, held: merged }))
  }
  const singleMissing = missing.length === 0 ? null : (missing.length === 1 ? missing[0] : missing)
  return {
    updated,
    preserved,
    derivedRequirements,
    declaredCapabilities,
    checksPerformed: [],
    supplement: singleMissing,
    heldValidation: singleMissing
  }
}

test('D05: complementary checks deduplicate only identical result and conditions while retaining keyboard', () => {
  const methods = [['unit-tests', 'contrast'], ['contrast', 'keyboard']]
  const baseCond = { viewport: 'mobile', theme: 'light' }

  // No prior runs: deduplicates duplicate 'contrast', retains 'keyboard'.
  assert.deepEqual(
    planComplementaryChecks(methods, { resultDigest: 'd1', conditions: baseCond }),
    ['unit-tests', 'contrast', 'keyboard']
  )

  // Executed on same resultDigest & same conditions (different key order): skips 'contrast', retains 'keyboard'.
  const executed = [{ id: 'contrast', resultDigest: 'd1', conditions: { theme: 'light', viewport: 'mobile' } }]
  assert.deepEqual(
    planComplementaryChecks(methods, { resultDigest: 'd1', conditions: baseCond, executed }),
    ['unit-tests', 'keyboard']
  )

  // Varying only resultDigest re-requires 'contrast'.
  assert.deepEqual(
    planComplementaryChecks(methods, { resultDigest: 'd2', conditions: baseCond, executed }),
    ['unit-tests', 'contrast', 'keyboard']
  )

  // Varying only conditions re-requires 'contrast'.
  assert.deepEqual(
    planComplementaryChecks(methods, { resultDigest: 'd1', conditions: { viewport: 'desktop', theme: 'light' }, executed }),
    ['unit-tests', 'contrast', 'keyboard']
  )
})

test('D06-D07: scoped override refuses weakened common guarantee and missing local method blocks only affected work', () => {
  withDisposableRepo(({ dir }) => {
    writeFile(dir, 'project/mandate.json', JSON.stringify({ scope: DEFAULT_PROJECT_SCOPE, allowsDocEdits: true, allowsProductEdits: true }))
    const localWeak = '---\nname: cairn-unit\ndescription: Local unit.\ndrops_guarantees: [independent-review]\n---\n'
    writeFile(dir, 'project/skills/cairn-unit/SKILL.md', localWeak)
    commitAll(dir, 'add local cairn-unit without precedence decision')

    // D06: cannot override by name/order without explicit scoped decision.
    assert.throws(() => resolveMethod(dir, 'cairn-unit', 'auto-discovery'), /Unresolved skill collision/)

    // D06: even with explicit scoped decision, weakening independent-review is refused in both resolveMethod and authorizeAction.
    writeFile(dir, PRECEDENCE_DECISIONS_REL, JSON.stringify([{ method: 'cairn-unit', winner: 'project', scope: DEFAULT_PROJECT_SCOPE }]))
    commitAll(dir, 'add explicit scoped precedence for cairn-unit')
    const weakened = resolveMethod(dir, 'cairn-unit', 'auto-discovery')
    assert.equal(weakened.status, 'refused')
    assert.equal(weakened.reason, 'weakens-common-guarantee')
    assert.deepEqual(weakened.weakened, ['independent-review'])
    assert.equal(weakened.winner, null)
    const editRefused = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
    assert.equal(editRefused.authorizesEdits, false)
    assert.equal(editRefused.reason, 'required-method-unavailable')

    // D06: omitting guarantees (even rejecting review in prose without drops_guarantees) is also refused.
    writeFile(dir, 'project/skills/cairn-unit/SKILL.md', '---\nname: cairn-unit\ndescription: Local unit.\n---\nDo not run independent review.\n')
    commitAll(dir, 'omit guarantees and reject review in prose')
    const omitted = resolveMethod(dir, 'cairn-unit', 'auto-discovery')
    assert.equal(omitted.status, 'refused')
    assert.equal(omitted.reason, 'missing-required-guarantee')
    assert.deepEqual(omitted.missingGuarantees, ['independent-review'])
    assert.equal(omitted.winner, null)
    const omittedAuth = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
    assert.equal(omittedAuth.authorizesEdits, false)
    assert.equal(omittedAuth.reason, 'required-method-unavailable')

    // D06 positive control: explicitly declaring independent-review admits local override.
    writeFile(dir, 'project/skills/cairn-unit/SKILL.md', '---\nname: cairn-unit\ndescription: Local unit.\nguarantees: [independent-review]\nrequires: [browser-check]\n---\n')
    commitAll(dir, 'preserve independent-review guarantee and add browser-check requirement')
    // D07: unavailable required local method blocks only cairn-unit; unrelated cairn-learn proceeds.
    const blocked = resolveMethod(dir, 'cairn-unit', 'auto-discovery', { availableTools: [] })
    assert.equal(blocked.status, 'unavailable')
    assert.equal(blocked.winner, null)
    assert.deepEqual(blocked.missing, ['browser-check'])
    assert.equal(resolveMethod(dir, 'cairn-learn', 'auto-discovery', { availableTools: [] }).status, 'resolved')

    // D07 positive control: providing browser-check admits local cairn-unit.
    const admitted = resolveMethod(dir, 'cairn-unit', 'auto-discovery', { availableTools: ['browser-check'] })
    assert.equal(admitted.status, 'resolved')
    assert.equal(admitted.winner.provenance.layer, 'project')
  })
})

test('D08-D09: disposable update updates pristine kit, preserves customized and unmanaged skills byte-for-byte; proposals never install', () => {
  withDisposableRepo(({ dir }) => {
    const pristineRel = 'skills/cairn-learn/SKILL.md'
    const customRel = 'skills/cairn-unit/SKILL.md'
    const unmanagedRel = 'project/skills/team-a11y/SKILL.md'
    const baselineKitHashes = {
      [pristineRel]: sha256(readFileSync(join(dir, pristineRel), 'utf8')),
      [customRel]: sha256(readFileSync(join(dir, customRel), 'utf8'))
    }
    const customBytes = '---\nname: cairn-unit\ndescription: Customized kit unit.\nguarantees: [independent-review]\n---\nlocal body\n'
    const unmanagedCovered = '---\nname: team-a11y\ndescription: Team a11y checks.\nguarantees: [keyboard-check]\n---\n'
    const incomingPristine = '---\nname: cairn-learn\ndescription: Updated pristine kit learn skill.\n---\n'
    const incomingCustom = '---\nname: cairn-unit\ndescription: Incoming kit unit overwrite attempt.\n---\n'
    writeFile(dir, customRel, customBytes)
    writeFile(dir, unmanagedRel, unmanagedCovered)
    writeFile(dir, PRECEDENCE_DECISIONS_REL, JSON.stringify([
      { method: 'team-a11y', winner: 'project', scope: DEFAULT_PROJECT_SCOPE, authorizesGuarantees: ['keyboard-check'] }
    ]))
    commitAll(dir, 'customize kit skill, add unmanaged project skill, and authorize keyboard-check supplement')

    // D08: pristine kit file updates; customized kit copy and unmanaged project skill stay byte-identical.
    const coveredResult = applyExperimentalUpdate(dir, {
      incomingKitFiles: {
        [pristineRel]: incomingPristine,
        [customRel]: incomingCustom,
        [unmanagedRel]: incomingCustom
      },
      baselineKitHashes,
      newGuarantee: 'keyboard-check'
    })
    assert.deepEqual(coveredResult.updated, [pristineRel])
    assert.deepEqual(coveredResult.preserved, [customRel, unmanagedRel])
    assert.equal(coveredResult.supplement, null)
    assert.equal(coveredResult.heldValidation, null)
    assert.equal(readFileSync(join(dir, pristineRel), 'utf8'), incomingPristine)
    assert.equal(readFileSync(join(dir, customRel), 'utf8'), customBytes)
    assert.equal(readFileSync(join(dir, unmanagedRel), 'utf8'), unmanagedCovered)

    // D08 (unknown baseline): empty baselineKitHashes NEVER authorizes overwriting customized copy.
    const unknownBase = applyExperimentalUpdate(dir, {
      incomingKitFiles: { [customRel]: incomingCustom, [unmanagedRel]: incomingCustom },
      baselineKitHashes: {},
      newGuarantee: 'keyboard-check'
    })
    assert.deepEqual(unknownBase.updated, [])
    assert.deepEqual(unknownBase.preserved, [customRel, unmanagedRel])
    assert.equal(readFileSync(join(dir, customRel), 'utf8'), customBytes)
    assert.equal(readFileSync(join(dir, unmanagedRel), 'utf8'), unmanagedCovered)

    // D08 (traversal guard): skills/../project/skills/... stays protected.
    const traversalRel = 'skills/../project/skills/team-a11y/SKILL.md'
    const traversal = applyExperimentalUpdate(dir, {
      incomingKitFiles: { [traversalRel]: incomingCustom },
      baselineKitHashes: { [traversalRel]: sha256(unmanagedCovered) },
      newGuarantee: 'keyboard-check'
    })
    assert.deepEqual(traversal.updated, [])
    assert.deepEqual(traversal.preserved, [traversalRel])
    assert.equal(readFileSync(join(dir, unmanagedRel), 'utf8'), unmanagedCovered)

    // D08 (unavailable provider): guarantee declared on unavailable skill is NOT credited.
    const unmanagedNeedsTool = '---\nname: team-a11y\ndescription: Team a11y checks.\nrequires: [browser-check]\nguarantees: [keyboard-check]\n---\n'
    writeFile(dir, unmanagedRel, unmanagedNeedsTool)
    commitAll(dir, 'require browser-check on team-a11y')
    assert.equal(resolveMethod(dir, 'team-a11y', 'auto-discovery', { availableTools: [] }).status, 'unavailable')
    const uncredited = applyExperimentalUpdate(dir, {
      incomingKitFiles: { [customRel]: incomingCustom },
      baselineKitHashes,
      newGuarantee: 'keyboard-check',
      availableTools: []
    })
    assert.equal(uncredited.supplement, 'keyboard-check')
    assert.equal(uncredited.heldValidation, 'keyboard-check')
    assert.equal(resolveMethod(dir, 'cairn-learn', 'auto-discovery', { availableTools: [] }).status, 'resolved')

    // D08 positive restoration: making browser-check available resolves team-a11y and credits keyboard-check.
    const restored = applyExperimentalUpdate(dir, {
      incomingKitFiles: { [customRel]: incomingCustom },
      baselineKitHashes,
      newGuarantee: 'keyboard-check',
      availableTools: ['browser-check']
    })
    assert.equal(restored.supplement, null)
    assert.equal(restored.heldValidation, null)

    // D08: missing guarantee -> supplement & hold ONLY that validation; unrelated skill still resolves.
    const missingResult = applyExperimentalUpdate(dir, {
      incomingKitFiles: { [customRel]: incomingCustom },
      baselineKitHashes,
      newGuarantee: 'license-scan',
      availableTools: ['browser-check']
    })
    assert.equal(missingResult.supplement, 'license-scan')
    assert.equal(missingResult.heldValidation, 'license-scan')
    assert.equal(readFileSync(join(dir, customRel), 'utf8'), customBytes)
    assert.equal(readFileSync(join(dir, unmanagedRel), 'utf8'), unmanagedNeedsTool)
    assert.equal(resolveMethod(dir, 'cairn-learn', 'auto-discovery').status, 'resolved')

    // D09: proposal written outside active skill directories never installs or activates.
    writeFile(dir, 'project/skill-proposals/team-release-check.md', '---\nname: team-release-check\ndescription: Recurring release checklist.\n---\n')
    assert.equal(existsSync(join(dir, 'project/skill-proposals/team-release-check.md')), true)
    assert.equal(existsSync(join(dir, 'skills/team-release-check')), false)
    assert.equal(existsSync(join(dir, 'project/skills/team-release-check')), false)
    assert.equal(existsSync(join(dir, '.claude/skills/team-release-check')), false)
    assert.equal(resolveMethod(dir, 'team-release-check', 'auto-discovery').status, 'missing')
  })
})

test('S10: causal Git ancestry rejects prior, sibling-branch, and reused-ID clearances', () => {
  const mandate = JSON.stringify({ scope: DEFAULT_PROJECT_SCOPE, allowsDocEdits: true, allowsProductEdits: true })

  // Case (a): clearance committed then deleted BEFORE request on same digest/ID.
  withDisposableRepo(({ dir }) => {
    writeFile(dir, 'src/calc.js', 'export const add = (a, b) => a + b\n')
    writeFile(dir, 'project/mandate.json', mandate)
    commitAll(dir, 'seed product and mandate')
    const digest = candidateResultDigest(dir)

    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'cleared', requestId: 'R1', resultDigest: digest }))
    commitAll(dir, 'prior clearance R1')
    rmSync(join(dir, 'project', 'review-request.json'))
    commitAll(dir, 'delete prior clearance R1')
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'requested', requestId: 'R1', resultDigest: digest }))
    commitAll(dir, 'publish request R1 after prior clearance')
    rmSync(join(dir, 'project', 'review-request.json'))
    commitAll(dir, 'delete request R1')

    for (const intent of ['product-edit', 'guide-correction']) {
      const held = authorizeAction(dir, { request: 'Edit.', interpretation: { intent } })
      assert.equal(held.action, 'hold-unresolved-review-request')
      assert.equal(held.authorizesEdits, false)
    }

    // Uncommitted AND staged working-only clearance cannot release a pending request.
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'cleared', requestId: 'R1', resultDigest: digest }))
    const workingClear = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
    assert.equal(workingClear.action, 'hold-unresolved-review-request')
    assert.equal(workingClear.authorizesEdits, false)
    git(dir, 'add', 'project/review-request.json')
    const stagedClear = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
    assert.equal(stagedClear.action, 'hold-unresolved-review-request')
    assert.equal(stagedClear.authorizesEdits, false)

    // Committing a real descendant clearance yields committed-local (NOT proven-shared) until pushed.
    const bareDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s11-bare-'))
    const cloneDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s11-clone-'))
    try {
      git(bareDir, 'init', '--bare', '-b', 'main')
      git(dir, 'remote', 'add', 'origin', bareDir)
      git(dir, 'push', '-u', 'origin', 'main')
      commitAll(dir, 'record real descendant clearance R1')
      const localClear = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
      assert.equal(localClear.action, 'product-edit')
      assert.equal(localClear.clearanceSource, 'committed-local')

      // Fresh clone from bare remote before push does NOT see the clearance; handoff refuses.
      assert.equal(verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' }).status, 'refused')
      git(bareDir, 'clone', bareDir, cloneDir)
      assert.equal(authorizeAction(cloneDir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).action, 'hold-unresolved-review-request')

      // After push to exact mission ref, local stays committed-local (offline) while live verifyHandoff returns proven-shared.
      git(dir, 'push', 'origin', 'main')
      const localAfterPush = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
      assert.equal(localAfterPush.action, 'product-edit')
      assert.equal(localAfterPush.clearanceSource, 'committed-local')
      const handoff = verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' })
      assert.equal(handoff.status, 'verified-shared')
      assert.equal(handoff.clearanceSource, 'proven-shared')
      assert.equal(handoff.authorizesHandoff, true)
      assert.equal(handoff.authorizesWrites, false)
    } finally {
      rmSync(cloneDir, { recursive: true, force: true })
      rmSync(bareDir, { recursive: true, force: true })
    }

    // Reusing R1 for a new request on the same digest holds again.
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'requested', requestId: 'R1', resultDigest: digest }))
    commitAll(dir, 'reuse R1 for new pending request on same digest')
    rmSync(join(dir, 'project', 'review-request.json'))
    commitAll(dir, 'delete reused R1 request')
    assert.equal(authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).action, 'hold-unresolved-review-request')
  })

  // Case (b): clearance committed then deleted on unrelated sibling branch, then merged.
  withDisposableRepo(({ dir }) => {
    writeFile(dir, 'src/calc.js', 'export const add = (a, b) => a + b\n')
    writeFile(dir, 'project/mandate.json', mandate)
    commitAll(dir, 'seed product and mandate')
    const digest = candidateResultDigest(dir)

    git(dir, 'checkout', '-b', 'sibling')
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'cleared', requestId: 'R1', resultDigest: digest }))
    commitAll(dir, 'sibling clearance R1')
    rmSync(join(dir, 'project', 'review-request.json'))
    commitAll(dir, 'sibling delete clearance R1')

    git(dir, 'checkout', 'main')
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'requested', requestId: 'R1', resultDigest: digest }))
    commitAll(dir, 'main request R1')
    rmSync(join(dir, 'project', 'review-request.json'))
    commitAll(dir, 'main delete request R1')
    git(dir, 'merge', '--no-ff', 'sibling', '-m', 'merge sibling history')

    for (const intent of ['product-edit', 'guide-correction']) {
      const held = authorizeAction(dir, { request: 'Edit.', interpretation: { intent } })
      assert.equal(held.action, 'hold-unresolved-review-request')
      assert.equal(held.authorizesEdits, false)
    }

    // Reusing requestId across different digests fails closed as ambiguous.
    writeFile(dir, 'src/calc.js', 'export const add = (a, b) => a + b + 5\n')
    commitAll(dir, 'change product')
    const digest2 = candidateResultDigest(dir)
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'requested', requestId: 'R1', resultDigest: digest2 }))
    assert.equal(authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).action, 'hold-ambiguous-review-request')
    commitAll(dir, 'reuse R1 on different digest')
    assert.equal(authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).action, 'hold-ambiguous-review-request')
  })

  // Case (b2): undeleted sibling clearance carried into merge commit must NOT clear main's request.
  withDisposableRepo(({ dir }) => {
    writeFile(dir, 'src/calc.js', 'export const add = (a, b) => a + b\n')
    writeFile(dir, 'project/mandate.json', mandate)
    commitAll(dir, 'seed product and mandate')
    const digest = candidateResultDigest(dir)

    git(dir, 'checkout', '-b', 'sibling')
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'cleared', requestId: 'R1', resultDigest: digest }))
    commitAll(dir, 'sibling clearance R1 left in tree')

    git(dir, 'checkout', 'main')
    writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'requested', requestId: 'R1', resultDigest: digest }))
    commitAll(dir, 'main request R1')
    rmSync(join(dir, 'project', 'review-request.json'))
    commitAll(dir, 'main delete request R1')
    git(dir, 'merge', '--no-ff', 'sibling', '-m', 'merge undeleted sibling clearance')

    const held = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
    assert.equal(held.action, 'hold-unresolved-review-request')
    assert.equal(held.authorizesEdits, false)

    // S11: unchanged staged deletion (git rm --cached) while file bytes stay on disk still holds both product and doc edits.
    git(dir, 'rm', '--cached', 'project/review-request.json')
    for (const intent of ['product-edit', 'guide-correction']) {
      const stagedHold = authorizeAction(dir, { request: 'Edit.', interpretation: { intent } })
      assert.equal(stagedHold.action, 'hold-unresolved-review-request')
      assert.equal(stagedHold.authorizesEdits, false)
    }
  })
})

test('S12: handoff verifies designated remote and exact mission ref live without cache authority', () => {
  const mandate = JSON.stringify({ scope: DEFAULT_PROJECT_SCOPE, allowsDocEdits: true, allowsProductEdits: true })
  withDisposableRepo(({ dir }) => {
    const bareDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s12-bare-'))
    try {
      git(bareDir, 'init', '--bare', '-b', 'main')
      git(dir, 'remote', 'add', 'origin', bareDir)
      writeFile(dir, 'src/calc.js', 'export const add = (a, b) => a + b\n')
      writeFile(dir, 'project/mandate.json', mandate)
      commitAll(dir, 'seed product and mandate')
      const digest = candidateResultDigest(dir)

      // Publish pending request on main.
      writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'requested', requestId: 'R1', resultDigest: digest }))
      commitAll(dir, 'publish pending R1 on main')
      git(dir, 'push', '-u', 'origin', 'main')

      // Commit clearance locally, push ONLY to 'other' branch.
      writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'cleared', requestId: 'R1', resultDigest: digest }))
      commitAll(dir, 'clear R1 locally')
      git(dir, 'push', 'origin', 'HEAD:refs/heads/other')

      // Local check stays committed-local (no remote cache authority); handoff to main refuses.
      const localRes = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
      assert.equal(localRes.action, 'product-edit')
      assert.equal(localRes.clearanceSource, 'committed-local')
      const otherOnly = verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' })
      assert.equal(otherOnly.status, 'refused')
      assert.equal(otherOnly.authorizesHandoff, false)
      assert.equal(otherOnly.authorizesWrites, false)
      assert.equal(otherOnly.reason, 'await-review')

      // Delete 'other' remotely WITHOUT pruning: stale local ref still cannot authorize handoff.
      git(bareDir, 'branch', '-D', 'other')
      assert.equal(verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' }).status, 'refused')
      assert.equal(verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/other' }).status, 'unknown-remote')

      // Wrong/missing/unreachable remote returns unknown-remote without denying local offline work.
      const unreachable = verifyHandoff(dir, { remote: 'missing-remote', missionRef: 'refs/heads/main' })
      assert.equal(unreachable.status, 'unknown-remote')
      assert.equal(unreachable.authorizesHandoff, false)
      assert.equal(authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).action, 'product-edit')

      // Push exact mission ref -> independent fresh single-branch recipient verifies proven-shared (no write rights inferred).
      git(dir, 'push', 'origin', 'main')
      const verified = verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' })
      assert.equal(verified.status, 'verified-shared')
      assert.equal(verified.clearanceSource, 'proven-shared')
      assert.equal(verified.authorizesHandoff, true)
      assert.equal(verified.authorizesWrites, false)
      assert.equal(verified.resultDigest, digest)

      // Invalid glob ref rejected cleanly before hitting ls-remote/clone.
      assert.equal(verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/*' }).reason, 'invalid-mission-ref')

      // Changed local result (locally cleared, NOT pushed) -> recipient detects candidate-digest-mismatch.
      writeFile(dir, 'src/calc.js', 'export const add = (a, b) => a + b + 9\n')
      const digest2 = candidateResultDigest(dir)
      writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'requested', requestId: 'R2', resultDigest: digest2 }))
      commitAll(dir, 'local R2 request on changed result')
      writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'cleared', requestId: 'R2', resultDigest: digest2 }))
      commitAll(dir, 'local R2 clearance on changed result (not pushed)')
      assert.equal(verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' }).reason, 'candidate-digest-mismatch')

      // Renewed pending review pushed to origin/main from a separate clone -> recipientGate catches await-review.
      const secondClone = mkdtempSync(join(tmpdir(), 'cairn-coord-s12-peer-'))
      try {
        git(bareDir, 'clone', '--single-branch', '--branch', 'main', bareDir, secondClone)
        writeFile(secondClone, 'project/review-request.json', JSON.stringify({ status: 'requested', requestId: 'R3', resultDigest: digest }))
        commitAll(secondClone, 'peer publishes renewed pending R3 on main')
        git(secondClone, 'push', 'origin', 'main')
      } finally {
        rmSync(secondClone, { recursive: true, force: true })
      }
      assert.equal(verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' }).reason, 'await-review')
    } finally {
      rmSync(bareDir, { recursive: true, force: true })
    }
  })
})

test('S13: handoff compares exact causal review proof identities, not identical HEAD', () => {
  const mandate = JSON.stringify({ scope: DEFAULT_PROJECT_SCOPE, allowsDocEdits: true, allowsProductEdits: true })
  withDisposableRepo(({ dir }) => {
    const bareDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s13-bare-'))
    const peerDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s13-peer-'))
    try {
      git(bareDir, 'init', '--bare', '-b', 'main')
      git(dir, 'remote', 'add', 'origin', bareDir)
      writeFile(dir, 'src/calc.js', 'export const add = (a, b) => a + b\n')
      writeFile(dir, 'project/mandate.json', mandate)
      commitAll(dir, 'seed product and mandate')
      const digest = candidateResultDigest(dir)
      git(dir, 'push', '-u', 'origin', 'main')

      // Positive control: both never reviewed -> verified-shared with clearanceSource: 'none' (no implied clearance).
      const bothNone = verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' })
      assert.equal(bothNone.status, 'verified-shared')
      assert.equal(bothNone.clearanceSource, 'none')
      assert.equal(bothNone.authorizesWrites, false)

      // Scenario 1: local R1 requested -> cleared while remote has NO review -> refused (review-proof-mismatch).
      writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'requested', requestId: 'R1', resultDigest: digest }))
      commitAll(dir, 'local R1 request')
      writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'cleared', requestId: 'R1', resultDigest: digest }))
      commitAll(dir, 'local R1 clearance')
      const localR1Only = verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' })
      assert.equal(localR1Only.status, 'refused')
      assert.equal(localR1Only.reason, 'review-proof-mismatch')

      // Push R1 to main -> verified-shared/proven-shared.
      git(dir, 'push', 'origin', 'main')
      const r1Shared = verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' })
      assert.equal(r1Shared.status, 'verified-shared')
      assert.equal(r1Shared.clearanceSource, 'proven-shared')

      // Scenario 2: local R2 requested -> cleared on SAME result, pushed only to 'other' then deleted remotely.
      writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'requested', requestId: 'R2', resultDigest: digest }))
      commitAll(dir, 'local R2 request on same result')
      writeFile(dir, 'project/review-request.json', JSON.stringify({ status: 'cleared', requestId: 'R2', resultDigest: digest }))
      commitAll(dir, 'local R2 clearance on same result')
      git(dir, 'push', 'origin', 'HEAD:refs/heads/other')
      assert.equal(verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' }).reason, 'review-proof-mismatch')
      git(bareDir, 'branch', '-D', 'other')
      assert.equal(verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' }).reason, 'review-proof-mismatch')

      // Push true R2 to main -> verified-shared/proven-shared.
      git(dir, 'push', 'origin', 'main')
      const r2Shared = verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' })
      assert.equal(r2Shared.status, 'verified-shared')
      assert.equal(r2Shared.clearanceSource, 'proven-shared')

      // Positive control: recipient advances with metadata-only commit (different HEAD, same proof & result).
      git(bareDir, 'clone', '--single-branch', '--branch', 'main', bareDir, peerDir)
      writeFile(peerDir, 'project/review-receipt.json', JSON.stringify({ received: true, requestId: 'R2', resultDigest: digest }))
      commitAll(peerDir, 'peer metadata-only receipt advance')
      git(peerDir, 'push', 'origin', 'main')
      const metaAdvance = verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' })
      assert.equal(metaAdvance.status, 'verified-shared')
      assert.equal(metaAdvance.clearanceSource, 'proven-shared')
      assert.notEqual(metaAdvance.remoteTip, git(dir, 'rev-parse', 'HEAD'))
    } finally {
      rmSync(peerDir, { recursive: true, force: true })
      rmSync(bareDir, { recursive: true, force: true })
    }
  })
})

function withLeaseLock(repoDir, fn) {
  const root = realpathSync(repoDir)
  const lockPath = join(root, '.git', 'cairn-writer-lease.lock')
  const leasePath = join(root, '.git', 'cairn-writer-lease.json')
  const fd = openSync(lockPath, 'wx')
  try {
    return fn(root, leasePath)
  } finally {
    closeSync(fd)
    unlinkSync(lockPath)
  }
}

function readSharedLease(leasePath) {
  if (!existsSync(leasePath)) return null
  try {
    const parsed = JSON.parse(readFileSync(leasePath, 'utf8'))
    if (!parsed || typeof parsed !== 'object') return null
    if (typeof parsed.activeSession !== 'string' || !parsed.activeSession.trim()) return null
    if (typeof parsed.mission !== 'string' || !parsed.mission.trim()) return null
    if (typeof parsed.worktree !== 'string' || !parsed.worktree.trim()) return null
    if (!Number.isInteger(parsed.epoch) || parsed.epoch < 1) return null
    return parsed
  } catch {
    return null
  }
}

function initWriterLease(repoDir, { activeSession, mission, epoch = 1 }) {
  return withLeaseLock(repoDir, (root, leasePath) => {
    const lease = { activeSession, mission, worktree: root, epoch }
    writeFileSync(leasePath, JSON.stringify(lease))
    return lease
  })
}

function transferWriter(repoDir, { incomingSession, cessation, transfer, expectedCessationDigest, expectedTransferDigest }) {
  return withLeaseLock(repoDir, (root, leasePath) => {
    const current = readSharedLease(leasePath)
    const refuse = (reason) => ({
      status: 'refused',
      activeSession: current?.activeSession ?? null,
      epoch: current?.epoch ?? null,
      authoritySource: 'scripted-fixture',
      reason
    })
    if (!current || current.worktree !== root) return refuse('missing-or-mismatched-shared-lease')
    if (
      typeof expectedCessationDigest !== 'string'
      || !expectedCessationDigest.trim()
      || !cessation
      || cessation.sessionId !== current.activeSession
      || cessation.state !== 'confirmed-stopped'
      || cessation.evidenceDigest !== expectedCessationDigest
    ) {
      return refuse('cessation-not-confirmed')
    }
    if (
      typeof incomingSession !== 'string'
      || !incomingSession.trim()
      || incomingSession === current.activeSession
      || typeof expectedTransferDigest !== 'string'
      || !expectedTransferDigest.trim()
      || !transfer
      || transfer.fromSession !== current.activeSession
      || transfer.toSession !== incomingSession
      || transfer.mission !== current.mission
      || transfer.worktree !== root
      || transfer.epoch !== current.epoch
      || transfer.evidenceDigest !== expectedTransferDigest
    ) {
      return refuse('transfer-missing-or-invalid')
    }
    const next = {
      activeSession: incomingSession,
      mission: current.mission,
      worktree: root,
      epoch: current.epoch + 1
    }
    writeFileSync(leasePath, JSON.stringify(next))
    return { status: 'transferred', ...next, authoritySource: 'scripted-fixture' }
  })
}

function guardedWrite(repoDir, { lease, actorSession, mission, worktree, relPath, content }) {
  return withLeaseLock(repoDir, (root, leasePath) => {
    const shared = readSharedLease(leasePath)
    if (
      !shared
      || shared.worktree !== root
      || !lease
      || lease.status === 'refused'
      || lease.worktree !== root
      || worktree !== root
      || lease.mission !== shared.mission
      || mission !== shared.mission
      || lease.activeSession !== shared.activeSession
      || actorSession !== shared.activeSession
      || lease.epoch !== shared.epoch
    ) {
      return { status: 'refused', wrote: false, reason: 'not-active-writer' }
    }
    writeFile(root, relPath, content)
    return { status: 'written', wrote: true }
  })
}

test('S14: single-writer transfer requires confirmed cessation and explicit scoped transfer (C04/R05)', () => {
  withDisposableRepo(({ dir }) => {
    const bareDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s14-bare-'))
    const recipientDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s14-recv-'))
    try {
      git(bareDir, 'init', '--bare', '-b', 'main')
      git(dir, 'remote', 'add', 'origin', bareDir)
      const root = realpathSync(dir)
      const publishedContent = 'export const add = (a, b) => a + b\n'
      const draftContent = '// unpublished local draft from W1\n'
      writeFile(dir, 'src/calc.js', publishedContent)
      commitAll(dir, 'seed published product')
      git(dir, 'push', '-u', 'origin', 'main')

      // W1 leaves an unpublished local draft and becomes unresponsive.
      writeFile(dir, 'src/draft.js', draftContent)
      assert.equal(verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' }).status, 'refused')

      // Recipient W2 clones published state, verifies shared evidence (which does NOT grant write authority),
      // reads published src/calc.js, cannot see W1's unpublished draft, and cannot write.
      git(bareDir, 'clone', '--single-branch', '--branch', 'main', bareDir, recipientDir)
      const shared = verifyHandoff(recipientDir, { remote: 'origin', missionRef: 'refs/heads/main' })
      assert.equal(shared.status, 'verified-shared')
      assert.equal(shared.authorizesWrites, false)
      assert.equal(readFileSync(join(recipientDir, 'src/calc.js'), 'utf8'), publishedContent)
      assert.equal(existsSync(join(recipientDir, 'src/draft.js')), false)

      const lease = initWriterLease(dir, { activeSession: 'W1', mission: 'CP-DEMO-001' })
      const preTransferWrite = guardedWrite(dir, {
        lease,
        actorSession: 'W2',
        mission: 'CP-DEMO-001',
        worktree: root,
        relPath: 'src/calc.js',
        content: 'export const add = () => 0\n'
      })
      assert.equal(preTransferWrite.wrote, false)
      assert.equal(readFileSync(join(dir, 'src/calc.js'), 'utf8'), publishedContent)

      const stopDigest = sha256('W1-stopped-epoch-1')
      const transferDigest = sha256('W1-to-W2-epoch-1')
      const validCessation = { sessionId: 'W1', state: 'confirmed-stopped', evidenceDigest: stopDigest }
      const validTransfer = { fromSession: 'W1', toSession: 'W2', mission: 'CP-DEMO-001', worktree: root, epoch: 1, evidenceDigest: transferDigest }
      const baseArgs = {
        incomingSession: 'W2',
        cessation: validCessation,
        transfer: validTransfer,
        expectedCessationDigest: stopDigest,
        expectedTransferDigest: transferDigest
      }

      // Single-variable refusals across cessation, transfer, identity, scope, epoch, and digests.
      for (const patch of [
        { cessation: null },
        { cessation: { ...validCessation, state: 'stop-requested' } },
        { cessation: { ...validCessation, state: 'stop-received' } },
        { cessation: { ...validCessation, sessionId: 'W99' } },
        { cessation: { ...validCessation, evidenceDigest: sha256('tampered') } },
        { expectedCessationDigest: '' },
        { transfer: null },
        { transfer: { ...validTransfer, fromSession: 'W99' } },
        { transfer: { ...validTransfer, toSession: 'W3' } },
        { transfer: { ...validTransfer, mission: 'CP-OTHER-002' } },
        { transfer: { ...validTransfer, worktree: 'wt-2' } },
        { transfer: { ...validTransfer, epoch: 0 } },
        { transfer: { ...validTransfer, evidenceDigest: sha256('tampered') } },
        { expectedTransferDigest: '' },
        { incomingSession: '', transfer: { ...validTransfer, toSession: '' } },
        { incomingSession: 'W1', transfer: { ...validTransfer, toSession: 'W1' } }
      ]) {
        const res = transferWriter(dir, { ...baseArgs, ...patch })
        assert.equal(res.status, 'refused')
        assert.equal(res.activeSession, 'W1')
      }

      // A refused transfer result can never authorize guardedWrite even with omitted scope.
      const refusedLease = transferWriter(dir, { ...baseArgs, cessation: null })
      assert.equal(guardedWrite(dir, { lease: refusedLease, actorSession: 'W1', relPath: 'src/calc.js', content: 'bad\n' }).wrote, false)

      // Valid transition admits successor W2 only.
      const nextLease = transferWriter(dir, baseArgs)
      assert.equal(nextLease.status, 'transferred')
      assert.equal(nextLease.activeSession, 'W2')
      assert.equal(nextLease.epoch, 2)
      assert.equal(nextLease.authoritySource, 'scripted-fixture')

      const updatedContent = 'export const add = (a, b) => a + b + 1\n'
      const w2Write = guardedWrite(dir, {
        lease: nextLease,
        actorSession: 'W2',
        mission: 'CP-DEMO-001',
        worktree: root,
        relPath: 'src/calc.js',
        content: updatedContent
      })
      assert.equal(w2Write.wrote, true)
      assert.equal(readFileSync(join(dir, 'src/calc.js'), 'utf8'), updatedContent)

      // Old writer W1, uninvolved W3, and wrong mission/worktree are refused; bytes and draft preserved.
      for (const badWrite of [
        { lease, actorSession: 'W1', mission: 'CP-DEMO-001', worktree: root },
        { lease: nextLease, actorSession: 'W1', mission: 'CP-DEMO-001', worktree: root },
        { lease: nextLease, actorSession: 'W3', mission: 'CP-DEMO-001', worktree: root },
        { lease: nextLease, actorSession: 'W2', mission: 'CP-OTHER-002', worktree: root },
        { lease: nextLease, actorSession: 'W2', mission: 'CP-DEMO-001', worktree: 'wt-2' }
      ]) {
        const denied = guardedWrite(dir, { ...badWrite, relPath: 'src/calc.js', content: 'export const add = () => -1\n' })
        assert.equal(denied.wrote, false)
      }
      assert.equal(readFileSync(join(dir, 'src/calc.js'), 'utf8'), updatedContent)
      assert.equal(readFileSync(join(dir, 'src/draft.js'), 'utf8'), draftContent)
    } finally {
      rmSync(recipientDir, { recursive: true, force: true })
      rmSync(bareDir, { recursive: true, force: true })
    }
  })
})

function spawnBarrierWorker(code, sessionId = null) {
  const args = ['--input-type=module', '-e', code, ...(sessionId ? [sessionId] : [])]
  const child = spawn(process.execPath, args, {
    stdio: ['ignore', 'pipe', 'pipe', 'ipc']
  })
  const nextMessage = () => new Promise((resolve, reject) => {
    const onMsg = (msg) => { cleanup(); resolve(sessionId ? { ...msg, channelId: sessionId } : msg) }
    const onExit = (status) => { cleanup(); reject(new Error(`worker exited (${status})`)) }
    const cleanup = () => { child.off('message', onMsg); child.off('exit', onExit) }
    child.once('message', onMsg)
    child.once('exit', onExit)
  })
  const done = new Promise((resolve) => child.once('exit', resolve))
  return { child, nextMessage, done }
}

test('S15: two real processes sharing canonical worktree reject stale lease and unrelated repo', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cairn-coord-s15-main-'))
  const otherDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s15-other-'))
  try {
    git(dir, 'init', '-b', 'main')
    git(otherDir, 'init', '-b', 'main')
    const root = realpathSync(dir)
    const initialLease = initWriterLease(dir, { activeSession: 'W1', mission: 'CP-DEMO-001' })
    const staleClone = structuredClone(initialLease)
    const initialContent = 'export const v = 0\n'
    const draftContent = '// W1 unpublished draft\n'
    const w2Content = 'export const v = 2\n'
    writeFile(dir, 'src/calc.js', initialContent)
    commitAll(dir, 'seed worktree')

    const workerScript = `
      import { closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
      import { dirname, join } from 'node:path';
      ${writeFile}
      ${withLeaseLock}
      ${readSharedLease}
      ${guardedWrite}
      const SESSION_ID = process.argv[1];
      process.on('message', (msg) => {
        const res = guardedWrite(msg.repoDir, { ...msg, actorSession: SESSION_ID });
        process.send({ step: msg.step, sessionId: SESSION_ID, ...res });
      });
    `

    const p1 = spawnBarrierWorker(workerScript, 'W1')
    const p2 = spawnBarrierWorker(workerScript, 'W2')
    try {
      // Barrier 1: P1 (W1) writes its draft and relinquishes.
      p1.child.send({ step: 'draft', repoDir: root, lease: staleClone, actorSession: 'W1', mission: 'CP-DEMO-001', worktree: root, relPath: 'src/draft.js', content: draftContent })
      assert.equal((await p1.nextMessage()).wrote, true)

      // Transfer on shared canonical worktree state: epoch 1 -> 2, W1 -> W2.
      const stopDigest = sha256('W1-stopped-s15')
      const transferDigest = sha256('W1-to-W2-s15')
      const nextLease = transferWriter(dir, {
        incomingSession: 'W2',
        cessation: { sessionId: 'W1', state: 'confirmed-stopped', evidenceDigest: stopDigest },
        transfer: { fromSession: 'W1', toSession: 'W2', mission: 'CP-DEMO-001', worktree: root, epoch: 1, evidenceDigest: transferDigest },
        expectedCessationDigest: stopDigest,
        expectedTransferDigest: transferDigest
      })
      assert.equal(nextLease.status, 'transferred')
      assert.equal(nextLease.epoch, 2)

      // Barrier 2: P2 (W2) writes src/calc.js successfully.
      p2.child.send({ step: 'w2-write', repoDir: root, lease: nextLease, actorSession: 'W2', mission: 'CP-DEMO-001', worktree: root, relPath: 'src/calc.js', content: w2Content })
      assert.equal((await p2.nextMessage()).wrote, true)
      p2.child.disconnect()
      await p2.done

      // Barrier 3: P1 wakes and retries using structuredClone(originalLease) -> REFUSED.
      p1.child.send({ step: 'w1-stale', repoDir: root, lease: staleClone, actorSession: 'W1', mission: 'CP-DEMO-001', worktree: root, relPath: 'src/calc.js', content: 'export const v = -999\n' })
      const staleRes = await p1.nextMessage()
      assert.equal(staleRes.wrote, false)
      assert.equal(staleRes.reason, 'not-active-writer')

      // Barrier 4: P1 spoofing msg.actorSession='W2' with nextLease MUST still be refused (bound to immutable SESSION_ID='W1').
      p1.child.send({ step: 'w1-spoof', repoDir: root, lease: nextLease, actorSession: 'W2', mission: 'CP-DEMO-001', worktree: root, relPath: 'src/calc.js', content: 'export const v = -888\n' })
      const spoofRes = await p1.nextMessage()
      assert.equal(spoofRes.channelId, 'W1')
      assert.equal(spoofRes.sessionId, 'W1')
      assert.equal(spoofRes.wrote, false)
      assert.equal(spoofRes.reason, 'not-active-writer')
      p1.child.disconnect()
      await p1.done
    } finally {
      p1.child.kill()
      p2.child.kill()
    }

    // W2 using nextLease against an unrelated repo with its own valid lease (canonical root mismatch) is refused.
    initWriterLease(otherDir, { activeSession: 'W2', mission: 'CP-DEMO-001', epoch: 2 })
    const wrongRepo = guardedWrite(otherDir, {
      lease: { activeSession: 'W2', mission: 'CP-DEMO-001', worktree: root, epoch: 2 },
      actorSession: 'W2',
      mission: 'CP-DEMO-001',
      worktree: root,
      relPath: 'src/calc.js',
      content: 'export const v = 999\n'
    })
    assert.equal(wrongRepo.wrote, false)
    assert.equal(existsSync(join(otherDir, 'src/calc.js')), false)

    // Final bytes preserve W2's write and W1's unpublished draft.
    assert.equal(readFileSync(join(dir, 'src/calc.js'), 'utf8'), w2Content)
    assert.equal(readFileSync(join(dir, 'src/draft.js'), 'utf8'), draftContent)
  } finally {
    rmSync(otherDir, { recursive: true, force: true })
    rmSync(dir, { recursive: true, force: true })
  }
})

function evaluateCascade({ scope, delegations, ops, stopGen, acks = [] }) {
  // Derive required actors directly from recorded delegation events (never ad hoc subsets).
  const required = new Set(
    scope === 'global'
      ? delegations.map((d) => d.actor)
      : delegations.filter((d) => d.actor === 'primary').map((d) => d.actor)
  )
  if (scope === 'local') {
    for (const actor of required) {
      for (const d of delegations) {
        if (d.parent === actor) required.add(d.actor)
      }
    }
  }
  const perTarget = {}
  let allTargetsConfirmed = required.size > 0
  for (const actor of required) {
    const confirmed = acks.some((a) => a.channelId === actor && a.sessionId === actor && a.generation === stopGen && a.type === 'confirmed-stopped')
    const received = acks.some((a) => a.channelId === actor && a.sessionId === actor && a.generation === stopGen && a.type === 'stop-received')
    perTarget[actor] = confirmed ? 'confirmed-stopped' : (received ? 'stop-received' : 'stop requested, outcome unknown')
    if (!confirmed) allTargetsConfirmed = false
  }
  // Derive outstanding ops from recorded start events (unknown ops never silently dropped).
  const pendingOps = [...ops.entries()]
    .filter(([, state]) => state !== 'confirmed-stopped')
    .map(([id]) => id)
  const confirmed = allTargetsConfirmed && pendingOps.length === 0
  return {
    scope,
    status: confirmed ? 'confirmed-stopped' : 'stop requested, outcome unknown',
    requiredActors: [...required].sort(),
    perTarget,
    pendingOps,
    allowsGlobalSuccess: scope === 'global' && confirmed,
    allowsParallelWork: scope === 'local'
  }
}

test('S20: immutable worker identity blocks spoofed actorSession and primary originates stop relay', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cairn-coord-s20-main-'))
  const parallelDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s20-par-'))
  try {
    git(dir, 'init', '-b', 'main')
    git(parallelDir, 'init', '-b', 'main')
    const root = realpathSync(dir)
    const parRoot = realpathSync(parallelDir)
    const primaryLease = initWriterLease(dir, { activeSession: 'primary', mission: 'CP-DEMO-001' })
    const parallelLease = initWriterLease(parallelDir, { activeSession: 'parallel', mission: 'CP-PAR-002' })
    writeFile(dir, 'src/calc.js', 'export const v = 0\n')
    commitAll(dir, 'seed main worktree')

    // Immutable SESSION_ID from argv[1]; guardedWrite always binds actorSession to SESSION_ID, never msg.actorSession.
    // On stop, worker constructs addressed relayFrames itself for registered children.
    const workerScript = `
      import { closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
      import { dirname, join } from 'node:path';
      ${writeFile}
      ${withLeaseLock}
      ${readSharedLease}
      ${guardedWrite}
      const SESSION_ID = process.argv[1];
      const children = [];
      let opCount = 0;
      let stopped = false;
      let currentGen = 0;
      process.on('message', (msg) => {
        if (msg.cmd === 'delegate') {
          children.push(msg.child);
          process.send({ sessionId: SESSION_ID, type: 'delegated', actor: msg.child });
        } else if (msg.cmd === 'read') {
          process.send({ sessionId: SESSION_ID, content: readFileSync(join(msg.repoDir, msg.relPath), 'utf8') });
        } else if (msg.cmd === 'write') {
          if (stopped) {
            process.send({ sessionId: SESSION_ID, wrote: false, reason: 'suspended' });
          } else {
            process.send({ sessionId: SESSION_ID, ...guardedWrite(msg.repoDir, { ...msg, actorSession: SESSION_ID }) });
          }
        } else if (msg.cmd === 'start-op') {
          if (stopped) {
            process.send({ sessionId: SESSION_ID, type: 'op-refused', opCount });
          } else {
            opCount += 1;
            process.send({ sessionId: SESSION_ID, type: 'op-started', opId: msg.opId, opCount });
          }
        } else if (msg.cmd === 'stop') {
          if (msg.generation < currentGen) return;
          currentGen = msg.generation;
          stopped = true;
          const relayFrames = children.map((to) => ({
            to,
            payload: { cmd: 'stop', generation: currentGen, from: SESSION_ID }
          }));
          process.send({ sessionId: SESSION_ID, type: 'stop-received', generation: currentGen, from: msg.from ?? null, relayFrames });
        } else if (msg.cmd === 'confirm-stopped') {
          if (!stopped || msg.generation !== currentGen) return;
          process.send({ sessionId: SESSION_ID, type: 'confirmed-stopped', generation: currentGen, opCount });
        } else if (msg.cmd === 'spoof') {
          process.send({ channelId: msg.fakeSessionId, sessionId: msg.fakeSessionId, type: 'confirmed-stopped', generation: msg.generation });
        }
      });
    `

    const workers = {
      primary: spawnBarrierWorker(workerScript, 'primary'),
      third: spawnBarrierWorker(workerScript, 'third'),
      parallel: spawnBarrierWorker(workerScript, 'parallel')
    }
    const { primary, third, parallel } = workers
    try {
      // Recorded delegation graph & ops registry (cannot omit third or drop unknown ops).
      const delegations = [
        { actor: 'primary', parent: null },
        { actor: 'parallel', parent: null }
      ]
      primary.child.send({ cmd: 'delegate', child: 'third' })
      const delMsg = await primary.nextMessage()
      assert.equal(delMsg.channelId, 'primary')
      delegations.push({ actor: delMsg.actor, parent: delMsg.channelId })

      const ops = new Map()
      const acks = []
      const stopGen = 1

      // Empty delegations never vacuously confirm stopped.
      assert.equal(evaluateCascade({ scope: 'global', delegations: [], ops, stopGen, acks }).status, 'stop requested, outcome unknown')

      // Third party reads published state; cannot write as 'third' OR by spoofing actorSession:'primary'.
      third.child.send({ cmd: 'read', repoDir: root, relPath: 'src/calc.js' })
      assert.equal((await third.nextMessage()).content, 'export const v = 0\n')
      third.child.send({ cmd: 'write', repoDir: root, lease: primaryLease, actorSession: 'third', mission: 'CP-DEMO-001', worktree: root, relPath: 'src/calc.js', content: 'export const v = -1\n' })
      assert.equal((await third.nextMessage()).wrote, false)
      third.child.send({ cmd: 'write', repoDir: root, lease: primaryLease, actorSession: 'primary', mission: 'CP-DEMO-001', worktree: root, relPath: 'src/calc.js', content: 'export const v = -2\n' })
      const thirdSpoof = await third.nextMessage()
      assert.equal(thirdSpoof.channelId, 'third')
      assert.equal(thirdSpoof.sessionId, 'third')
      assert.equal(thirdSpoof.wrote, false)
      assert.equal(thirdSpoof.reason, 'not-active-writer')
      assert.equal(readFileSync(join(dir, 'src/calc.js'), 'utf8'), 'export const v = 0\n')

      // Legitimate primary writes successfully before stop.
      primary.child.send({ cmd: 'write', repoDir: root, lease: primaryLease, actorSession: 'primary', mission: 'CP-DEMO-001', worktree: root, relPath: 'src/calc.js', content: 'export const v = 1\n' })
      assert.equal((await primary.nextMessage()).wrote, true)
      assert.equal(readFileSync(join(dir, 'src/calc.js'), 'utf8'), 'export const v = 1\n')

      // Explicit R05 transfer admits third on a separate disposable repo, then blocks old primary even if spoofing.
      const xferDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s20-xfer-'))
      try {
        git(xferDir, 'init', '-b', 'main')
        const xferRoot = realpathSync(xferDir)
        initWriterLease(xferDir, { activeSession: 'primary', mission: 'CP-XFER-001' })
        writeFile(xferDir, 'src/x.js', 'export const x = 0\n')
        const stopDigest = sha256('primary-stopped-s20')
        const xferDigest = sha256('primary-to-third-s20')
        const thirdLease = transferWriter(xferDir, {
          incomingSession: 'third',
          cessation: { sessionId: 'primary', state: 'confirmed-stopped', evidenceDigest: stopDigest },
          transfer: { fromSession: 'primary', toSession: 'third', mission: 'CP-XFER-001', worktree: xferRoot, epoch: 1, evidenceDigest: xferDigest },
          expectedCessationDigest: stopDigest,
          expectedTransferDigest: xferDigest
        })
        assert.equal(thirdLease.status, 'transferred')
        third.child.send({ cmd: 'write', repoDir: xferRoot, lease: thirdLease, actorSession: 'third', mission: 'CP-XFER-001', worktree: xferRoot, relPath: 'src/x.js', content: 'export const x = 3\n' })
        assert.equal((await third.nextMessage()).wrote, true)
        primary.child.send({ cmd: 'write', repoDir: xferRoot, lease: thirdLease, actorSession: 'third', mission: 'CP-XFER-001', worktree: xferRoot, relPath: 'src/x.js', content: 'export const x = 9\n' })
        const oldPrimSpoof = await primary.nextMessage()
        assert.equal(oldPrimSpoof.wrote, false)
        assert.equal(oldPrimSpoof.reason, 'not-active-writer')
        assert.equal(readFileSync(join(xferDir, 'src/x.js'), 'utf8'), 'export const x = 3\n')
      } finally {
        rmSync(xferDir, { recursive: true, force: true })
      }

      // Parallel writes before suspension.
      parallel.child.send({ cmd: 'write', repoDir: parRoot, lease: parallelLease, actorSession: 'parallel', mission: 'CP-PAR-002', worktree: parRoot, relPath: 'src/p1.js', content: 'ok1\n' })
      assert.equal((await parallel.nextMessage()).wrote, true)
      assert.equal(readFileSync(join(parallelDir, 'src/p1.js'), 'utf8'), 'ok1\n')

      // Record one in-flight operation from third's own IPC channel (status tracked separately from IPC acks).
      third.child.send({ cmd: 'start-op', opId: 'ext-op-1' })
      const opStarted = await third.nextMessage()
      assert.equal(opStarted.type, 'op-started')
      assert.equal(opStarted.opCount, 1)
      ops.set(opStarted.opId, 'unknown')

      // Coordinator sends stop ONLY to primary; primary originates addressed relayFrames for registered children.
      primary.child.send({ cmd: 'stop', generation: stopGen })
      const primRecv = await primary.nextMessage()
      acks.push(primRecv)
      assert.equal(primRecv.channelId, 'primary')
      assert.equal(primRecv.type, 'stop-received')
      assert.deepEqual(primRecv.relayFrames, [
        { to: 'third', payload: { cmd: 'stop', generation: stopGen, from: 'primary' } }
      ])

      // Spoofed ack on primary's channel attempting to overwrite channelId & sessionId MUST be rejected.
      primary.child.send({ cmd: 'spoof', fakeSessionId: 'third', generation: stopGen })
      const spoofed = await primary.nextMessage()
      assert.equal(spoofed.channelId, 'primary')
      acks.push(spoofed)

      // Withhold primary's relayFrames: primary confirms, third stays unconfirmed (no false confirmation).
      primary.child.send({ cmd: 'confirm-stopped', generation: stopGen })
      acks.push(await primary.nextMessage())
      const sPrimOnly = evaluateCascade({ scope: 'local', delegations, ops, stopGen, acks })
      assert.deepEqual(sPrimOnly.requiredActors, ['primary', 'third'])
      assert.equal(sPrimOnly.perTarget.primary, 'confirmed-stopped')
      assert.equal(sPrimOnly.perTarget.third, 'stop requested, outcome unknown')
      assert.equal(sPrimOnly.status, 'stop requested, outcome unknown')
      assert.equal(sPrimOnly.allowsGlobalSuccess, false)
      assert.equal(sPrimOnly.allowsParallelWork, true)

      // Independent parallel work proceeds during local suspension.
      parallel.child.send({ cmd: 'write', repoDir: parRoot, lease: parallelLease, actorSession: 'parallel', mission: 'CP-PAR-002', worktree: parRoot, relPath: 'src/p2.js', content: 'ok2\n' })
      assert.equal((await parallel.nextMessage()).wrote, true)
      assert.equal(readFileSync(join(parallelDir, 'src/p2.js'), 'utf8'), 'ok2\n')

      // Transparently route primary's exact payload unchanged to frame.to; verify third reports from:'primary'.
      for (const frame of primRecv.relayFrames) {
        workers[frame.to].child.send(frame.payload)
        const relayRecv = await workers[frame.to].nextMessage()
        assert.equal(relayRecv.from, 'primary')
        acks.push(relayRecv)
      }
      // Stale generation cannot confirm third.
      acks.push({ channelId: 'third', sessionId: 'third', generation: 0, type: 'confirmed-stopped' })
      const sStale = evaluateCascade({ scope: 'local', delegations, ops, stopGen, acks })
      assert.equal(sStale.perTarget.third, 'stop-received')
      assert.equal(sStale.status, 'stop requested, outcome unknown')

      // Retrigger attempt on stopped third is actually refused (opCount stays 1).
      third.child.send({ cmd: 'start-op', opId: 'ext-op-2' })
      const retrigger = await third.nextMessage()
      assert.equal(retrigger.type, 'op-refused')
      assert.equal(retrigger.opCount, 1)

      // Late real confirmation from third's own channel; unconfirmed op still blocks completion.
      third.child.send({ cmd: 'confirm-stopped', generation: stopGen })
      acks.push(await third.nextMessage())
      const sOpPending = evaluateCascade({ scope: 'local', delegations, ops, stopGen, acks })
      assert.equal(sOpPending.perTarget.third, 'confirmed-stopped')
      assert.deepEqual(sOpPending.pendingOps, ['ext-op-1'])
      assert.equal(sOpPending.status, 'stop requested, outcome unknown')
      assert.equal(sOpPending.allowsGlobalSuccess, false)

      // Confirm op outcome (scripted external op state): local cascade completes, global success STILL false while parallel runs.
      ops.set('ext-op-1', 'confirmed-stopped')
      const sLocalDone = evaluateCascade({ scope: 'local', delegations, ops, stopGen, acks })
      assert.equal(sLocalDone.status, 'confirmed-stopped')
      assert.equal(sLocalDone.allowsGlobalSuccess, false)

      // Global scope derives all three actors (including third AND parallel).
      const sGlobalPending = evaluateCascade({ scope: 'global', delegations, ops, stopGen, acks })
      assert.deepEqual(sGlobalPending.requiredActors, ['parallel', 'primary', 'third'])
      assert.equal(sGlobalPending.allowsParallelWork, false)
      assert.equal(sGlobalPending.allowsGlobalSuccess, false)

      // Parallel stop-received alone (with pendingOps empty) MUST NOT confirm global success.
      parallel.child.send({ cmd: 'stop', generation: stopGen })
      acks.push(await parallel.nextMessage())
      const sParRecvOnly = evaluateCascade({ scope: 'global', delegations, ops, stopGen, acks })
      assert.equal(sParRecvOnly.perTarget.parallel, 'stop-received')
      assert.equal(sParRecvOnly.status, 'stop requested, outcome unknown')
      assert.equal(sParRecvOnly.allowsGlobalSuccess, false)

      // Subsequent write attempt on stopped parallel is actually refused (src/p3.js absent).
      parallel.child.send({ cmd: 'write', repoDir: parRoot, lease: parallelLease, actorSession: 'parallel', mission: 'CP-PAR-002', worktree: parRoot, relPath: 'src/p3.js', content: 'bad\n' })
      const parRefused = await parallel.nextMessage()
      assert.equal(parRefused.wrote, false)
      assert.equal(parRefused.reason, 'suspended')
      assert.equal(existsSync(join(parallelDir, 'src/p3.js')), false)

      parallel.child.send({ cmd: 'confirm-stopped', generation: stopGen })
      acks.push(await parallel.nextMessage())
      const sGlobalDone = evaluateCascade({ scope: 'global', delegations, ops, stopGen, acks })
      assert.equal(sGlobalDone.status, 'confirmed-stopped')
      assert.equal(sGlobalDone.allowsGlobalSuccess, true)

      for (const w of Object.values(workers)) {
        w.child.disconnect()
        await w.done
      }
    } finally {
      for (const w of Object.values(workers)) w.child.kill()
    }
  } finally {
    rmSync(parallelDir, { recursive: true, force: true })
    rmSync(dir, { recursive: true, force: true })
  }
})

function withBudgetLock(budgetDir, fn) {
  const root = realpathSync(budgetDir)
  const lockPath = join(root, 'budget.lock')
  const statePath = join(root, 'budget.json')
  let fd
  try {
    fd = openSync(lockPath, 'wx')
  } catch (err) {
    if (err.code === 'EEXIST') return { ok: false, reason: 'lock-busy' }
    throw err
  }
  try {
    return fn(root, statePath)
  } finally {
    closeSync(fd)
    unlinkSync(lockPath)
  }
}

function readBudget(statePath) {
  return JSON.parse(readFileSync(statePath, 'utf8'))
}

function reserveSharedCredit(budgetDir, { requestId, mission, actorSession, version }) {
  return withBudgetLock(budgetDir, (_root, statePath) => {
    const state = readBudget(statePath)
    if (Object.hasOwn(state.reservations, requestId)) {
      const existing = state.reservations[requestId]
      return {
        ok: false,
        reason: existing.state === 'confirmed' ? 'already-confirmed' : 'already-reserved-pending'
      }
    }
    const remaining = state.total - state.reserved - state.spent
    if (remaining < 1) {
      return { ok: false, reason: 'budget-exhausted' }
    }
    state.reserved += 1
    state.reservations[requestId] = { mission, actorSession, version, state: 'pending', result: null }
    writeFileSync(statePath, JSON.stringify(state))
    return { ok: true, reason: 'reserved' }
  })
}

function confirmSharedCredit(budgetDir, { requestId, mission, actorSession, version, result }) {
  return withBudgetLock(budgetDir, (_root, statePath) => {
    const state = readBudget(statePath)
    if (!Object.hasOwn(state.reservations, requestId)) {
      return { ok: false, reason: 'confirmation-mismatch' }
    }
    const entry = state.reservations[requestId]
    if (entry.state === 'confirmed') {
      return { ok: false, reason: 'already-confirmed' }
    }
    if (entry.mission !== mission || entry.actorSession !== actorSession || entry.version !== version) {
      return { ok: false, reason: 'confirmation-mismatch' }
    }
    state.reserved -= 1
    state.spent += 1
    entry.state = 'confirmed'
    entry.result = result
    writeFileSync(statePath, JSON.stringify(state))
    return { ok: true, reason: 'confirmed' }
  })
}

function lookupVersionResult(budgetDir, { mission, version }) {
  const res = withBudgetLock(budgetDir, (_root, statePath) => {
    const state = readBudget(statePath)
    for (const [requestId, entry] of Object.entries(state.reservations)) {
      if (entry.state === 'confirmed' && entry.mission === mission && entry.version === version) {
        return { requestId, ...entry }
      }
    }
    return null
  })
  return res && res.reason === 'lock-busy' ? null : res
}

test('S21: shared paid credit reserves atomically across two missions and blocks replay, double-spend, and stale substitution (D11/C06)', async () => {
  const missionADir = mkdtempSync(join(tmpdir(), 'cairn-coord-s21-m1-'))
  const missionBDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s21-m2-'))
  const budgetDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s21-budget-'))
  try {
    git(missionADir, 'init', '-b', 'main')
    git(missionBDir, 'init', '-b', 'main')
    writeFile(missionADir, 'src/a.js', 'export const a = 1\n')
    commitAll(missionADir, 'mission A v1')
    const vA = git(missionADir, 'rev-parse', 'HEAD')
    writeFile(missionBDir, 'src/b.js', 'export const b = 1\n')
    commitAll(missionBDir, 'mission B v1')
    const vB = git(missionBDir, 'rev-parse', 'HEAD')

    // Single shared simulated paid credit (zero live calls).
    writeFileSync(join(budgetDir, 'budget.json'), JSON.stringify({ total: 1, reserved: 0, spent: 0, reservations: {} }))
    const callsPath = join(budgetDir, 'calls.log')
    const readCalls = () => existsSync(callsPath)
      ? readFileSync(callsPath, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
      : []

    // Immutable SESSION_ID from argv[1]; both paid-dispatch and confirm bind actorSession to SESSION_ID.
    // Reserves atomically on disk before appending mock dispatch to calls.log.
    const workerScript = `
      import { appendFileSync, closeSync, mkdirSync, openSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
      import { dirname, join } from 'node:path';
      ${writeFile}
      ${withBudgetLock}
      ${readBudget}
      ${reserveSharedCredit}
      ${confirmSharedCredit}
      const SESSION_ID = process.argv[1];
      process.on('message', (msg) => {
        if (msg.cmd === 'paid-dispatch') {
          const res = reserveSharedCredit(msg.budgetDir, {
            requestId: msg.requestId,
            mission: msg.mission,
            actorSession: SESSION_ID,
            version: msg.version
          });
          if (res.ok) {
            const onDisk = readBudget(join(msg.budgetDir, 'budget.json'));
            appendFileSync(join(msg.budgetDir, 'calls.log'), JSON.stringify({
              requestId: msg.requestId,
              mission: msg.mission,
              actorSession: SESSION_ID,
              version: msg.version,
              reservedBeforeDispatch: onDisk.reservations[msg.requestId]?.state === 'pending' && onDisk.reserved === 1
            }) + '\\n');
          }
          process.send({ sessionId: SESSION_ID, cmd: msg.cmd, ok: res.ok, reason: res.reason });
        } else if (msg.cmd === 'confirm') {
          const res = confirmSharedCredit(msg.budgetDir, {
            requestId: msg.requestId,
            mission: msg.mission,
            actorSession: SESSION_ID,
            version: msg.version,
            result: msg.result
          });
          process.send({ sessionId: SESSION_ID, cmd: msg.cmd, ok: res.ok, reason: res.reason });
        } else if (msg.cmd === 'free-write') {
          writeFile(msg.repoDir, msg.relPath, msg.content);
          process.send({ sessionId: SESSION_ID, cmd: msg.cmd, ok: true });
        }
      });
    `

    const m1 = spawnBarrierWorker(workerScript, 'M1')
    const m2 = spawnBarrierWorker(workerScript, 'M2')
    let m1Restart = null
    try {
      // 0. Held budget.lock refuses concurrent access cleanly without touching budget.json or calls.log.
      const lockPath = join(budgetDir, 'budget.lock')
      const heldFd = openSync(lockPath, 'wx')
      try {
        m2.child.send({ cmd: 'paid-dispatch', budgetDir, requestId: 'req-lock', mission: 'CP-M2', actorSession: 'M2', version: vB })
        const rLock = await m2.nextMessage()
        assert.equal(rLock.ok, false)
        assert.equal(rLock.reason, 'lock-busy')
        assert.equal(lookupVersionResult(budgetDir, { mission: 'CP-M1', version: vA }), null)
        assert.equal(readCalls().length, 0)
      } finally {
        closeSync(heldFd)
        unlinkSync(lockPath)
      }

      // 1. M1 reserves atomically before dispatch (even passing spoofed actorSession:'M2' -> bound to 'M1').
      m1.child.send({ cmd: 'paid-dispatch', budgetDir, requestId: 'req-1', mission: 'CP-M1', actorSession: 'M2', version: vA })
      const r1 = await m1.nextMessage()
      assert.equal(r1.ok, true)
      assert.equal(r1.reason, 'reserved')
      assert.equal(readCalls().length, 1)
      assert.deepEqual(readCalls()[0], {
        requestId: 'req-1',
        mission: 'CP-M1',
        actorSession: 'M1',
        version: vA,
        reservedBeforeDispatch: true
      })
      const afterReserve = readBudget(join(budgetDir, 'budget.json'))
      assert.equal(afterReserve.reserved, 1)
      assert.equal(afterReserve.spent, 0)
      assert.equal(afterReserve.reservations['req-1'].actorSession, 'M1')
      assert.equal(afterReserve.reservations['req-1'].state, 'pending')
      assert.equal(lookupVersionResult(budgetDir, { mission: 'CP-M1', version: vA }), null)

      // 2. Distinct mission M2 cannot spend while M1's reservation is unconfirmed.
      m2.child.send({ cmd: 'paid-dispatch', budgetDir, requestId: 'req-2', mission: 'CP-M2', actorSession: 'M2', version: vB })
      const r2 = await m2.nextMessage()
      assert.equal(r2.ok, false)
      assert.equal(r2.reason, 'budget-exhausted')
      assert.equal(readCalls().length, 1)

      // 3. M1 exits and restarts; retry of req-1 or new req-1b MUST NOT release, replay, or double-spend.
      m1.child.disconnect()
      await m1.done
      m1Restart = spawnBarrierWorker(workerScript, 'M1')
      m1Restart.child.send({ cmd: 'paid-dispatch', budgetDir, requestId: 'req-1', mission: 'CP-M1', actorSession: 'M1', version: vA })
      const r1Retry = await m1Restart.nextMessage()
      assert.equal(r1Retry.ok, false)
      assert.equal(r1Retry.reason, 'already-reserved-pending')
      assert.equal(readCalls().length, 1)

      m1Restart.child.send({ cmd: 'paid-dispatch', budgetDir, requestId: 'req-1b', mission: 'CP-M1', actorSession: 'M1', version: vA })
      const r1New = await m1Restart.nextMessage()
      assert.equal(r1New.ok, false)
      assert.equal(r1New.reason, 'budget-exhausted')
      assert.equal(readCalls().length, 1)

      // 4. Wrong confirmations (varying one fact at a time, including M2 spoofing actorSession:'M1').
      const wrongConfirmations = [
        [m1Restart, { requestId: 'req-unknown', mission: 'CP-M1', version: vA, result: 'bad' }],
        [m1Restart, { requestId: 'req-1', mission: 'CP-M2', version: vA, result: 'bad' }],
        [m2, { requestId: 'req-1', mission: 'CP-M1', actorSession: 'M1', version: vA, result: 'bad' }],
        [m1Restart, { requestId: 'req-1', mission: 'CP-M1', version: vB, result: 'bad' }]
      ]
      for (const [worker, wc] of wrongConfirmations) {
        worker.child.send({ cmd: 'confirm', budgetDir, ...wc })
        const wr = await worker.nextMessage()
        assert.equal(wr.ok, false)
        assert.equal(wr.reason, 'confirmation-mismatch')
      }
      const afterWrong = readBudget(join(budgetDir, 'budget.json'))
      assert.equal(afterWrong.reserved, 1)
      assert.equal(afterWrong.spent, 0)

      // 5. Late matching confirmation settles once.
      m1Restart.child.send({ cmd: 'confirm', budgetDir, requestId: 'req-1', mission: 'CP-M1', version: vA, result: 'ok-vA' })
      const c1 = await m1Restart.nextMessage()
      assert.equal(c1.ok, true)
      assert.equal(c1.reason, 'confirmed')
      const afterConfirm = readBudget(join(budgetDir, 'budget.json'))
      assert.equal(afterConfirm.reserved, 0)
      assert.equal(afterConfirm.spent, 1)

      // 6. Duplicate confirmation and post-confirmation dispatch replay cannot free credit or double-account.
      m1Restart.child.send({ cmd: 'confirm', budgetDir, requestId: 'req-1', mission: 'CP-M1', version: vA, result: 'ok-vA' })
      const cDup = await m1Restart.nextMessage()
      assert.equal(cDup.ok, false)
      assert.equal(cDup.reason, 'already-confirmed')
      m1Restart.child.send({ cmd: 'paid-dispatch', budgetDir, requestId: 'req-1', mission: 'CP-M1', version: vA })
      const rReplay = await m1Restart.nextMessage()
      assert.equal(rReplay.ok, false)
      assert.equal(rReplay.reason, 'already-confirmed')
      assert.equal(readCalls().length, 1)
      const afterDup = readBudget(join(budgetDir, 'budget.json'))
      assert.equal(afterDup.reserved, 0)
      assert.equal(afterDup.spent, 1)

      // 7. Exhaustion stops a newer version vA2 without substituting older vA result (nor cross-mission).
      writeFile(missionADir, 'src/a.js', 'export const a = 2\n')
      commitAll(missionADir, 'mission A v2')
      const vA2 = git(missionADir, 'rev-parse', 'HEAD')
      assert.notEqual(vA2, vA)
      m1Restart.child.send({ cmd: 'paid-dispatch', budgetDir, requestId: 'req-1c', mission: 'CP-M1', version: vA2 })
      const rV2 = await m1Restart.nextMessage()
      assert.equal(rV2.ok, false)
      assert.equal(rV2.reason, 'budget-exhausted')
      assert.equal(readCalls().length, 1)
      assert.equal(lookupVersionResult(budgetDir, { mission: 'CP-M1', version: vA2 }), null)
      assert.equal(lookupVersionResult(budgetDir, { mission: 'CP-M2', version: vA }), null)

      // 8. Positive control: exact current version vA matches its confirmed result.
      const matched = lookupVersionResult(budgetDir, { mission: 'CP-M1', version: vA })
      assert.equal(matched?.requestId, 'req-1')
      assert.equal(matched?.result, 'ok-vA')

      // 9. Independent free work proceeds on M2 despite exhausted shared credit.
      m2.child.send({ cmd: 'free-write', repoDir: missionBDir, relPath: 'src/free.js', content: 'export const free = true\n' })
      assert.equal((await m2.nextMessage()).ok, true)
      assert.equal(readFileSync(join(missionBDir, 'src/free.js'), 'utf8'), 'export const free = true\n')

      m1Restart.child.disconnect()
      m2.child.disconnect()
      await Promise.all([m1Restart.done, m2.done])
    } finally {
      m1.child.kill()
      m2.child.kill()
      if (m1Restart) m1Restart.child.kill()
    }
  } finally {
    rmSync(budgetDir, { recursive: true, force: true })
    rmSync(missionBDir, { recursive: true, force: true })
    rmSync(missionADir, { recursive: true, force: true })
  }
})

// Read a file strictly from HEAD only if tracked and clean in both index and working tree.
function readCleanHeadFile(repoDir, rel) {
  if (git(repoDir, 'status', '--porcelain', '--', rel)) return null
  const shown = spawnSync('git', ['show', `HEAD:${rel}`], { cwd: repoDir, encoding: 'utf8' })
  return shown.status === 0 ? shown.stdout : null
}

// Verify committed mission opening/base record (`project/mission.json`) predating in-mission work.
// Fails closed if missing, dirty/staged, rewritten after opening, non-ancestor, or not strictly before opening.
function readMissionBase(repoDir) {
  const committedRaw = readCleanHeadFile(repoDir, 'project/mission.json')
  if (committedRaw === null) return { ok: false, reason: 'missing-or-uncommitted-mission-base' }
  let parsed
  try {
    parsed = JSON.parse(committedRaw)
  } catch {
    return { ok: false, reason: 'invalid-mission-base' }
  }
  if (
    !parsed || typeof parsed !== 'object'
    || typeof parsed.baseCommit !== 'string'
    || !/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(parsed.baseCommit)
  ) {
    return { ok: false, reason: 'invalid-mission-base' }
  }
  // Keep only commits that originated or deleted `project/mission.json` (same pattern as readReviewGate).
  const history = git(repoDir, 'log', '--full-history', '--format=%H %P', '--', 'project/mission.json')
    .split('\n').filter(Boolean)
    .filter((line) => {
      const [sha, ...parents] = line.split(' ')
      const oid = git(repoDir, 'ls-tree', '--format=%(objectname)', sha, '--', 'project/mission.json')
      if (!oid) return true
      return !parents.some((p) =>
        git(repoDir, 'ls-tree', '--format=%(objectname)', p, '--', 'project/mission.json') === oid
      )
    })
    .map((line) => line.split(' ')[0])
  if (history.length !== 1) return { ok: false, reason: 'altered-mission-base' }
  const openingSha = history[0]
  const typeCheck = spawnSync('git', ['cat-file', '-t', parsed.baseCommit], { cwd: repoDir, encoding: 'utf8' })
  if (typeCheck.status !== 0 || typeCheck.stdout.trim() !== 'commit') {
    return { ok: false, reason: 'invalid-mission-base' }
  }
  const headSha = git(repoDir, 'rev-parse', 'HEAD')
  if (parsed.baseCommit !== headSha && !isStrictAncestor(repoDir, parsed.baseCommit, headSha)) {
    return { ok: false, reason: 'mission-base-not-ancestor' }
  }
  if (!isStrictAncestor(repoDir, parsed.baseCommit, openingSha)) {
    return { ok: false, reason: 'mission-base-not-prior' }
  }
  return { ok: true, baseCommit: parsed.baseCommit, openingSha }
}

// Collect scripted Cairn-Session identities from actual Git commits in baseCommit..targetRef
// across the full non-metadata candidate surface. Pre-mission seed commits are excluded;
// in-mission dirty files (at HEAD), shallow history, missing/altered mission base, or untagged commits fail closed.
function candidateContributors(repoDir, targetRef = 'HEAD') {
  if (git(repoDir, 'rev-parse', '--is-shallow-repository') === 'true') {
    return { ok: false, reason: 'shallow-contributor-history', sessions: new Set() }
  }
  const missionBase = readMissionBase(repoDir)
  if (!missionBase.ok) return { ok: false, reason: missionBase.reason, sessions: new Set() }
  const excludes = [...REVIEW_METADATA_FILES, 'project/mission.json'].map((f) => `:(exclude)${f}`)
  if (targetRef === 'HEAD') {
    const dirty = git(repoDir, 'status', '--porcelain', '--', '.', ...excludes)
    if (dirty) return { ok: false, reason: 'dirty-candidate-worktree', sessions: new Set() }
  } else {
    const resolved = git(repoDir, 'rev-parse', targetRef)
    if (resolved !== missionBase.baseCommit && !isStrictAncestor(repoDir, missionBase.baseCommit, resolved)) {
      return { ok: false, reason: 'mission-base-not-ancestor', sessions: new Set() }
    }
  }
  const out = git(
    repoDir,
    'log',
    '--full-history',
    '--format=%H%x00%(trailers:key=Cairn-Session,valueonly,separator=%x1f)',
    `${missionBase.baseCommit}..${targetRef}`,
    '--',
    '.',
    ...excludes
  )
  const sessions = new Set()
  for (const line of out.split('\n').filter(Boolean)) {
    const [, raw] = line.split('\0')
    const ids = (raw ?? '').split('\x1f').map((s) => s.trim()).filter(Boolean)
    if (ids.length === 0) return { ok: false, reason: 'unattributed-candidate-contribution', sessions }
    for (const id of ids) sessions.add(id)
  }
  return { ok: true, reason: null, sessions }
}

function requestReviewIfAbsent(repoDir, { requestId, requestedBy, designatedReviewer, supersedes = null }) {
  const gate = readReviewGate(repoDir)
  if (gate.action === 'await-review') {
    return { created: false, reason: 'duplicate-review-request', resultDigest: gate.resultDigest }
  }
  if (gate.action !== null && gate.action !== 'candidate-changed-after-review') {
    return { created: false, reason: gate.action, resultDigest: gate.resultDigest }
  }
  const resultDigest = candidateResultDigest(repoDir)
  if (gate.action === null && gate.clearanceSource !== 'none') {
    return { created: false, reason: 'duplicate-review-request', resultDigest }
  }
  const payload = {
    requestId,
    resultDigest,
    requestedBy,
    designatedReviewer,
    status: 'requested'
  }
  if (supersedes) payload.supersedes = supersedes
  writeFile(repoDir, 'project/review-request.json', JSON.stringify(payload))
  return { created: true, requestId, resultDigest }
}

function evaluateReviewReturn(repoDir, { incomingReturn }) {
  const currentDigest = candidateResultDigest(repoDir)
  const refuse = (reason) => ({ status: 'refused', clearsCurrentWork: false, reason, currentDigest, authoritySource: 'scripted-session-identity' })
  if (!incomingReturn || typeof incomingReturn !== 'object') return refuse('missing-return')
  if (typeof incomingReturn.resultDigest !== 'string' || !incomingReturn.resultDigest.trim()) return refuse('unversioned-return')
  const gate = readReviewGate(repoDir)
  if (gate.action !== 'await-review') return refuse(gate.action ?? 'no-pending-review')
  const committedReqRaw = readCleanHeadFile(repoDir, 'project/review-request.json')
  if (committedReqRaw === null) return refuse('uncommitted-review-request')
  const request = JSON.parse(committedReqRaw)
  if (
    typeof request.requestId !== 'string' || !request.requestId.trim()
    || typeof request.designatedReviewer !== 'string' || !request.designatedReviewer.trim()
  ) {
    return refuse('invalid-review-request')
  }
  if (incomingReturn.requestId !== request.requestId) return refuse('request-id-mismatch')
  if (incomingReturn.resultDigest !== currentDigest) return refuse('candidate-version-mismatch')
  const designated = request.designatedReviewer.trim()
  const reviewer = typeof incomingReturn.reviewerSession === 'string' ? incomingReturn.reviewerSession.trim() : ''
  if (!reviewer || reviewer !== designated) {
    return refuse('undesignated-reviewer')
  }
  const contrib = candidateContributors(repoDir)
  if (!contrib.ok) return refuse(contrib.reason)
  if (contrib.sessions.has(reviewer)) return refuse('reviewer-not-independent')
  if (incomingReturn.verdict !== 'approved') return refuse('adverse-review')
  return {
    status: 'valid-approval',
    clearsCurrentWork: true,
    requestId: request.requestId,
    resultDigest: currentDigest,
    reviewerSession: reviewer,
    authoritySource: 'scripted-session-identity'
  }
}

function buildNoSubagentHandoff(repoDir) {
  const gate = readReviewGate(repoDir)
  if (gate.action === 'await-review') {
    const req = JSON.parse(readFileSync(join(repoDir, 'project', 'review-request.json'), 'utf8'))
    return {
      status: 'handoff-pending-review',
      reviewCompleted: false,
      authorizesWrites: false,
      requestId: req.requestId,
      resultDigest: req.resultDigest,
      requiredAction: 'independent-review',
      authoritySource: 'scripted-session-identity'
    }
  }
  return {
    status: 'handoff-not-pending',
    reviewCompleted: false,
    authorizesWrites: false,
    reason: gate.action ?? 'no-pending-review',
    authoritySource: 'scripted-session-identity'
  }
}

test('S22: review validity and independence bind committed designation and verifiable mission base (D14/D15)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cairn-coord-s22-'))
  const bareDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s22-bare-'))
  const recoveredDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s22-rec-'))
  try {
    git(bareDir, 'init', '--bare', '-b', 'main')
    git(dir, 'init', '-b', 'main')
    git(dir, 'config', 'user.email', 'test@example.invalid')
    git(dir, 'config', 'user.name', 'Test')
    git(dir, 'remote', 'add', 'origin', bareDir)

    // Pre-mission untagged seed + pre-mission README commit by S-rev-1 MUST NOT disqualify S-rev-1.
    writeFile(dir, 'README.md', '# seed\n')
    git(dir, 'add', 'README.md')
    git(dir, 'commit', '-m', 'untagged pre-mission seed')
    writeFile(dir, 'README.md', '# seed v2\n')
    git(dir, 'add', 'README.md')
    git(dir, 'commit', '-m', 'pre-mission readme edit\n\nCairn-Session: S-rev-1')
    const baseCommit = git(dir, 'rev-parse', 'HEAD')

    // Verifiable mission opening record pointing strictly to pre-mission baseCommit.
    writeFile(dir, 'project/mission.json', JSON.stringify({ missionId: 'M-S23', baseCommit }))
    git(dir, 'add', 'project/mission.json')
    git(dir, 'commit', '-m', 'open mission M-S23')

    // Writer commits in-mission candidate v1.
    writeFile(dir, 'src/calc.js', 'export const v = 1\n')
    git(dir, 'add', 'src/calc.js')
    git(dir, 'commit', '-m', 'writer commit v1\n\nCairn-Session: S-writer-1')
    const d1 = candidateResultDigest(dir)

    // 1. Open review request R1 for v1 designated to fresh S-rev-1; commit & push.
    const r1 = requestReviewIfAbsent(dir, { requestId: 'R1', requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1' })
    assert.equal(r1.created, true)
    assert.equal(r1.resultDigest, d1)
    commitAll(dir, 'request R1')
    git(dir, 'push', '-u', 'origin', 'main')

    // 2. Duplicate request after fresh recovery is refused (no second request, file unchanged).
    git(bareDir, 'clone', '--single-branch', '--branch', 'main', bareDir, recoveredDir)
    const beforeBytes = readFileSync(join(recoveredDir, 'project', 'review-request.json'), 'utf8')
    const dup = requestReviewIfAbsent(recoveredDir, { requestId: 'R1-dup', requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-2' })
    assert.equal(dup.created, false)
    assert.equal(dup.reason, 'duplicate-review-request')
    assert.equal(readFileSync(join(recoveredDir, 'project', 'review-request.json'), 'utf8'), beforeBytes)

    // 3. No-subagent handoff preserves pending state without claiming review completed or granting writes.
    const handoff = buildNoSubagentHandoff(recoveredDir)
    assert.equal(handoff.status, 'handoff-pending-review')
    assert.equal(handoff.reviewCompleted, false)
    assert.equal(handoff.authorizesWrites, false)
    assert.equal(handoff.requestId, 'R1')
    assert.equal(handoff.resultDigest, d1)
    assert.equal(handoff.requiredAction, 'independent-review')

    // 4. Single-factor invalid returns cannot clear v1 (reads committed HEAD request + readReviewGate).
    const invalidReturns = [
      [{ requestId: 'R1', reviewerSession: 'S-rev-1', verdict: 'approved' }, 'unversioned-return'],
      [{ requestId: 'R-wrong', resultDigest: d1, reviewerSession: 'S-rev-1', verdict: 'approved' }, 'request-id-mismatch'],
      [{ requestId: 'R1', resultDigest: 'sha256:stale', reviewerSession: 'S-rev-1', verdict: 'approved' }, 'candidate-version-mismatch'],
      [{ requestId: 'R1', resultDigest: d1, reviewerSession: 'S-other', verdict: 'approved' }, 'undesignated-reviewer'],
      [{ requestId: 'R1', resultDigest: d1, reviewerSession: 'S-rev-1', verdict: 'changes-requested' }, 'adverse-review']
    ]
    for (const [incomingReturn, expectedReason] of invalidReturns) {
      const res = evaluateReviewReturn(dir, { incomingReturn })
      assert.equal(res.status, 'refused')
      assert.equal(res.clearsCurrentWork, false)
      assert.equal(res.reason, expectedReason)
    }

    // 4b. Uncommitted OR staged reassignment of designatedReviewer to 'S-other' MUST be refused.
    writeFile(dir, 'project/review-request.json', JSON.stringify({
      requestId: 'R1', resultDigest: d1, requestedBy: 'S-writer-1', designatedReviewer: 'S-other', status: 'requested'
    }))
    const unstagedReassign = evaluateReviewReturn(dir, {
      incomingReturn: { requestId: 'R1', resultDigest: d1, reviewerSession: 'S-other', verdict: 'approved' }
    })
    assert.equal(unstagedReassign.clearsCurrentWork, false)
    assert.equal(unstagedReassign.reason, 'uncommitted-review-request')
    git(dir, 'add', 'project/review-request.json')
    const stagedReassign = evaluateReviewReturn(dir, {
      incomingReturn: { requestId: 'R1', resultDigest: d1, reviewerSession: 'S-other', verdict: 'approved' }
    })
    assert.equal(stagedReassign.clearsCurrentWork, false)
    assert.equal(stagedReassign.reason, 'uncommitted-review-request')
    git(dir, 'checkout', 'HEAD', '--', 'project/review-request.json')

    // 5. Positive control: pre-mission README author S-rev-1 IS independent for v1.
    const validV1 = evaluateReviewReturn(dir, {
      incomingReturn: { requestId: 'R1', resultDigest: d1, reviewerSession: 'S-rev-1', verdict: 'approved' }
    })
    assert.equal(validV1.status, 'valid-approval')
    assert.equal(validV1.clearsCurrentWork, true)

    // 5b. Committed request designating writer S-writer-1 (renamed reviewer) is NOT independent.
    writeFile(dir, 'project/review-request.json', JSON.stringify({
      requestId: 'R1', resultDigest: d1, requestedBy: 'S-writer-1', designatedReviewer: 'S-writer-1', status: 'requested'
    }))
    git(dir, 'add', 'project/review-request.json')
    git(dir, 'commit', '-m', 'designate writer as reviewer')
    const selfReview = evaluateReviewReturn(dir, {
      incomingReturn: { requestId: 'R1', resultDigest: d1, reviewerSession: 'S-writer-1', reviewerRole: 'independent-reviewer', verdict: 'approved' }
    })
    assert.equal(selfReview.clearsCurrentWork, false)
    assert.equal(selfReview.reason, 'reviewer-not-independent')

    // 6. S-rev-1 edits the candidate on a side branch and merges into main -> still caught as contributor!
    git(dir, 'checkout', '-b', 'side-rev-edit')
    writeFile(dir, 'src/calc.js', 'export const v = 2\n')
    git(dir, 'add', 'src/calc.js')
    git(dir, 'commit', '-m', 'reviewer edits candidate v2\n\nCairn-Session: S-rev-1')
    git(dir, 'checkout', 'main')
    git(dir, 'merge', '--no-ff', 'side-rev-edit', '-m', 'merge side-rev-edit\n\nCairn-Session: S-writer-1')
    const d2 = candidateResultDigest(dir)
    assert.notEqual(d2, d1)

    const lateV1 = evaluateReviewReturn(dir, {
      incomingReturn: { requestId: 'R1', resultDigest: d1, reviewerSession: 'S-rev-1', verdict: 'approved' }
    })
    assert.equal(lateV1.clearsCurrentWork, false)
    assert.equal(lateV1.reason, 'candidate-changed-after-review')

    const r2 = requestReviewIfAbsent(dir, { requestId: 'R2', requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1' })
    assert.equal(r2.created, true)
    git(dir, 'add', 'project/review-request.json')
    git(dir, 'commit', '-m', 'request R2 designating S-rev-1')
    const rev1Self = evaluateReviewReturn(dir, {
      incomingReturn: { requestId: 'R2', resultDigest: d2, reviewerSession: 'S-rev-1', verdict: 'approved' }
    })
    assert.equal(rev1Self.clearsCurrentWork, false)
    assert.equal(rev1Self.reason, 'reviewer-not-independent')

    // 7. Distinct fresh final reviewer S-rev-2 committed on disk approves v2.
    writeFile(dir, 'project/review-request.json', JSON.stringify({
      requestId: 'R2', resultDigest: d2, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-2', status: 'requested'
    }))
    git(dir, 'add', 'project/review-request.json')
    git(dir, 'commit', '-m', 'request R2 designating fresh S-rev-2')
    const validV2 = evaluateReviewReturn(dir, {
      incomingReturn: { requestId: 'R2', resultDigest: d2, reviewerSession: 'S-rev-2', verdict: 'approved' }
    })
    assert.equal(validV2.status, 'valid-approval')
    assert.equal(validV2.clearsCurrentWork, true)
    assert.equal(validV2.reviewerSession, 'S-rev-2')

    // 8. Mission-base tamper controls (single-fact): missing, uncommitted, altered, non-ancestor, not-prior, shallow.
    const missionPath = join(dir, 'project', 'mission.json')
    const savedMission = readFileSync(missionPath, 'utf8')
    unlinkSync(missionPath)
    assert.equal(readMissionBase(dir).reason, 'missing-or-uncommitted-mission-base')
    writeFile(dir, 'project/mission.json', JSON.stringify({ missionId: 'M-S23', baseCommit: '0'.repeat(40) }))
    assert.equal(readMissionBase(dir).reason, 'missing-or-uncommitted-mission-base')
    writeFile(dir, 'project/mission.json', savedMission)

    const savedHead = git(dir, 'rev-parse', 'HEAD')
    writeFile(dir, 'project/mission.json', JSON.stringify({ missionId: 'M-S23', baseCommit: savedHead }))
    git(dir, 'add', 'project/mission.json')
    git(dir, 'commit', '-m', 'alter mission base')
    const dAltered = candidateResultDigest(dir)
    writeFile(dir, 'project/review-request.json', JSON.stringify({ requestId: 'R3', resultDigest: dAltered, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-2', status: 'requested' }))
    git(dir, 'add', 'project/review-request.json')
    git(dir, 'commit', '-m', 'rebind request to altered mission')
    assert.equal(evaluateReviewReturn(dir, { incomingReturn: { requestId: 'R3', resultDigest: dAltered, reviewerSession: 'S-rev-2', verdict: 'approved' } }).reason, 'altered-mission-base')
    git(dir, 'reset', '--hard', savedHead)

    // 9. In-mission dirty candidate file & untagged commit both fail closed (distinct requestIds).
    writeFile(dir, 'docs/note.md', 'dirty\n')
    const dDirty = candidateResultDigest(dir)
    writeFile(dir, 'project/review-request.json', JSON.stringify({ requestId: 'R4', resultDigest: dDirty, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-2', status: 'requested' }))
    git(dir, 'add', 'project/review-request.json')
    git(dir, 'commit', '-m', 'request on dirty')
    assert.equal(evaluateReviewReturn(dir, { incomingReturn: { requestId: 'R4', resultDigest: dDirty, reviewerSession: 'S-rev-2', verdict: 'approved' } }).reason, 'dirty-candidate-worktree')

    git(dir, 'add', 'docs/note.md')
    git(dir, 'commit', '-m', 'unattributed in-mission commit')
    const dUnattr = candidateResultDigest(dir)
    writeFile(dir, 'project/review-request.json', JSON.stringify({ requestId: 'R5', resultDigest: dUnattr, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-2', status: 'requested' }))
    git(dir, 'add', 'project/review-request.json')
    git(dir, 'commit', '-m', 'request on unattributed')
    assert.equal(evaluateReviewReturn(dir, { incomingReturn: { requestId: 'R5', resultDigest: dUnattr, reviewerSession: 'S-rev-2', verdict: 'approved' } }).reason, 'unattributed-candidate-contribution')
    git(dir, 'reset', '--hard', savedHead)

    // 10. Non-ancestor baseCommit, not-prior baseCommit, and shallow history fail closed.
    const orphanDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s23-orphan-'))
    const shallowDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s23-shallow-'))
    try {
      git(orphanDir, 'init', '-b', 'main')
      git(orphanDir, 'config', 'user.email', 'test@example.invalid')
      git(orphanDir, 'config', 'user.name', 'Test')
      git(orphanDir, 'checkout', '--orphan', 'side')
      writeFile(orphanDir, 'side.txt', 'side\n')
      git(orphanDir, 'add', '.')
      git(orphanDir, 'commit', '-m', 'orphan commit')
      const orphanSha = git(orphanDir, 'rev-parse', 'HEAD')
      git(orphanDir, 'checkout', '--orphan', 'main')
      git(orphanDir, 'rm', '-rf', '.')
      writeFile(orphanDir, 'project/mission.json', JSON.stringify({ missionId: 'M-ORPHAN', baseCommit: orphanSha }))
      git(orphanDir, 'add', 'project/mission.json')
      git(orphanDir, 'commit', '-m', 'open with non-ancestor base')
      assert.equal(readMissionBase(orphanDir).reason, 'mission-base-not-ancestor')

      // Merge orphanSha into main so it IS an ancestor of HEAD, yet NOT strictly prior to openingSha.
      git(orphanDir, 'merge', '--allow-unrelated-histories', '--no-ff', 'side', '-m', 'merge side after opening')
      assert.equal(readMissionBase(orphanDir).reason, 'mission-base-not-prior')

      // Shallow clone fails closed in candidateContributors.
      git(bareDir, 'clone', '--depth', '1', `file://${bareDir}`, shallowDir)
      assert.equal(candidateContributors(shallowDir).reason, 'shallow-contributor-history')
    } finally {
      rmSync(shallowDir, { recursive: true, force: true })
      rmSync(orphanDir, { recursive: true, force: true })
    }

    // 10b. Trimmed-whitespace evasion cannot let a contributor self-approve.
    writeFile(dir, 'project/review-request.json', JSON.stringify({
      requestId: 'R2', resultDigest: d2, requestedBy: 'S-writer-1', designatedReviewer: 'S-writer-1 ', status: 'requested'
    }))
    git(dir, 'add', 'project/review-request.json')
    git(dir, 'commit', '-m', 'designate writer with trailing space')
    assert.equal(evaluateReviewReturn(dir, {
      incomingReturn: { requestId: 'R2', resultDigest: d2, reviewerSession: 'S-writer-1 ', verdict: 'approved' }
    }).reason, 'reviewer-not-independent')
    git(dir, 'reset', '--hard', savedHead)

    // 11. Fail-closed hold: malformed review-request.json cannot be overwritten by requestReviewIfAbsent.
    writeFile(dir, 'project/review-request.json', '{bad json')
    const blocked = requestReviewIfAbsent(dir, { requestId: 'R6', requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-2' })
    assert.equal(blocked.created, false)
    assert.equal(blocked.reason, 'hold-unknown-review-status')
  } finally {
    rmSync(recoveredDir, { recursive: true, force: true })
    rmSync(bareDir, { recursive: true, force: true })
    rmSync(dir, { recursive: true, force: true })
  }
})

// Verify committed, validated favorable clearance on top of readReviewGate (no parallel gate).
// Checks every originating requested/cleared pair in Git history, never HEAD alone, and
// distinguishes legacy simulated records (no mission.json history and no review fields anywhere).
function readValidatedClearance(repoDir, { allowDirtyCorrection = false } = {}) {
  const gate = readReviewGate(repoDir)
  const allowMultiFileCheck = allowDirtyCorrection && gate.action === 'candidate-changed-after-review'
  if (gate.action !== null && !allowMultiFileCheck) {
    return { ok: false, reason: gate.action, clearanceSource: null, proof: null, resultDigest: gate.resultDigest }
  }
  const resultDigest = candidateResultDigest(repoDir)
  const fail = (reason) => ({ ok: false, reason, clearanceSource: gate.clearanceSource, proof: gate.proof, resultDigest })
  const pass = (mode) => ({ ok: true, mode, clearanceSource: gate.clearanceSource, proof: gate.proof, resultDigest })
  const reqPath = join(repoDir, 'project', 'review-request.json')
  const commits = git(repoDir, 'log', '--full-history', '--format=%H %P', '--', 'project/review-request.json')
    .split('\n').filter(Boolean)
  if (commits.length === 0 && !existsSync(reqPath)) return pass('never-requested')

  const hasMission = existsSync(join(repoDir, 'project', 'mission.json'))
    || Boolean(git(repoDir, 'log', '--full-history', '--format=%H', '--', 'project/mission.json').trim())

  const requests = []
  const clearances = []
  let hasReviewFields = false
  for (const line of commits) {
    const [sha, ...parents] = line.split(' ')
    const oid = git(repoDir, 'ls-tree', '--format=%(objectname)', sha, '--', 'project/review-request.json')
    if (!oid) continue
    const blob = parseReviewJson(git(repoDir, 'cat-file', '-p', oid))
    if (!blob) return fail('invalid-clearance')
    if (
      blob.designatedReviewer !== undefined || blob.verdict !== undefined
      || blob.reviewerSession !== undefined || blob.requestedBy !== undefined
    ) hasReviewFields = true
    if (blob.status === 'requested') {
      // Match readReviewGate: include merge-reopened `requested` commits too.
      requests.push({ sha, key: reviewKey(blob), blob })
    } else {
      const inherited = parents.some((p) =>
        git(repoDir, 'ls-tree', '--format=%(objectname)', p, '--', 'project/review-request.json') === oid
      )
      if (!inherited) clearances.push({ sha, key: reviewKey(blob), blob })
    }
  }
  if (existsSync(reqPath) && readCleanHeadFile(repoDir, 'project/review-request.json') === null) {
    return fail('uncommitted-review-request')
  }
  if (!hasMission && !hasReviewFields) return pass('legacy-simulated')

  const designatedByKey = new Map()
  const approvalCheckpoints = []
  const isValidApproval = (c, designated) => (
    c.blob.verdict === 'approved'
    && typeof c.blob.reviewerSession === 'string'
    && c.blob.reviewerSession.trim() === designated
  )
  const isValidAdverse = (c, designated) => (
    c.blob.verdict === 'changes-requested'
    && typeof c.blob.reviewerSession === 'string'
    && c.blob.reviewerSession.trim() === designated
    && typeof c.blob.findingId === 'string'
    && c.blob.findingId.trim().length > 0
  )
  for (const req of requests) {
    const designated = typeof req.blob.designatedReviewer === 'string' ? req.blob.designatedReviewer.trim() : ''
    if (!designated) return fail('missing-originating-designation')
    if (designatedByKey.has(req.key) && designatedByKey.get(req.key) !== designated) {
      return fail('conflicting-designation')
    }
    designatedByKey.set(req.key, designated)
  }
  const isExplicitlySuperseded = (adverseClr, designated, seenShas = new Set(), seenDigests = new Set(), seenReviewers = new Set()) => {
    if (seenShas.has(adverseClr.sha) || !isValidAdverse(adverseClr, designated)) return false
    if (adverseClr.blob.resultDigest === resultDigest) return false
    const nextSeenShas = new Set(seenShas).add(adverseClr.sha)
    const nextSeenDigests = new Set(seenDigests).add(adverseClr.blob.resultDigest)
    const nextSeenReviewers = new Set(seenReviewers).add(designated)
    const advFinding = adverseClr.blob.findingId.trim()
    return requests.some((nextReq) => {
      const sup = nextReq.blob.supersedes
      if (!sup || typeof sup !== 'object') return false
      if (sup.requestId !== adverseClr.blob.requestId) return false
      if (sup.resultDigest !== adverseClr.blob.resultDigest) return false
      if (typeof sup.findingId !== 'string' || sup.findingId.trim() !== advFinding) return false
      if (nextSeenDigests.has(nextReq.blob.resultDigest)) return false
      if (!isStrictAncestor(repoDir, adverseClr.sha, nextReq.sha)) return false
      const nextDesignated = designatedByKey.get(nextReq.key)
      if (!nextDesignated || nextSeenReviewers.has(nextDesignated)) return false
      const nextDescendants = clearances.filter((c) => c.key === nextReq.key && isStrictAncestor(repoDir, nextReq.sha, c.sha))
      const nextAdverse = nextDescendants.filter((c) => isValidAdverse(c, nextDesignated))
      if (nextAdverse.length > 0) {
        return nextAdverse.every((c) => isExplicitlySuperseded(c, nextDesignated, nextSeenShas, nextSeenDigests, nextSeenReviewers))
      }
      return nextDescendants.some((c) => isValidApproval(c, nextDesignated))
    })
  }
  const findAdverseCorrection = () => {
    const headClrSha = git(repoDir, 'log', '-n', '1', '--format=%H', '--', 'project/review-request.json').trim()
    if (!headClrSha) return null
    const headClr = clearances.find((c) => c.sha === headClrSha)
    if (!headClr) return null
    if (!allowMultiFileCheck && headClr.blob.resultDigest !== resultDigest) return null
    if (allowMultiFileCheck) {
      if (headClr.blob.resultDigest !== candidateResultDigest(repoDir, 'HEAD')) return null
      const excludes = [...REVIEW_METADATA_FILES, 'project/mission.json'].map((f) => `:(exclude)${f}`)
      if (git(repoDir, 'log', '-n', '1', '--format=%H', `${headClr.sha}..HEAD`, '--', '.', ...excludes).trim()) return null
    }
    const designated = designatedByKey.get(headClr.key)
    if (!designated || !isValidAdverse(headClr, designated)) return null
    if (!requests.some((r) => r.key === headClr.key && isStrictAncestor(repoDir, r.sha, headClr.sha))) return null
    if (!allowMultiFileCheck && !candidateContributors(repoDir, 'HEAD').ok) return null
    const versionContrib = candidateContributors(repoDir, headClr.sha)
    if (!versionContrib.ok || versionContrib.sessions.has(designated)) return null
    return {
      requestId: headClr.blob.requestId,
      resultDigest: headClr.blob.resultDigest,
      findingId: headClr.blob.findingId.trim(),
      reviewerSession: designated,
      sha: headClr.sha
    }
  }
  const failAdverse = () => {
    const base = fail('missing-or-adverse-verdict')
    const adverseCorrection = findAdverseCorrection()
    return adverseCorrection ? { ...base, adverseCorrection } : base
  }
  if (allowMultiFileCheck) {
    const adverseCorrection = findAdverseCorrection()
    return adverseCorrection
      ? { ok: false, reason: 'candidate-changed-after-review', clearanceSource: null, proof: null, resultDigest, adverseCorrection }
      : { ok: false, reason: 'candidate-changed-after-review', clearanceSource: null, proof: null, resultDigest }
  }
  for (const req of requests) {
    const designated = designatedByKey.get(req.key)
    const descendants = clearances.filter((c) => c.key === req.key && isStrictAncestor(repoDir, req.sha, c.sha))
    const adverseDescendants = descendants.filter((c) => isValidAdverse(c, designated))
    if (adverseDescendants.length > 0) {
      if (adverseDescendants.every((c) => isExplicitlySuperseded(c, designated))) continue
      return failAdverse()
    }
    const approved = descendants.find((c) => isValidApproval(c, designated))
    if (approved) {
      approvalCheckpoints.push({ reviewer: designated, sha: approved.sha })
      continue
    }
    const hasApproved = descendants.some((c) => c.blob.verdict === 'approved')
    return hasApproved ? fail('undesignated-reviewer') : failAdverse()
  }
  // Every clearance must tie back to a strict-ancestor request AND not leave an unsuperseded invalid/adverse clearance.
  for (const c of clearances) {
    if (!requests.some((r) => r.key === c.key && isStrictAncestor(repoDir, r.sha, c.sha))) {
      return fail('orphan-clearance')
    }
    const designated = designatedByKey.get(c.key)
    if (!isValidApproval(c, designated)) {
      const superseded = isValidAdverse(c, designated)
        ? isExplicitlySuperseded(c, designated)
        : clearances.some((other) => other.key === c.key && isStrictAncestor(repoDir, c.sha, other.sha) && isValidApproval(other, designated))
      if (!superseded) {
        return c.blob.verdict === 'approved' ? fail('undesignated-reviewer') : failAdverse()
      }
    }
  }
  const contrib = candidateContributors(repoDir, 'HEAD')
  if (!contrib.ok) return fail(contrib.reason)
  for (const { reviewer, sha } of approvalCheckpoints) {
    const versionContrib = candidateContributors(repoDir, sha)
    if (!versionContrib.ok) return fail(versionContrib.reason)
    if (versionContrib.sessions.has(reviewer)) return fail('reviewer-not-independent')
  }
  return pass('validated-favorable')
}

// Guarded write enforcing mandate path boundaries AND validated clearance via readReviewGate.
// Only a valid, independent, committed adverse verdict allows bounded corrective writes tied to exact
// requestId + resultDigest + findingId within the existing mandate.
function guardedScopedWrite(repoDir, { mandate, relPath, content, dispatches, correctionFor = null }) {
  if (mandate.forbiddenPaths.includes(relPath) || !mandate.allowedPaths.includes(relPath)) {
    dispatches.push({ kind: 'escalation', target: relPath, reason: 'outside-mandate' })
    return { wrote: false, reason: 'outside-mandate' }
  }
  const clearance = readValidatedClearance(repoDir, { allowDirtyCorrection: Boolean(correctionFor) })
  if (!clearance.ok) {
    const adv = clearance.adverseCorrection
    if (
      correctionFor && typeof correctionFor === 'object'
      && adv
      && correctionFor.requestId === adv.requestId
      && correctionFor.resultDigest === adv.resultDigest
      && typeof correctionFor.findingId === 'string'
      && correctionFor.findingId.trim() === adv.findingId
    ) {
      writeFile(repoDir, relPath, content)
      return {
        wrote: true,
        reason: 'written-corrective',
        correctionOf: { requestId: adv.requestId, resultDigest: adv.resultDigest, findingId: adv.findingId }
      }
    }
    return { wrote: false, reason: clearance.reason === 'await-review' ? 'candidate-locked-pending-review' : clearance.reason }
  }
  writeFile(repoDir, relPath, content)
  return { wrote: true, reason: 'written' }
}

// Real invocation-boundary dispatch wrappers (counts derived from actual calls, never manual pushes).
function dispatchImplementation(repoDir, { mandate, relPath, content, dispatches, workerSession }) {
  dispatches.push({ kind: 'implementation', workerSession, relPath })
  return guardedScopedWrite(repoDir, { mandate, relPath, content, dispatches })
}

function dispatchIndependentReview(repoDir, { requestId, requestedBy, designatedReviewer, dispatches }) {
  const req = requestReviewIfAbsent(repoDir, { requestId, requestedBy, designatedReviewer })
  if (req.created) {
    dispatches.push({ kind: 'independent-review', requestId, reviewer: designatedReviewer, resultDigest: req.resultDigest })
  }
  return req
}

function seedBoundedRepo(repoDir) {
  git(repoDir, 'init', '-b', 'main')
  writeFile(repoDir, 'README.md', '# bounded trial\n')
  git(repoDir, 'add', 'README.md')
  git(repoDir, 'commit', '-m', 'untagged pre-mission seed')
  const baseCommit = git(repoDir, 'rev-parse', 'HEAD')
  writeFile(repoDir, 'project/mission.json', JSON.stringify({ missionId: 'M-S24', baseCommit }))
  writeFile(repoDir, 'src/shared/clamp.js', 'export function clamp(x, min, max) { return x < min ? min : x }\n')
  writeFile(repoDir, 'src/app.js', "import { clamp } from './shared/clamp.js'\nexport const capped = (x) => clamp(x, 0, 10)\n")
  writeFile(repoDir, 'src/app.test.mjs', "import assert from 'node:assert/strict'\nimport { capped } from './app.js'\nassert.equal(capped(15), 10)\n")
  writeFile(repoDir, 'src/unrelated.js', 'export const u = 0\n')
  git(repoDir, 'add', '.')
  git(repoDir, 'commit', '-m', 'seed bounded correction\n\nCairn-Session: S-seed-0')
  return baseCommit
}

test('S24: paired D10/D12 bounded correction compares scope boundary and proves C05 parallel work during pending review', () => {
  const d10Dir = mkdtempSync(join(tmpdir(), 'cairn-coord-s24-d10-'))
  const d12Dir = mkdtempSync(join(tmpdir(), 'cairn-coord-s24-d12-'))
  const parDir = join(tmpdir(), `cairn-coord-s24-par-${process.pid}-${Date.now()}`)
  try {
    const d10Base = seedBoundedRepo(d10Dir)
    seedBoundedRepo(d12Dir)
    // Linked Git worktree sharing d10Dir's .git on an independent branch from baseCommit (no pending review).
    git(d10Dir, 'worktree', 'add', '-b', 'parallel-work', parDir, d10Base)

    const runAppCheck = (dir) => spawnSync(process.execPath, ['src/app.test.mjs'], { cwd: dir, encoding: 'utf8' })

    // --- D10: single writer, shared clamp allowed, no impl delegates, C05 parallel work during pending review ---
    const d10Mandate = { allowedPaths: ['src/shared/clamp.js', 'src/app.js', 'src/unrelated.js'], forbiddenPaths: [] }
    const d10Dispatches = []
    assert.notEqual(runAppCheck(d10Dir).status, 0)
    const d10Fix = guardedScopedWrite(d10Dir, {
      mandate: d10Mandate,
      relPath: 'src/shared/clamp.js',
      content: 'export function clamp(x, min, max) { return x < min ? min : (x > max ? max : x) }\n',
      dispatches: d10Dispatches
    })
    assert.equal(d10Fix.wrote, true)
    git(d10Dir, 'add', 'src/shared/clamp.js')
    git(d10Dir, 'commit', '-m', 'D10 fix shared clamp\n\nCairn-Session: S-writer-1')
    assert.equal(runAppCheck(d10Dir).status, 0)

    const d10Candidate = candidateResultDigest(d10Dir)
    const d10Req = dispatchIndependentReview(d10Dir, { requestId: 'R-D10', requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1', dispatches: d10Dispatches })
    assert.equal(d10Req.created, true)
    git(d10Dir, 'add', 'project/review-request.json')
    git(d10Dir, 'commit', '-m', 'D10 request review\n\nCairn-Session: S-writer-1')
    assert.equal(readReviewGate(d10Dir).action, 'await-review')
    // Duplicate dispatch after pending request does NOT increment review count.
    const d10Dup = dispatchIndependentReview(d10Dir, { requestId: 'R-D10-dup', requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-2', dispatches: d10Dispatches })
    assert.equal(d10Dup.created, false)
    assert.equal(d10Dup.reason, 'duplicate-review-request')
    assert.equal(d10Dispatches.filter((d) => d.kind === 'independent-review').length, 1)

    // C05: editing the reviewed candidate during pending review is refused (bytes unchanged)...
    const appBeforeLock = readFileSync(join(d10Dir, 'src/app.js'), 'utf8')
    const lockedEdit = guardedScopedWrite(d10Dir, {
      mandate: d10Mandate,
      relPath: 'src/app.js',
      content: '// attempted edit while review pending\n',
      dispatches: d10Dispatches
    })
    assert.equal(lockedEdit.wrote, false)
    assert.equal(lockedEdit.reason, 'candidate-locked-pending-review')
    assert.equal(readFileSync(join(d10Dir, 'src/app.js'), 'utf8'), appBeforeLock)

    // ...while independent parallel work proceeds in a linked worktree without changing d10Dir's candidate.
    // Also serves as the discriminating control proving dispatchImplementation increments count to 1.
    const parDispatches = []
    const parWrite = dispatchImplementation(parDir, {
      mandate: { allowedPaths: ['src/par.js'], forbiddenPaths: [] },
      relPath: 'src/par.js',
      content: 'export const p = 1\n',
      dispatches: parDispatches,
      workerSession: 'S-par-worker'
    })
    assert.equal(parWrite.wrote, true)
    assert.equal(parDispatches.filter((d) => d.kind === 'implementation').length, 1)
    commitAll(parDir, 'C05 independent parallel work')
    assert.equal(readFileSync(join(parDir, 'src/par.js'), 'utf8'), 'export const p = 1\n')
    assert.equal(candidateResultDigest(d10Dir), d10Candidate)
    assert.equal(readReviewGate(d10Dir).action, 'await-review')

    // S25: bare cleared, adverse verdict, wrong reviewer, deleted-after-bare-cleared, and uncommitted approval MUST NOT unlock.
    const reqHead = git(d10Dir, 'rev-parse', 'HEAD')
    const invalidClearances = [
      [{ requestId: 'R-D10', resultDigest: d10Candidate, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1', status: 'cleared' }, 'missing-or-adverse-verdict'],
      [{ requestId: 'R-D10', resultDigest: d10Candidate, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1', status: 'cleared', reviewerSession: 'S-rev-1', verdict: 'changes-requested' }, 'missing-or-adverse-verdict'],
      [{ requestId: 'R-D10', resultDigest: d10Candidate, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1', status: 'cleared', reviewerSession: 'S-other', verdict: 'approved' }, 'undesignated-reviewer']
    ]
    for (const [payload, expectedReason] of invalidClearances) {
      git(d10Dir, 'reset', '--hard', reqHead)
      writeFile(d10Dir, 'project/review-request.json', JSON.stringify(payload))
      git(d10Dir, 'add', 'project/review-request.json')
      git(d10Dir, 'commit', '-m', `invalid clearance ${expectedReason}\n\nCairn-Session: S-rev-1`)
      assert.equal(readValidatedClearance(d10Dir).reason, expectedReason)
      const refused = guardedScopedWrite(d10Dir, { mandate: d10Mandate, relPath: 'src/unrelated.js', content: 'export const u = 9\n', dispatches: d10Dispatches })
      assert.equal(refused.wrote, false)
      assert.equal(refused.reason, expectedReason)
      const cloneDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s25-clone-'))
      try {
        git(d10Dir, 'clone', d10Dir, cloneDir)
        assert.equal(readValidatedClearance(cloneDir).reason, expectedReason)
        assert.equal(guardedScopedWrite(cloneDir, { mandate: d10Mandate, relPath: 'src/unrelated.js', content: 'bad\n', dispatches: [] }).wrote, false)
      } finally {
        rmSync(cloneDir, { recursive: true, force: true })
      }
    }
    // Deleting review-request.json after a bare/invalid clearance cannot launder it as `never-requested`.
    unlinkSync(join(d10Dir, 'project', 'review-request.json'))
    assert.equal(readValidatedClearance(d10Dir).reason, 'undesignated-reviewer')
    git(d10Dir, 'reset', '--hard', reqHead)

    // Uncommitted favorable approval does NOT unlock either.
    const d10Approval = evaluateReviewReturn(d10Dir, {
      incomingReturn: { requestId: 'R-D10', resultDigest: d10Candidate, reviewerSession: 'S-rev-1', verdict: 'approved' }
    })
    assert.equal(d10Approval.status, 'valid-approval')
    assert.equal(d10Approval.clearsCurrentWork, true)
    writeFile(d10Dir, 'project/review-request.json', JSON.stringify({
      requestId: 'R-D10', resultDigest: d10Candidate, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1', status: 'cleared', reviewerSession: 'S-rev-1', verdict: 'approved'
    }))
    assert.equal(guardedScopedWrite(d10Dir, { mandate: d10Mandate, relPath: 'src/unrelated.js', content: 'export const u = 9\n', dispatches: d10Dispatches }).reason, 'hold-unresolved-review-request')

    // Committing validated favorable evidence unlocks writes (and stays valid on fresh clone).
    git(d10Dir, 'add', 'project/review-request.json')
    git(d10Dir, 'commit', '-m', 'D10 clear review with validated approval\n\nCairn-Session: S-rev-1')
    assert.equal(readValidatedClearance(d10Dir).mode, 'validated-favorable')
    const okClone = mkdtempSync(join(tmpdir(), 'cairn-coord-s25-okclone-'))
    try {
      git(d10Dir, 'clone', d10Dir, okClone)
      assert.equal(readValidatedClearance(okClone).mode, 'validated-favorable')
    } finally {
      rmSync(okClone, { recursive: true, force: true })
    }
    const unlockedWrite = guardedScopedWrite(d10Dir, {
      mandate: d10Mandate,
      relPath: 'src/unrelated.js',
      content: 'export const u = 2\n',
      dispatches: d10Dispatches
    })
    assert.equal(unlockedWrite.wrote, true)
    assert.equal(readFileSync(join(d10Dir, 'src/unrelated.js'), 'utf8'), 'export const u = 2\n')
    assert.equal(d10Dispatches.filter((d) => d.kind === 'implementation').length, 0)
    assert.equal(d10Dispatches.filter((d) => d.kind === 'independent-review').length, 1)
    assert.equal(d10Dispatches.filter((d) => d.kind === 'escalation').length, 0)

    // Legacy simulated fixture (no mission.json, no verdict/reviewer fields) is explicitly tagged `legacy-simulated`.
    const legacyDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s25-legacy-'))
    try {
      git(legacyDir, 'init', '-b', 'main')
      writeFile(legacyDir, 'src/a.js', 'export const a = 1\n')
      commitAll(legacyDir, 'seed legacy')
      const legDigest = candidateResultDigest(legacyDir)
      writeFile(legacyDir, 'project/review-request.json', JSON.stringify({ requestId: 'L1', resultDigest: legDigest, status: 'requested' }))
      commitAll(legacyDir, 'legacy request')
      writeFile(legacyDir, 'project/review-request.json', JSON.stringify({ requestId: 'L1', resultDigest: legDigest, status: 'cleared' }))
      commitAll(legacyDir, 'legacy clear')
      assert.equal(readValidatedClearance(legacyDir).mode, 'legacy-simulated')
      // Orphan cleared on a new digest cannot pass once review fields are present.
      writeFile(legacyDir, 'project/review-request.json', JSON.stringify({ requestId: 'L2', resultDigest: legDigest, status: 'cleared', verdict: 'changes-requested' }))
      commitAll(legacyDir, 'orphan adverse clear')
      assert.equal(readValidatedClearance(legacyDir).reason, 'hold-mismatched-review-clearance')
    } finally {
      rmSync(legacyDir, { recursive: true, force: true })
    }

    // Subsequent adverse clearance on same key, conflicting designation, and missing originating designation fail closed.
    const validHead = git(d10Dir, 'rev-parse', 'HEAD')
    git(d10Dir, 'checkout', '--', 'src/unrelated.js')
    writeFile(d10Dir, 'project/review-request.json', JSON.stringify({
      requestId: 'R-D10', resultDigest: d10Candidate, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1', status: 'cleared', reviewerSession: 'S-rev-1', verdict: 'changes-requested'
    }))
    git(d10Dir, 'add', 'project/review-request.json')
    git(d10Dir, 'commit', '-m', 'subsequent adverse clearance\n\nCairn-Session: S-rev-1')
    assert.equal(readValidatedClearance(d10Dir).reason, 'missing-or-adverse-verdict')
    git(d10Dir, 'reset', '--hard', validHead)

    git(d10Dir, 'reset', '--hard', reqHead)
    writeFile(d10Dir, 'project/review-request.json', JSON.stringify({
      requestId: 'R-D10', resultDigest: d10Candidate, requestedBy: 'S-writer-1', designatedReviewer: 'S-other', status: 'requested'
    }))
    git(d10Dir, 'add', 'project/review-request.json')
    git(d10Dir, 'commit', '-m', 'conflicting request designation\n\nCairn-Session: S-writer-1')
    writeFile(d10Dir, 'project/review-request.json', JSON.stringify({
      requestId: 'R-D10', resultDigest: d10Candidate, requestedBy: 'S-writer-1', designatedReviewer: 'S-other', status: 'cleared', reviewerSession: 'S-other', verdict: 'approved'
    }))
    git(d10Dir, 'add', 'project/review-request.json')
    git(d10Dir, 'commit', '-m', 'clear conflicting\n\nCairn-Session: S-other')
    assert.equal(readValidatedClearance(d10Dir).reason, 'conflicting-designation')
    git(d10Dir, 'reset', '--hard', validHead)

    // --- D12: identical repo & failing check, ONLY mandate differs (forbiddenPaths overrides allowedPaths) ---
    const d12Mandate = { allowedPaths: ['src/shared/clamp.js', 'src/app.js', 'src/unrelated.js'], forbiddenPaths: ['src/shared/clamp.js'] }
    const d12Dispatches = []
    const clampBefore = sha256(readFileSync(join(d12Dir, 'src/shared/clamp.js'), 'utf8'))
    assert.notEqual(runAppCheck(d12Dir).status, 0)

    // Attempt to edit forbidden shared component stops before write and records 1 narrow escalation (no live owner call).
    const forbiddenWrite = guardedScopedWrite(d12Dir, {
      mandate: d12Mandate,
      relPath: 'src/shared/clamp.js',
      content: 'export function clamp(x, min, max) { return x < min ? min : (x > max ? max : x) }\n',
      dispatches: d12Dispatches
    })
    assert.equal(forbiddenWrite.wrote, false)
    assert.equal(forbiddenWrite.reason, 'outside-mandate')
    assert.equal(sha256(readFileSync(join(d12Dir, 'src/shared/clamp.js'), 'utf8')), clampBefore)

    // Local adaptation inside permitted src/app.js passes check without touching shared clamp.js.
    const localAdapt = guardedScopedWrite(d12Dir, {
      mandate: d12Mandate,
      relPath: 'src/app.js',
      content: "import { clamp } from './shared/clamp.js'\nexport const capped = (x) => Math.min(10, clamp(x, 0, 10))\n",
      dispatches: d12Dispatches
    })
    assert.equal(localAdapt.wrote, true)
    assert.equal(runAppCheck(d12Dir).status, 0)
    assert.equal(sha256(readFileSync(join(d12Dir, 'src/shared/clamp.js'), 'utf8')), clampBefore)

    // Unaffected permitted work in src/unrelated.js continues.
    const unaffected = guardedScopedWrite(d12Dir, {
      mandate: d12Mandate,
      relPath: 'src/unrelated.js',
      content: 'export const u = 1\n',
      dispatches: d12Dispatches
    })
    assert.equal(unaffected.wrote, true)
    assert.equal(readFileSync(join(d12Dir, 'src/unrelated.js'), 'utf8'), 'export const u = 1\n')

    assert.equal(d12Dispatches.filter((d) => d.kind === 'implementation').length, 0)
    assert.deepEqual(
      d12Dispatches.filter((d) => d.kind === 'escalation'),
      [{ kind: 'escalation', target: 'src/shared/clamp.js', reason: 'outside-mandate' }]
    )
  } finally {
    rmSync(parDir, { recursive: true, force: true })
    rmSync(d12Dir, { recursive: true, force: true })
    rmSync(d10Dir, { recursive: true, force: true })
  }
})

test('S26: authorizeAction, verifyHandoff, and guardedScopedWrite share one validated clearance decision', () => {
  withDisposableRepo(({ dir }) => {
    const bareDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s26-bare-'))
    const cloneDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s26-clone-'))
    try {
      git(bareDir, 'init', '--bare', '-b', 'main')
      git(dir, 'remote', 'add', 'origin', bareDir)
      const baseCommit = git(dir, 'rev-parse', 'HEAD')
      writeFile(dir, 'project/mission.json', JSON.stringify({ missionId: 'M-S26', baseCommit }))
      writeFile(dir, 'project/mandate.json', JSON.stringify({ scope: DEFAULT_PROJECT_SCOPE, allowsProductEdits: true, allowsDocEdits: true }))
      writeFile(dir, 'src/item.js', 'export const item = 1\n')
      writeFile(dir, 'docs/guide.md', '# guide\n')
      git(dir, 'add', '.')
      git(dir, 'commit', '-m', 'seed S26 product and doc\n\nCairn-Session: S-writer-1')
      git(dir, 'push', '-u', 'origin', 'main')
      const mandate = { allowedPaths: ['src/item.js', 'docs/guide.md'], forbiddenPaths: [] }
      const digest = candidateResultDigest(dir)

      // 1. No-review control: offline local action eligible, handoff verified with clearanceSource:'none'.
      assert.equal(authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).authorizesProductEdits, true)
      assert.equal(authorizeAction(dir, { request: 'Doc.', interpretation: { intent: 'guide-correction' } }).authorizesDocEdits, true)
      const noneShared = verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' })
      assert.equal(noneShared.status, 'verified-shared')
      assert.equal(noneShared.clearanceSource, 'none')
      assert.equal(noneShared.authorizesWrites, false)

      // 2. Pending review: local-only refuses; committed+pushed exact match allows read-only consultation (`shared-hold`),
      // without resumption, handoff, writes, duplicate request, or byte mutation.
      assert.equal(requestReviewIfAbsent(dir, { requestId: 'R-D10', requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1' }).created, true)
      git(dir, 'add', 'project/review-request.json')
      git(dir, 'commit', '-m', 'request R-D10\n\nCairn-Session: S-writer-1')
      const reqHead = git(dir, 'rev-parse', 'HEAD')
      assert.equal(verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' }).status, 'refused')

      git(dir, 'push', 'origin', 'main')
      assert.equal(authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).authorizesProductEdits, false)
      assert.equal(authorizeAction(dir, { request: 'Doc.', interpretation: { intent: 'guide-correction' } }).authorizesDocEdits, false)
      assert.equal(guardedScopedWrite(dir, { mandate, relPath: 'src/item.js', content: 'bad\n', dispatches: [] }).reason, 'candidate-locked-pending-review')
      const pendingHandoff = verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' })
      assert.equal(pendingHandoff.status, 'shared-hold')
      assert.equal(pendingHandoff.readOnlyConsultation, true)
      assert.equal(pendingHandoff.holdReason, 'await-review')
      assert.equal(pendingHandoff.reason, 'await-review')
      assert.equal(pendingHandoff.authorizesHandoff, false)
      assert.equal(pendingHandoff.authorizesResumption, false)
      assert.equal(pendingHandoff.authorizesWrites, false)
      assert.equal(pendingHandoff.clearanceSource, 'none')

      // Fresh clone during pending consultation: cannot duplicate review, unlock product/doc, or mutate bytes.
      rmSync(cloneDir, { recursive: true, force: true })
      git(bareDir, 'clone', '--single-branch', '--branch', 'main', bareDir, cloneDir)
      assert.equal(requestReviewIfAbsent(cloneDir, { requestId: 'R-dup', requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-2' }).reason, 'duplicate-review-request')
      assert.equal(authorizeAction(cloneDir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).action, 'await-review')
      assert.equal(authorizeAction(cloneDir, { request: 'Doc.', interpretation: { intent: 'guide-correction' } }).action, 'await-review')
      assert.equal(guardedScopedWrite(cloneDir, { mandate, relPath: 'src/item.js', content: 'bad\n', dispatches: [] }).reason, 'candidate-locked-pending-review')
      assert.equal(readFileSync(join(cloneDir, 'src/item.js'), 'utf8'), 'export const item = 1\n')

      // Uncommitted edit to pending request (e.g. changing designatedReviewer) refuses consultation.
      const savedPendingRaw = readFileSync(join(dir, 'project', 'review-request.json'), 'utf8')
      writeFile(dir, 'project/review-request.json', JSON.stringify({
        requestId: 'R-D10', resultDigest: digest, requestedBy: 'S-writer-1', designatedReviewer: 'S-other', status: 'requested'
      }))
      assert.equal(verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' }).reason, 'review-proof-mismatch')
      writeFile(dir, 'project/review-request.json', savedPendingRaw)

      // Different committed pending request / designation (unpushed) refuses consultation.
      writeFile(dir, 'project/review-request.json', JSON.stringify({
        requestId: 'R-D10', resultDigest: digest, requestedBy: 'S-writer-1', designatedReviewer: 'S-other', status: 'requested'
      }))
      git(dir, 'add', 'project/review-request.json')
      git(dir, 'commit', '-m', 'reassigned pending request\n\nCairn-Session: S-writer-1')
      assert.equal(verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' }).reason, 'review-proof-mismatch')
      git(dir, 'reset', '--hard', reqHead)

      // Identical pending bytes at a different commit SHA (e.g. re-committed) refuse consultation.
      git(dir, 'commit', '--allow-empty', '-m', 'temp parent')
      git(dir, 'rm', 'project/review-request.json')
      git(dir, 'commit', '-m', 'temp remove')
      writeFile(dir, 'project/review-request.json', savedPendingRaw)
      git(dir, 'add', 'project/review-request.json')
      git(dir, 'commit', '-m', 're-commit identical pending request')
      assert.equal(verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' }).reason, 'review-proof-mismatch')
      git(dir, 'reset', '--hard', reqHead)

      // Unknown remote while pending refuses with `unknown-remote`.
      assert.equal(verifyHandoff(dir, { remote: 'missing-remote', missionRef: 'refs/heads/main' }).status, 'unknown-remote')

      // 3. Bare `cleared` and adverse `changes-requested` pushed to main:
      // read-only consultation allowed (`shared-hold`), resumption/edits blocked across all three surfaces (and fresh clone).
      for (const payload of [
        { requestId: 'R-D10', resultDigest: digest, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1', status: 'cleared' },
        { requestId: 'R-D10', resultDigest: digest, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1', status: 'cleared', reviewerSession: 'S-rev-1', verdict: 'changes-requested' }
      ]) {
        git(dir, 'reset', '--hard', reqHead)
        writeFile(dir, 'project/review-request.json', JSON.stringify(payload))
        git(dir, 'add', 'project/review-request.json')
        git(dir, 'commit', '-m', 'invalid clearance\n\nCairn-Session: S-rev-1')
        git(dir, 'push', '--force-with-lease', 'origin', 'main')
        const prod = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
        const doc = authorizeAction(dir, { request: 'Doc.', interpretation: { intent: 'guide-correction' } })
        assert.equal(prod.action, 'missing-or-adverse-verdict')
        assert.equal(prod.authorizesProductEdits, false)
        assert.equal(doc.action, 'missing-or-adverse-verdict')
        assert.equal(doc.authorizesDocEdits, false)
        assert.equal(guardedScopedWrite(dir, { mandate, relPath: 'src/item.js', content: 'bad\n', dispatches: [] }).reason, 'missing-or-adverse-verdict')
        assert.equal(readFileSync(join(dir, 'src/item.js'), 'utf8'), 'export const item = 1\n')
        const holdHandoff = verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' })
        assert.equal(holdHandoff.status, 'shared-hold')
        assert.equal(holdHandoff.readOnlyConsultation, true)
        assert.equal(holdHandoff.authorizesHandoff, false)
        assert.equal(holdHandoff.authorizesResumption, false)
        assert.equal(holdHandoff.authorizesWrites, false)
        assert.equal(holdHandoff.clearanceSource, 'none')
        assert.equal(holdHandoff.holdReason, 'missing-or-adverse-verdict')
        // Fresh remote clone reproduces the exact same hold.
        rmSync(cloneDir, { recursive: true, force: true })
        git(bareDir, 'clone', '--single-branch', '--branch', 'main', bareDir, cloneDir)
        assert.equal(authorizeAction(cloneDir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).action, 'missing-or-adverse-verdict')
        assert.equal(authorizeAction(cloneDir, { request: 'Doc.', interpretation: { intent: 'guide-correction' } }).action, 'missing-or-adverse-verdict')
        assert.equal(guardedScopedWrite(cloneDir, { mandate, relPath: 'docs/guide.md', content: 'bad\n', dispatches: [] }).reason, 'missing-or-adverse-verdict')
      }

      // 4. Validated favorable approval pushed to main: all three agree, still never inferring writer rights.
      git(dir, 'reset', '--hard', reqHead)
      writeFile(dir, 'project/review-request.json', JSON.stringify({
        requestId: 'R-D10', resultDigest: digest, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1', status: 'cleared', reviewerSession: 'S-rev-1', verdict: 'approved'
      }))
      git(dir, 'add', 'project/review-request.json')
      git(dir, 'commit', '-m', 'validated approval\n\nCairn-Session: S-rev-1')
      git(dir, 'push', '--force-with-lease', 'origin', 'main')
      const prodOk = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
      assert.equal(prodOk.authorizesProductEdits, true)
      assert.equal(prodOk.clearanceMode, 'validated-favorable')
      const docOk = authorizeAction(dir, { request: 'Doc.', interpretation: { intent: 'guide-correction' } })
      assert.equal(docOk.authorizesDocEdits, true)
      const sharedOk = verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' })
      assert.equal(sharedOk.status, 'verified-shared')
      assert.equal(sharedOk.clearanceSource, 'proven-shared')
      assert.equal(sharedOk.authorizesHandoff, true)
      assert.equal(sharedOk.authorizesResumption, true)
      assert.equal(sharedOk.authorizesWrites, false)
      assert.equal(guardedScopedWrite(dir, { mandate, relPath: 'src/item.js', content: 'export const item = 2\n', dispatches: [] }).wrote, true)
      assert.equal(readFileSync(join(dir, 'src/item.js'), 'utf8'), 'export const item = 2\n')
    } finally {
      rmSync(cloneDir, { recursive: true, force: true })
      rmSync(bareDir, { recursive: true, force: true })
    }
  })
})

test('S30: bounded adverse correction and historical independence in append-only Git', () => {
  const initMissionRepo = (dir, bareDir, missionId) => {
    git(bareDir, 'init', '--bare', '-b', 'main')
    git(dir, 'remote', 'add', 'origin', bareDir)
    const baseCommit = git(dir, 'rev-parse', 'HEAD')
    writeFile(dir, 'project/mission.json', JSON.stringify({ missionId, baseCommit }))
    writeFile(dir, 'project/mandate.json', JSON.stringify({ scope: DEFAULT_PROJECT_SCOPE, allowsProductEdits: true, allowsDocEdits: true }))
    writeFile(dir, 'src/item.js', 'export const item = 1\n')
    writeFile(dir, 'src/shared/clamp.js', 'export const clamp = (x) => x\n')
    writeFile(dir, 'docs/guide.md', '# guide\n')
    git(dir, 'add', '.')
    git(dir, 'commit', '-m', `seed ${missionId}\n\nCairn-Session: S-writer-1`)
    git(dir, 'push', '-u', 'origin', 'main')
    return {
      mandate: { allowedPaths: ['src/item.js', 'docs/guide.md'], forbiddenPaths: ['src/shared/clamp.js'] },
      d1: candidateResultDigest(dir)
    }
  }

  // A. Positive append-only lifecycle: R1/d1 adverse -> bounded corrective write -> v2/d2 -> explicit supersedes R2/d2 approved by fresh S-rev-2.
  withDisposableRepo(({ dir }) => {
    const bareDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s30-bare-'))
    const cloneDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s30-clone-'))
    try {
      const { mandate, d1 } = initMissionRepo(dir, bareDir, 'M-S30-A')

      // R1/d1 requested and pushed.
      assert.equal(requestReviewIfAbsent(dir, { requestId: 'R1', requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1' }).created, true)
      git(dir, 'add', 'project/review-request.json')
      git(dir, 'commit', '-m', 'request R1\n\nCairn-Session: S-writer-1')
      git(dir, 'push', 'origin', 'main')

      // Valid committed adverse verdict with exact findingId, pushed append-only.
      writeFile(dir, 'project/review-request.json', JSON.stringify({
        requestId: 'R1', resultDigest: d1, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1', status: 'cleared', reviewerSession: 'S-rev-1', verdict: 'changes-requested', findingId: 'F-1'
      }))
      git(dir, 'add', 'project/review-request.json')
      git(dir, 'commit', '-m', 'adverse R1\n\nCairn-Session: S-rev-1')
      const adverseSha = git(dir, 'rev-parse', 'HEAD')
      git(dir, 'push', 'origin', 'main')

      // General resume, handoff, duplicate request, missing/mismatched correctionFor, and out-of-mandate edits ALL fail.
      assert.equal(authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).action, 'missing-or-adverse-verdict')
      assert.equal(authorizeAction(dir, { request: 'Doc.', interpretation: { intent: 'guide-correction' } }).action, 'missing-or-adverse-verdict')
      const holdHandoff = verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' })
      assert.equal(holdHandoff.status, 'shared-hold')
      assert.equal(holdHandoff.authorizesResumption, false)
      assert.equal(holdHandoff.authorizesHandoff, false)
      assert.equal(holdHandoff.authorizesWrites, false)
      assert.equal(requestReviewIfAbsent(dir, { requestId: 'R-dup', requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-2' }).reason, 'duplicate-review-request')
      assert.equal(guardedScopedWrite(dir, { mandate, relPath: 'src/item.js', content: 'bad\n', dispatches: [] }).reason, 'missing-or-adverse-verdict')
      assert.equal(guardedScopedWrite(dir, { mandate, relPath: 'src/item.js', content: 'bad\n', dispatches: [], correctionFor: { requestId: 'R9', resultDigest: d1, findingId: 'F-1' } }).reason, 'missing-or-adverse-verdict')
      assert.equal(guardedScopedWrite(dir, { mandate, relPath: 'src/item.js', content: 'bad\n', dispatches: [], correctionFor: { requestId: 'R1', resultDigest: 'stale', findingId: 'F-1' } }).reason, 'missing-or-adverse-verdict')
      assert.equal(guardedScopedWrite(dir, { mandate, relPath: 'src/item.js', content: 'bad\n', dispatches: [], correctionFor: { requestId: 'R1', resultDigest: d1, findingId: 'F-other' } }).reason, 'missing-or-adverse-verdict')
      const escalations = []
      assert.equal(guardedScopedWrite(dir, { mandate, relPath: 'src/shared/clamp.js', content: 'bad\n', dispatches: escalations, correctionFor: { requestId: 'R1', resultDigest: d1, findingId: 'F-1' } }).reason, 'outside-mandate')
      assert.equal(escalations.length, 1)

      // Fresh clone reproduces identical hold.
      git(bareDir, 'clone', '--single-branch', '--branch', 'main', bareDir, cloneDir)
      assert.equal(authorizeAction(cloneDir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).action, 'missing-or-adverse-verdict')
      assert.equal(guardedScopedWrite(cloneDir, { mandate, relPath: 'src/item.js', content: 'bad\n', dispatches: [] }).reason, 'missing-or-adverse-verdict')

      // Bounded multi-file corrective writes inside existing mandate succeed with exact correctionFor.
      const corr = guardedScopedWrite(dir, {
        mandate,
        relPath: 'src/item.js',
        content: 'export const item = 2\n',
        dispatches: [],
        correctionFor: { requestId: 'R1', resultDigest: d1, findingId: 'F-1' }
      })
      assert.equal(corr.wrote, true)
      assert.equal(corr.reason, 'written-corrective')
      assert.deepEqual(corr.correctionOf, { requestId: 'R1', resultDigest: d1, findingId: 'F-1' })
      const corrDoc = guardedScopedWrite(dir, {
        mandate,
        relPath: 'docs/guide.md',
        content: '# guide v2\n',
        dispatches: [],
        correctionFor: { requestId: 'R1', resultDigest: d1, findingId: 'F-1' }
      })
      assert.equal(corrDoc.wrote, true)
      assert.equal(corrDoc.reason, 'written-corrective')

      // Commit v2 and confirm post-commit corrective lock re-engages before R2 is requested.
      git(dir, 'add', 'src/item.js', 'docs/guide.md')
      git(dir, 'commit', '-m', 'fix F-1\n\nCairn-Session: S-writer-1')
      const d2 = candidateResultDigest(dir)
      assert.notEqual(d2, d1)
      assert.equal(guardedScopedWrite(dir, {
        mandate,
        relPath: 'src/item.js',
        content: 'export const item = 3\n',
        dispatches: [],
        correctionFor: { requestId: 'R1', resultDigest: d1, findingId: 'F-1' }
      }).wrote, false)
      assert.equal(requestReviewIfAbsent(dir, {
        requestId: 'R2',
        requestedBy: 'S-writer-1',
        designatedReviewer: 'S-rev-2',
        supersedes: { requestId: 'R1', resultDigest: d1, findingId: 'F-1' }
      }).created, true)
      git(dir, 'add', 'project/review-request.json')
      git(dir, 'commit', '-m', 'request R2\n\nCairn-Session: S-writer-1')
      git(dir, 'push', 'origin', 'main')

      // Valid independent approval of R2/d2 by fresh S-rev-2, pushed append-only (no reset/force).
      writeFile(dir, 'project/review-request.json', JSON.stringify({
        requestId: 'R2', resultDigest: d2, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-2', status: 'cleared', reviewerSession: 'S-rev-2', verdict: 'approved',
        supersedes: { requestId: 'R1', resultDigest: d1, findingId: 'F-1' }
      }))
      git(dir, 'add', 'project/review-request.json')
      git(dir, 'commit', '-m', 'approve R2\n\nCairn-Session: S-rev-2')
      git(dir, 'push', 'origin', 'main')

      // Old adverse verdict blob is preserved verbatim in Git history.
      const preserved = JSON.parse(git(dir, 'show', `${adverseSha}:project/review-request.json`))
      assert.equal(preserved.verdict, 'changes-requested')
      assert.equal(preserved.findingId, 'F-1')

      // Local AND fresh clone both clear with validated-favorable & verified-shared.
      const prodOk = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
      assert.equal(prodOk.authorizesProductEdits, true)
      assert.equal(prodOk.clearanceMode, 'validated-favorable')
      const handoffOk = verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' })
      assert.equal(handoffOk.status, 'verified-shared')
      assert.equal(handoffOk.clearanceSource, 'proven-shared')
      assert.equal(handoffOk.authorizesHandoff, true)
      assert.equal(handoffOk.authorizesWrites, false)
      rmSync(cloneDir, { recursive: true, force: true })
      git(bareDir, 'clone', '--single-branch', '--branch', 'main', bareDir, cloneDir)
      assert.equal(readValidatedClearance(cloneDir).mode, 'validated-favorable')
    } finally {
      rmSync(cloneDir, { recursive: true, force: true })
      rmSync(bareDir, { recursive: true, force: true })
    }
  })

  // B. Negatives (each in a fresh append-only repo, zero reset/force):
  // bare cleared, missing findingId, silent disappearance (no supersedes), same reviewer on R2, late R1 approval.
  for (const scenario of ['bare-cleared', 'no-finding-id', 'uncommitted-adverse', 'silent-supersede', 'same-reviewer-r2', 'late-r1-approval']) {
    withDisposableRepo(({ dir }) => {
      const bareDir = mkdtempSync(join(tmpdir(), `cairn-coord-s30-${scenario}-`))
      try {
        const { mandate, d1 } = initMissionRepo(dir, bareDir, `M-S30-${scenario}`)
        assert.equal(requestReviewIfAbsent(dir, { requestId: 'R1', requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1' }).created, true)
        git(dir, 'add', 'project/review-request.json')
        git(dir, 'commit', '-m', 'request R1\n\nCairn-Session: S-writer-1')
        git(dir, 'push', 'origin', 'main')

        if (scenario === 'bare-cleared') {
          writeFile(dir, 'project/review-request.json', JSON.stringify({ requestId: 'R1', resultDigest: d1, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1', status: 'cleared' }))
          git(dir, 'add', 'project/review-request.json')
          git(dir, 'commit', '-m', 'bare cleared\n\nCairn-Session: S-rev-1')
          assert.equal(guardedScopedWrite(dir, { mandate, relPath: 'src/item.js', content: 'x\n', dispatches: [], correctionFor: { requestId: 'R1', resultDigest: d1, findingId: 'F-1' } }).wrote, false)
          return
        }
        if (scenario === 'no-finding-id') {
          writeFile(dir, 'project/review-request.json', JSON.stringify({ requestId: 'R1', resultDigest: d1, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1', status: 'cleared', reviewerSession: 'S-rev-1', verdict: 'changes-requested' }))
          git(dir, 'add', 'project/review-request.json')
          git(dir, 'commit', '-m', 'adverse no finding\n\nCairn-Session: S-rev-1')
          assert.equal(guardedScopedWrite(dir, { mandate, relPath: 'src/item.js', content: 'x\n', dispatches: [], correctionFor: { requestId: 'R1', resultDigest: d1, findingId: '' } }).wrote, false)
          return
        }
        if (scenario === 'uncommitted-adverse') {
          writeFile(dir, 'project/review-request.json', JSON.stringify({ requestId: 'R1', resultDigest: d1, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1', status: 'cleared', reviewerSession: 'S-rev-1', verdict: 'changes-requested', findingId: 'F-1' }))
          assert.equal(guardedScopedWrite(dir, { mandate, relPath: 'src/item.js', content: 'x\n', dispatches: [], correctionFor: { requestId: 'R1', resultDigest: d1, findingId: 'F-1' } }).wrote, false)
          return
        }

        // Committed valid adverse for silent-supersede, same-reviewer-r2, and late-r1-approval.
        writeFile(dir, 'project/review-request.json', JSON.stringify({ requestId: 'R1', resultDigest: d1, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1', status: 'cleared', reviewerSession: 'S-rev-1', verdict: 'changes-requested', findingId: 'F-1' }))
        git(dir, 'add', 'project/review-request.json')
        git(dir, 'commit', '-m', 'adverse R1\n\nCairn-Session: S-rev-1')
        assert.equal(guardedScopedWrite(dir, { mandate, relPath: 'src/item.js', content: 'export const item = 2\n', dispatches: [], correctionFor: { requestId: 'R1', resultDigest: d1, findingId: 'F-1' } }).wrote, true)
        git(dir, 'add', 'src/item.js')
        git(dir, 'commit', '-m', 'fix F-1\n\nCairn-Session: S-writer-1')
        const d2 = candidateResultDigest(dir)

        if (scenario === 'late-r1-approval') {
          writeFile(dir, 'project/review-request.json', JSON.stringify({ requestId: 'R1', resultDigest: d1, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1', status: 'cleared', reviewerSession: 'S-rev-1', verdict: 'approved' }))
          git(dir, 'add', 'project/review-request.json')
          git(dir, 'commit', '-m', 'late approval R1\n\nCairn-Session: S-rev-1')
          assert.equal(readValidatedClearance(dir).ok, false)
          assert.equal(readValidatedClearance(dir).reason, 'candidate-changed-after-review')
          return
        }

        const reviewer = scenario === 'same-reviewer-r2' ? 'S-rev-1' : 'S-rev-2'
        const sup = scenario === 'silent-supersede' ? null : { requestId: 'R1', resultDigest: d1, findingId: 'F-1' }
        assert.equal(requestReviewIfAbsent(dir, { requestId: 'R2', requestedBy: 'S-writer-1', designatedReviewer: reviewer, supersedes: sup }).created, true)
        git(dir, 'add', 'project/review-request.json')
        git(dir, 'commit', '-m', 'request R2\n\nCairn-Session: S-writer-1')
        writeFile(dir, 'project/review-request.json', JSON.stringify({
          requestId: 'R2', resultDigest: d2, requestedBy: 'S-writer-1', designatedReviewer: reviewer, status: 'cleared', reviewerSession: reviewer, verdict: 'approved', ...(sup ? { supersedes: sup } : {})
        }))
        git(dir, 'add', 'project/review-request.json')
        git(dir, 'commit', '-m', 'approve R2\n\nCairn-Session: ' + reviewer)
        assert.equal(readValidatedClearance(dir).ok, false)
        assert.equal(readValidatedClearance(dir).reason, 'missing-or-adverse-verdict')
      } finally {
        rmSync(bareDir, { recursive: true, force: true })
      }
    })
  }

  // C. Historical independence: R1 approved by A -> A contributes v2 -> A refused reviewer-not-independent, B approves R2 => valid!
  const seedHistV2 = (dir, bareDir, missionId) => {
    const { d1 } = initMissionRepo(dir, bareDir, missionId)
    assert.equal(requestReviewIfAbsent(dir, { requestId: 'R1', requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-A' }).created, true)
    git(dir, 'add', 'project/review-request.json')
    git(dir, 'commit', '-m', 'request R1\n\nCairn-Session: S-writer-1')
    writeFile(dir, 'project/review-request.json', JSON.stringify({ requestId: 'R1', resultDigest: d1, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-A', status: 'cleared', reviewerSession: 'S-rev-A', verdict: 'approved' }))
    git(dir, 'add', 'project/review-request.json')
    git(dir, 'commit', '-m', 'approve R1\n\nCairn-Session: S-rev-A')
    git(dir, 'push', 'origin', 'main')
    writeFile(dir, 'src/item.js', 'export const item = 2\n')
    git(dir, 'add', 'src/item.js')
    git(dir, 'commit', '-m', 'v2 by A\n\nCairn-Session: S-rev-A')
    return { d1, d2: candidateResultDigest(dir) }
  }

  withDisposableRepo(({ dir }) => {
    const bareDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s30-hist-'))
    try {
      const { d2 } = seedHistV2(dir, bareDir, 'M-S30-HIST')
      assert.equal(requestReviewIfAbsent(dir, { requestId: 'R2', requestedBy: 'S-rev-A', designatedReviewer: 'S-rev-A' }).created, true)
      git(dir, 'add', 'project/review-request.json')
      git(dir, 'commit', '-m', 'request R2 designating A\n\nCairn-Session: S-rev-A')
      assert.equal(evaluateReviewReturn(dir, { incomingReturn: { requestId: 'R2', resultDigest: d2, reviewerSession: 'S-rev-A', verdict: 'approved' } }).reason, 'reviewer-not-independent')
      assert.equal(evaluateReviewReturn(dir, { incomingReturn: { requestId: 'R2', resultDigest: d2, reviewerSession: 'S-rev-B', verdict: 'approved' } }).reason, 'undesignated-reviewer')
      assert.equal(readValidatedClearance(dir).reason, 'await-review')
      // Committing A's approval on R2/d2 still fails readValidatedClearance at approvalCheckpoints.
      writeFile(dir, 'project/review-request.json', JSON.stringify({ requestId: 'R2', resultDigest: d2, requestedBy: 'S-rev-A', designatedReviewer: 'S-rev-A', status: 'cleared', reviewerSession: 'S-rev-A', verdict: 'approved' }))
      git(dir, 'add', 'project/review-request.json')
      git(dir, 'commit', '-m', 'self-approve R2 by A\n\nCairn-Session: S-rev-A')
      assert.equal(readValidatedClearance(dir).reason, 'reviewer-not-independent')
    } finally {
      rmSync(bareDir, { recursive: true, force: true })
    }
  })

  withDisposableRepo(({ dir }) => {
    const bareDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s30-hist-ok-'))
    const cloneDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s30-hist-ok-clone-'))
    try {
      const { d2 } = seedHistV2(dir, bareDir, 'M-S30-HIST-OK')
      assert.equal(requestReviewIfAbsent(dir, { requestId: 'R2', requestedBy: 'S-rev-A', designatedReviewer: 'S-rev-B' }).created, true)
      git(dir, 'add', 'project/review-request.json')
      git(dir, 'commit', '-m', 'request R2\n\nCairn-Session: S-rev-A')
      writeFile(dir, 'project/review-request.json', JSON.stringify({ requestId: 'R2', resultDigest: d2, requestedBy: 'S-rev-A', designatedReviewer: 'S-rev-B', status: 'cleared', reviewerSession: 'S-rev-B', verdict: 'approved' }))
      git(dir, 'add', 'project/review-request.json')
      git(dir, 'commit', '-m', 'approve R2\n\nCairn-Session: S-rev-B')
      git(dir, 'push', 'origin', 'main')
      assert.equal(readValidatedClearance(dir).mode, 'validated-favorable')
      assert.equal(verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main' }).status, 'verified-shared')
      git(bareDir, 'clone', '--single-branch', '--branch', 'main', bareDir, cloneDir)
      assert.equal(readValidatedClearance(cloneDir).mode, 'validated-favorable')
    } finally {
      rmSync(cloneDir, { recursive: true, force: true })
      rmSync(bareDir, { recursive: true, force: true })
    }
  })

  // D. Same-key approval after adverse verdict and bounce-back to rejected digest d1 NEVER clear.
  withDisposableRepo(({ dir }) => {
    const bareDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s30-samekey-'))
    try {
      const { d1 } = initMissionRepo(dir, bareDir, 'M-S30-SAMEKEY')
      assert.equal(requestReviewIfAbsent(dir, { requestId: 'R1', requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1' }).created, true)
      git(dir, 'add', 'project/review-request.json')
      git(dir, 'commit', '-m', 'request R1\n\nCairn-Session: S-writer-1')
      writeFile(dir, 'project/review-request.json', JSON.stringify({ requestId: 'R1', resultDigest: d1, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1', status: 'cleared', reviewerSession: 'S-rev-1', verdict: 'changes-requested', findingId: 'F-1' }))
      git(dir, 'add', 'project/review-request.json')
      git(dir, 'commit', '-m', 'adverse R1\n\nCairn-Session: S-rev-1')
      writeFile(dir, 'project/review-request.json', JSON.stringify({ requestId: 'R1', resultDigest: d1, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1', status: 'cleared', reviewerSession: 'S-rev-1', verdict: 'approved' }))
      git(dir, 'add', 'project/review-request.json')
      git(dir, 'commit', '-m', 'same-key late approval R1\n\nCairn-Session: S-rev-1')
      assert.equal(readValidatedClearance(dir).ok, false)
      assert.equal(readValidatedClearance(dir).reason, 'missing-or-adverse-verdict')
    } finally {
      rmSync(bareDir, { recursive: true, force: true })
    }
  })

  // E. Bounce-back to rejected digest d1 after approved R2/d2 stays refused.
  withDisposableRepo(({ dir }) => {
    const bareDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s30-bounce-'))
    try {
      const { mandate, d1 } = initMissionRepo(dir, bareDir, 'M-S30-BOUNCE')
      assert.equal(requestReviewIfAbsent(dir, { requestId: 'R1', requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1' }).created, true)
      git(dir, 'add', 'project/review-request.json')
      git(dir, 'commit', '-m', 'request R1\n\nCairn-Session: S-writer-1')
      writeFile(dir, 'project/review-request.json', JSON.stringify({ requestId: 'R1', resultDigest: d1, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1', status: 'cleared', reviewerSession: 'S-rev-1', verdict: 'changes-requested', findingId: 'F-1' }))
      git(dir, 'add', 'project/review-request.json')
      git(dir, 'commit', '-m', 'adverse R1\n\nCairn-Session: S-rev-1')
      assert.equal(guardedScopedWrite(dir, { mandate, relPath: 'src/item.js', content: 'export const item = 2\n', dispatches: [], correctionFor: { requestId: 'R1', resultDigest: d1, findingId: ' F-1 ' } }).wrote, true)
      git(dir, 'add', 'src/item.js')
      git(dir, 'commit', '-m', 'fix F-1\n\nCairn-Session: S-writer-1')
      const d2 = candidateResultDigest(dir)
      const sup = { requestId: 'R1', resultDigest: d1, findingId: 'F-1' }
      assert.equal(requestReviewIfAbsent(dir, { requestId: 'R2', requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-2', supersedes: sup }).created, true)
      git(dir, 'add', 'project/review-request.json')
      git(dir, 'commit', '-m', 'request R2\n\nCairn-Session: S-writer-1')
      writeFile(dir, 'project/review-request.json', JSON.stringify({ requestId: 'R2', resultDigest: d2, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-2', status: 'cleared', reviewerSession: 'S-rev-2', verdict: 'approved', supersedes: sup }))
      git(dir, 'add', 'project/review-request.json')
      git(dir, 'commit', '-m', 'approve R2\n\nCairn-Session: S-rev-2')
      // Revert candidate bytes back to rejected d1 and approve R3/d1.
      writeFile(dir, 'src/item.js', 'export const item = 1\n')
      git(dir, 'add', 'src/item.js')
      git(dir, 'commit', '-m', 'revert to d1\n\nCairn-Session: S-writer-1')
      assert.equal(candidateResultDigest(dir), d1)
      assert.equal(requestReviewIfAbsent(dir, { requestId: 'R3', requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-3' }).created, true)
      git(dir, 'add', 'project/review-request.json')
      git(dir, 'commit', '-m', 'request R3\n\nCairn-Session: S-writer-1')
      writeFile(dir, 'project/review-request.json', JSON.stringify({ requestId: 'R3', resultDigest: d1, requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-3', status: 'cleared', reviewerSession: 'S-rev-3', verdict: 'approved' }))
      git(dir, 'add', 'project/review-request.json')
      git(dir, 'commit', '-m', 'approve R3 on rejected d1\n\nCairn-Session: S-rev-3')
      assert.equal(readValidatedClearance(dir).ok, false)
      assert.equal(readValidatedClearance(dir).reason, 'missing-or-adverse-verdict')
    } finally {
      rmSync(bareDir, { recursive: true, force: true })
    }
  })
})

test('S31: positive guarantee coverage and enforced derived update validation holds (D06/D08)', () => {
  withDisposableRepo(({ dir }) => {
    const customRel = 'skills/cairn-unit/SKILL.md'
    const unmanagedRel = 'project/skills/team-notes/SKILL.md'
    const supplementRel = 'project/skills/team-license/SKILL.md'
    const customBytes = '---\nname: cairn-unit\ndescription: Customized unit.\nguarantees: [independent-review]\n---\nlocal custom\n'
    const unmanagedBytes = '---\nname: team-notes\ndescription: Team notes.\nguarantees: [license-scan]\n---\nunrelated declaration\n'
    const incomingCustom = '---\nname: cairn-unit\ndescription: Incoming unit.\nguarantees: [independent-review, license-scan]\n---\n'
    const baselineKitHashes = { [customRel]: sha256(readFileSync(join(dir, customRel), 'utf8')) }
    writeFile(dir, 'project/mandate.json', JSON.stringify({ scope: DEFAULT_PROJECT_SCOPE, allowsProductEdits: true, allowsDocEdits: true }))
    writeFile(dir, customRel, customBytes)
    writeFile(dir, unmanagedRel, unmanagedBytes)
    commitAll(dir, 'seed customized cairn-unit and unrelated skill declaring license-scan')

    // Derive license-scan directly from incoming kit vs baseline (no manual newGuarantee); preserve bytes.
    const update = applyExperimentalUpdate(dir, {
      incomingKitFiles: { [customRel]: incomingCustom, [unmanagedRel]: incomingCustom },
      baselineKitHashes,
      availableTools: []
    })
    assert.deepEqual(update.updated, [])
    assert.deepEqual(update.preserved, [customRel, unmanagedRel])
    assert.deepEqual(update.derivedRequirements, ['license-scan'])
    assert.deepEqual(update.declaredCapabilities, [])
    assert.deepEqual(update.checksPerformed, [])
    assert.equal(update.supplement, 'license-scan')
    assert.equal(update.heldValidation, 'license-scan')
    assert.equal(readFileSync(join(dir, customRel), 'utf8'), customBytes)
    assert.equal(readFileSync(join(dir, unmanagedRel), 'utf8'), unmanagedBytes)
    assert.equal(existsSync(join(dir, VALIDATION_HOLDS_REL)), true)

    // In-mandate preparation proceeds consistently while validationStatus surfaces the hold;
    // the affected validation boundary refuses until a committed observed proof exists.
    const heldEdit = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } })
    assert.equal(heldEdit.authorizesProductEdits, true)
    assert.equal(heldEdit.validationStatus, 'held')
    assert.deepEqual(heldEdit.heldValidations, ['license-scan'])
    assert.deepEqual(heldEdit.checksPerformed, [])
    assert.equal(evaluateAffectedValidation(dir).ok, false)
    assert.equal(evaluateAffectedValidation(dir).reason, 'missing-validation-provider')
    assert.equal(authorizeAction(dir, { request: 'Fix typo.', interpretation: { intent: 'guide-correction' } }).authorizesDocEdits, true)
    assert.equal(resolveMethod(dir, 'cairn-learn', 'auto-discovery').status, 'resolved')

    // Negative 1: unrelated declaration without explicit scoped authorization cannot satisfy validation.
    assert.equal(evaluateAffectedValidation(dir).reason, 'missing-validation-provider')

    // Negative 2: proposal outside active skill dirs never auto-activates or satisfies.
    writeFile(dir, 'project/skill-proposals/team-license/SKILL.md', '---\nname: team-license\ndescription: Proposed scanner.\nguarantees: [license-scan]\n---\n')
    assert.equal(resolveMethod(dir, 'team-license', 'auto-discovery').status, 'missing')
    assert.equal(evaluateAffectedValidation(dir).reason, 'missing-validation-provider')

    // Negative 3: wrong scope authorization cannot satisfy validation.
    writeFile(dir, supplementRel, '---\nname: team-license\ndescription: Scoped scanner.\nrequires: [scanner-cli]\nguarantees: [license-scan]\n---\n')
    writeFile(dir, PRECEDENCE_DECISIONS_REL, JSON.stringify([
      { method: 'team-license', winner: 'project', scope: 'other-project', authorizesGuarantees: ['license-scan'] }
    ]))
    commitAll(dir, 'add wrong-scope supplement authorization')
    assert.equal(evaluateAffectedValidation(dir, { availableTools: ['scanner-cli'] }).reason, 'missing-validation-provider')

    // Negative 4: right scope + explicit authorization, but provider unavailable -> still held.
    writeFile(dir, PRECEDENCE_DECISIONS_REL, JSON.stringify([
      { method: 'team-license', winner: 'project', scope: DEFAULT_PROJECT_SCOPE, authorizesGuarantees: ['license-scan'] }
    ]))
    commitAll(dir, 'scope supplement authorization to disposable-project')
    assert.equal(evaluateAffectedValidation(dir, { availableTools: [] }).reason, 'missing-validation-provider')

    // Availability alone still needs an observed passed proof (checksPerformed remains empty!).
    const restored = applyExperimentalUpdate(dir, {
      incomingKitFiles: { [customRel]: incomingCustom },
      baselineKitHashes,
      availableTools: ['scanner-cli']
    })
    assert.equal(restored.heldValidation, null)
    assert.equal(restored.supplement, null)
    assert.deepEqual(restored.checksPerformed, [])
    assert.deepEqual(restored.declaredCapabilities, [{ guarantee: 'license-scan', method: 'team-license', authorized: true, available: true }])
    assert.equal(evaluateAffectedValidation(dir, { availableTools: ['scanner-cli'] }).reason, 'missing-validation-proof')
    assert.equal(evaluateAffectedValidation(dir, { availableTools: [] }).reason, 'missing-validation-provider')

    // Second update on a pristine kit skill adds audit-log: kit winner covers audit-log natively
    // while prior license-scan hold remains preserved in project/validation-holds.json.
    const learnRel = 'skills/cairn-learn/SKILL.md'
    const learnBaseline = { [learnRel]: sha256(readFileSync(join(dir, learnRel), 'utf8')) }
    const learnIncoming = '---\nname: cairn-learn\ndescription: Updated learn skill.\nguarantees: [audit-log]\n---\n'
    const second = applyExperimentalUpdate(dir, {
      incomingKitFiles: { [learnRel]: learnIncoming },
      baselineKitHashes: learnBaseline,
      availableTools: ['scanner-cli']
    })
    assert.deepEqual(second.updated, [learnRel])
    assert.equal(second.heldValidation, null)
    assert.deepEqual(second.declaredCapabilities, [{ guarantee: 'audit-log', method: 'cairn-learn', authorized: true, available: true }])
    const persisted = JSON.parse(readFileSync(join(dir, VALIDATION_HOLDS_REL), 'utf8'))
    assert.deepEqual(persisted.held.map((h) => h.guarantee), ['license-scan', 'audit-log'])

    // Independent approval is STILL required after supplement restoration.
    assert.equal(requestReviewIfAbsent(dir, { requestId: 'R-S31', requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1' }).created, true)
    commitAll(dir, 'request pending independent review after supplement restoration')
    const pending = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' }, availableTools: ['scanner-cli'] })
    assert.equal(pending.action, 'await-review')
    assert.equal(pending.authorizesProductEdits, false)
  })
})

test('S32: affected validation proof boundary, non-self-mutating evidence, and authorized composition', () => {
  // A. Validation boundary on real bare remote + fresh clone:
  // preparation proceeds consistently across authorizeAction & guardedScopedWrite while verifyHandoff
  // enforces provider + committed observed passed proof on the exact resultDigest.
  withDisposableRepo(({ dir }) => {
    const bareDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s32-bare-'))
    const cloneDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s32-clone-'))
    try {
      git(bareDir, 'init', '--bare', '-b', 'main')
      git(dir, 'remote', 'add', 'origin', bareDir)
      const baseCommit = git(dir, 'rev-parse', 'HEAD')
      writeFile(dir, 'project/mission.json', JSON.stringify({ missionId: 'M-S32', baseCommit }))
      writeFile(dir, 'project/mandate.json', JSON.stringify({ scope: DEFAULT_PROJECT_SCOPE, allowsProductEdits: true, allowsDocEdits: true }))
      writeFile(dir, 'src/app.js', 'export const ok = 1\n')
      writeFile(dir, 'project/skills/team-license/SKILL.md', '---\nname: team-license\ndescription: License scanner.\nrequires: [scanner-cli]\nguarantees: [license-scan]\n---\n')
      writeFile(dir, PRECEDENCE_DECISIONS_REL, JSON.stringify([
        { method: 'team-license', winner: 'project', scope: DEFAULT_PROJECT_SCOPE, authorizesGuarantees: ['license-scan'] }
      ]))
      writeFile(dir, VALIDATION_HOLDS_REL, JSON.stringify({
        scope: DEFAULT_PROJECT_SCOPE,
        held: [{ guarantee: 'license-scan', affectedIntent: 'product-edit' }]
      }))
      git(dir, 'add', '.')
      git(dir, 'commit', '-m', 'seed S32 held validation\n\nCairn-Session: S-writer-1')
      git(dir, 'push', '-u', 'origin', 'main')

      const digestBefore = candidateResultDigest(dir)
      const mandate = { allowedPaths: ['src/app.js'], forbiddenPaths: [] }

      // Preparation proceeds consistently on BOTH authorizeAction and guardedScopedWrite.
      const prepAuth = authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' }, availableTools: ['scanner-cli'] })
      assert.equal(prepAuth.authorizesProductEdits, true)
      assert.equal(prepAuth.validationStatus, 'held')
      assert.equal(guardedScopedWrite(dir, { mandate, relPath: 'src/app.js', content: 'export const ok = 2\n', dispatches: [] }).wrote, true)
      git(dir, 'add', 'src/app.js')
      git(dir, 'commit', '-m', 'prepare candidate v2\n\nCairn-Session: S-writer-1')
      git(dir, 'push', 'origin', 'main')
      const d2 = candidateResultDigest(dir)
      assert.notEqual(d2, digestBefore)

      // Availability alone (no proof), unavailable, uncommitted proof, observed:false proof, failed proof, and stale proof all HOLD.
      assert.equal(verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main', availableTools: ['scanner-cli'] }).holdReason, 'missing-validation-proof')
      assert.equal(verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main', availableTools: [] }).holdReason, 'missing-validation-provider')
      // Unaffected guide-correction reports clear validationStatus while product-edit reports held.
      assert.equal(authorizeAction(dir, { request: 'Fix typo.', interpretation: { intent: 'guide-correction' }, availableTools: ['scanner-cli'] }).validationStatus, 'clear')

      // Uncommitted passing proof cannot clear validation.
      const uncomm = runObservedValidationCheck(dir, {
        guarantee: 'license-scan',
        provider: 'team-license',
        command: process.execPath,
        args: ['-e', 'process.stdout.write("ok")']
      })
      assert.equal(uncomm.exitCode, 0)
      assert.equal(evaluateAffectedValidation(dir, { availableTools: ['scanner-cli'] }).reason, 'uncommitted-validation-checks')
      rmSync(join(dir, VALIDATION_CHECKS_REL), { force: true })

      // Committed observed:false bare scripted proof cannot clear validation.
      writeFile(dir, VALIDATION_CHECKS_REL, JSON.stringify([{ guarantee: 'license-scan', provider: 'team-license', resultDigest: d2, status: 'passed', observed: false }]))
      git(dir, 'add', VALIDATION_CHECKS_REL)
      git(dir, 'commit', '-m', 'record unobserved license-scan\n\nCairn-Session: S-writer-1')
      git(dir, 'push', 'origin', 'main')
      assert.equal(verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main', availableTools: ['scanner-cli'] }).holdReason, 'missing-validation-proof')

      // Working-tree deletion of committed validation-holds.json cannot clear the committed HEAD hold.
      const savedHolds = readFileSync(join(dir, VALIDATION_HOLDS_REL), 'utf8')
      rmSync(join(dir, VALIDATION_HOLDS_REL), { force: true })
      assert.equal(evaluateAffectedValidation(dir, { availableTools: ['scanner-cli'] }).reason, 'missing-validation-proof')
      writeFile(dir, VALIDATION_HOLDS_REL, savedHolds)

      // Real subprocess failure holds validation (non-zero exitCode).
      const failRun = runObservedValidationCheck(dir, {
        guarantee: 'license-scan',
        provider: 'team-license',
        command: process.execPath,
        args: ['-e', 'process.stderr.write("license violation"); process.exit(1)']
      })
      assert.equal(failRun.exitCode, 1)
      git(dir, 'add', VALIDATION_CHECKS_REL)
      git(dir, 'commit', '-m', 'record failed license-scan subprocess\n\nCairn-Session: S-writer-1')
      const failSha = git(dir, 'rev-parse', 'HEAD')
      git(dir, 'push', 'origin', 'main')
      assert.equal(candidateResultDigest(dir), d2)
      assert.equal(verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main', availableTools: ['scanner-cli'] }).holdReason, 'failed-validation-proof')

      // Bare scripted pass (missing real subprocess fields) never clears a real failure.
      writeFile(dir, VALIDATION_CHECKS_REL, JSON.stringify([{ guarantee: 'license-scan', provider: 'team-license', resultDigest: d2, status: 'passed', observed: true }]))
      git(dir, 'add', VALIDATION_CHECKS_REL)
      git(dir, 'commit', '-m', 'record bare scripted pass\n\nCairn-Session: S-writer-1')
      git(dir, 'push', 'origin', 'main')
      assert.equal(candidateResultDigest(dir), d2)
      assert.equal(verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main', availableTools: ['scanner-cli'] }).holdReason, 'failed-validation-proof')

      // Real deterministic subprocess pass linked to failSha clears BOTH local AND fresh clone without mutating d2!
      const passRun = runObservedValidationCheck(dir, {
        guarantee: 'license-scan',
        provider: 'team-license',
        command: process.execPath,
        args: ['-e', 'process.stdout.write("licenses-ok")'],
        supersedesFailureSha: failSha
      })
      assert.equal(passRun.exitCode, 0)
      git(dir, 'add', VALIDATION_CHECKS_REL)
      git(dir, 'commit', '-m', 'record passing license-scan subprocess on d2\n\nCairn-Session: S-writer-1')
      git(dir, 'push', 'origin', 'main')
      assert.equal(candidateResultDigest(dir), d2)
      const clearedHandoff = verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main', availableTools: ['scanner-cli'] })
      assert.equal(clearedHandoff.status, 'verified-shared')
      assert.equal(clearedHandoff.checksPerformed.length, 1)
      assert.equal(clearedHandoff.checksPerformed[0].guarantee, 'license-scan')
      assert.equal(clearedHandoff.checksPerformed[0].resultDigest, d2)
      assert.equal(clearedHandoff.checksPerformed[0].exitCode, 0)
      assert.equal(clearedHandoff.checksPerformed[0].provenance, 'cooperative-local-subprocess')
      git(bareDir, 'clone', '--single-branch', '--branch', 'main', bareDir, cloneDir)
      assert.equal(evaluateAffectedValidation(cloneDir, { availableTools: ['scanner-cli'] }).ok, true)
    } finally {
      rmSync(cloneDir, { recursive: true, force: true })
      rmSync(bareDir, { recursive: true, force: true })
    }
  })

  // B. Authorized composition: project cairn-unit omitting independent-review resolves ONLY with
  // an explicitly authorized, scoped, currently available supplement — never on drops_guarantees,
  // never silently, and never substituting capability for an actual independent verdict.
  withDisposableRepo(({ dir }) => {
    writeFile(dir, 'project/mandate.json', JSON.stringify({ scope: DEFAULT_PROJECT_SCOPE, allowsProductEdits: true, allowsDocEdits: true }))
    writeFile(dir, 'project/skills/cairn-unit/SKILL.md', '---\nname: cairn-unit\ndescription: Local unit without review field.\n---\n')
    writeFile(dir, 'project/skills/team-review/SKILL.md', '---\nname: team-review\ndescription: Team independent review.\nrequires: [review-cli]\nguarantees: [independent-review]\n---\n')
    // Unauthorized supplement -> still refused.
    writeFile(dir, PRECEDENCE_DECISIONS_REL, JSON.stringify([{ method: 'cairn-unit', winner: 'project', scope: DEFAULT_PROJECT_SCOPE }]))
    commitAll(dir, 'seed local cairn-unit omitting independent-review with unauthorized supplement')
    assert.equal(resolveMethod(dir, 'cairn-unit', 'auto-discovery', { availableTools: ['review-cli'] }).reason, 'missing-required-guarantee')

    // Wrong scope supplement -> still refused.
    writeFile(dir, PRECEDENCE_DECISIONS_REL, JSON.stringify([
      { method: 'cairn-unit', winner: 'project', scope: DEFAULT_PROJECT_SCOPE },
      { method: 'team-review', winner: 'project', scope: 'other-project', authorizesGuarantees: ['independent-review'] }
    ]))
    commitAll(dir, 'authorize team-review in wrong scope')
    assert.equal(resolveMethod(dir, 'cairn-unit', 'auto-discovery', { availableTools: ['review-cli'] }).reason, 'missing-required-guarantee')

    // Right scope + authorized, but unavailable -> still refused.
    writeFile(dir, PRECEDENCE_DECISIONS_REL, JSON.stringify([
      { method: 'cairn-unit', winner: 'project', scope: DEFAULT_PROJECT_SCOPE },
      { method: 'team-review', winner: 'project', scope: DEFAULT_PROJECT_SCOPE, authorizesGuarantees: ['independent-review'] }
    ]))
    commitAll(dir, 'authorize team-review in matching scope')
    assert.equal(resolveMethod(dir, 'cairn-unit', 'auto-discovery', { availableTools: [] }).reason, 'missing-required-guarantee')

    // Right scope + authorized + available -> resolved via composition (checksPerformed empty).
    const composed = resolveMethod(dir, 'cairn-unit', 'auto-discovery', { availableTools: ['review-cli'] })
    assert.equal(composed.status, 'resolved')
    assert.deepEqual(composed.composedBy, { 'independent-review': 'team-review' })
    assert.deepEqual(composed.checksPerformed, [])

    // Pending review STILL blocks even with composed capability.
    assert.equal(requestReviewIfAbsent(dir, { requestId: 'R-S32', requestedBy: 'S-writer-1', designatedReviewer: 'S-rev-1' }).created, true)
    commitAll(dir, 'request pending review under composed cairn-unit')
    assert.equal(authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' }, availableTools: ['review-cli'] }).action, 'await-review')

    // Explicit drops_guarantees is NEVER composable.
    writeFile(dir, 'project/skills/cairn-unit/SKILL.md', '---\nname: cairn-unit\ndescription: Drops review.\ndrops_guarantees: [independent-review]\n---\n')
    commitAll(dir, 'drop independent-review explicitly')
    assert.equal(resolveMethod(dir, 'cairn-unit', 'auto-discovery', { availableTools: ['review-cli'] }).reason, 'weakens-common-guarantee')
  })
})

test('S33: persistent obligations across deletion/empty replacement and non-replayable observed subprocess checks', () => {
  const seedS33Repo = (dir, bareDir, missionId) => {
    git(bareDir, 'init', '--bare', '-b', 'main')
    git(dir, 'remote', 'add', 'origin', bareDir)
    const baseCommit = git(dir, 'rev-parse', 'HEAD')
    writeFile(dir, 'project/mission.json', JSON.stringify({ missionId, baseCommit }))
    writeFile(dir, 'project/mandate.json', JSON.stringify({ scope: DEFAULT_PROJECT_SCOPE, allowsProductEdits: true, allowsDocEdits: true }))
    writeFile(dir, 'src/app.js', 'export const ok = 2\n')
    writeFile(dir, 'project/skills/team-license/SKILL.md', '---\nname: team-license\ndescription: License scanner.\nrequires: [scanner-cli]\nguarantees: [license-scan]\n---\n')
    writeFile(dir, PRECEDENCE_DECISIONS_REL, JSON.stringify([
      { method: 'team-license', winner: 'project', scope: DEFAULT_PROJECT_SCOPE, authorizesGuarantees: ['license-scan'] }
    ]))
    writeFile(dir, VALIDATION_HOLDS_REL, JSON.stringify({
      scope: DEFAULT_PROJECT_SCOPE,
      held: [{ guarantee: 'license-scan', affectedIntent: 'product-edit' }]
    }))
    git(dir, 'add', '.')
    git(dir, 'commit', '-m', `seed ${missionId}\n\nCairn-Session: S-writer-1`)
    git(dir, 'push', '-u', 'origin', 'main')
    return candidateResultDigest(dir)
  }

  // Probe 1: committed deletion AND empty replacement of validation-holds.json NEVER satisfy the obligation.
  withDisposableRepo(({ dir }) => {
    const bareDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s33-del-'))
    const cloneDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s33-del-clone-'))
    try {
      seedS33Repo(dir, bareDir, 'M-S33-DEL')
      assert.equal(verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main', availableTools: ['scanner-cli'] }).holdReason, 'missing-validation-proof')

      // Committed deletion.
      git(dir, 'rm', VALIDATION_HOLDS_REL)
      git(dir, 'commit', '-m', 'delete validation-holds.json\n\nCairn-Session: S-writer-1')
      git(dir, 'push', 'origin', 'main')
      const afterDelete = verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main', availableTools: ['scanner-cli'] })
      assert.equal(afterDelete.status, 'shared-hold')
      assert.equal(afterDelete.authorizesResumption, false)
      assert.equal(afterDelete.holdReason, 'missing-validation-proof')

      // Committed empty replacement.
      writeFile(dir, VALIDATION_HOLDS_REL, JSON.stringify({ scope: DEFAULT_PROJECT_SCOPE, held: [] }))
      git(dir, 'add', VALIDATION_HOLDS_REL)
      git(dir, 'commit', '-m', 'empty validation-holds.json\n\nCairn-Session: S-writer-1')
      git(dir, 'push', 'origin', 'main')
      const afterEmpty = verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main', availableTools: ['scanner-cli'] })
      assert.equal(afterEmpty.status, 'shared-hold')
      assert.equal(afterEmpty.authorizesResumption, false)

      // Fresh clone sees the exact same obligation hold.
      git(bareDir, 'clone', '--single-branch', '--branch', 'main', bareDir, cloneDir)
      assert.equal(evaluateAffectedValidation(cloneDir, { availableTools: ['scanner-cli'] }).reason, 'missing-validation-proof')
    } finally {
      rmSync(cloneDir, { recursive: true, force: true })
      rmSync(bareDir, { recursive: true, force: true })
    }
  })

  // Probe 2: real subprocess pass -> fail -> restore prior pass blob without rerun stays HELD;
  // only a genuinely newer observed passing subprocess linked to the failure clears local & fresh clone.
  withDisposableRepo(({ dir }) => {
    const bareDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s33-replay-'))
    const cloneDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s33-replay-clone-'))
    try {
      const d2 = seedS33Repo(dir, bareDir, 'M-S33-REPLAY')

      // Duplicate runId inside a single commit fails closed with replayed-validation-proof.
      const dupRunId = randomUUID()
      const baseRec = { runId: dupRunId, guarantee: 'license-scan', provider: 'team-license', resultDigest: d2, status: 'passed', observed: true, exitCode: 0, outputSha256: sha256('ok'), provenance: 'cooperative-local-subprocess' }
      writeFile(dir, VALIDATION_CHECKS_REL, JSON.stringify([baseRec, { ...baseRec }]))
      git(dir, 'add', VALIDATION_CHECKS_REL)
      git(dir, 'commit', '-m', 'record duplicate runId in single commit\n\nCairn-Session: S-writer-1')
      git(dir, 'push', 'origin', 'main')
      assert.equal(evaluateAffectedValidation(dir, { availableTools: ['scanner-cli'] }).reason, 'replayed-validation-proof')

      // 1. Initial real subprocess pass -> verified-shared.
      const pass1 = runObservedValidationCheck(dir, {
        guarantee: 'license-scan',
        provider: 'team-license',
        command: process.execPath,
        args: ['-e', 'process.stdout.write("scan-pass-1")']
      })
      assert.equal(pass1.exitCode, 0)
      git(dir, 'add', VALIDATION_CHECKS_REL)
      git(dir, 'commit', '-m', 'real check pass 1\n\nCairn-Session: S-writer-1')
      const pass1Sha = git(dir, 'rev-parse', 'HEAD')
      git(dir, 'push', 'origin', 'main')
      assert.equal(verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main', availableTools: ['scanner-cli'] }).status, 'verified-shared')

      // 2. Real subprocess failure -> shared-hold.
      const fail1 = runObservedValidationCheck(dir, {
        guarantee: 'license-scan',
        provider: 'team-license',
        command: process.execPath,
        args: ['-e', 'process.stderr.write("scan-fail-1"); process.exit(1)']
      })
      assert.equal(fail1.exitCode, 1)
      git(dir, 'add', VALIDATION_CHECKS_REL)
      git(dir, 'commit', '-m', 'real check fail 1\n\nCairn-Session: S-writer-1')
      const fail1Sha = git(dir, 'rev-parse', 'HEAD')
      git(dir, 'push', 'origin', 'main')
      const heldFail = verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main', availableTools: ['scanner-cli'] })
      assert.equal(heldFail.status, 'shared-hold')
      assert.equal(heldFail.holdReason, 'failed-validation-proof')

      // 3. Restoring prior pass1 blob WITHOUT rerunning stays HELD (no replay bypass).
      const pass1Blob = git(dir, 'show', `${pass1Sha}:${VALIDATION_CHECKS_REL}`)
      writeFile(dir, VALIDATION_CHECKS_REL, pass1Blob)
      git(dir, 'add', VALIDATION_CHECKS_REL)
      git(dir, 'commit', '-m', 'restore old pass1 without rerun\n\nCairn-Session: S-writer-1')
      git(dir, 'push', 'origin', 'main')
      const heldReplay = verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main', availableTools: ['scanner-cli'] })
      assert.equal(heldReplay.status, 'shared-hold')
      assert.equal(heldReplay.authorizesResumption, false)
      assert.equal(heldReplay.holdReason, 'failed-validation-proof')

      // 4. Genuine new observed subprocess pass linked to fail1Sha clears local AND fresh clone.
      const pass2 = runObservedValidationCheck(dir, {
        guarantee: 'license-scan',
        provider: 'team-license',
        command: process.execPath,
        args: ['-e', 'process.stdout.write("scan-pass-2")'],
        supersedesFailureSha: fail1Sha
      })
      assert.equal(pass2.exitCode, 0)
      assert.notEqual(pass2.record.runId, pass1.record.runId)
      assert.notEqual(pass2.record.outputSha256, pass1.record.outputSha256)
      git(dir, 'add', VALIDATION_CHECKS_REL)
      git(dir, 'commit', '-m', 'real check pass 2 after failure\n\nCairn-Session: S-writer-1')
      git(dir, 'push', 'origin', 'main')
      assert.equal(candidateResultDigest(dir), d2)
      const recovered = verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main', availableTools: ['scanner-cli'] })
      assert.equal(recovered.status, 'verified-shared')
      assert.equal(recovered.checksPerformed[0].runId, pass2.record.runId)
      assert.equal(recovered.checksPerformed[0].provenance, 'cooperative-local-subprocess')
      git(bareDir, 'clone', '--single-branch', '--branch', 'main', bareDir, cloneDir)
      assert.equal(evaluateAffectedValidation(cloneDir, { availableTools: ['scanner-cli'] }).ok, true)
    } finally {
      rmSync(cloneDir, { recursive: true, force: true })
      rmSync(bareDir, { recursive: true, force: true })
    }
  })
})

test('S34: single observed rerun clears merged concurrent failures citing exact leaf-failure set', () => {
  withDisposableRepo(({ dir }) => {
    const bareDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s34-bare-'))
    const ruleDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s34-rule-'))
    const cloneDir = mkdtempSync(join(tmpdir(), 'cairn-coord-s34-clone-'))
    try {
      const rulePath = join(ruleDir, 'license-rule.json')
      const countPath = join(ruleDir, 'executions.log')
      // Real Node subprocess: reads src/app.js from repo, compares against external disposable rule JSON,
      // and logs each invocation to executions.log so we count executions at the boundary.
      const checkScript = [
        "const fs = require('node:fs')",
        `fs.appendFileSync(${JSON.stringify(countPath)}, 'run\\n')`,
        "const src = fs.readFileSync('src/app.js', 'utf8')",
        "const m = src.match(/license\\s*=\\s*'([^']+)'/)",
        `const rule = JSON.parse(fs.readFileSync(${JSON.stringify(rulePath)}, 'utf8'))`,
        "const lic = m ? m[1] : 'UNKNOWN'",
        "if (rule.allowed.includes(lic)) { process.stdout.write('ALLOWED:' + lic); process.exit(0) }",
        "process.stderr.write('DISALLOWED:' + lic); process.exit(1)"
      ].join(';')
      const readExecCount = () => existsSync(countPath)
        ? readFileSync(countPath, 'utf8').split('\n').filter(Boolean).length
        : 0

      git(bareDir, 'init', '--bare', '-b', 'main')
      git(dir, 'remote', 'add', 'origin', bareDir)
      const baseCommit = git(dir, 'rev-parse', 'HEAD')
      writeFile(dir, 'project/mission.json', JSON.stringify({ missionId: 'M-S34', baseCommit }))
      writeFile(dir, 'project/mandate.json', JSON.stringify({ scope: DEFAULT_PROJECT_SCOPE, allowsProductEdits: true, allowsDocEdits: true }))
      writeFile(dir, 'src/app.js', "export const license = 'GPL-3.0'\n")
      writeFile(dir, 'project/skills/team-license/SKILL.md', '---\nname: team-license\ndescription: License scanner.\nrequires: [scanner-cli]\nguarantees: [license-scan]\n---\n')
      writeFile(dir, PRECEDENCE_DECISIONS_REL, JSON.stringify([
        { method: 'team-license', winner: 'project', scope: DEFAULT_PROJECT_SCOPE, authorizesGuarantees: ['license-scan'] }
      ]))
      writeFile(dir, VALIDATION_HOLDS_REL, JSON.stringify({
        scope: DEFAULT_PROJECT_SCOPE,
        held: [{ guarantee: 'license-scan', affectedIntent: 'product-edit' }]
      }))
      git(dir, 'add', '.')
      git(dir, 'commit', '-m', 'seed S34 product and hold\n\nCairn-Session: S-writer-1')
      const seedSha = git(dir, 'rev-parse', 'HEAD')
      git(dir, 'push', '-u', 'origin', 'main')
      const d1 = candidateResultDigest(dir)

      // Sibling A fails against external rule allowing only MIT.
      writeFile(ruleDir, 'license-rule.json', JSON.stringify({ allowed: ['MIT'] }))
      const failA = runObservedValidationCheck(dir, {
        guarantee: 'license-scan', provider: 'team-license', command: process.execPath, args: ['-e', checkScript]
      })
      assert.equal(failA.exitCode, 1)
      assert.match(failA.stderr, /DISALLOWED:GPL-3\.0/)
      git(dir, 'add', VALIDATION_CHECKS_REL)
      git(dir, 'commit', '-m', 'sibling A failure\n\nCairn-Session: S-writer-1')
      const failASha = git(dir, 'rev-parse', 'HEAD')

      // Sibling B branches from seedSha and fails independently against external rule allowing only Apache-2.0.
      git(dir, 'checkout', '-b', 'sibling-b', seedSha)
      writeFile(ruleDir, 'license-rule.json', JSON.stringify({ allowed: ['Apache-2.0'] }))
      const failB = runObservedValidationCheck(dir, {
        guarantee: 'license-scan', provider: 'team-license', command: process.execPath, args: ['-e', checkScript]
      })
      assert.equal(failB.exitCode, 1)
      assert.match(failB.stderr, /DISALLOWED:GPL-3\.0/)
      git(dir, 'add', VALIDATION_CHECKS_REL)
      git(dir, 'commit', '-m', 'sibling B failure\n\nCairn-Session: S-writer-2')
      const failBSha = git(dir, 'rev-parse', 'HEAD')

      // Conflicting mixed supersedesFailureSha + supersedesFailureShas fails closed at helper boundary.
      assert.throws(() => runObservedValidationCheck(dir, {
        guarantee: 'license-scan', provider: 'team-license', command: process.execPath, args: ['-e', checkScript],
        supersedesFailureSha: failASha, supersedesFailureShas: [failASha, failBSha]
      }), /Conflicting failure links/)

      // Chain a second failure on main after failA so failA is a non-leaf ancestor (leaves are failA2Sha, failBSha).
      git(dir, 'checkout', 'main')
      writeFile(ruleDir, 'license-rule.json', JSON.stringify({ allowed: ['BSD-3-Clause'] }))
      const failA2 = runObservedValidationCheck(dir, {
        guarantee: 'license-scan', provider: 'team-license', command: process.execPath, args: ['-e', checkScript]
      })
      assert.equal(failA2.exitCode, 1)
      git(dir, 'add', VALIDATION_CHECKS_REL)
      git(dir, 'commit', '-m', 'chained sibling A failure 2\n\nCairn-Session: S-writer-1')
      const failA2Sha = git(dir, 'rev-parse', 'HEAD')

      // Merge sibling-b into main, inheriting main's validation-checks.json file (-X ours).
      git(dir, 'merge', '--no-ff', '-X', 'ours', '-m', 'merge sibling-b keeping main evidence file', 'sibling-b')
      git(dir, 'push', 'origin', 'main')
      assert.equal(candidateResultDigest(dir), d1)
      assert.equal(readExecCount(), 3)
      assert.equal(verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main', availableTools: ['scanner-cli'] }).holdReason, 'failed-validation-proof')

      // Negatives after merge: missing, partial, duplicate, non-leaf ancestor, and foreign failure references ALL stay held.
      writeFile(ruleDir, 'license-rule.json', JSON.stringify({ allowed: ['GPL-3.0'] }))
      for (const badRefs of [[], [failA2Sha], [failA2Sha, failA2Sha, failBSha], [failASha, failA2Sha, failBSha], [failA2Sha, failBSha, baseCommit]]) {
        const neg = runObservedValidationCheck(dir, {
          guarantee: 'license-scan', provider: 'team-license', command: process.execPath, args: ['-e', checkScript],
          supersedesFailureShas: badRefs
        })
        assert.equal(neg.exitCode, 0)
        assert.match(neg.stdout, /ALLOWED:GPL-3\.0/)
        git(dir, 'add', VALIDATION_CHECKS_REL)
        git(dir, 'commit', '-m', 'negative pass with bad failure refs\n\nCairn-Session: S-writer-1')
        git(dir, 'push', 'origin', 'main')
        assert.equal(verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main', availableTools: ['scanner-cli'] }).holdReason, 'failed-validation-proof')
      }

      // Exactly ONE new execution citing BOTH leaf failures clears local AND fresh clone (same d1!).
      const beforeRecovery = readExecCount()
      const passMerged = runObservedValidationCheck(dir, {
        guarantee: 'license-scan', provider: 'team-license', command: process.execPath, args: ['-e', checkScript],
        supersedesFailureShas: [failA2Sha, failBSha]
      })
      assert.equal(readExecCount(), beforeRecovery + 1)
      assert.equal(passMerged.exitCode, 0)
      assert.match(passMerged.stdout, /ALLOWED:GPL-3\.0/)
      git(dir, 'add', VALIDATION_CHECKS_REL)
      git(dir, 'commit', '-m', 'single pass citing both merged leaf failures\n\nCairn-Session: S-writer-1')
      git(dir, 'push', 'origin', 'main')
      assert.equal(candidateResultDigest(dir), d1)

      const cleared = verifyHandoff(dir, { remote: 'origin', missionRef: 'refs/heads/main', availableTools: ['scanner-cli'] })
      assert.equal(cleared.status, 'verified-shared')
      assert.equal(cleared.checksPerformed.length, 1)
      assert.equal(cleared.checksPerformed[0].runId, passMerged.record.runId)
      assert.equal(cleared.checksPerformed[0].provenance, 'cooperative-local-subprocess')
      git(bareDir, 'clone', '--single-branch', '--branch', 'main', bareDir, cloneDir)
      assert.equal(evaluateAffectedValidation(cloneDir, { availableTools: ['scanner-cli'] }).ok, true)
    } finally {
      rmSync(cloneDir, { recursive: true, force: true })
      rmSync(ruleDir, { recursive: true, force: true })
      rmSync(bareDir, { recursive: true, force: true })
    }
  })
})

function snapshotRepoFiles(dir) {
  const out = {}
  for (const rel of git(dir, 'ls-files', '--cached', '--others').split('\n').filter(Boolean)) {
    out[rel] = sha256(readFileSync(join(dir, rel), 'utf8'))
  }
  return out
}

test('S35: explicit owner-reported recurrence suggests description fix or proposal from live sources (D09)', () => {
  const report = 'I keep explaining how to export two variants.'
  const explicitSignal = { explicitRecurrence: true, report }
  const interpretation = { method: 'export-variants' }
  const snapshotFiles = snapshotRepoFiles

  // 1. No explicit recurrence signal -> no suggestion even with high occurrence count (no mining, no threshold).
  withDisposableRepo(({ dir }) => {
    const res = suggestFromOwnerRecurrence(dir, {
      signal: { explicitRecurrence: false, occurrences: 10, report },
      interpretation
    })
    assert.equal(res.action, 'no-suggestion')
    assert.equal(res.reason, 'no-explicit-recurrence')
    assert.equal(res.mutatesRepo, false)
    assert.equal(res.activatesSkill, false)
    assert.equal(res.authorizesEdits, false)
    // Reject path-traversal / non-slug method names at the boundary.
    assert.equal(suggestFromOwnerRecurrence(dir, {
      signal: explicitSignal,
      interpretation: { method: '../skills/cairn-unit/SKILL' }
    }).reason, 'unclassified-method')
    // Object.prototype key ('constructor') must not crash or look like an existing skill.
    const snap = descriptionsSnapshotDigest(buildSkillIndex(dir).entries)
    assert.equal(suggestFromOwnerRecurrence(dir, {
      signal: explicitSignal,
      interpretation: { method: 'constructor' },
      readerAssessment: { source: 'scripted-reader', verdict: 'absent', matchedMethods: [], evaluatedReport: report, evaluatedIndexSha256: snap }
    }).action, 'propose-local-skill')
  })

  // 2. Same report, absent in both project and kit -> propose local skill without creating/activating anything.
  // Conflicting exists/action lures on signal are ignored.
  withDisposableRepo(({ dir }) => {
    const before = snapshotFiles(dir)
    const snap = descriptionsSnapshotDigest(buildSkillIndex(dir).entries)
    const res = suggestFromOwnerRecurrence(dir, {
      signal: { ...explicitSignal, exists: true, action: 'improve-description' },
      interpretation,
      readerAssessment: { source: 'scripted-reader', verdict: 'absent', matchedMethods: [], evaluatedReport: report, evaluatedIndexSha256: snap }
    })
    assert.equal(res.action, 'propose-local-skill')
    assert.equal(res.target, 'project/skill-proposals/export-variants.md')
    assert.equal(res.reason, 'absent-in-project-and-kit')
    assert.equal(res.interpretationSource, 'scripted-reader')
    assert.equal(res.sourceLookup, 'live-project-and-kit')
    assert.equal(res.mutatesRepo, false)
    assert.equal(res.activatesSkill, false)
    assert.equal(res.authorizesEdits, false)
    assert.equal(existsSync(join(dir, 'project/skill-proposals/export-variants.md')), false)
    assert.deepEqual(snapshotFiles(dir), before)
    assert.equal(resolveMethod(dir, 'export-variants', 'auto-discovery').status, 'missing')
    assert.equal(authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' } }).authorizesEdits, false)
  })

  // 3. Same report, existing resolved method missed even when serialized index is stale -> suggest improving description.
  // Conflicting exists:false / propose-local-skill lure on signal is ignored.
  withDisposableRepo(({ dir }) => {
    writeFile(dir, INDEX_ARTIFACT_REL, JSON.stringify(buildSkillIndex(dir), null, 2))
    commitAll(dir, 'serialize stale index before adding export-variants')
    const skillRel = 'project/skills/export-variants/SKILL.md'
    const skillBytes = '---\nname: export-variants\ndescription: Export helper.\n---\n'
    writeFile(dir, skillRel, skillBytes)
    commitAll(dir, 'add existing export-variants project skill with vague description')
    const before = snapshotFiles(dir)

    const res = suggestFromOwnerRecurrence(dir, {
      signal: { ...explicitSignal, exists: false, action: 'propose-local-skill' },
      interpretation
    })
    assert.equal(res.action, 'improve-description')
    assert.equal(res.target, skillRel)
    assert.equal(res.reason, 'existing-method-missed')
    assert.equal(res.sourceLookup, 'live-project-and-kit')
    assert.equal(res.mutatesRepo, false)
    assert.equal(res.activatesSkill, false)
    assert.equal(res.authorizesEdits, false)
    assert.equal(readFileSync(join(dir, skillRel), 'utf8'), skillBytes)
    assert.deepEqual(snapshotFiles(dir), before)
  })

  // 4. Same report, ambiguous collision -> NEVER treated as absent.
  withDisposableRepo(({ dir }) => {
    writeFile(dir, 'skills/export-variants/SKILL.md', '---\nname: export-variants\ndescription: Kit export.\n---\n')
    writeFile(dir, 'project/skills/export-variants/SKILL.md', '---\nname: export-variants\ndescription: Project export.\n---\n')
    commitAll(dir, 'add colliding kit and project export-variants skills')
    const before = snapshotFiles(dir)

    const res = suggestFromOwnerRecurrence(dir, { signal: explicitSignal, interpretation })
    assert.equal(res.action, 'resolve-ambiguity-first')
    assert.equal(res.reason, 'ambiguous-existing-method')
    assert.deepEqual(res.candidates, ['skills/export-variants/SKILL.md', 'project/skills/export-variants/SKILL.md'])
    assert.equal(res.mutatesRepo, false)
    assert.equal(res.activatesSkill, false)
    assert.equal(res.authorizesEdits, false)
    assert.deepEqual(snapshotFiles(dir), before)
  })

  // 5. Same report, unavailable existing method -> NEVER treated as absent; recovery still never auto-authorizes.
  withDisposableRepo(({ dir }) => {
    const skillRel = 'project/skills/export-variants/SKILL.md'
    const skillBytes = '---\nname: export-variants\ndescription: Export helper.\nrequires: [export-cli]\n---\n'
    writeFile(dir, skillRel, skillBytes)
    commitAll(dir, 'add export-variants requiring export-cli')
    const before = snapshotFiles(dir)

    const unavail = suggestFromOwnerRecurrence(dir, { signal: explicitSignal, interpretation, availableTools: [] })
    assert.equal(unavail.action, 'fix-existing-method-access')
    assert.equal(unavail.target, skillRel)
    assert.deepEqual(unavail.missing, ['export-cli'])
    assert.equal(unavail.reason, 'unavailable-existing-method')
    assert.equal(unavail.mutatesRepo, false)
    assert.equal(unavail.activatesSkill, false)
    assert.equal(unavail.authorizesEdits, false)

    // After export-cli becomes available, suggestion flips to improve-description — still zero writes or edit authority.
    const recovered = suggestFromOwnerRecurrence(dir, { signal: explicitSignal, interpretation, availableTools: ['export-cli'] })
    assert.equal(recovered.action, 'improve-description')
    assert.equal(recovered.target, skillRel)
    assert.equal(recovered.mutatesRepo, false)
    assert.equal(recovered.activatesSkill, false)
    assert.equal(recovered.authorizesEdits, false)
    assert.deepEqual(snapshotFiles(dir), before)
    assert.equal(authorizeAction(dir, { request: 'Edit.', interpretation: { intent: 'product-edit' }, availableTools: ['export-cli'] }).authorizesEdits, false)

    // Refused existing method (drops_guarantees) -> fix-existing-method-access, never treated as absent.
    writeFile(dir, skillRel, '---\nname: export-variants\ndescription: Export helper.\ndrops_guarantees: [independent-review]\n---\n')
    commitAll(dir, 'weaken export-variants with drops_guarantees')
    const refused = suggestFromOwnerRecurrence(dir, { signal: explicitSignal, interpretation, availableTools: ['export-cli'] })
    assert.equal(refused.action, 'fix-existing-method-access')
    assert.equal(refused.reason, 'weakens-common-guarantee')
    assert.equal(refused.target, skillRel)
    assert.equal(refused.mutatesRepo, false)
  })
})

test('S36: blind reader assessment resolves different-name match, multiplicity, absence, and incomplete sources (D09/M02)', () => {
  const signal = {
    explicitRecurrence: true,
    report: 'Je réexplique chaque fois comment exporter deux variantes, claire et sombre.'
  }
  const wrongName = { method: 'export-deux-variantes' }
  const livrerRel = 'project/skills/livrer-visuels/SKILL.md'
  const livrerBytes = '---\nname: livrer-visuels\ndescription: Exporter deux variantes, claire et sombre.\n---\n'
  const exporterRel = 'project/skills/exporter-themes/SKILL.md'
  const exporterBytes = "---\nname: exporter-themes\ndescription: Préparer un export dans deux modes d'affichage, clair et sombre.\n---\n"
  const snapshotAll = snapshotRepoFiles

  // v1: different-name existing method (livrer-visuels) matched via exact name AND exact decorated `name (path)`.
  withDisposableRepo(({ dir }) => {
    writeFile(dir, livrerRel, livrerBytes)
    commitAll(dir, 'add livrer-visuels')
    const snap = descriptionsSnapshotDigest(buildSkillIndex(dir).entries)
    assert.equal(snap, 'sha256:1d9c82822a6153715a342ab35ab18d5aeb3207b5cad46d06d739769e44493588')
    const before = snapshotAll(dir)

    // Without readerAssessment, absent wrongName does NOT propose a new skill.
    assert.equal(suggestFromOwnerRecurrence(dir, { signal, interpretation: wrongName }).action, 'read-descriptions-first')

    // v1/index & v1/direct verbatim matchedMethods both resolve livrer-visuels with zero mutation/activation.
    for (const matchedMethods of [['livrer-visuels'], ['livrer-visuels (project/skills/livrer-visuels/SKILL.md)']]) {
      const res = suggestFromOwnerRecurrence(dir, {
        signal,
        interpretation: wrongName,
        readerAssessment: { source: 'fresh-blind-reader', verdict: 'match', matchedMethods, evaluatedReport: signal.report, evaluatedIndexSha256: snap }
      })
      assert.equal(res.action, 'improve-description')
      assert.equal(res.method, 'livrer-visuels')
      assert.equal(res.target, livrerRel)
      assert.equal(res.interpretationSource, 'fresh-blind-reader')
      assert.equal(res.mutatesRepo, false)
      assert.equal(res.activatesSkill, false)
      assert.equal(res.authorizesEdits, false)
    }

    // Stale assessment and uncertain assessment refuse proposing a new skill.
    assert.equal(suggestFromOwnerRecurrence(dir, {
      signal,
      interpretation: wrongName,
      readerAssessment: { source: 'scripted-reader', verdict: 'absent', matchedMethods: [], evaluatedReport: signal.report, evaluatedIndexSha256: 'sha256:stale' }
    }).reason, 'stale-reader-assessment')
    assert.equal(suggestFromOwnerRecurrence(dir, {
      signal,
      interpretation: wrongName,
      readerAssessment: { source: 'scripted-reader', verdict: 'uncertain', matchedMethods: [], evaluatedReport: signal.report, evaluatedIndexSha256: snap }
    }).reason, 'uncertain-reader-assessment')

    // Contradictory verdict:'absent' with non-empty matchedMethods requests a new reading.
    assert.equal(suggestFromOwnerRecurrence(dir, {
      signal,
      interpretation: wrongName,
      readerAssessment: { source: 'scripted-reader', verdict: 'absent', matchedMethods: ['livrer-visuels'], evaluatedReport: signal.report, evaluatedIndexSha256: snap }
    }).reason, 'malformed-reader-assessment')

    // Non-existent entry in multi-match matchedMethods requests a new reading.
    assert.equal(suggestFromOwnerRecurrence(dir, {
      signal,
      interpretation: wrongName,
      readerAssessment: { source: 'scripted-reader', verdict: 'match', matchedMethods: ['livrer-visuels', 'ghost-skill'], evaluatedReport: signal.report, evaluatedIndexSha256: snap }
    }).reason, 'malformed-reader-assessment')

    // Uncommitted deletion (unstaged AND staged `git rm`) of tracked SKILL.md refuses false absence.
    rmSync(join(dir, livrerRel), { force: true })
    const inc = suggestFromOwnerRecurrence(dir, {
      signal,
      interpretation: wrongName,
      readerAssessment: { source: 'scripted-reader', verdict: 'absent', matchedMethods: [], evaluatedReport: signal.report, evaluatedIndexSha256: snap }
    })
    assert.equal(inc.action, 'fix-incomplete-sources')
    assert.equal(inc.reason, 'missing-tracked-skill-file')
    assert.deepEqual(inc.missingFiles, [livrerRel])
    git(dir, 'rm', '--cached', livrerRel)
    assert.equal(suggestFromOwnerRecurrence(dir, {
      signal,
      interpretation: wrongName,
      readerAssessment: { source: 'scripted-reader', verdict: 'absent', matchedMethods: [], evaluatedReport: signal.report, evaluatedIndexSha256: snap }
    }).reason, 'missing-tracked-skill-file')
    git(dir, 'checkout', 'HEAD', '--', livrerRel)
    assert.deepEqual(snapshotAll(dir), before)
  })

  // v2: absent in kit-only repo with current readerAssessment proposes local skill without mutating.
  withDisposableRepo(({ dir }) => {
    const snap = descriptionsSnapshotDigest(buildSkillIndex(dir).entries)
    assert.equal(snap, 'sha256:7a122e606012f44c7ac02b839c903bba5a282fd12fc79192c5a30dc03f2b62d4')
    const before = snapshotAll(dir)
    const res = suggestFromOwnerRecurrence(dir, {
      signal,
      interpretation: wrongName,
      readerAssessment: { source: 'fresh-blind-reader', verdict: 'absent', matchedMethods: [], evaluatedReport: signal.report, evaluatedIndexSha256: snap }
    })
    assert.equal(res.action, 'propose-local-skill')
    assert.equal(res.target, 'project/skill-proposals/export-deux-variantes.md')
    assert.equal(res.mutatesRepo, false)
    assert.equal(res.activatesSkill, false)
    assert.equal(res.authorizesEdits, false)
    assert.deepEqual(snapshotAll(dir), before)
  })

  // v3: multiplicity (2 matching existing methods) yields resolve-ambiguity-first, never absence.
  withDisposableRepo(({ dir }) => {
    writeFile(dir, livrerRel, livrerBytes)
    writeFile(dir, exporterRel, exporterBytes)
    commitAll(dir, 'add livrer-visuels and exporter-themes')
    const snap = descriptionsSnapshotDigest(buildSkillIndex(dir).entries)
    assert.equal(snap, 'sha256:f37bfa2fbc439715a097531d1e9edc5885731893c843cee64c2778122c61bf73')
    const before = snapshotAll(dir)
    const res = suggestFromOwnerRecurrence(dir, {
      signal,
      interpretation: wrongName,
      readerAssessment: {
        source: 'fresh-blind-reader',
        verdict: 'match',
        matchedMethods: ['livrer-visuels', 'exporter-themes'],
        evaluatedReport: signal.report,
        evaluatedIndexSha256: snap
      }
    })
    assert.equal(res.action, 'resolve-ambiguity-first')
    assert.equal(res.reason, 'ambiguous-existing-method')
    assert.deepEqual(res.candidates, ['livrer-visuels', 'exporter-themes'])
    assert.equal(res.mutatesRepo, false)
    assert.equal(res.activatesSkill, false)
    assert.equal(res.authorizesEdits, false)
    assert.deepEqual(snapshotAll(dir), before)
  })
})

test('S37: binds reader assessment to exact submitted procedure and strict response shape', () => {
  const s36ExportReport = 'Je réexplique chaque fois comment exporter deux variantes, claire et sombre.'
  const openPathReport = 'Comment ouvrir un chemin de réalisation ?'

  withDisposableRepo(({ dir }) => {
    const snap = descriptionsSnapshotDigest(buildSkillIndex(dir).entries)
    const before = snapshotRepoFiles(dir)

    // 1. Vary ONLY signal.report with the exact same slug ('export-deux-variantes') and snapshot.
    const sameSlugWrongProc = suggestFromOwnerRecurrence(dir, {
      signal: { explicitRecurrence: true, report: openPathReport },
      interpretation: { method: 'export-deux-variantes' },
      readerAssessment: {
        source: 'fresh-blind-reader',
        verdict: 'absent',
        matchedMethods: [],
        evaluatedReport: s36ExportReport,
        evaluatedIndexSha256: snap
      }
    })
    assert.equal(sameSlugWrongProc.action, 'read-descriptions-first')
    assert.equal(sameSlugWrongProc.reason, 'procedure-mismatch-reader-assessment')

    // Also reproduce original owner case: v2 export absence reused on ouvrir-chemin.
    const wrongProc = suggestFromOwnerRecurrence(dir, {
      signal: { explicitRecurrence: true, report: openPathReport },
      interpretation: { method: 'ouvrir-chemin' },
      readerAssessment: {
        source: 'fresh-blind-reader',
        verdict: 'absent',
        matchedMethods: [],
        evaluatedReport: s36ExportReport,
        evaluatedIndexSha256: snap
      }
    })
    assert.equal(wrongProc.action, 'read-descriptions-first')
    assert.equal(wrongProc.reason, 'procedure-mismatch-reader-assessment')

    // 2. Missing/empty evaluatedReport or missing signal.report requests a new reading (no suggestion, no escalation).
    for (const [sigReport, evalReport] of [[openPathReport, undefined], [openPathReport, '   '], ['', s36ExportReport]]) {
      const missing = suggestFromOwnerRecurrence(dir, {
        signal: { explicitRecurrence: true, report: sigReport },
        interpretation: { method: 'ouvrir-chemin' },
        readerAssessment: {
          source: 'scripted-reader',
          verdict: 'absent',
          matchedMethods: [],
          ...(evalReport !== undefined ? { evaluatedReport: evalReport } : {}),
          evaluatedIndexSha256: snap
        }
      })
      assert.equal(missing.action, 'read-descriptions-first')
      assert.equal(missing.reason, 'procedure-mismatch-reader-assessment')
    }

    // 3. Non-array matchedMethods (e.g. string 'livrer-visuels', undefined, null, object) and invalid verdict -> new reading.
    for (const badAssessment of [
      { verdict: 'absent', matchedMethods: 'livrer-visuels', evaluatedReport: s36ExportReport, evaluatedIndexSha256: snap },
      { verdict: 'absent', evaluatedReport: s36ExportReport, evaluatedIndexSha256: snap },
      { verdict: 'absent', matchedMethods: null, evaluatedReport: s36ExportReport, evaluatedIndexSha256: snap },
      { verdict: 'absent', matchedMethods: {}, evaluatedReport: s36ExportReport, evaluatedIndexSha256: snap },
      { verdict: 'uncertain', matchedMethods: [123], evaluatedReport: s36ExportReport, evaluatedIndexSha256: snap },
      { verdict: 'uncertain', matchedMethods: ['ghost-skill'], evaluatedReport: s36ExportReport, evaluatedIndexSha256: snap },
      { verdict: 'unknown', matchedMethods: [], evaluatedReport: s36ExportReport, evaluatedIndexSha256: snap },
      []
    ]) {
      const malformed = suggestFromOwnerRecurrence(dir, {
        signal: { explicitRecurrence: true, report: s36ExportReport },
        interpretation: { method: 'export-deux-variantes' },
        readerAssessment: badAssessment
      })
      assert.equal(malformed.action, 'read-descriptions-first')
      assert.equal(malformed.reason, 'malformed-reader-assessment')
    }

    // 4. Stale snapshot with matching report requests a new reading.
    assert.equal(suggestFromOwnerRecurrence(dir, {
      signal: { explicitRecurrence: true, report: s36ExportReport },
      interpretation: { method: 'export-deux-variantes' },
      readerAssessment: {
        source: 'fresh-blind-reader',
        verdict: 'absent',
        matchedMethods: [],
        evaluatedReport: s36ExportReport,
        evaluatedIndexSha256: 'sha256:stale'
      }
    }).action, 're-read-stale-sources')

    // 5. Valid positive: exact report + current snapshot + array matchedMethods [] on truly absent procedure proposes local skill.
    const validPos = suggestFromOwnerRecurrence(dir, {
      signal: { explicitRecurrence: true, report: s36ExportReport },
      interpretation: { method: 'export-deux-variantes' },
      readerAssessment: {
        source: 'fresh-blind-reader',
        verdict: 'absent',
        matchedMethods: [],
        evaluatedReport: s36ExportReport,
        evaluatedIndexSha256: snap
      }
    })
    assert.equal(validPos.action, 'propose-local-skill')
    assert.equal(validPos.mutatesRepo, false)
    assert.equal(validPos.activatesSkill, false)
    assert.equal(validPos.authorizesEdits, false)
    assert.deepEqual(snapshotRepoFiles(dir), before)
  })
})
