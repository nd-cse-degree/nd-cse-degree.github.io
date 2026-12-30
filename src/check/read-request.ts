// What a request email says, read from its protected part: whether that part was
// changed after it was copied, the courses it lists, and its account of the record.
//
// It reads the emails the app writes — the request to the DGS (review-request.ts) and
// the three to the Grad Admin (grad-admin-request.ts) — in the words they use there, so
// a change of those words needs one here: tests/request-check.test.ts reads every
// request the student scenarios produce. No DOM.
import { isNotreDameInstitution } from '../data/names.ts';
import { BULLETS, CODE_LINE, MARKER_LINE, checkCodeOf, protectedPart } from '../ui/check-code.ts';
import { type Block, type MessageText, isCourseHeading } from './email-text.ts';

/** The transcript a course came from, by the row of the app it was imported in. */
export type Slot = 'nd' | 'bachelors' | 'masters' | 'phd';

export interface ListedCourse {
  /** '' for a course whose transcript prints no number. */
  courseId: string;
  title: string;
  /** '' for Notre Dame. */
  university: string;
  /** The transcript's own figure, not the Notre Dame credits made of it. */
  credits: number | undefined;
  grade: string;
  /** "72", when the letter is the student's reading of a mark. */
  mark?: string;
  term: string;
  typed: boolean;
  /** The parts the email says the student changed after the import: "grade", "credits" … */
  changed: string[];
  slot?: Slot;
}

export interface RequestFacts {
  /** By the check code; 'no-code' for an email copied before there was one. */
  protectedPart: 'intact' | 'changed' | 'no-code';
  courses: ListedCourse[];
  /** Part of its course list could not be read: never passed over in silence. */
  unread: boolean;
  /** Another course list stands outside the protected part (a second request under the
   * first, a table of the student's own): it is not compared, and is said not to be. */
  elsewhere?: true;
  /** How many courses the email says each transcript brought. */
  imported: Partial<Record<Slot, number>>;
  /** How many it says came from no transcript: typed in, or from before the app kept a source. */
  fromNone: number;
  /** What the email says the student left out, in its words; '' for nothing. */
  leftOut: string;
  gpa?: number;
  /** "Fall 2026". */
  entered?: string;
}

const SLOTS: [Slot, RegExp][] = [
  ['nd', /Notre Dame/],
  ['masters', /master/i], // before the bachelor's: "Previous Bachelor’s and Master’s Transcript" is the Master's row
  ['bachelors', /bachelor|undergraduate/i],
  ['phd', /Ph\.D\./],
];
const slotIn = (words: string): Slot | undefined => SLOTS.find(([, said]) => said.test(words))?.[0];

/** The transcript's figure in a Credits cell: "3", "2 (3 quarter credits on the
 * transcript)", "3 on the transcript (2 Notre Dame credits)", "1.5 of 3 (the rest …)". */
export function transcriptCredits(cell: string): number | undefined {
  const said = /([\d.]+)(?: [a-z]+)? credits on the transcript/.exec(cell) ?? /^([\d.]+) on the transcript/.exec(cell) ?? /^[\d.]+ of ([\d.]+)/.exec(cell) ?? /^([\d.]+)/.exec(cell);
  const n = Number(said?.[1]);
  return said && Number.isFinite(n) ? n : undefined;
}

