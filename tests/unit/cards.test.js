// Unit tests for EXISTING card behaviour (before SPEC-014). Run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { COLUMNS, groupByColumn, getCard, updateCard } from '../../site/cards.js';

// Load the real demo data so tests cover what the site ships.
const cards = JSON.parse(
  await readFile(new URL('../../site/data/cards.json', import.meta.url), 'utf8'),
);

test('demo data has 5 cards (the card-open check opens 5)', () => {
  assert.equal(cards.length, 5);
});

test('groupByColumn returns every column, in a known set', () => {
  const groups = groupByColumn(cards);
  assert.deepEqual(Object.keys(groups), COLUMNS);
  assert.equal(Object.values(groups).flat().length, cards.length);
});

test('groupByColumn drops cards with an unknown column', () => {
  const groups = groupByColumn([{ id: 'x', title: 'Odd', column: 'nowhere' }]);
  assert.equal(Object.values(groups).flat().length, 0);
});

test('getCard finds a card by id and returns undefined otherwise', () => {
  assert.equal(getCard(cards, 'c1').title, 'Draft release notes');
  assert.equal(getCard(cards, 'nope'), undefined);
});

test('updateCard changes title and description, trimmed', () => {
  const next = updateCard(cards, 'c1', { title: '  New title ', description: ' New text ' });
  const card = getCard(next, 'c1');
  assert.equal(card.title, 'New title');
  assert.equal(card.description, 'New text');
});

test('updateCard does not mutate the input list', () => {
  const before = JSON.stringify(cards);
  updateCard(cards, 'c1', { title: 'Changed', description: '' });
  assert.equal(JSON.stringify(cards), before);
});

test('updateCard keeps the other cards untouched', () => {
  const next = updateCard(cards, 'c1', { title: 'Changed', description: '' });
  assert.deepEqual(getCard(next, 'c2'), getCard(cards, 'c2'));
});

test('updateCard rejects a blank title', () => {
  assert.throws(() => updateCard(cards, 'c1', { title: '   ', description: '' }), /Title is required/);
});

test('updateCard rejects an unknown id', () => {
  assert.throws(() => updateCard(cards, 'nope', { title: 'x', description: '' }), /No card with id/);
});
