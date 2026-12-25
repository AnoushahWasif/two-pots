/**
 * Two Pots: the Google Sheet side. Paste this into the sheet's Apps Script editor, run `setup` once,
 * then deploy it as a web app. docs/SETUP.md has the steps.
 *
 * @OnlyCurrentDoc
 */

const TABLES = {
  entries: {
    tab: 'Entries',
    headers: ['Date', 'Type', 'Mine (Rs)', 'Other pot (Rs)', 'Note', 'Category', 'Borrowed', 'Plan ID', 'Created', 'ID', 'Bank', 'To bank', 'Between banks (Rs)'],
    // New fields go last, so rows saved by an older script still line up.
    fields: ['date', 'kind', 'mine', 'other', 'note', 'category', 'loan', 'planId', 'createdAt', 'id', 'bank', 'toBank', 'transfer'],
  },
  plans: {
    tab: 'Plans',
    headers: ['Name', 'Pot', 'Budget (Rs)', 'Done', 'Created', 'ID'],
    fields: ['name', 'pot', 'budget', 'done', 'createdAt', 'id'],
  },
  messages: {
    tab: 'Messages',
    headers: ['Received', 'From', 'Text', 'Status', 'ID'],
    fields: ['receivedAt', 'from', 'text', 'status', 'id'],
  },
  settings: { tab: 'Settings', headers: ['Name', 'Value', 'ID'], fields: ['name', 'value', 'id'] },
};
// The app asks for this before it uses a column an older script would drop.
const VERSION = 2;
const MONEY = ['mine', 'other', 'budget', 'transfer'];
const FLAGS = ['loan', 'done'];
const NUMBERS = ['createdAt', 'receivedAt'];

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Two Pots').addItem('Show my keys', 'showKeys').addToUi();
}

/** Safe to run again: it never clears a tab or changes a key that exists. */
function setup() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  Object.values(TABLES).forEach((table) => {
    const sheet = book.getSheetByName(table.tab) || book.insertSheet(table.tab);
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, table.headers.length).setValues([table.headers]).setFontWeight('bold');
      sheet.setFrozenRows(1);
    }
  });
  const props = PropertiesService.getScriptProperties();
  ['APP_KEY', 'SMS_KEY'].forEach((name) => {
    if (!props.getProperty(name)) props.setProperty(name, newKey());
  });
  showKeys();
}

/** Run this if a phone is lost: every device and the SMS macro must be connected again. */
function changeKeys() {
  PropertiesService.getScriptProperties().setProperties({ APP_KEY: newKey(), SMS_KEY: newKey() });
  showKeys();
}

function showKeys() {
  const props = PropertiesService.getScriptProperties();
  SpreadsheetApp.getUi().alert(
    'Two Pots keys',
    `App key (opens everything, keep it private):\n${props.getProperty('APP_KEY')}\n\n` +
      `SMS key (can only add messages):\n${props.getProperty('SMS_KEY')}`,
    SpreadsheetApp.getUi().ButtonSet.OK,
  );
}

function newKey() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

function doGet() {
  return reply({ ok: true, app: 'two-pots' });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    if (!lock.tryLock(20000)) return reply({ ok: false, error: 'busy' });
    const params = (e && e.parameter) || {};
    const body = (e && e.postData && e.postData.contents) || '';
    return reply(params.key ? receiveMessage(params, body) : sync(JSON.parse(body)));
  } catch (error) {
    console.error(error);
    return reply({ ok: false, error: 'failed' });
  } finally {
    lock.releaseLock();
  }
}

