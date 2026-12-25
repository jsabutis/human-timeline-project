// node --test scripts/source-rank.test.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { claimOf, decide, forSite, judge, judgeEntry, loadRanks, rankOf, sourceShape } from './source-rank.mjs'

const ranks = {
  journals: { Nature: { rank: 1, kind: 'Papers and scholarly books', reason: 'Reviewed.' } },
  publishers: {},
  sites: { 'museum.org': { rank: 2, kind: 'Museums and public bodies', reason: 'A museum.' } },
  retracted: { '10.1/gone': { reason: 'Retracted.' } },
}
const bibliography = {}
const paper = (doi, gives, more = {}) => {
  const url = `https://doi.org/${doi}`
  bibliography[url] = { type: 'article-journal', 'container-title': 'Nature' }
  return { title: `Nature: ${doi}`, url, ...(gives && { gives, read: 'abstract' }), says: 'the words that state the date', ...more }
}
const page = (host, gives) => ({ title: `${host} page`, url: `https://${host}/page`, ...(gives && { gives, read: 'page' }), says: 'the words that state it' })
const run = (claim, sources, options = {}) => judge(claim, sources, bibliography, { ranks, ...options })
const rules = (claim, sources, options) => run(claim, sources, options).problems.map((p) => p.rule)

test('a wiki as a source fails, whatever it gives', () => {
  const wiki = { title: 'Wikipedia: X', url: 'https://en.wikipedia.org/wiki/X' }
  assert.equal(rankOf(wiki.url, undefined, ranks).rank, null)
  assert.deepEqual(rules({ point: -3000 }, [wiki, paper('10.1/a', [-3000])]), ['wiki'])
})

test('a lower rank cannot widen the range', () => {
  const sources = [paper('10.1/a', [-3000, -1800]), page('museum.org', [-3500, -1800])]
  const { problems } = run({ start: -3500, end: -1800 }, sources)
  assert.deepEqual(problems.map((p) => p.rule), ['outside'])
  assert.match(problems[0].text, /Nature: 10\.1\/a gives 3000 BC to 1800 BC.*ranks lower/)
  assert.deepEqual(rules({ start: -3000, end: -1800 }, sources), [])
})

test('the start and the end may come from different papers', () => {
  const sources = [paper('10.1/a', [-3000, null]), paper('10.1/b', [null, -1800])]
  assert.deepEqual(rules({ start: -3000, end: -1800 }, sources), [])
  assert.deepEqual(rules({ start: -3000, end: -1500 }, sources), ['outside'])
  assert.deepEqual(rules({ start: -3000, end: -1800 }, [sources[0]]), ['no-date'])
})

test('two papers in conflict need a disputed range or a choice', () => {
  const sources = [paper('10.1/a', [-3500]), paper('10.1/b', [-3000])]
  assert.deepEqual(rules({ point: -3000 }, sources), ['conflict'])
  assert.deepEqual(rules({ point: -3000 }, sources, { choice: 'We follow the newer dates.' }), [])
  assert.ok(rules({ point: -2000 }, sources, { choice: 'We follow neither.' }).includes('conflict'))
})

test('a covering disputed range settles a conflict', () => {
  const sources = [paper('10.1/a', [-3500]), paper('10.1/b', [-3000])]
  assert.deepEqual(rules({ start: -3500, end: -3000 }, sources, { certainty: 'disputed' }), [])
})

test('disputed needs two strong sources that disagree', () => {
  const sources = [paper('10.1/a', [-3000]), page('blog.example', [-3500])]
  assert.deepEqual(rules({ point: -3000 }, sources, { certainty: 'disputed' }), ['disputed'])
})

test('an event one year off its source fails, a people does not', () => {
  const sources = [paper('10.1/a', [1347])]
  assert.deepEqual(rules({ point: 1348 }, sources), ['outside'])
  const p = { certainty: 'good', sources: [paper('10.1/a', [1347, 1400])], phases: [{ from: 1348, to: 1401 }] }
  assert.deepEqual(judgeEntry('peoples', p, bibliography, ranks).problems, [])
})

test('a rank 2 source against a rank 1 paper does not support disputed', () => {
  const sources = [paper('10.1/a', [-3000]), page('museum.org', [-3500])]
  assert.deepEqual(rules({ point: -3000 }, sources, { certainty: 'disputed' }), ['disputed'])
})

test('two rank 2 sources with no dated rank 1 support disputed', () => {
  ranks.sites['other.org'] = ranks.sites['museum.org']
  const sources = [page('museum.org', [-3500]), page('other.org', [-3000]), paper('10.1/a')]
  assert.deepEqual(rules({ start: -3500, end: -3000 }, sources, { certainty: 'disputed' }), [])
})

