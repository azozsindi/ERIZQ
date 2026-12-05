import React from 'react';

/**
 * XSS-safe, zero-HTML-injection Markdown renderer built purely with React elements.
 * Supports headings, bold/code inline spans, bullet & numbered lists, dividers, and GFM tables
 * with tabular numeral styling for financial metrics.
 */

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  // Split on **bold** and `code` tokens safely
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      return (
        <strong key={key} className="font-bold text-[#111111]">
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return (
        <code
          key={key}
          className="rounded bg-[#F6F5F2] px-1.5 py-0.5 font-mono text-[12px] text-[#161513] tabular-nums"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={key}>{token}</React.Fragment>;
  });
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = trimmed
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

export function AnalystMarkdown({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^[-*_]{3,}$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className="my-3 border-[#E6E3DC]" />);
      i += 1;
      continue;
    }

    // Markdown table (header + separator + rows)
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headers = parseTableRow(trimmed);
      const startIdx = i;
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && !isTableSeparatorLine(lines[i])) {
        rows.push(parseTableRow(lines[i]));
        i += 1;
      }

      blocks.push(
        <div
          key={`tbl-${startIdx}`}
          className="my-3 overflow-x-auto rounded-xl border border-[#E6E3DC] bg-white"
        >
          <table className="w-full min-w-[460px] border-collapse text-start text-xs">
            <thead>
              <tr className="border-b border-[#E6E3DC] bg-[#FAF8F4]">
                {headers.map((h, hIdx) => (
                  <th
                    key={`th-${startIdx}-${hIdx}`}
                    className="px-3 py-2.5 text-start font-bold text-[#161513] whitespace-nowrap"
                  >
                    {renderInline(h, `th-${startIdx}-${hIdx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE6]">
              {rows.map((row, rIdx) => (
                <tr key={`tr-${startIdx}-${rIdx}`} className="hover:bg-[#FAF9F6]">
                  {headers.map((_, cIdx) => {
                    const cell = row[cIdx] ?? '';
                    const looksNumeric = /^[\d,.\-+%ر.سSAR\s]+$/.test(cell.replace(/\*\*/g, ''));
                    return (
                      <td
                        key={`td-${startIdx}-${rIdx}-${cIdx}`}
                        className={`px-3 py-2 text-[#161513] ${
                          looksNumeric ? 'font-mono tabular-nums whitespace-nowrap' : ''
                        }`}
                      >
                        {renderInline(cell, `td-${startIdx}-${rIdx}-${cIdx}`)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Headings (# / ## / ### / ####)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const headingClass =
        level === 1
          ? 'mt-4 mb-2 text-base font-bold text-[#111111]'
          : level === 2
            ? 'mt-4 mb-1.5 text-sm font-bold text-[#111111]'
            : 'mt-3 mb-1 text-[13px] font-bold text-[#8F7748]';
      blocks.push(
        <h3 key={`h-${i}`} className={headingClass}>
          {renderInline(text, `h-${i}`)}
        </h3>,
      );
      i += 1;
      continue;
    }

    // Unordered list (- or * or •)
    if (/^[-*•]\s+/.test(trimmed)) {
      const startIdx = i;
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${startIdx}`} className="my-2 space-y-1.5 ps-4 text-[13px] leading-relaxed text-[#262421]">
          {items.map((item, idx) => (
            <li key={`uli-${startIdx}-${idx}`} className="list-disc marker:text-[#C6B697]">
              {renderInline(item, `uli-${startIdx}-${idx}`)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list (1. 2. 3.)
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const startIdx = i;
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${startIdx}`} className="my-2 space-y-1.5 ps-5 text-[13px] leading-relaxed text-[#262421]">
          {items.map((item, idx) => (
            <li key={`oli-${startIdx}-${idx}`} className="list-decimal marker:font-mono marker:font-semibold marker:text-[#8F7748]">
              {renderInline(item, `oli-${startIdx}-${idx}`)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Standard paragraph (join consecutive plain lines)
    const startIdx = i;
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^#{1,4}\s+/.test(lines[i].trim()) &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+[.)]\s+/.test(lines[i].trim()) &&
      !/^[-*_]{3,}$/.test(lines[i].trim()) &&
      !(lines[i].trim().includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]))
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    blocks.push(
      <p key={`p-${startIdx}`} className="my-1.5 text-[13.5px] leading-7 text-[#161513] tabular-nums">
        {renderInline(paraLines.join(' '), `p-${startIdx}`)}
      </p>,
    );
  }

  return <div className="space-y-1">{blocks}</div>;
}
