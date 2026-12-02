/** Stroke icon set (24px grid, 1.75 stroke) so every icon shares one visual weight. */
const PATHS = {
  shield: 'M12 3 4.5 6v6c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z',
  shieldCheck: 'M12 3 4.5 6v6c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z|m9 12 2 2 4-4',
  gauge: 'M12 14l4-4|M3.3 17a9 9 0 1 1 17.4 0',
  activity: 'M3 12h4l3-8 4 16 3-8h4',
  gitBranch: 'M6 3v12|M18 9a3 3 0 1 0 0-.01|M6 21a3 3 0 1 0 0-.01|M18 9c0 6-12 3-12 9',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18|M3 12h18|M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3',
  book: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z|M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5',
  sliders: 'M4 6h10|M18 6h2|M16 4v4|M4 12h4|M12 12h8|M10 10v4|M4 18h12|M20 18h0|M18 16v4',
  scan: 'M4 8V5a1 1 0 0 1 1-1h3|M16 4h3a1 1 0 0 1 1 1v3|M20 16v3a1 1 0 0 1-1 1h-3|M8 20H5a1 1 0 0 1-1-1v-3|M7 12h10',
  settings: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6|M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1',
  flask: 'M9 3h6|M10 3v6L4.5 18.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3|M7.5 15h9',
  list: 'M9 6h11|M9 12h11|M9 18h11|M4.5 6h.01|M4.5 12h.01|M4.5 18h.01',
  fileText: 'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z|M14 3v5h5|M9 13h6|M9 17h6',
  code: 'm8 7-5 5 5 5|m16 7 5 5-5 5',
  bell: 'M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8|M10.3 20a2 2 0 0 0 3.4 0',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8|M4 21a8 8 0 0 1 16 0',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14|m20 20-4-4',
  x: 'M6 6l12 12|M18 6 6 18',
  check: 'm5 12 5 5 9-10',
  alert: 'M12 3 2 20h20z|M12 10v4|M12 17h.01',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18|M12 11v5|M12 8h.01',
  ban: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18|M5.6 5.6l12.8 12.8',
  eraser: 'm7 21-4-4 11-11 7 7-8 8z|M7 21h13|m9.5 8.5 6 6',
  copy: 'M9 9h11v11H9z|M5 15H4V4h11v1',
  download: 'M12 4v11|m7 10 5 5 5-5|M4 20h16',
  play: 'M7 4v16l13-8z',
  stop: 'M6 6h12v12H6z',
  refresh: 'M20 11a8 8 0 0 0-14.9-3.9L3 9|M3 4v5h5|M4 13a8 8 0 0 0 14.9 3.9L21 15|M21 20v-5h-5',
  plus: 'M12 5v14|M5 12h14',
  trash: 'M4 7h16|M10 11v6|M14 11v6|M6 7l1 13h10l1-13|M9 7V4h6v3',
  arrowUp: 'm6 15 6-6 6 6',
  arrowDown: 'm6 9 6 6 6-6',
  arrowRight: 'M5 12h14|m13 6 6 6-6 6',
  external: 'M14 4h6v6|M20 4l-9 9|M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  keyboard: 'M3 6h18v12H3z|M7 10h.01|M11 10h.01|M15 10h.01|M7 14h10',
  hash: 'M5 9h14|M5 15h14|M10 4 8 20|M16 4l-2 16',
  lock: 'M6 11h12v10H6z|M8 11V7a4 4 0 0 1 8 0v4',
  menu: 'M4 6h16|M4 12h16|M4 18h16',
  pause: 'M8 5v14|M16 5v14',
  radio: 'M12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2|M8.5 8.5a5 5 0 0 0 0 7|M15.5 8.5a5 5 0 0 1 0 7|M5.6 5.6a9 9 0 0 0 0 12.8|M18.4 5.6a9 9 0 0 1 0 12.8',
  layers: 'm12 3 9 5-9 5-9-5z|m3 13 9 5 9-5',
  receipt: 'M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z|M9 8h6|M9 12h6',
  cpu: 'M7 7h10v10H7z|M10 3v4|M14 3v4|M10 17v4|M14 17v4|M3 10h4|M3 14h4|M17 10h4|M17 14h4',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {PATHS[name].split('|').map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

export function BrandMark() {
  return (
    <svg viewBox="0 0 32 32" className="brand-mark" aria-hidden="true">
      <defs>
        <linearGradient id="sg-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8B7CFF" />
          <stop offset="1" stopColor="#48C8E8" />
        </linearGradient>
      </defs>
      <path d="M16 2 4 7v8c0 7.5 5.1 13.4 12 15 6.9-1.6 12-7.5 12-15V7z" fill="url(#sg-g)" />
      {/* portcullis: the gate in ShadowGate */}
      <path d="M12 11v10M16 10v12M20 11v10M10 14h12" stroke="#090B12" strokeWidth="2" strokeLinecap="round" opacity="0.8" />
    </svg>
  );
}
