import { z } from 'zod';

import type { Change } from './changes';

const Handed = z
  .array(z.object({ id: z.uuid(), at: z.number().int().nonnegative(), text: z.string().trim().min(1).max(1000) }))
  .max(20);

/**
 * Bank messages the Android app puts after the # when it opens the page, so they never reach the web host.
 * Any link could do the same, so they only ever wait for the person to pick a pot, like every message.
 */
export function readPhoneMessages(hash: string): Change[] {
  const text = new URLSearchParams(hash.replace(/^#/, '')).get('sms');
  if (!text) return [];
  try {
    return Handed.parse(JSON.parse(text)).map(({ id, at, text: message }) => ({
      op: 'put',
      table: 'messages',
      row: { id, receivedAt: at, from: 'Phone', text: message, status: 'new' },
    }));
  } catch {
    return [];
  }
}
