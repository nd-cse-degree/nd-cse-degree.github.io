// Where each course on the record came from (DGS 2026-10-11, item 6: "make
// the MSCSE-along-the-way request safe to act on"). The Grad Admin processes
// what the request lists, so it says which rows the app read from a
// transcript, which the student typed, and which the student changed after
// the app read them — and that milestone dates and approval ticks are the
// student's own statements. In the student's voice, as the emails are.
//
// A row saved before these labels existed (2026-10-11) carries no source; it
// says so rather than guessing — except a Notre Dame import, which has always
// been marked (`fromNdTranscript`).
import { courseNameWithTitle } from '../data/external.ts';
import { creditsPhrase } from '../engine/credits.ts';
import { termLabel } from '../engine/term.ts';
import { milestoneIsRead, type CourseEntry, type ImportedField, type LeftOutCourse, type Milestones, type Student } from '../engine/types.ts';
import { leftOutCourses } from './left-out.ts';

const SLOT_WORD = { bachelors: 'bachelor’s', masters: 'master’s', phd: 'Ph.D.' } as const;
/** Each imported field in words, for "changed by me (grade)" here and the
 * preview's "what you changed" list (external-upload.ts) — the one map
 * since 2026-10-22 (blue-team review 2026-10-17, W9). */
export const FIELD_WORD: Record<ImportedField, string> = { course: 'course number', title: 'title', credits: 'credits', term: 'term', grade: 'grade', level: 'level' };

export type SourceKind = 'nd' | 'transcript' | 'changed' | 'typed' | 'unrecorded';

/** A transcript in words: "my Notre Dame transcript". */
function transcriptWords(t: LeftOutCourse['transcript'] | undefined): string {
  return t === undefined || t === 'nd' ? 'my Notre Dame transcript' : `my ${SLOT_WORD[t]} transcript`;
}

/** One course's source: "imported from my Notre Dame transcript", "typed by
 * me", "imported from my master’s transcript, then changed by me (grade)".
 * `short` leaves the transcript out, for a table whose heading names it (the
 * request to the DGS, 2026-12-29). */
export function sourceOf(c: CourseEntry): { kind: SourceKind; text: string; short: string } {
  const said = (kind: SourceKind, text: string, short = text): { kind: SourceKind; text: string; short: string } => ({ kind, text, short });
  if (c.typedByStudent) return said('typed', 'typed by me');
  if (c.imported !== undefined || c.fromNdTranscript) {
    const from = `imported from ${transcriptWords(c.imported?.transcript)}`;
    if (c.changedOnImport && c.changedOnImport.length > 0) {
      const changed = `, then changed by me (${c.changedOnImport.map((f) => FIELD_WORD[f]).join(', ')})`;
      return said('changed', `${from}${changed}`, `imported${changed}`);
    }
    return said(c.fromNdTranscript || c.imported?.transcript === 'nd' ? 'nd' : 'transcript', from, 'imported');
  }
  return said('unrecorded', 'source not recorded (entered before October 11, 2026)');
}

/** The courses the student left out, a sentence per transcript without its full
 * stop (DGS 2026-12-29; W-CL1245): "Read from my master’s transcript (Texas
 * State University) but left out by me: CS 59901 Sample Topics (3 credits, C,
 * Fall 2022)" — "read", since a scan can be misread. Nothing when there are none. */
export function leftOutLines(student: Student): string[] {
  const byTranscript = new Map<string, string[]>();
  for (const r of leftOutCourses(student)) {
    const from = `${transcriptWords(r.transcript)}${r.institution ? ` (${r.institution})` : ''}`;
    const facts = [
      r.credits === undefined ? '' : creditsPhrase(r.credits),
      r.grade === undefined ? (r.mark ?? '') : r.grade === 'IP' ? 'in progress' : r.grade,
      r.term === undefined ? '' : termLabel(r.term),
    ].filter((x) => x !== '');
    const said = [facts.join(', '), r.changed === undefined ? '' : `changed by me: ${r.changed.map((f) => FIELD_WORD[f]).join(', ')}`].filter((x) => x !== '').join('; ');
    byTranscript.set(from, [...(byTranscript.get(from) ?? []), `${courseNameWithTitle(r)}${said !== '' ? ` (${said})` : ''}`]);
  }
  return [...byTranscript].map(([from, courses]) => `Read from ${from} but left out by me: ${courses.join('; ')}`);
}

/** The emails' account of the whole record, a sentence each: "My courses: 14
 * imported from my Notre Dame transcript; 4 imported from my master’s
 * transcript; 2 typed by me.", what the student left out (DGS 2026-12-29), and
 * "The milestone dates and the approvals I ticked are my own entries." None for
 * an empty record. */
export function sourcesSentences(student: Student): string[] {
  const sources = courseSources(student);
  return [
    ...(sources !== undefined ? [`My courses: ${sources}.`] : []),
    ...leftOutLines(student).map((l) => `${l}.`),
    ...(hasOwnStatements(student) ? ['The milestone dates and the approvals I ticked are my own entries.'] : []),
  ];
}
/** The same on one line: the advisor summary and Print. */
export function sourcesLine(student: Student): string | undefined {
  const said = sourcesSentences(student);
  return said.length > 0 ? said.join(' ') : undefined;
}

/** Where the courses came from, counted: "5 imported from my Notre Dame
 * transcript; 10 imported from my master’s transcript" — or undefined with no
 * course. The Grad Admin request's bullet (DGS 2026-10-28) and `sourcesLine`. */
export function courseSources(student: Student): string | undefined {
  const counts = new Map<string, number>();
  const bump = (k: string): void => void counts.set(k, (counts.get(k) ?? 0) + 1);
  for (const c of student.courses) {
    const s = sourceOf(c);
    if (s.kind === 'changed') bump(`imported from ${transcriptWords(c.imported?.transcript)}, then changed by me`);
    else if (s.kind === 'nd' || s.kind === 'transcript') bump(s.text);
    else if (s.kind === 'typed') bump('typed by me');
    else bump('with no recorded source (entered before October 11, 2026)');
  }
  const parts = [...counts].map(([what, n]) => `${n} ${what}`);
  return parts.length > 0 ? parts.join('; ') : undefined;
}

/** Any milestone date the page reads, or any approval the student ticked. */
export function hasOwnStatements(student: Student): boolean {
  const m = student.milestones as Record<string, unknown>;
  const dated = Object.entries(m).some(([k, v]) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && k !== 'advisorName' && k !== 'advisorName2' && milestoneIsRead(student.program, k as keyof Milestones));
  return dated || student.courses.some((c) => c.dgsApproved === true) || student.attestations.transferRecorded === true;
}
