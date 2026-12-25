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
function buildSkillIndex(repoDir, { availableTools = [] } = {}) {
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

  const resolutions = {}
  for (const [name, candidates] of byName.entries()) {
    if (candidates.length === 1) {
      resolutions[name] = {
        status: candidates[0].access.status === 'available' ? 'resolved' : 'unavailable',
        winner: candidates[0].access.status === 'available' ? candidates[0] : null,
        blocked: candidates[0].access.status === 'available' ? null : candidates[0],
        decisionRef: null,
        candidates
      }
      continue
    }

    const explicit = decisions.filter(
      (d) => d.method === name && typeof d.scope === 'string' && d.scope.trim().length > 0
    )
    if (explicit.length !== 1) {
      resolutions[name] = { status: 'collision', winner: null, blocked: null, decisionRef: null, candidates }
      continue
    }

    const matches = candidates.filter((c) => c.provenance.layer === explicit[0].winner)
    if (matches.length !== 1) {
      // Refuses unknown winner and same-layer duplicate ambiguity (no alphabetical winner).
      resolutions[name] = {
        status: 'collision',
        winner: null,
        blocked: null,
        decisionRef: explicit[0].decisionRef,
        candidates
      }
      continue
    }

    const match = matches[0]
    resolutions[name] = {
      status: match.access.status === 'available' ? 'resolved' : 'unavailable',
      winner: match.access.status === 'available' ? match : null,
      blocked: match.access.status === 'available' ? null : match,
      decisionRef: explicit[0].decisionRef,
      candidates
    }
  }

  return { discoveryMode: 'scripted-lookup', blindTrial: 'pending-later-unit', entries, resolutions }
}

function resolveFromIndex(index, name, surface) {
  const resolution = index.resolutions[name]
  if (!resolution) {
    return { status: 'missing', surface, discoveryMode: index.discoveryMode, winner: null }
  }
  if (resolution.status === 'collision') {
    throw new Error(`Unresolved skill collision for "${name}": explicit repo precedence required`)
  }
  if (resolution.status === 'unavailable') {
    return {
      status: 'unavailable',
      surface,
      discoveryMode: index.discoveryMode,
      winner: null,
      blocked: resolution.blocked,
      missing: resolution.blocked.access.missing
    }
  }
  return {
    status: 'resolved',
    surface,
    discoveryMode: index.discoveryMode,
    winner: resolution.winner,
    decisionRef: resolution.decisionRef
  }
}

function lookupFromRepositoryIndex(repoDir, name) {
  const serialized = JSON.parse(readFileSync(join(repoDir, INDEX_ARTIFACT_REL), 'utf8'))
  return resolveFromIndex(serialized, name, 'repository-index')
}

function lookupFromAutoDiscovery(repoDir, name, opts) {
  const liveIndex = buildSkillIndex(repoDir, opts)
  return resolveFromIndex(liveIndex, name, 'auto-discovery')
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

    // 2. Blank scope
    writeFile(dir, PRECEDENCE_DECISIONS_REL, JSON.stringify([{ method: 'cairn-unit', winner: 'project', scope: '   ' }]))
    assert.throws(() => lookupFromAutoDiscovery(dir, 'cairn-unit'), /Unresolved skill collision/)

    // 3. Duplicate conflicting decisions
    writeFile(dir, PRECEDENCE_DECISIONS_REL, JSON.stringify([
      { method: 'cairn-unit', winner: 'project', scope: 'repo' },
      { method: 'cairn-unit', winner: 'kit', scope: 'repo' }
    ]))
    assert.throws(() => lookupFromAutoDiscovery(dir, 'cairn-unit'), /Unresolved skill collision/)

    // 4. Unknown winner layer
    writeFile(dir, PRECEDENCE_DECISIONS_REL, JSON.stringify([{ method: 'cairn-unit', winner: 'personal', scope: 'repo' }]))
    assert.throws(() => lookupFromAutoDiscovery(dir, 'cairn-unit'), /Unresolved skill collision/)

    // 5. Same-layer duplicate folders declaring same name
    writeFile(
      dir,
      'project/skills/cairn-unit-alt/SKILL.md',
      '---\nname: cairn-unit\ndescription: Second colliding project skill.\n---\n'
    )
    writeFile(dir, PRECEDENCE_DECISIONS_REL, JSON.stringify([{ method: 'cairn-unit', winner: 'project', scope: 'repo' }]))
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

    // Toggle only availableTools on the same surface.
    const available = lookupFromAutoDiscovery(dir, 'cairn-unit', { availableTools: ['browser-check'] })
    assert.equal(available.status, 'resolved')
    assert.equal(available.winner.provenance.layer, 'project')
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
