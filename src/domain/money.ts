// Amounts are whole paisa everywhere, so adding them up never drifts the way 0.1 + 0.2 does.

export const MAX_PAISA = 1_000_000_000_00; // Rs 1 billion

const AMOUNT = /^(\d+|\d{1,3}(?:,\d{2,3})+)(?:\.(\d{1,2}))?$/;

/** "15,000.50" → 1500050. Null when it isn't a plain amount of 0 or more. */
export function parseAmount(text: string): number | null {
  const clean = text.trim().replace(/^(?:PKR|Rs\.?)\s*/i, '');
  const match = AMOUNT.exec(clean);
  if (!match) return null;
  const rupees = Number(match[1]!.replaceAll(',', ''));
  const paisa = rupees * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return paisa <= MAX_PAISA ? paisa : null;
}

/** 1500050 → "15,000.50". Paisa are only shown when there are some. */
export function plainAmount(paisa: number): string {
  const size = Math.abs(paisa);
  const rupees = Math.floor(size / 100).toLocaleString('en-US');
  const rest = size % 100;
  return rest === 0 ? rupees : `${rupees}.${String(rest).padStart(2, '0')}`;
}

export function rupees(paisa: number): string {
  return `${paisa < 0 ? '−' : ''}Rs ${plainAmount(paisa)}`;
}
