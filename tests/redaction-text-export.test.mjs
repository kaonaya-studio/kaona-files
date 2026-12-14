// Un mot caviardé au milieu d'une ligne ne doit pas partir dans l'export texte ou Office.
import test from 'node:test';
import assert from 'node:assert/strict';
import { textItemCoveredByPatch, workspaceHasRedactions } from '../src/utils/redactionGeometry.ts';

// pdf.js often returns a whole line as one text item: "Virement à Jean DUPONT, IBAN FR76 …".
const line = { x: 0.1, y: 0.3, width: 0.8, height: 0.015 };

test('un caviardage étroit au milieu d’une ligne écarte toute la ligne', () => {
  const redact = { type: 'redact', x: 0.45, y: 0.298, width: 0.12, height: 0.02 };
  assert.equal(textItemCoveredByPatch(line, redact), true);
});

test('un caviardage qui touche à peine le bord de la ligne l’écarte aussi', () => {
  const redact = { type: 'redact', x: 0.899, y: 0.3, width: 0.05, height: 0.02 };
  assert.equal(textItemCoveredByPatch(line, redact), true);
});

test('un caviardage sur une autre ligne ou à côté ne touche pas la ligne', () => {
  assert.equal(textItemCoveredByPatch(line, { type: 'redact', x: 0.45, y: 0.5, width: 0.1, height: 0.02 }), false);
  assert.equal(textItemCoveredByPatch(line, { type: 'redact', x: 0.91, y: 0.3, width: 0.05, height: 0.02 }), false);
});

test('le cache blanc garde la règle des 40 %', () => {
  assert.equal(textItemCoveredByPatch(line, { type: 'whiteout', x: 0.45, y: 0.298, width: 0.12, height: 0.02 }), false);
  assert.equal(textItemCoveredByPatch(line, { type: 'whiteout', x: 0.1, y: 0.298, width: 0.5, height: 0.02 }), true);
});

test('les autres annotations ne retirent pas de texte', () => {
  assert.equal(textItemCoveredByPatch(line, { type: 'highlight', x: 0.1, y: 0.3, width: 0.8, height: 0.02 }), false);
});

test('détection d’un caviardage dans l’espace de travail', () => {
  const pages = [{ id: 'p1' }, { id: 'p2' }];
  assert.equal(workspaceHasRedactions([], pages), false);
  assert.equal(workspaceHasRedactions([{ type: 'highlight', pageId: 'p1' }], pages), false);
  assert.equal(workspaceHasRedactions([{ type: 'redact', pageId: 'p2' }], pages), true);
  assert.equal(workspaceHasRedactions({ p1: [{ type: 'redact', pageId: 'p1' }] }, pages), true);
  // Temporary boxes and boxes on pages no longer in the workspace do not count.
  assert.equal(workspaceHasRedactions([{ type: 'redact', pageId: 'p1', isTemporary: true }], pages), false);
  assert.equal(workspaceHasRedactions([{ type: 'redact', pageId: 'gone' }], pages), false);
});
