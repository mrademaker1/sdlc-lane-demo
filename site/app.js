// Browser glue: loads cards, renders the board, runs the edit window.
// All card rules live in cards.js so they can be unit-tested without a browser.
import { COLUMNS, groupByColumn, getCard, updateCard, formatDueDate } from './cards.js';

const board = document.getElementById('board');
const dialog = document.getElementById('edit-window');
const form = document.getElementById('edit-form');
const titleInput = document.getElementById('edit-title');
const descriptionInput = document.getElementById('edit-description');
const dueDateInput = document.getElementById('edit-due-date');
const errorBox = document.getElementById('edit-error');

let cards = [];
let editingId = null;

// Draw the three columns and a button per card. textContent only, never innerHTML.
function render() {
  const groups = groupByColumn(cards);
  board.replaceChildren();
  for (const column of COLUMNS) {
    const section = document.createElement('section');
    section.className = 'column';
    section.dataset.column = column;
    const heading = document.createElement('h2');
    heading.textContent = column;
    section.append(heading);
    for (const card of groups[column]) {
      const button = document.createElement('button');
      button.className = 'card';
      button.dataset.cardId = card.id;
      button.textContent = card.dueDate
        ? `${card.title} Due ${formatDueDate(card.dueDate)}`
        : card.title;
      button.addEventListener('click', () => openEditWindow(card.id));
      section.append(button);
    }
    board.append(section);
  }
}

// Fill the edit window from the card and show it.
function openEditWindow(id) {
  const card = getCard(cards, id);
  if (!card) return;
  editingId = id;
  titleInput.value = card.title;
  descriptionInput.value = card.description ?? '';
  dueDateInput.value = card.dueDate ?? '';
  errorBox.textContent = '';
  dialog.showModal();
}

// Save: apply the change through cards.js, re-render, close. Show errors inline.
form.addEventListener('submit', (event) => {
  event.preventDefault();
  try {
    cards = updateCard(cards, editingId, {
      title: titleInput.value,
      description: descriptionInput.value,
      dueDate: dueDateInput.value,
    });
    render();
    dialog.close();
  } catch (error) {
    errorBox.textContent = error.message;
  }
});

document.getElementById('edit-cancel').addEventListener('click', () => dialog.close());

// Load demo data, then draw.
const response = await fetch('data/cards.json');
cards = await response.json();
render();
