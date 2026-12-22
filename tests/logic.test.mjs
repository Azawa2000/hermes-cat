import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const pluginPath = process.env.PET_PLUGIN || [path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'desktop', 'plugin.js'), path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'plugin.js')].find((p) => fs.existsSync(p))
const src = fs.readFileSync(pluginPath, 'utf8')
const start = src.indexOf('const ID =')
const end = src.indexOf('let styleOwner')
if (start < 0 || end < 0) throw new Error('helper block not found in plugin.js')
const body = src.slice(start, end)
const api = new Function('Math', body + '\nreturn { sanitizePrefs, cleanName, luminance, isLight, mix, pickDifferent, rollPrefs }')(Math)

let failed = 0
const ok = (cond, msg) => {
  if (cond) console.log('ok:', msg)
  else {
    console.error('FAIL:', msg)
    failed = 1
  }
}

ok(api.isLight('#f9eee0') && !api.isLight('#1c1b21'), 'isLight separates cream from ink')
ok(api.mix('#000000', '#ffffff', 0.5) === '#808080', 'mix midpoint')
ok(api.cleanName('a\r\nb\tc') === 'abc', 'cleanName drops control characters')
ok(api.cleanName('Morning cat').includes('n') && api.cleanName('Morning cat').length === 11, 'cleanName keeps ordinary letters')
ok(api.cleanName('x'.repeat(99)).length === 24, 'cleanName caps length')
ok(api.cleanName(123) === '', 'cleanName ignores non-strings')

const def = api.sanitizePrefs(null)
const def2 = api.sanitizePrefs(null)
def.pos.x = 99
ok(def.fur === '#1c1b21' && def.pattern === 'bib' && def2.pos.x === 0 && def2.pos.y === 0, 'null -> defaults without shared pos ref')
const extra = api.sanitizePrefs({ fur: '#6d5243', eyes: '#5cd68d', pattern: 'siamese', collar: 'flower' })
ok(extra.fur === '#6d5243' && extra.eyes === '#5cd68d' && extra.pattern === 'siamese' && extra.collar === 'flower', 'sanitize accepts new cocoa/emerald/siamese/flower options')
ok(api.sanitizePrefs({ pos: { x: 12.6, y: -40 } }).pos.x === 13 && api.sanitizePrefs({ pos: { x: 12.6, y: -40 } }).pos.y === -40, 'sanitize keeps rounded pos')
ok(api.sanitizePrefs({ pos: { x: 'bad', y: 2 } }).pos.x === 0, 'sanitize rejects bad pos')
const bad = api.sanitizePrefs({ nickname: 'A\nB', fur: 'red', eyes: '#77c6ff', pattern: 'nope', collar: 'bell' })
ok(bad.nickname === 'AB' && bad.fur === '#1c1b21' && bad.eyes === '#77c6ff' && bad.pattern === 'bib' && bad.collar === 'bell', 'sanitize keeps valid fields and defaults invalid ones')

// rollPrefs: deterministic Math.random -> first different option
const p = { nickname: 'x', fur: '#1c1b21', eyes: '#64dbc4', pattern: 'bib', collar: 'none' }
const rolled = api.rollPrefs(p)
ok(rolled.fur !== p.fur && rolled.eyes !== p.eyes && rolled.pattern !== p.pattern && rolled.collar !== p.collar, 'rollPrefs changes every attribute')
ok(rolled.nickname === 'x', 'rollPrefs keeps nickname')

if (failed) process.exit(1)