function reply(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

function keyIs(name, given) {
  const key = PropertiesService.getScriptProperties().getProperty(name);
  return Boolean(key) && typeof given === 'string' && given === key;
}

/** The SMS text is the raw body, so quotes and line breaks in it can't break anything. */
function receiveMessage(params, body) {
  if (!keyIs('SMS_KEY', params.key)) return { ok: false, error: 'key' };
  const text = String(body).trim().slice(0, 1000);
  if (!text) return { ok: false, error: 'empty' };
  const rows = readTable('messages');
  rows.push({ receivedAt: Date.now(), from: String(params.from || '').slice(0, 40), text, status: 'new', id: Utilities.getUuid() });
  writeTable('messages', rows);
  return { ok: true };
}

function sync(request) {
  if (!keyIs('APP_KEY', request.key)) return { ok: false, error: 'key' };

  const data = {};
  Object.keys(TABLES).forEach((name) => (data[name] = readTable(name)));
  const changed = new Set();

  // Rows typed straight into the sheet have no id yet.
  ['entries', 'plans'].forEach((name) =>
    data[name].forEach((row) => {
      if (row.id) return;
      row.id = Utilities.getUuid();
      row.createdAt = row.createdAt || Date.now();
      changed.add(name);
    }),
  );

  // A phone that loses signal after sending will send the same batch again. Applying it twice
  // could undo an edit made in between, so handled batches are remembered.
  const props = PropertiesService.getScriptProperties();
  const handled = JSON.parse(props.getProperty('HANDLED') || '[]');
  (request.batches || []).forEach((batch) => {
    if (handled.includes(batch.id)) return;
    batch.changes.forEach((change) => apply(data, change).forEach((name) => changed.add(name)));
    handled.push(batch.id);
  });

  changed.forEach((name) => writeTable(name, data[name]));
  SpreadsheetApp.flush();
  if ((request.batches || []).length > 0) props.setProperty('HANDLED', JSON.stringify(handled.slice(-200)));

  return {
    ok: true,
    data: {
      version: VERSION,
      entries: data.entries,
      plans: data.plans,
      settings: data.settings,
      messages: data.messages.filter((message) => message.status === 'new'),
    },
  };
}

/** Changes `data` in memory and returns the names of the tables it touched. */
function apply(data, change) {
  if (change.op === 'replace') {
    ['entries', 'plans', 'settings'].forEach((name) => (data[name] = change.data[name]));
    return ['entries', 'plans', 'settings'];
  }
  const rows = data[change.table];
  if (!rows) throw new Error('Unknown table');
  const id = change.op === 'put' ? change.row.id : change.id;
  const index = rows.findIndex((row) => row.id === id);
  if (change.op === 'delete') {
    if (index >= 0) rows.splice(index, 1);
  } else if (change.op === 'status') {
    if (index >= 0) rows[index].status = change.status;
  } else if (change.op === 'put') {
    if (index >= 0) rows[index] = change.row;
    else rows.push(change.row);
  } else {
    throw new Error('Unknown change');
  }
  return [change.table];
}

function readTable(name) {
  const table = TABLES[name];
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(table.tab);
  const last = sheet.getLastRow();
  if (last < 2) return [];
  return sheet
    .getRange(2, 1, last - 1, table.fields.length)
    .getValues()
    .filter((cells) => cells.some((cell) => cell !== ''))
    .map((cells) => {
      const row = {};
      table.fields.forEach((field, i) => (row[field] = fromCell(field, cells[i])));
      return row;
    });
}

function writeTable(name, rows) {
  const table = TABLES[name];
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(table.tab);
  const before = sheet.getLastRow() - 1;
  // Names any column added since the tab was made.
  const top = sheet.getRange(1, 1, 1, table.headers.length);
  const names = top.getValues()[0];
  if (names.includes('')) top.setValues([names.map((name, i) => name || table.headers[i])]).setFontWeight('bold');
  if (rows.length > 0) {
    const missing = rows.length + 1 - sheet.getMaxRows();
    if (missing > 0) sheet.insertRowsAfter(sheet.getMaxRows(), missing);
    const range = sheet.getRange(2, 1, rows.length, table.fields.length);
    range.setNumberFormats(rows.map(() => table.fields.map((field) => (MONEY.includes(field) ? '#,##0.00' : NUMBERS.includes(field) ? '0' : '@'))));
    range.setValues(rows.map((row) => table.fields.map((field) => toCell(field, row[field]))));
  }
  if (before > rows.length) {
    sheet.getRange(rows.length + 2, 1, before - rows.length, table.fields.length).clearContent();
  }
}

// The app counts in whole paisa; the sheet shows rupees.
function fromCell(field, cell) {
  if (MONEY.includes(field)) return typeof cell === 'number' ? Math.round(cell * 100) : cell === '' ? 0 : String(cell);
  if (NUMBERS.includes(field)) return Number(cell) || 0;
  if (FLAGS.includes(field)) return String(cell).toLowerCase() === 'yes' || cell === true;
  if (field === 'planId') return cell === '' ? null : String(cell);
  if (cell instanceof Date) {
    return Utilities.formatDate(cell, SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  }
  // Undoes toCell in case the sheet kept the apostrophe, or every write would add one more.
  return String(cell).replace(/^'(?=[=+\-@'])/, '');
}

function toCell(field, value) {
  if (MONEY.includes(field)) return typeof value === 'number' ? value / 100 : value;
  if (NUMBERS.includes(field)) return value;
  if (FLAGS.includes(field)) return value ? 'yes' : '';
  const text = value === null || value === undefined ? '' : String(value);
  // A bank message or note starting with = would otherwise run as a formula.
  return /^[=+\-@']/.test(text) ? `'${text}` : text;
}
