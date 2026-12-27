// What the imported transcripts say about the student's earlier degrees — the
// answers the opening dialog used to ask for (DGS 2026-10-08, Option 1: "ask
// only the program up front; read the rest from the transcripts and let the
// student change it"). Pure: a transcript reading in, a partial answer out,
// each part with where it came from, so the page can say "read from your
// transcript" beside it. The readings themselves, and what a transcript can and
// cannot settle: background-from-transcript.ts, which loads with the imports
// (2026-12-24).
//
// A reading only FILLS IN the questions; it never applies the answer. The
// student confirms it — by answering what is left, or with "Done" — so a
// question no transcript can answer (the Notre Dame MSCSE beside a master's
// elsewhere) is always seen (review of Option 1, 2026-10-08).
import type { Program, Student } from '../engine/types.ts';
import { applyBackground, completeBackground, samePlaceOf, type Background } from './background.ts';
import { asksAlsoElsewhere, deriveNdMasters, derivePriorMs } from './prior-nd.ts';

type Key = keyof Background;
/** Where a reading came from: the Notre Dame row or a previous row. */
export type ReadingSource = 'nd' | 'bachelors' | 'masters' | 'phd';

/** A partial earlier-degrees answer read from transcripts, with where each
 * part came from (shown to the student beside it). */
export interface BackgroundReading {
  answer: Partial<Background>;
  how: Partial<Record<Key, string>>;
  source: ReadingSource;
}

/** The follow-ups that belong to the graduate answer, and to the bachelor's:
 * a part read for one answer goes when that answer changes. */
const GRADUATE_FOLLOW_UPS: Key[] = ['finished', 'samePlace', 'combinedProgram', 'alsoElsewhere', 'transferredTerm', 'oneTranscript', 'elsewhereDegree'];
const BACHELORS_FOLLOW_UPS: Key[] = ['samePlace', 'combinedProgram', 'ndIntegrated', 'oneTranscript'];

/** Fold a transcript reading into the record (Option 1). Nothing changes once
 * the student has a complete answer — "imports no longer infer these once an
 * answer exists" (2026-09-22) — and a reading never overwrites a part already
 * there: it only fills gaps. One exception: a degree elsewhere read while the
 * student has said the Notre Dame MSCSE is "also held or started elsewhere"
 * (P3-prior-programs-1/-2). When this transcript contradicts a part READ from
 * another one, neither is kept: the part — with the follow-ups read for it —
 * is cleared for the student to answer; a part the student answered stays
 * theirs. The reading is never applied: the student confirms it (review of
 * Option 1, 2026-10-08). Says what happened, for the import's toast. */
export type ReadingResult = false | 'filled' | 'disagree';
export function mergeReading(s: Student, reading: BackgroundReading): ReadingResult {
  if (s.background !== undefined) return false;
  const draft: Partial<Background> = { ...(s.backgroundDraft ?? {}) };
  const read: Partial<Record<Key, string>> = { ...(s.backgroundRead ?? {}) };
  const from: Partial<Record<Key, ReadingSource>> = { ...(s.backgroundReadFrom ?? {}) };
  let changed = false;
  let disagree = false;
  const clear = (k: Key): void => {
    delete (draft as Record<string, unknown>)[k];
    delete read[k];
    delete from[k];
  };
  const fill = (k: Key, v: unknown, how: string | undefined): void => {
    const current = (draft as Record<string, unknown>)[k];
    if (current !== undefined) {
      if (read[k] !== undefined && JSON.stringify(current) !== JSON.stringify(v)) {
        clear(k);
        // What was read for the cleared answer goes with it.
        const followUps = k === 'graduate' ? GRADUATE_FOLLOW_UPS : k === 'bachelors' ? BACHELORS_FOLLOW_UPS : [];
        for (const f of followUps) if (read[f] !== undefined) clear(f);
        changed = true;
        disagree = true;
      }
      return;
    }
    (draft as Record<string, unknown>)[k] = v;
    if (how) {
      read[k] = how;
      from[k] = reading.source;
    }
    changed = true;
  };
  const { graduate, ...rest } = reading.answer;
  if (rest.bachelors !== undefined) fill('bachelors', rest.bachelors, reading.how.bachelors);
  if (graduate === 'elsewhere' && asksAlsoElsewhere(draft.graduate)) fill('alsoElsewhere', true, reading.how.graduate);
  else if (graduate !== undefined) fill('graduate', graduate, reading.how.graduate);
  // A reading's "finished" and "same university" describe the degree
  // elsewhere it read: they are filled only where the answer asks them about
  // that degree — not beside "No", nor beside another Notre Dame department
  // (whose "finished" is about that program), nor beside the MSCSE with "No"
  // to a degree elsewhere (review of Option 1, 2026-10-08).
  const aboutElsewhere = draft.graduate === 'elsewhere' || (asksAlsoElsewhere(draft.graduate) && draft.alsoElsewhere === true);
  for (const [k, v] of Object.entries(rest) as [Key, unknown][]) {
    if (k === 'bachelors') continue;
    if (k === 'finished' && (graduate === undefined || !aboutElsewhere)) continue;
    // Not beside a Notre Dame bachelor's either (red-team RT-125), nor beside
    // a Ph.D.: it cannot be a master's at the bachelor's university.
    const elsewhereDegree = draft.elsewhereDegree ?? rest.elsewhereDegree;
    if (k === 'samePlace' && (draft.graduate !== 'elsewhere' || samePlaceOf({ bachelors: draft.bachelors, elsewhereDegree, samePlace: true }) !== true)) continue;
    // The rows' two answers (DGS 2026-12-08) describe the degree elsewhere
    // too: one transcript or two only beside a degree at the bachelor's
    // university, the degree's kind only where it is asked.
    const samePlace = samePlaceOf({ bachelors: draft.bachelors, elsewhereDegree, samePlace: draft.samePlace ?? rest.samePlace });
    if (k === 'oneTranscript' && (draft.graduate !== 'elsewhere' || samePlace !== true)) continue;
    if (k === 'elsewhereDegree' && (!aboutElsewhere || (draft.graduate === 'elsewhere' && samePlace === true))) continue;
    fill(k, v, reading.how[k]);
  }
  if (!changed) return false;
  s.backgroundDraft = Object.keys(draft).length > 0 ? draft : undefined;
  s.backgroundRead = Object.keys(read).length > 0 ? read : undefined;
  s.backgroundReadFrom = Object.keys(from).length > 0 ? from : undefined;
  reconcileInferences(s);
  return disagree ? 'disagree' : 'filled';
}

