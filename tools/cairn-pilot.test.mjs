/**
 * The greenfield pilot, as a test: a repository created by the kit is driven
 * from install to done on each transport, green at every gate, and the
 * protocol's cost per unit is the number the conformance page states.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PROTOCOL_RELEASE } from './cairn.mjs'
import { runPilot } from './cairn-pilot.mjs'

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
    if (transport === 'manual-git') assert.equal(result.closure.closingFile, `project/coding-paths/CP-PILOT-001/closing-${result.closure.candidate}.md`)
    else assert.equal(result.closure.closingFile, null)
  })
}
