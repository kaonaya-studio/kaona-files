import test from 'node:test';
import assert from 'node:assert/strict';
import { applyRules, newRule, rulesNeedTags, safeTokenValue, splitName, validateName } from '../src/utils/renameModel.ts';

const D = 'E:\\Music\\Album';
const src = (name, extra = {}) => ({ path: `${D}\\${name}`, name, isDirectory: false, ...extra });
const names = (previews) => previews.map((p) => p.newName);
const rule = (kind, fields = {}) => ({ ...newRule(kind), ...fields });

test('splitName keeps the extension apart (not for folders or dotfiles)', () => {
  assert.deepEqual(splitName('Song.final.mp3', false), { stem: 'Song.final', ext: '.mp3' });
  assert.deepEqual(splitName('.gitignore', false), { stem: '.gitignore', ext: '' });
  assert.deepEqual(splitName('Album v1.2', true), { stem: 'Album v1.2', ext: '' });
});

test('replace: plain text ignores case by default, regex with groups, bad regex flagged', () => {
  const files = [src('track_01_FINAL.mp3'), src('Track_02_final.mp3')];
  assert.deepEqual(names(applyRules(files, [rule('replace', { find: '_final', replace: '' })], 'keep')), ['track_01.mp3', 'Track_02.mp3']);
  assert.deepEqual(
    names(applyRules(files, [rule('replace', { find: '_final', replace: '', matchCase: true })], 'keep')),
    ['track_01_FINAL.mp3', 'Track_02.mp3']
  );
  assert.deepEqual(
    names(applyRules(files, [rule('replace', { find: '^(\\w+?)_(\\d+).*$', replace: '$2 $1', regex: true })], 'keep')),
    ['01 track.mp3', '02 Track.mp3']
  );
  const bad = applyRules(files, [rule('replace', { find: '(', regex: true })], 'keep');
  assert.equal(bad[0].changed, false); // nothing changes, so nothing to flag on this row
  const badChanged = applyRules(files, [rule('replace', { find: '(', regex: true }), rule('insert', { text: 'x' })], 'keep');
  assert.equal(badChanged[0].problem, 'bad-regex');
});

test('insert, remove and case work on characters, not bytes', () => {
  const files = [src('émile été.flac')];
  assert.equal(applyRules(files, [rule('insert', { text: '[Live] ', where: 'start' })], 'keep')[0].newName, '[Live] émile été.flac');
  assert.equal(applyRules(files, [rule('insert', { text: '-', where: 'after', index: 5 })], 'keep')[0].newName, 'émile- été.flac');
  assert.equal(applyRules(files, [rule('remove', { from: 'start', count: 2 })], 'keep')[0].newName, 'ile été.flac');
  assert.equal(applyRules(files, [rule('remove', { from: 'end', count: 4 })], 'keep')[0].newName, 'émile.flac');
  assert.equal(applyRules(files, [rule('case', { mode: 'upper' })], 'keep')[0].newName, 'ÉMILE ÉTÉ.flac');
  assert.equal(applyRules(files, [rule('case', { mode: 'sentence' })], 'keep')[0].newName, 'Émile été.flac');
});

test('numbering follows the list order, optionally per folder', () => {
  const files = [src('b.mp3'), src('a.mp3'), { path: 'E:\\Music\\Other\\c.mp3', name: 'c.mp3', isDirectory: false }];
  assert.deepEqual(names(applyRules(files, [rule('number', {})], 'keep')), ['01 - b.mp3', '02 - a.mp3', '03 - c.mp3']);
  assert.deepEqual(
    names(applyRules(files, [rule('number', { perFolder: true, pad: 3, where: 'end', separator: '_' })], 'keep')),
    ['b_001.mp3', 'a_002.mp3', 'c_001.mp3']
  );
});

test('template with tag tokens, cleaned values, and missing tags flagged', () => {
  const files = [
    src('x.mp3', { tags: { track: '3/12', artist: 'AC/DC', title: 'Live: Paris' } }),
    src('y.mp3', { tags: { track: '4', artist: 'AC/DC' } }),
  ];
  const rules = [rule('template', { template: '<track> - <artist> - <title>' })];
  assert.equal(rulesNeedTags(rules), true);
  const res = applyRules(files, rules, 'keep');
  assert.equal(res[0].newName, '03 - AC-DC - Live - Paris.mp3');
  assert.equal(res[0].problem, undefined);
  assert.equal(res[1].problem, 'missing-tag');
  assert.equal(safeTokenValue('a | b? <c>'), 'a b c');
});

test('template tokens <name>, <n:3>, <parent>, <date>', () => {
  const files = [src('a.txt', { modified: new Date(2026, 10, 30, 12).getTime() })];
  const res = applyRules(files, [rule('template', { template: '<parent> <n:3> <name> <date>' })], 'keep');
  assert.equal(res[0].newName, 'Album 001 a 2026-11-30.txt');
  assert.equal(rulesNeedTags([rule('template', { template: '<name> <n>' })]), false);
});

test('clean: underscores, accents, spaces', () => {
  const res = applyRules([src('  Café__del   Mar .mp3')], [rule('clean', { underscores: true, accents: true })], 'keep');
  assert.equal(res[0].newName, 'Cafe del Mar.mp3');
});

test('extension case can change, the extension itself never comes from rules', () => {
  const files = [src('Song.MP3')];
  assert.equal(applyRules(files, [], 'lower')[0].newName, 'Song.mp3');
  // A replace that targets ".mp3" only sees the stem.
  assert.equal(applyRules(files, [rule('replace', { find: '.MP3', replace: '.exe' })], 'keep')[0].newName, 'Song.MP3');
});

test('invalid names, duplicates and existing files are flagged', () => {
  const files = [src('a.mp3'), src('b.mp3'), src('c.mp3')];
  const invalid = applyRules(files, [rule('template', { template: 'x:<name>' })], 'keep');
  assert.equal(invalid[0].problem, 'bad-char');
  const dup = applyRules(files.slice(0, 2), [rule('template', { template: 'Same' })], 'keep');
  assert.deepEqual(dup.map((p) => p.problem), ['duplicate', 'duplicate']);
  const caseDup = applyRules([src('a.mp3'), src('b.mp3')], [rule('replace', { find: '^.*$', replace: 'X', regex: true })], 'keep');
  assert.deepEqual(caseDup.map((p) => p.problem), ['duplicate', 'duplicate']);
  const existing = new Map([[D, ['a.mp3', 'b.mp3', 'c.mp3', 'Keep.mp3']]]);
  const exists = applyRules([src('a.mp3')], [rule('template', { template: 'keep' })], 'keep', existing);
  assert.equal(exists[0].problem, 'exists');
  // a ↔ b swap is fine: both targets are moving away.
  const swap = applyRules(
    [src('a.mp3'), src('b.mp3')],
    [
      rule('replace', { find: 'a', replace: 'TMP', matchCase: true }),
      rule('replace', { find: 'b', replace: 'a', matchCase: true }),
      rule('replace', { find: 'TMP', replace: 'b', matchCase: true }),
    ],
    'keep',
    existing
  );
  assert.deepEqual(names(swap), ['b.mp3', 'a.mp3']);
  assert.deepEqual(swap.map((p) => p.problem), [undefined, undefined]);
  assert.equal(validateName('CON.mp3'), 'reserved');
});

test('case-only rename is not a collision with itself', () => {
  const res = applyRules([src('song.mp3')], [rule('case', { mode: 'title' })], 'keep', new Map([[D, ['song.mp3']]]));
  assert.equal(res[0].newName, 'Song.mp3');
  assert.equal(res[0].problem, undefined);
});
