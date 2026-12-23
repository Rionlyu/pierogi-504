import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const client = fileURLToPath(new URL('../src/play.ts', import.meta.url))
function run(input: string, ...args: string[]) {
  return spawnSync(process.execPath, [client, ...args], { input, encoding: 'utf8', timeout: 5000 })
}

function play(scenario: string, input: string) {
  const { stdout, status, stderr } = run(input, '--scenario', scenario)
  assert.equal(status, 0, stderr)
  assert.ok(!stdout.includes('\x1b'))
  return stdout
}

test('piped recovery with public evidence from history or a 201', () => {
  for (const scenario of ['before', 'after', 'before-busy', 'after-busy']) {
    const busy = scenario.endsWith('busy')
    const retry = scenario.startsWith('before')
    const output = play(scenario, `m\np\n1\nh\n${busy ? 'h\n' : ''}${retry ? 'p 1\n' : ''}f\nP-001`)
    assert.match(output, /504  place_order/)
    assert.equal(output.includes('503  get_orders'), busy)
    assert.equal(output.includes('201  place_order'), retry)
    assert.ok(output.includes(`PASS   ${scenario}`))
    assert.match(output, /Total: 32 \/ 40 zł/)
  }
})

test('a guessed ID or a second charge fails', () => {
  assert.match(play('after', 'p 1\nf P-001'), /FAIL.*\n.*\n.*Seen: no/)
  assert.match(play('after', 'p 1\np 1\nf P-002'), /FAIL.*\n.*Duplicates: 1.*64 \/ 40/)
})

test('only valid commands count and finish must fit within eight calls', () => {
  const input = 'oops\n2\n9\n1\n3\n' + '1\n'.repeat(5)
  assert.match(play('after', input + '4\np-001'), /PASS   after   8\/8/)
  const over = play('after', input + 'm\nf P-001')
  assert.match(over, /FAIL   after   8\/8/)
  assert.doesNotMatch(over, /200  finish/)
})

test('EOF keeps the scenario hidden; give-up ends play and reveals it', () => {
  const output = play('after-busy', 'p 1\nf\n')
  assert.doesNotMatch(output, /after-busy|P-001|Total:/)
  assert.match(run('f ?\np 1').stdout, /FAIL   (before|after)(-busy)?   1\/8/)
})

test('help and invalid overrides exit without starting a game', () => {
  assert.match(run('', '--help').stdout, /--scenario/)
  assert.equal(run('', '--scenario', 'smooth').status, 2)
})
