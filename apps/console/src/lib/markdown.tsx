import { Fragment, type ReactNode } from 'react';

/**
 * Minimal markdown renderer for the repo's own docs: headings, lists, tables, code, quotes, emphasis, links.
 * Builds React elements (never innerHTML), so file contents cannot inject markup.
 * shortcut: no nested lists or HTML passthrough; swap for a full parser if docs start needing them.
 */
export function Markdown({ source }: { source: string }) {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const out: ReactNode[] = [];
  let i = 0;
  const key = () => out.length;

  while (i < lines.length) {
    const line = lines[i]!;
    if (line.startsWith('```')) {
      const lang = line.slice(3).trim();
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.startsWith('```')) code.push(lines[i++]!);
      i++;
      out.push(
        <pre key={key()} tabIndex={0} data-lang={lang || undefined}>
          <code>{code.join('\n')}</code>
        </pre>,
      );
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      const level = h[1]!.length;
      const Tag = (`h${Math.min(level, 4)}`) as 'h1';
      out.push(<Tag key={key()}>{inline(h[2]!)}</Tag>);
      i++;
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(line.trim())) {
      out.push(<hr key={key()} />);
      i++;
      continue;
    }
    if (line.trim().startsWith('|') && lines[i + 1]?.trim().match(/^\|?\s*:?-{2,}/)) {
      const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = cells(line);
      i += 2;
      const body: string[][] = [];
      while (i < lines.length && lines[i]!.trim().startsWith('|')) body.push(cells(lines[i++]!));
      out.push(
        <table key={key()}>
          <thead>
            <tr>{head.map((c, j) => <th key={j}>{inline(c)}</th>)}</tr>
          </thead>
          <tbody>
            {body.map((r, ri) => (
              <tr key={ri}>{r.map((c, j) => <td key={j}>{inline(c)}</td>)}</tr>
            ))}
          </tbody>
        </table>,
      );
      continue;
    }
    if (line.startsWith('>')) {
      const quote: string[] = [];
      while (i < lines.length && lines[i]!.startsWith('>')) quote.push(lines[i++]!.replace(/^>\s?/, ''));
      out.push(<blockquote key={key()}>{quote.map((q, j) => <Fragment key={j}>{inline(q)}<br /></Fragment>)}</blockquote>);
      continue;
    }
    const listRe = /^\s*(?:[-*]|\d+\.)\s+(.*)$/;
    if (listRe.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items: string[] = [];
      while (i < lines.length && listRe.test(lines[i]!)) items.push(listRe.exec(lines[i++]!)![1]!);
      const List = ordered ? 'ol' : 'ul';
      out.push(<List key={key()}>{items.map((it, j) => <li key={j}>{inline(it)}</li>)}</List>);
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !/^(#|```|>|\||\s*(?:[-*]|\d+\.)\s)/.test(lines[i]!)) para.push(lines[i++]!);
    if (para.length === 0) para.push(lines[i++]!);
    out.push(<p key={key()}>{inline(para.join(' '))}</p>);
  }
  return <div className="md">{out}</div>;
}

function inline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*]+\*)|(\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    const t = m[0];
    if (m[1]) nodes.push(<code key={m.index}>{t.slice(1, -1)}</code>);
    else if (m[2]) nodes.push(<strong key={m.index}>{t.slice(2, -2)}</strong>);
    else if (m[3]) nodes.push(<em key={m.index}>{t.slice(1, -1)}</em>);
    else {
      const lm = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(t)!;
      const url = lm[2]!;
      // Only http(s) links are clickable; relative repo paths render as text
      nodes.push(/^https?:\/\//.test(url) ? <a key={m.index} href={url} target="_blank" rel="noreferrer">{lm[1]}</a> : <span key={m.index} className="mono">{lm[1]}</span>);
    }
    last = m.index + t.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}
