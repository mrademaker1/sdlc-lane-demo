// SPEC-014 unit tests: due date handling in updateCard (pure logic).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { getCard, updateCard } from '../../site/cards.js';

const cards = JSON.parse(
  await readFile(new URL('../../site/data/cards.json', import.meta.url), 'utf8'),
);

test('SPEC-014 AC-2: updateCard accepts dueDate and stores it as YYYY-MM-DD unchanged', () => {
  const next = updateCard(cards, 'c1', { title: 'Task', description: '', dueDate: '2026-12-03' });
  assert.equal(getCard(next, 'c1').dueDate, '2026-12-03');
});

test('SPEC-014 AC-2: setting a dueDate does not mutate the input list', () => {
  const before = JSON.stringify(cards);
  updateCard(cards, 'c1', { title: 'Task', description: '', dueDate: '2026-12-03' });
  assert.equal(JSON.stringify(cards), before);
});

test('SPEC-014 AC-3: an empty dueDate removes dueDate from the card', () => {
  const withDate = updateCard(cards, 'c1', { title: 'Task', description: '', dueDate: '2026-12-03' });
  const cleared = updateCard(withDate, 'c1', { title: 'Task', description: '', dueDate: '' });
  assert.equal('dueDate' in getCard(cleared, 'c1'), false);
});
