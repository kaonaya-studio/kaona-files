import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWriteItems,
  fieldsFromFilename,
  mergeFields,
  numberTracks,
  titleCase,
} from '../src/utils/audioTagModel.ts';
import { TAG_STRINGS, TAG_STRING_KEYS } from '../src/i18n/tagStrings.ts';

const info = (path, fields) => ({ path, ok: true, fields });

test('valeurs communes et valeurs différentes', () => {
  const m = mergeFields([info('a', { album: 'X', artist: 'A' }), info('b', { album: 'X', artist: 'B' })]);
  assert.deepEqual(m.album, { value: 'X', mixed: false });
  assert.deepEqual(m.artist, { value: '', mixed: true });
  assert.deepEqual(m.genre, { value: '', mixed: false });
});

test('écriture : seuls les champs qui changent, les fichiers inchangés sont omis', () => {
  const infos = [info('a', { album: 'X', title: 'T1' }), info('b', { album: 'Y', title: 'T2' }), { path: 'c', ok: false }];
  const items = buildWriteItems(infos, { a: { title: 'Nouveau' } }, { album: 'Y' });
  assert.deepEqual(items, [{ path: 'a', fields: { title: 'Nouveau', album: 'Y' } }]);
  // A field edited for everyone wins over a per-file tool value.
  assert.deepEqual(buildWriteItems(infos, { a: { album: 'Z' } }, { album: 'W' }).map((i) => i.fields.album), ['W', 'W']);
  // Clearing writes an empty value (= remove).
  assert.deepEqual(buildWriteItems([info('a', { genre: 'Rock' })], {}, { genre: '' }), [{ path: 'a', fields: { genre: '' } }]);
});

test('majuscules : chaque mot, sigles courts gardés', () => {
  assert.equal(titleCase('the dark SIDE of the moon'), 'The Dark Side Of The Moon');
  assert.equal(titleCase('live at AC/DC show (remix)'), 'Live At AC/DC Show (Remix)');
  assert.equal(titleCase('élodie à paris'), 'Élodie À Paris');
});

test('numérotation dans l\'ordre donné', () => {
  assert.deepEqual(numberTracks(['x', 'y', 'z']), { x: { track: '01/3' }, y: { track: '02/3' }, z: { track: '03/3' } });
});

test('tags depuis le nom de fichier', () => {
  assert.deepEqual(fieldsFromFilename('03 - Daft Punk - One More Time.mp3', '%track% - %artist% - %title%'), {
    track: '03',
    artist: 'Daft Punk',
    title: 'One More Time',
  });
  assert.deepEqual(fieldsFromFilename('Artist_Name - Some_Song.flac', '%artist% - %title%'), {
    artist: 'Artist Name',
    title: 'Some Song',
  });
  assert.deepEqual(fieldsFromFilename('1999 [junk] Title.mp3', '%year% [%skip%] %title%'), { year: '1999', title: 'Title' });
  assert.equal(fieldsFromFilename('no separator.mp3', '%artist% - %title%'), null);
  assert.equal(fieldsFromFilename('x.mp3', '%unknown%'), null);
  assert.equal(fieldsFromFilename('x.mp3', 'no tokens'), null);
});

test('les 15 langues ont toutes les chaînes des tags', () => {
  assert.equal(Object.keys(TAG_STRINGS).length, 15);
  for (const [lang, dict] of Object.entries(TAG_STRINGS)) {
    const missing = TAG_STRING_KEYS.filter((k) => !dict[k]);
    assert.deepEqual(missing, [], `${lang} : ${missing.join(', ')}`);
  }
});
