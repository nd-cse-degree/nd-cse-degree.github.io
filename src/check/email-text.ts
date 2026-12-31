// A received message as lines and course tables, in reading order — what the check
// page compares with the transcripts. The student pastes one of two copies: the HTML
// one (tables) or, with "paste without formatting", the plain one, whose tables are
// lines with tabs between the cells.
//
// Read the sender's HTML only in an inert template. Its nodes are never inserted
// into the page. Only words and table cells leave this function.

export type Block = { line: string } | { table: string[][] };
export interface MessageText {
  /** Every word of the message, in order: what the check code is computed over. */
  words: string;
  blocks: Block[];
}

const tidy = (s: string): string => s.replace(/[\s\u00A0]+/g, ' ').trim();

/** The headings of the requests' course tables. A row of them starts one: the other
 * tables of a message are its layout, and are read as lines. */
const HEADINGS = ['Course', 'Title', 'Credits', 'Grade', 'Term'];
export const isCourseHeading = (row: readonly string[]): boolean => HEADINGS.every((h) => row.some((c) => c.toLowerCase() === h.toLowerCase()));

/** The cells of a line of a plain table. A mail program may turn a tab into spaces:
 * two or more are then the cells' gap. */
const cellsOf = (l: string): string[] => (l.includes('\t') ? l.split('\t') : l.trim().split(/[ \u00A0]{2,}/)).map(tidy);

/** Lines as blocks. A row of the headings starts a course table, which lasts as long as
 * the lines have cells — also in an HTML message, into which the plain copy was pasted. */
function blocksOf(lines: readonly string[]): Block[] {
  const blocks: Block[] = [];
  let table: string[][] | undefined;
  for (const l of lines) {
    const cells = cellsOf(l);
    if (isCourseHeading(cells)) blocks.push({ table: (table = [cells]) });
    else if (table && cells.length > 1) table.push(cells);
    else {
      table = undefined;
      if (tidy(l) !== '') blocks.push({ line: tidy(l) });
    }
  }
  return blocks;
}

/** What no mail program shows. (It does show a NOSCRIPT: it runs no script.) */
const SKIPPED = new Set(['STYLE', 'SCRIPT', 'TITLE', 'TEMPLATE', 'HEAD']);
const OWN_LINE = /^(?:P|DIV|LI|UL|OL|TR|TD|TH|TABLE|H[1-6]|BLOCKQUOTE|PRE|HR|BR|SECTION|ARTICLE|DL|DT|DD|CENTER)$/;

export function readHtmlMessage(html: string): MessageText {
  // Keep the markup inert even when a message includes images or frames. Never
  // attach this template or any of its contents to the live document.
  const template = document.createElement('template');
  // Blink checks inline styles against the page policy even in a template.
  // An HTML character reference decodes back to the exact letter in prose and
  // attribute values, but not in an attribute name. Leave the check text intact.
  template.innerHTML = html.replace(/\bs(?=tyle\s*=)/gi, (s) => (s === 'S' ? '&#83;' : '&#115;'));
  const blocks: Block[] = [];
  let words = '';
  let line = '';
  let lines: string[] = [];
  const endLine = (): void => {
    if (tidy(line) !== '') lines.push(line);
    line = '';
  };
  const endLines = (): void => {
    endLine();
    for (const b of blocksOf(lines)) blocks.push(b); // one by one: a very long message has more than one call takes
    lines = [];
  };
  const said = (text: string): void => {
    words += text;
    line += text;
  };
  const read = (node: Node): void => {
    // A line break in the file is a space, as a browser shows it; a tab is a pasted table's.
    if (node.nodeType === Node.TEXT_NODE) return said((node.textContent ?? '').replace(/[ \r\n]+/g, (gap) => (/[\r\n]/.test(gap) ? ' ' : gap)));
    if (!(node instanceof Element) && node.nodeType !== Node.ELEMENT_NODE) return;
    const e = node as HTMLElement;
    if (SKIPPED.has(e.tagName)) return;
    // Gmail draws some signs (a tick, an arrow) as small pictures named by the sign. A name
    // with a letter or a digit is none: the picture could show something else.
    if (e.tagName === 'IMG') {
      const sign = e.hasAttribute('data-emoji') || e.hasAttribute('goomoji') ? (e.getAttribute('alt') ?? '') : '';
      return /[\p{L}\p{N}]/u.test(sign) ? undefined : said(sign);
    }
    if (e.tagName === 'TABLE') {
      const rows = [...(e as HTMLTableElement).rows].map((r) => [...r.cells].map((c) => tidy(c.textContent ?? '')));
      if (rows.some(isCourseHeading)) {
        endLines();
        blocks.push({ table: rows });
        words += e.textContent ?? '';
        return;
      }
    }
    const own = OWN_LINE.test(e.tagName);
    if (own) endLine();
    e.childNodes.forEach(read);
    if (own) endLine();
  };
  template.content.childNodes.forEach(read);
  endLines();
  return { words, blocks };
}

/** A mail program may cut a plain message into lines of at most 78 characters. The
 * app's requests always have longer ones, so a message without any was cut. A line is
 * joined to the one before when its first word would not have fitted there; in a course
 * table, also when that one is no whole row yet. */
function uncut(lines: readonly string[]): string[] {
  if (lines.some((l) => l.length > 80)) return [...lines];
  const whole: string[] = [];
  let room = 0; // what the last line, as cut, left of its 78 characters
  let row = 0; // how many cells a row has, inside a course table
  for (const l of lines) {
    const before = whole.at(-1) ?? '';
    const cells = cellsOf(l).length;
    const tooLong = (/^[^ ]+/.exec(l)?.[0].length ?? 0) + 1 > room;
    if (tidy(l) === '') row = 0;
    const joins = before.length < 20000 && tidy(before) !== '' && tidy(l) !== '' && !isCourseHeading(cellsOf(l)) && (row > 0 ? cellsOf(before).length < row || (cells === 1 && tooLong) : tooLong && !/^(?:- |Credits: |Source: |Check code: |\(|-{5})/.test(l));
    if (joins) whole[whole.length - 1] = `${before} ${l}`;
    else whole.push(l);
    if (row === 0 && isCourseHeading(cellsOf(whole.at(-1)!))) row = cellsOf(whole.at(-1)!).length;
    room = 78 - l.trimEnd().length;
  }
  return whole;
}

/** The plain copy. A forwarded one has "> " before each line; the check code was
 * computed without them. */
export function readPlainMessage(text: string, marker: RegExp): MessageText {
  const lines = text.split(/\r?\n/);
  const quoted = lines.some((l) => /^\s*>/.test(l) && marker.test(l));
  const own = uncut(quoted ? lines.map((l) => l.replace(/^(?:\s*>)+ ?/, '')) : lines);
  return { words: own.join('\n'), blocks: blocksOf(own) };
}