/** An import removed while the answer is still a draft (review of Option 1,
 * 2026-10-08): what it read, and the student has not changed, goes — so the
 * next transcript is read afresh, not reported as a disagreement. */
export function forgetReadings(s: Student, source: ReadingSource): void {
  if (s.background !== undefined || !s.backgroundReadFrom) return;
  const draft: Partial<Background> = { ...(s.backgroundDraft ?? {}) };
  const read = { ...(s.backgroundRead ?? {}) };
  const from = { ...s.backgroundReadFrom };
  const drop = (k: Key): void => {
    delete (draft as Record<string, unknown>)[k];
    delete read[k];
    delete from[k];
  };
  for (const k of Object.keys(from) as Key[]) if (from[k] === source) drop(k);
  // A follow-up read for an answer that is now gone (a "same university?"
  // read against the master's just removed) goes too.
  if (draft.graduate === undefined) for (const k of GRADUATE_FOLLOW_UPS) if (read[k] !== undefined) drop(k);
  if (draft.bachelors === undefined) for (const k of BACHELORS_FOLLOW_UPS) if (read[k] !== undefined) drop(k);
  s.backgroundDraft = Object.keys(draft).length > 0 ? draft : undefined;
  s.backgroundRead = Object.keys(read).length > 0 ? read : undefined;
  s.backgroundReadFrom = Object.keys(from).length > 0 ? from : undefined;
  reconcileInferences(s);
}

/** The earlier-degrees draft and its read marks, kept by a Remove for its
 * Undo (coverage review, 2026-10-08: Remove forgets what the import read). */
export interface EarlierDegreesState {
  draft: Student['backgroundDraft'];
  read: Student['backgroundRead'];
  from: Student['backgroundReadFrom'];
}
export function earlierDegreesState(s: Student): EarlierDegreesState {
  return { draft: s.backgroundDraft && { ...s.backgroundDraft }, read: s.backgroundRead && { ...s.backgroundRead }, from: s.backgroundReadFrom && { ...s.backgroundReadFrom } };
}
/** Undo a Remove's taking back of "Prior graduate study" (DGS 2026-09-06:
 * Remove takes back one an import inferred) — only while the earlier-degrees
 * question is unanswered. Once it is answered the answer decides it
 * (`applyBackground`): a value put back from before a newer answer stood
 * beside it — "not finished" beside a completed master's, the §5.2 cap at 24
 * credits where the answer gives 6 (red-team RT-128, 2026-12-11). Both
 * imports' Undo use it. */
export function restorePriorMs(s: Student, before: { priorMs: Student['priorMs']; inferred: Student['priorMsInferred'] }): void {
  if (s.background !== undefined) return;
  s.priorMs = before.priorMs;
  s.priorMsInferred = before.inferred;
}

/** Undo a Remove's forgetting — only while the answer is still a draft. */
export function restoreEarlierDegrees(s: Student, state: EarlierDegreesState): void {
  if (s.background !== undefined) return;
  s.backgroundDraft = state.draft;
  s.backgroundRead = state.read;
  s.backgroundReadFrom = state.from;
  reconcileInferences(s);
}

/** The student's own answer, from the questions on the page or the Change
 * dialog: whatever they changed is theirs now, not "read from your
 * transcript", and a follow-up read for an answer they changed goes with it.
 * A complete answer is applied. */
