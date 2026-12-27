import { jsPDF } from 'jspdf';

import { formatDate } from '../domain/dates';
import { rupees } from '../domain/money';
import type { Statement, StatementRow } from '../domain/statement';

/** Font files as base64. Light colours only: a statement gets printed. */
export type Fonts = { regular: string; bold: string; display: string };

const PLUM = '#35102a';
const INK = '#2a0f22';
const SOFT = '#6f5667';
const LINE = '#e7dbe2';
const SURFACE = '#f7f2f5';
const POT = { mine: '#0f6b57', other: '#b23a24' };
const GLASS = '#55223f';

const WIDTH = 210;
const HEIGHT = 297;
const EDGE = 16;
const RIGHT = WIDTH - EDGE;
const BOTTOM = HEIGHT - 20;
/** Characters the fonts have. Anything else, such as Urdu, is drawn by the browser instead. */
const COVERED = /^[\x20-\x7e\xa0-\xac\xae-\xff\u2212\u2013\u2014\u2018\u2019\u201c\u201d\u2026\u2022\u20ac]*$/;

type Style = { font?: 'regular' | 'bold' | 'display'; size?: number; color?: string; align?: 'left' | 'right'; max?: number };

export function drawStatement(statement: Statement, fonts: Fonts): Blob {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  for (const [name, data] of Object.entries(fonts)) {
    doc.addFileToVFS(`${name}.ttf`, data);
    doc.addFont(`${name}.ttf`, name, 'normal');
  }
  doc.setProperties({ title: `Two Pots statement: ${statement.title}, ${statement.period}`, creator: 'Two Pots' });
  doc.setLanguage('en');

  function write(text: string, x: number, y: number, { font = 'regular', size = 9.5, color = INK, align = 'left', max }: Style = {}) {
    doc.setFont(font, 'normal').setFontSize(size).setTextColor(color);
    if (!COVERED.test(text)) return drawByBrowser(text, x, y, size, color, align, max ?? RIGHT - x, font !== 'regular');
    let shown = text;
    if (max && doc.getTextWidth(shown) > max) {
      while (shown && doc.getTextWidth(`${shown}…`) > max) shown = shown.slice(0, -1);
      shown = `${shown.trimEnd()}…`;
    }
    doc.text(shown, x, y, { align });
  }

  function drawByBrowser(text: string, x: number, y: number, size: number, color: string, align: 'left' | 'right', max: number, bold: boolean) {
    const canvas = document.createElement('canvas');
    const pen = canvas.getContext('2d');
    if (!pen) return doc.text(text.replace(/[^\x20-\x7e]/g, '?'), x, y, { align });
    // Four times the printed size, so it stays sharp on paper.
    const px = (size / 72) * 96 * 4;
    const mm = 25.4 / 96 / 4;
    const font = `${bold ? 700 : 400} ${px}px system-ui, sans-serif`;
    pen.font = font;
    const width = Math.min(Math.ceil(pen.measureText(text).width) + 4, Math.floor(max / mm));
    canvas.width = width;
    canvas.height = Math.ceil(px * 1.7);
    pen.font = font;
    pen.fillStyle = color;
    pen.textBaseline = 'alphabetic';
    pen.direction = 'ltr';
    pen.fillText(text, 0, px * 1.2, width);
    doc.addImage(canvas, 'PNG', align === 'right' ? x - width * mm : x, y - px * 1.2 * mm, width * mm, canvas.height * mm);
  }

  const box = (x: number, y: number, width: number, height: number, color: string, round = 0) => {
    doc.setFillColor(color);
    if (round) doc.roundedRect(x, y, width, height, round, round, 'F');
    else doc.rect(x, y, width, height, 'F');
  };
  const rule = (y: number, color = LINE) => doc.setDrawColor(color).setLineWidth(0.2).line(EDGE, y, RIGHT, y);

  /** The app's jar, filled to what's left. The shape is 164 by 172 in its own units. */
  function jar(x: number, y: number, height: number, color: string, left: number) {
    const s = height / 190;
    const curves = [
      [0, 18, -44, 30, -44, 82],
      [0, 44, 34, 68, 82, 68],
      [48, 0, 82, -24, 82, -68],
      [0, -52, -44, -64, -44, -82],
    ].map((curve) => curve.map((value) => value * s));
    const shape = (style: 'F' | null) => doc.lines(curves, x + 44 * s, y + 22 * s, [1, 1], style, true);
    doc.setFillColor(GLASS);
    shape('F');
    doc.saveGraphicsState();
    shape(null);
    doc.clip().discardPath();
    const level = 150 * s * left;
    box(x, y + 172 * s - level, 164 * s, level, color);
    doc.restoreGraphicsState();
    box(x + 34 * s, y, 96 * s, 22 * s, '#8a5574', 8 * s);
  }

  // Heading
  box(0, 0, WIDTH, 50, PLUM);
  write('Two Pots statement', EDGE, 17, { font: 'display', size: 13, color: '#dcc3d2' });
  write(statement.title, EDGE, 30, { font: 'display', size: 25, color: '#ffffff', max: 125 });
  write(statement.period, EDGE, 40, { size: 11.5, color: '#ffffff' });
  statement.pots.forEach((one, i) => jar(RIGHT - 25 - (statement.pots.length - 1 - i) * 31, 10, 30, one.pot === 'mine' ? '#63cdb2' : '#ff9c80', one.left));

  // Each pot's figures
  let y = 58;
  const gap = 6;
  const cardWidth = (RIGHT - EDGE - gap) / 2;
  const most = Math.max(...statement.pots.map((one) => one.lines.length));
  const cardHeight = 17 + most * 7.4;
  statement.pots.forEach((one, i) => {
    const x = EDGE + i * (cardWidth + gap);
    box(x, y, cardWidth, cardHeight, SURFACE, 3);
    write(one.name, x + 6, y + 10, { font: 'display', size: 15, color: POT[one.pot], max: cardWidth - 12 });
    one.lines.forEach(([label, amount], n) => {
      const last = n === one.lines.length - 1;
      const line = y + 18.5 + n * 7.4;
      write(label, x + 6, line, { font: last ? 'bold' : 'regular' });
      write(rupees(amount), x + cardWidth - 6, line, { font: last ? 'bold' : 'regular', align: 'right' });
      if (!last) doc.setDrawColor(LINE).setLineWidth(0.2).line(x + 6, line + 2.6, x + cardWidth - 6, line + 2.6);
    });
  });

  // Spending, next to one pot's figures or under both
  const spent = statement.categories.reduce((sum, item) => sum + item.amount, 0);
  const alone = statement.pots.length === 1;
  const barX = alone ? EDGE + cardWidth + gap : EDGE;
  const barWidth = alone ? cardWidth : RIGHT - EDGE;
  let barY = alone ? y : y + cardHeight + 8;
  if (statement.categories.length > 0) {
    write('Where it went', barX, barY + 6, { font: 'display', size: 13 });
    barY += 13;
    for (const item of statement.categories) {
      write(item.name, barX, barY, { max: barWidth - 50 });
      write(rupees(item.amount), barX + barWidth - 12, barY, { font: 'bold', align: 'right' });
      write(share(item.amount, spent), barX + barWidth, barY, { color: SOFT, align: 'right' });
      box(barX, barY + 1.6, barWidth, 1.8, LINE, 0.9);
      box(barX, barY + 1.6, Math.max(1.8, (item.amount / statement.categories[0]!.amount) * barWidth), 1.8, alone ? POT[statement.pots[0]!.pot] : PLUM, 0.9);
      barY += 8.4;
    }
  }
  y = Math.max(y + cardHeight, barY - 2) + 9;

  for (const [label, value] of statement.facts) {
    write(label, EDGE, y, { color: SOFT });
    write(value, EDGE + 38, y, { max: RIGHT - EDGE - 38 });
    y += 6;
  }
  y += 5;

  // Every payment
  const columns = { date: EDGE, what: EDGE + 25, in: RIGHT - 62, out: RIGHT - 31, balance: RIGHT };
  function tableHead() {
    box(EDGE, y, RIGHT - EDGE, 8, PLUM, 1.5);
    const style: Style = { font: 'bold', size: 9, color: '#ffffff' };
    write('Date', columns.date + 3, y + 5.4, style);
    write('Details', columns.what, y + 5.4, style);
    write('In', columns.in, y + 5.4, { ...style, align: 'right' });
    write('Out', columns.out, y + 5.4, { ...style, align: 'right' });
    write('Balance', columns.balance - 3, y + 5.4, { ...style, align: 'right' });
    y += 8;
  }
  function newPage() {
    doc.addPage();
    y = 16;
  }
  if (y > BOTTOM - 40) newPage();
  write('Every payment', EDGE, y + 2, { font: 'display', size: 13 });
  y += 6;
  tableHead();
  write('Balance at the start', columns.what, y + 5.6, { color: SOFT });
  write(money(statement.start), columns.balance - 3, y + 5.6, { font: 'bold', align: 'right' });
  y += 8.5;
  rule(y);
  statement.rows.forEach((row, i) => {
    const height = row.detail ? 11 : 8.5;
    if (y + height > BOTTOM) {
      newPage();
      tableHead();
    }
    if (i % 2 === 0) box(EDGE, y, RIGHT - EDGE, height, SURFACE);
    drawRow(row, height);
    y += height;
  });
  function drawRow(row: StatementRow, height: number) {
    const line = y + (row.detail ? 4.8 : height / 2 + 1.2);
    write(formatDate(row.date), columns.date + 3, line, { size: 9 });
    const max = columns.in - 24 - columns.what;
    write(row.what, columns.what, line, { font: 'bold', max });
    if (row.detail) write(row.detail, columns.what, line + 4, { size: 8, color: SOFT, max });
    if (row.in) write(money(row.in), columns.in, line, { align: 'right', color: POT.mine });
    if (row.out) write(money(row.out), columns.out, line, { align: 'right' });
    write(money(row.balance), columns.balance - 3, line, { font: 'bold', align: 'right' });
  }
  if (statement.rows.length === 0) {
    write('Nothing came in or went out in these days.', columns.what, y + 7, { color: SOFT });
    y += 11;
  }
  for (const note of statement.notes) {
    if (y + 8 > BOTTOM) newPage();
    y += 6;
    write(note, EDGE, y, { size: 8.5, color: SOFT });
  }

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    rule(HEIGHT - 15);
    write(`Made on ${statement.made} from my own records in Two Pots. This is not a bank document.`, EDGE, HEIGHT - 10, { size: 8, color: SOFT });
    write(`Page ${page} of ${pages}`, RIGHT, HEIGHT - 10, { size: 8, color: SOFT, align: 'right' });
  }
  return doc.output('blob');
}

const money = (paisa: number) => rupees(paisa).replace('Rs ', '');
const share = (part: number, all: number) => {
  const percent = (part / all) * 100;
  return percent < 1 ? '<1%' : `${Math.round(percent)}%`;
};
