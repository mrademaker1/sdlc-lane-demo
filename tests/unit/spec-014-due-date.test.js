// Unit tests for SPEC-014 (due date). Pure logic: updateCard from site/cards.js.
// Uses its own dummy cards so it does not depend on the shipped demo data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getCard, updateCard } from '../../site/cards.js';

const cards = [
  { id: 'a1', title: 'Alpha', description: 'First', column: 'todo' },
  { id: 'b2', title: 'Beta', description: 'Second', column: 'todo' },
];

test('SPEC-014 AC-2: updateCard accepts dueDate and stores it as the YYYY-MM-DD string', () => {
  const next = updateCard(cards, 'a1', { title: 'Alpha', description: 'First', dueDate: '2026-12-03' });
  assert.equal(getCard(next, 'a1').dueDate, '2026-12-03');
});

test('SPEC-014 AC-2: setting dueDate does not mutate the input list or touch other cards', () => {
  const before = JSON.stringify(cards);
  const next = updateCard(cards, 'a1', { title: 'Alpha', description: 'First', dueDate: '2026-12-03' });
  assert.equal(JSON.stringify(cards), before);
  assert.deepEqual(getCard(next, 'b2'), getCard(cards, 'b2'));
});

test('SPEC-014 AC-3: updateCard with an empty dueDate removes the dueDate property', () => {
  const withDate = updateCard(cards, 'a1', { title: 'Alpha', description: 'First', dueDate: '2026-12-03' });
  const cleared = updateCard(withDate, 'a1', { title: 'Alpha', description: 'First', dueDate: '' });
  assert.equal('dueDate' in getCard(cleared, 'a1'), false);
});

test('SPEC-014 AC-3: updateCard with no dueDate removes an existing dueDate', () => {
  const withDate = updateCard(cards, 'a1', { title: 'Alpha', description: 'First', dueDate: '2026-12-03' });
  const cleared = updateCard(withDate, 'a1', { title: 'Alpha', description: 'First' });
  assert.equal('dueDate' in getCard(cleared, 'a1'), false);
});
