import test from 'node:test';
import assert from 'node:assert/strict';
import { freedBytes, keptBy, selectionFor, toggleFile, trashPlan } from '../src/utils/duplicatesModel.ts';

const g = {
  size: 10,
  hash: 'h',
  wasted: 20,
  files: [
    { id: 1, path: 'C:\\b\\deep\\x.jpg', size: 10, mtimeMs: 300 },
    { id: 2, path: 'C:\\a\\x.jpg', size: 10, mtimeMs: 200 },
    { id: 3, path: 'C:\\c\\x (1).jpg', size: 10, mtimeMs: 100 },
  ],
};

test('keep rules', () => {
  assert.equal(keptBy(g, 'oldest'), 'C:\\c\\x (1).jpg');
  assert.equal(keptBy(g, 'newest'), 'C:\\b\\deep\\x.jpg');
  assert.equal(keptBy(g, 'shortest'), 'C:\\a\\x.jpg');
});

test('selection keeps one copy per group, toggling never marks the last one', () => {
  let sel = selectionFor([g], 'oldest');
  assert.equal(sel.size, 2);
  assert.ok(!sel.has('C:\\c\\x (1).jpg'));
  const same = toggleFile(sel, g, 'C:\\c\\x (1).jpg');
  assert.equal(same, sel); // refused
  sel = toggleFile(sel, g, 'C:\\a\\x.jpg');
  assert.equal(sel.size, 1);
  sel = toggleFile(sel, g, 'C:\\c\\x (1).jpg');
  assert.equal(sel.size, 2);
});

test('trash plan and freed space', () => {
  const sel = selectionFor([g], 'shortest');
  assert.deepEqual(trashPlan([g], sel), [{ keep: 2, remove: [1, 3] }]);
  assert.equal(freedBytes([g], sel), 20);
  assert.deepEqual(trashPlan([g], new Set()), []);
});