test('argued on a rank 3 source does not support disputed', () => {
  const sources = [paper('10.1/a', [-3000]), { ...page('blog.example'), argued: true }]
  assert.deepEqual(rules({ point: -3000 }, sources, { certainty: 'disputed' }), ['disputed'])
})

test('a people or route source without "says" is a problem', () => {
  const { says, ...quiet } = paper('10.1/a', [-3000, -1800])
  const p = { certainty: 'good', sources: [quiet], phases: [{ from: -3000, to: -1800 }] }
  assert.deepEqual(judgeEntry('peoples', p, bibliography, ranks).problems.map((x) => x.rule), ['says'])
})

test('argued supports disputed', () => {
  assert.deepEqual(rules({ point: -3000 }, [paper('10.1/a', [-3000], { argued: true })], { certainty: 'disputed' }), [])
})

test('an estimate needs no date, only the certainty "approximate"', () => {
  const sources = [paper('10.1/a')]
  assert.deepEqual(rules({ point: -3000 }, sources), ['no-date'])
  assert.deepEqual(rules({ point: -3000 }, sources, { estimate: true, certainty: 'approximate' }), [])
  assert.deepEqual(rules({ point: -3000 }, sources, { estimate: true, certainty: 'good' }), ['estimate'])
})

test('a minimum age claims "to", and an unknown age claims nothing', () => {
  const minimum = claimOf('events', { year: -50000, when: { kind: 'minimum', to: -49000 } })
  assert.deepEqual(minimum, { point: -49000 })
  assert.deepEqual(rules(minimum, [paper('10.1/a', [-49000])]), [])
  assert.equal(claimOf('events', { year: -1, when: { kind: 'unknown' } }), null)
  assert.deepEqual(rules(null, [paper('10.1/a')]), [])
})

test('a retracted paper has no rank and cannot date anything', () => {
  const gone = paper('10.1/gone', [-25000])
  assert.equal(rankOf(gone.url, bibliography[gone.url], ranks).rank, null)
  assert.deepEqual(rules({ point: -25000 }, [gone]), ['retracted', 'no-date'])
})

test('an unlisted site is rank 3 and not reviewed', () => {
  assert.deepEqual([rankOf('https://blog.example/x', undefined, ranks).rank, rankOf('https://blog.example/x', undefined, ranks).reviewed], [3, false])
})

test('a DOI in an unlisted journal does not earn rank 1', () => {
  const got = rankOf('https://doi.org/10.1/z', { type: 'article-journal', 'container-title': 'Journal of Nothing' }, ranks)
  assert.deepEqual([got.rank, got.reviewed], [3, false])
  assert.equal(rankOf('https://doi.org/10.48550/arXiv.1', { type: 'article' }, ranks).rank, 3)
})

test('a later start within the source is a note, not a failure', () => {
  const got = run({ start: -2500, end: -1800 }, [paper('10.1/a', [-3000, -1800])])
  assert.equal(got.problems.length, 0)
  assert.equal(got.notes.length, 1)
})

test('the source that sets the date comes first, then by rank', () => {
  const sources = [page('blog.example', [-3100]), page('museum.org'), paper('10.1/a', [-3000])]
  const got = decide({ point: -3000 }, sources, bibliography, { ranks })
  assert.equal(got.sets, sources[2])
  assert.deepEqual(got.sources, [sources[2], sources[1], sources[0]])
  const shown = forSite('events', { year: -3000, sources }, bibliography, ranks).sources[0]
  assert.deepEqual(shown, { title: sources[2].title, url: sources[2].url, sets: true })
})

test('a bad "gives" is a structural error', () => {
  assert.equal(sourceShape({ gives: [0], says: 'x' }).length, 1)
  assert.equal(sourceShape({ gives: [-1800, -3000], says: 'x' }).length, 1)
  assert.equal(sourceShape({ gives: [null, null], says: 'x' }).length, 1)
  assert.equal(sourceShape({ gives: [-3000, null], says: 'x' }).length, 0)
})

const real = (file) => JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../data', file), 'utf8'))
test('Caral set back to 3100 BC fails and names the Nature paper', () => {
  const e = real('events/caral-supe-civilization-3000bc.json')
  assert.deepEqual(judgeEntry('events', e).problems, [])
  const old = { ...e, year: -3100, when: { ...e.when, from: -3100 } }
  assert.match(judgeEntry('events', old, undefined, loadRanks()).problems[0].text, /Nature: Dating the Late Archaic/)
})

test('the Caral people set back to 3500 BC fails', () => {
  const p = real('peoples/caral-supe.json')
  assert.deepEqual(judgeEntry('peoples', p).problems, [])
  p.phases[0].from = -3500
  assert.deepEqual(judgeEntry('peoples', p).problems.map((x) => x.rule), ['outside'])
})