export function answerBackground(s: Student, given: Partial<Background>): void {
  const b: Partial<Background> = { ...given };
  const before: Partial<Background> = s.background ?? s.backgroundDraft ?? {};
  const read = { ...(s.backgroundRead ?? {}) };
  const from = { ...(s.backgroundReadFrom ?? {}) };
  const dropReadFollowUps = (keys: Key[]): void => {
    for (const k of keys) if (read[k] !== undefined && JSON.stringify(before[k]) === JSON.stringify(b[k])) delete (b as Record<string, unknown>)[k];
  };
  if (before.graduate !== b.graduate) dropReadFollowUps(GRADUATE_FOLLOW_UPS);
  if (before.bachelors !== b.bachelors) dropReadFollowUps(BACHELORS_FOLLOW_UPS);
  for (const k of Object.keys(read) as Key[]) {
    if (JSON.stringify(before[k]) !== JSON.stringify(b[k])) {
      delete read[k];
      delete from[k];
    }
  }
  s.backgroundRead = Object.keys(read).length > 0 ? read : undefined;
  s.backgroundReadFrom = Object.keys(from).length > 0 ? from : undefined;
  const done = completeBackground(b, s.program);
  if (done) {
    applyBackground(s, done);
    s.backgroundDraft = undefined;
  } else {
    // Incomplete: a draft. (An applied answer made incomplete again — the
    // Change dialog cannot do it — is withdrawn, undoing what it settled.)
    if (s.background !== undefined) withdrawBackground(s, b);
    else {
      s.backgroundDraft = Object.keys(b).length > 0 ? b : undefined;
      reconcileInferences(s);
    }
  }
}

/** The student confirms a draft that is already complete — every part read
 * from transcripts, or left so by a program change ("Done", review of Option
 * 1, 2026-10-08): it is applied, and nothing is marked as read any more. */
export function confirmDraft(s: Student): boolean {
  if (s.background !== undefined || s.backgroundDraft === undefined) return false;
  const done = completeBackground(s.backgroundDraft, s.program);
  if (!done) return false;
  applyBackground(s, done);
  s.backgroundDraft = undefined;
  s.backgroundRead = undefined;
  s.backgroundReadFrom = undefined;
  return true;
}

/** The part of an answer that still applies under `program` (a program
 * change, 2026-10-08): the MSCSE cannot already hold, or have moved from, the
 * Notre Dame MSCSE, so those graduate answers go — with what they asked —
 * and the question is asked again. */
export function draftForProgram(d: Partial<Background>, program: Program): Partial<Background> {
  if (program !== 'mscse' || !asksAlsoElsewhere(d.graduate)) return { ...d };
  const { graduate: _g, alsoElsewhere: _a, finished: _f, samePlace: _s, combinedProgram: _c, transferredTerm: _t, oneTranscript: _o, elsewhereDegree: _e, ...rest } = d;
  return rest;
}

/** An answer the program no longer fits goes back to being a draft
 * (2026-10-08): what `applyBackground` settled is undone — the record's
 * unanswered defaults — and the import-time inferences run again, so the
 * record behaves as an unanswered one does. Read marks of the parts dropped
 * go too. */
export function withdrawBackground(s: Student, draft: Partial<Background>): void {
  s.background = undefined;
  s.backgroundDraft = Object.keys(draft).length > 0 ? { ...draft } : undefined;
  pruneRead(s, draft);
  s.priorMs = 'none';
  s.priorMsInferred = undefined;
  s.ndMasters = undefined;
  s.integratedBsMs = undefined;
  s.integratedBsMsInferred = undefined;
  s.integratedAdmitted = undefined;
  deriveNdMasters(s);
  derivePriorMs(s);
}

/** Read marks only for parts the answer still holds. */
export function pruneRead(s: Student, b: Partial<Background>): void {
  const read = { ...(s.backgroundRead ?? {}) };
  const from = { ...(s.backgroundReadFrom ?? {}) };
  for (const k of Object.keys(read) as Key[]) if (b[k] === undefined) delete read[k];
  for (const k of Object.keys(from) as Key[]) if (b[k] === undefined) delete from[k];
  s.backgroundRead = Object.keys(read).length > 0 ? read : undefined;
  s.backgroundReadFrom = Object.keys(from).length > 0 ? from : undefined;
}

/** The import-time inferences, made to agree with a partial answer (review
 * of Option 1, 2026-10-08): an inference never stands against what the draft
 * already says — "another department", "none" or a transfer is not the Notre
 * Dame MSCSE held; "none" is no prior graduate program, and a "finished" for
 * an earlier program sets prior study to match (prior-nd.ts derivePriorMs);
 * a "No" to the 4+1, or a bachelor's that is not Notre Dame CSE's, is no
 * 4+1. The draft itself is still not applied. */
export function reconcileInferences(s: Student): void {
  if (s.background !== undefined) return;
  deriveNdMasters(s);
  derivePriorMs(s);
  const d = s.backgroundDraft;
  if (s.integratedBsMsInferred !== undefined && (d?.ndIntegrated === false || (d?.bachelors !== undefined && d.bachelors !== 'nd-cse'))) {
    s.integratedBsMs = undefined;
    s.integratedBsMsInferred = undefined;
  }
}
