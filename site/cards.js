// Pure card logic. No DOM, no fetch. Unit-tested in tests/unit/cards.test.js.

// The board columns, in display order.
export const COLUMNS = ['todo', 'doing', 'done'];

// Group a flat list of cards into { todo: [...], doing: [...], done: [...] }.
// Cards with an unknown column are dropped from the board.
export function groupByColumn(cards) {
  const groups = Object.fromEntries(COLUMNS.map((c) => [c, []]));
  for (const card of cards) {
    if (groups[card.column]) groups[card.column].push(card);
  }
  return groups;
}

// Find one card by id. Returns undefined if not found.
export function getCard(cards, id) {
  return cards.find((c) => c.id === id);
}

// Return a NEW list with the card's title and description updated.
// Throws on a blank title or an unknown id. Never mutates the input.
export function updateCard(cards, id, changes) {
  if (!getCard(cards, id)) throw new Error(`No card with id ${id}`);
  const title = (changes.title ?? '').trim();
  if (title === '') throw new Error('Title is required');
  const hasDueChange = 'dueDate' in changes;
  const dueDate = (changes.dueDate ?? '').trim();
  return cards.map((c) => {
    if (c.id !== id) return c;
    const { dueDate: oldDue, ...rest } = c;
    const next = { ...rest, title, description: (changes.description ?? '').trim() };
    // dueDate in YYYY-MM-DD. Empty value removes it. Key absent keeps the old value.
    if (hasDueChange) {
      if (dueDate !== '') next.dueDate = dueDate;
    } else if (oldDue !== undefined) {
      next.dueDate = oldDue;
    }
    return next;
  });
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Turn YYYY-MM-DD into "3 Dec". Reads the string parts directly, so no time-zone shift.
export function formatDueDate(dueDate) {
  const [, month, day] = dueDate.split('-');
  return `${Number(day)} ${MONTHS[Number(month) - 1]}`;
}