/** One listed course, from its cells by heading. `heading` is the line above its table. */
function listedCourse(cell: (name: string) => string, heading: string): ListedCourse {
  const source = cell('Source');
  // The request to the DGS names the university in the heading over the table:
  // "Previous Master’s Transcript — Purdue University:".
  const named = cell('University') || cell('Where') || (/ — (.+?):?$/.exec(heading)?.[1] ?? 'Notre Dame');
  const changed = /then changed by me(?: \(([^)]*)\))?/.exec(source);
  const mark = /mark [“"]([^”"]*)[”"]/.exec(cell('Grade'))?.[1];
  const slot = /from my (.+?) transcript/.exec(source)?.[1] ?? (/^(?:Previous |Notre Dame)/.test(heading) ? heading.replace(/ — .*/, '') : undefined);
  const known = slot === undefined ? undefined : slotIn(slot);
  const id = cell('Course');
  return {
    courseId: /^N\/A$/i.test(id) ? '' : id,
    title: cell('Title'),
    university: named === 'Notre Dame' || isNotreDameInstitution(named) ? '' : named,
    credits: transcriptCredits(cell('Credits')),
    grade: cell('Grade').replace(/ \(.*/, ''),
    ...(mark !== undefined ? { mark } : {}),
    term: cell('Term'),
    typed: /typed by me/.test(source) || /^Entered by hand/.test(heading),
    changed: changed ? (changed[1] ?? '').split(', ').filter((f) => f !== '') : [],
    ...(known ? { slot: known } : {}),
  };
}

/** "CSE 60111 Complexity": the number, then the title. A subject can be two or three
 * words in capitals ("COMP SCI 701", "E E 330"). */
const NUMBER_THEN_TITLE = /^(N\/A|\S*\d\S*|\S+ \S*\d\S*|(?:[\p{Lu}&./-]+ ){2,3}\S*\d\S*)(?: (.*))?$/u;

/** A list's mark at the start of a line: the plain copy's "- ", or a bullet that a mail program wrote. */
const LIST_MARK = new RegExp(`^(?:[-*]\\s+|[${BULLETS}]\\s*)`);

/** The courses in the blocks below the marker line, whose words are `words`. */
function listedCourses(blocks: readonly Block[], words: string): Pick<RequestFacts, 'courses' | 'unread'> {
  const courses: ListedCourse[] = [];
  // As many tables read as there are rows of headings among the words? (Until October 30,
  // 2026 the plain copy drew its columns with "|": those are not read, and said to be unread.)
  const tables = blocks.flatMap((b) => ('table' in b ? b.table.filter(isCourseHeading) : [])).length;
  let unread = [...words.replace(/[\s\u00A0]+/g, '').matchAll(/Credits\|?(?:NDcredits\|?)?Grade\|?Term/gi)].length > tables;
  let heading = '';
  blocks.forEach((b, at) => {
    if ('table' in b) {
      const names = b.table.find(isCourseHeading)!.map((n) => n.toLowerCase());
      for (const row of b.table) {
        if (isCourseHeading(row) || row.every((c) => c === '')) continue;
        if (row.length !== names.length) unread = true;
        else courses.push(listedCourse((name) => row[names.indexOf(name.toLowerCase())] ?? '', heading));
      }
      return;
    }
    if (/^(?:Notre Dame|Entered by hand|Previous .+ Transcript).*:$/.test(b.line)) heading = b.line;
    // The plain copy of the request to the DGS: "- CSE 60111 Complexity and
    // Algorithms", its facts and its source on the lines beneath.
    const name = LIST_MARK.test(b.line) ? b.line.replace(LIST_MARK, '') : undefined;
    const lineAt = (i: number): string => { const next = blocks[i]; return next && 'line' in next ? next.line : ''; };
    const factsAt = (i: number): RegExpExecArray | null => /^Credits: (.*?) · Grade: (.*?) · Term: (.*)$/.exec(lineAt(i));
    if (factsAt(at) && !LIST_MARK.test(lineAt(at - 1))) unread = true;
    const facts = factsAt(at + 1);
    if (name === undefined || !facts) return;
    const [, id, title] = NUMBER_THEN_TITLE.exec(name) ?? [undefined, 'N/A', name];
    let source = '';
    for (let i = at + 2; lineAt(i) !== '' && !LIST_MARK.test(lineAt(i)); i++) source = /^Source: (.*)$/.exec(lineAt(i))?.[1] ?? source;
    const cells: Record<string, string> = { Course: id ?? '', Title: title ?? '', Credits: facts[1]!, Grade: facts[2]!, Term: facts[3]!, Source: source };
    courses.push(listedCourse((c) => cells[c] ?? '', heading));
  });
  // Once each: a course of an earlier Notre Dame program can be asked about under two
  // headings. Two rows that differ in anything are two.
  const seen = new Set<string>();
  const once = courses.filter((c) => {
    const key = [c.courseId, c.title, c.term, c.university, c.credits, c.grade].join('|');
    return !seen.has(key) && seen.add(key) !== undefined;
  });
  return { courses: once, unread };
}

const holdsCourses = (b: Block): boolean => 'table' in b || /^Credits: .* · Grade: .* · Term: /.test(b.line);

/** The request in a message, or undefined for a message that is none of the app's requests. */
export function readRequest(message: MessageText): RequestFacts | undefined {
  const part = protectedPart(message.words);
  if (!part) return undefined;
  const from = message.blocks.findIndex((b) => 'line' in b && MARKER_LINE.test(b.line)) + 1;
  const end = message.blocks.findIndex((b, i) => i >= from && 'line' in b && CODE_LINE.test(b.line));
  const blocks = message.blocks.slice(from, end < 0 ? undefined : end);
  const lines = blocks.flatMap((b) => ('line' in b ? [b.line.replace(LIST_MARK, '')] : []));
  const imported: Partial<Record<Slot, number>> = {};
  let fromNone = 0;
  for (const l of lines.filter((x) => /^(?:My courses|Courses): /.test(x))) {
    for (const [, n] of l.matchAll(/(\d+) (?:typed by me|with no recorded source)/g)) fromNone += Number(n);
    for (const [, n, transcript] of l.matchAll(/(\d+) imported from my (.+?) transcript/g)) {
      const slot = slotIn(transcript!);
      if (slot) imported[slot] = (imported[slot] ?? 0) + Number(n);
    }
  }
  const gpa = Number(/^GPA: (\d\.\d+)/.exec(lines.find((l) => l.startsWith('GPA: ')) ?? '')?.[1]);
  const entered = lines.map((l) => /^Program: .*\bentered ((?:Fall|Spring|Summer) \d{4})/.exec(l)?.[1]).find((x) => x !== undefined);
  return {
    protectedPart: part.code === undefined ? 'no-code' : checkCodeOf(part.text) === part.code ? 'intact' : 'changed',
    ...listedCourses(blocks, part.text),
    ...(message.blocks.some((b, i) => (i < from || (end >= 0 && i > end)) && holdsCourses(b)) ? { elsewhere: true as const } : {}),
    imported,
    fromNone,
    leftOut: lines.filter((l) => / but left out by me: /.test(l)).join(' '),
    ...(Number.isFinite(gpa) ? { gpa } : {}),
    ...(entered !== undefined ? { entered } : {}),
  };
}
