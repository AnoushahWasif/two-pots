import { CATEGORIES, type Entry } from './ledger';

type Known = (typeof CATEGORIES)[number];

// Names that show up in card messages here. Whole words only, so "shell" doesn't match "Michelle".
const WORDS: [Known, string][] = [
  ['Food', 'kfc|mcdonalds?|foodpanda|cheezious|pizza|burger|restaurants?|cafe|coffee|bakery|bakers?|sweets|kitchen|bbq|biryani|savour|hardees|subway|imtiaz|carrefour|metro|al-?fatah|naheed|mart|grocery|groceries'],
  ['Travel', 'careem|uber|indrive|yango|bykea|shell|pso|total parco|petrol|petroleum|fuel|filling|daewoo|faisal movers|railways?|airlines?|pia|airblue|airsial|toll'],
  ['Shopping', 'daraz|khaadi|sapphire|gul ahmed|limelight|outfitters|bata|servis|junaid jamshed|alkaram|nishat|boutique|fabrics?|garments?|store|mall'],
  ['Bills', 'electric|k-?electric|lesco|iesco|gepco|mepco|fesco|sngpl|ssgc|ptcl|nayatel|stormfiber|jazz|zong|ufone|telenor|internet|electricity|gas bill|water bill'],
  ['Health', 'pharmacy|hospital|clinic|medical|chemists?|laboratory|lab|dvago|doctor'],
];

/** What was chosen last time for the same name, or what the name itself says. Empty when it can't tell. */
export function guessCategory(entries: readonly Entry[], name: string): string {
  const same = name.trim().toLowerCase();
  if (same) {
    const latest = entries
      .filter((entry) => entry.kind === 'out' && entry.category && entry.note.trim().toLowerCase() === same)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)[0];
    if (latest) return latest.category;
  }
  const known: readonly string[] = CATEGORIES;
  return WORDS.find(([category, words]) => known.includes(category) && new RegExp(`\\b(?:${words})\\b`, 'i').test(name))?.[0] ?? '';
}

/** The usual ones, then any that were typed in. */
export const allCategories = (entries: readonly Entry[]) =>
  [...new Set([...CATEGORIES, ...entries.map((entry) => entry.category)].filter(Boolean))];
