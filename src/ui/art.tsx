import { useId } from 'react';

import type { Entry, Pot } from '../domain/ledger';

const BODY = 'M62 40C62 58 18 70 18 122C18 166 52 190 100 190C148 190 182 166 182 122C182 70 138 58 138 40Z';

/** A pot filled to its share (0 to 1) of all the money. Decoration: the amounts are written next to it. */
export function PotArt({ pot, share }: { pot: Pot; share: number }) {
  const id = useId();
  const level = 186 - Math.min(1, Math.max(0, share)) * 132;
  return (
    <svg className={`art ${pot}`} viewBox="0 0 200 206" aria-hidden="true">
      <defs>
        <clipPath id={`${id}body`}>
          <path d={BODY} />
        </clipPath>
        <linearGradient id={`${id}fill`} x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="var(--light)" />
          <stop offset="1" stopColor="var(--deep)" />
        </linearGradient>
      </defs>
      <ellipse cx="104" cy="194" rx="70" ry="9" className="shadow" />
      <path d={BODY} className="glass" />
      <g clipPath={`url(#${id}body)`}>
        {share > 0 && (
          <g className="level" style={{ transform: `translateY(${level}px)` }}>
            <path d="M0 0C34 -9 66 9 100 0S166 -9 200 0V200H0Z" fill={`url(#${id}fill)`} />
            <path d="M0 0C34 -9 66 9 100 0S166 -9 200 0" className="surface" />
          </g>
        )}
        <path d="M130 30C150 70 176 84 176 126C176 166 146 186 104 194H200V30Z" className="shade" />
        <path d="M36 112C38 92 48 82 58 74" className="shine" />
      </g>
      <path d="M52 26C52 20 58 18 66 18H134C142 18 148 20 148 26C148 34 142 40 134 40H66C58 40 52 34 52 26Z" className="rim" />
    </svg>
  );
}

const ICONS = {
  home: 'M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z',
  history: 'M12 7v5l3 2M4.5 9A8 8 0 1 1 4 12M4 5v4h4',
  summary: 'M6 20v-6M12 20V5M18 20v-9',
  plans: 'M6 21V4M6 5h11l-2.5 4L17 13H6',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  out: 'M7 17 17 7M9 7h8v8',
  in: 'M17 7 7 17M15 17H7V9',
  move: 'M4 9h15l-4-4M20 15H5l4 4',
  opening: 'M12 5v14M5 12h14',
  paste: 'M5 6h14v10H11l-4 4v-4H5z',
  match: 'm5 12 5 5L20 7',
  back: 'M19 12H5M11 6l-6 6 6 6',
};
export type IconName = keyof typeof ICONS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

/** Coloured by the pot the money touched, or both. */
export function EntryIcon({ entry }: { entry: Entry }) {
  const pot = entry.kind === 'transfer' ? 'mine' : entry.mine !== 0 && entry.other !== 0 ? 'both' : entry.mine !== 0 ? 'mine' : 'other';
  return (
    <span className={`badge ${pot}`}>
      <Icon name={entry.kind === 'transfer' ? 'move' : entry.kind} />
    </span>
  );
}
