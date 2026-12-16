// Unit tests for SPEC-014 (due date on a card). Pure logic via updateCard. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { getCard, updateCard } from '../../site/cards.js';

// Load the real demo data so the tests cover what the site ships.
const cards = JSON.parse(
  await readFile(new URL('../../site/data/cards.json', import.meta.url), 'utf8'),
);

test('SPEC-014 AC-2: updateCard accepts dueDate and stores it as YYYY-MM-DD', () => {
  const next = updateCard(cards, 'c1', { title: 'Draft release notes', description: '', dueDate: '2026-12-03' });
  assert.equal(getCard(next, 'c1').dueDate, '2026-12-03');
});

test('SPEC-014 AC-2: dueDate is stored as the plain YYYY-MM-DD string (stored value only; the time-zone check is in the browser test)', () => {
  const next = updateCard(cards, 'c1', { title: 'Draft release notes', description: '', dueDate: '2026-12-03' });
  assert.equal(typeof getCard(next, 'c1').dueDate, 'string');
  assert.match(getCard(next, 'c1').dueDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(getCard(next, 'c1').dueDate, '2026-12-03');
});

test('SPEC-014 AC-2: saving a dueDate does not mutate the input list', () => {
  const before = JSON.stringify(cards);
  updateCard(cards, 'c1', { title: 'Draft release notes', description: '', dueDate: '2026-12-03' });
  assert.equal(JSON.stringify(cards), before);
});

test('SPEC-014 AC-3: updateCard with an empty dueDate removes dueDate from the card', () => {
  const withDate = updateCard(cards, 'c1', { title: 'Draft release notes', description: '', dueDate: '2026-12-03' });
  const cleared = updateCard(withDate, 'c1', { title: 'Draft release notes', description: '', dueDate: '' });
  assert.equal('dueDate' in getCard(cleared, 'c1'), false);
});
