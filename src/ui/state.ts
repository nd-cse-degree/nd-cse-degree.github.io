// Student state: localStorage autosave plus explicit save-to-file / load-file
// (DGS-requested, 2026-08-31) so a student can move between devices/browsers.
// Nothing ever leaves the browser (CLAUDE.md).
import type { SavedStamp } from './stamp.ts';
import { canonicalCourseId } from '../data/assemble.ts';
import { courseName, isNotreDameInstitution } from '../data/external.ts';
import { formatDateLong } from '../data/rules-date.ts';
import { GRADES } from '../engine/grades.ts';
import { COURSE_CREDITS_RANGE, GPA_RANGE, PRINTED_CREDITS_RANGE, SEMESTER_COUNT_RANGE, inRange, isUsableYear, rangeRefusal } from '../engine/ranges.ts';
import { IMPORTED_FIELDS, milestoneIsRead, type CourseEntry, type Grade, type ImportedField, type LeftOutCourse, type Milestones, type Program, type Season, type Student, type Term } from '../engine/types.ts';
import { plural } from './words.ts';
import type { ContinuedWithout } from './missing-transcripts.ts'; // a type: that module reads the record, this one keeps it
import { asksAlsoElsewhere, refileEarlyStartCourses, settleAnsweredPriorMs } from './prior-nd.ts';
import { wellFormedStrings } from '../data/unicode.ts';

/** Where the record is kept in this browser. Exported for app.ts's check that
 * no other tab changed it since this page read it (RT-158). */
export const LS_KEY = 'cse-degree-audit/v1/student';

/** The name of the file "Save to a file" writes (exportFile below):
 * cse-degree-audit-phd-2026-10-21.json — the day it is saved (`savedOn`,
 * YYYY-MM-DD, Notre Dame's date) in the name, so a
 * student who saves once a semester can tell the copies apart without
 * opening them (blue-team review 2026-10-17, U24; every save was the same
 * name before). Loading accepts any name — it reads `student` alone — and
 * the simulation's file names its semester instead (DGS 2026-10-09). */
export function selfCheckFileName(program: Student['program'], savedOn: string): string {
  return `cse-degree-audit-${program}-${savedOn}.json`;
}

/** A fresh record. `year` is Notre Dame's current year — the page's today
 * (DECISIONS 2026-09-07: the date is Notre Dame's, from the site's own server)
 * — never the device's calendar (red-team RT-309, 2026-12-10: a device east of
 * Indiana at New Year, or a clock a year off, assumed the wrong fall and moved
 * every deadline counted from the entry a year later). */
export function emptyStudent(year: number): Student {
  return {
    schemaVersion: 1,
    program: 'phd',
    entryTerm: { season: 'fall', year },
    // A guess until the student sets it or a transcript import reads it
    // (2026-09-05) — the standing card says so while the flag is set.
    entryTermInferred: { how: 'assumed' },
    priorMs: 'none',
    courses: [],
    milestones: {},
    attestations: {},
  };
}

/** The three semesters, in the order every season dropdown lists them. */
export const SEASONS: readonly Season[] = ['fall', 'spring', 'summer'];

function validTerm(t: unknown): t is Student['entryTerm'] {
  const term = t as Record<string, unknown> | undefined;
  // A whole year (red-team RT-179, 2026-12-10): 2025.5 printed "Fall NaN",
  // and 1e999 (JSON's Infinity) was stored as null, so the record was lost at
  // the next visit. Up to 9999 (RT-145, DGS 2026-12-11): a five-digit year
  // misorders every date comparison. Any such year still loads, however early
  // (DECISIONS 2026-09-18: a stored year is not corrected on load).
  return !!term && isUsableYear(term['year']) && SEASONS.includes(term['season'] as never);
}

/** A list of terms, each well-formed (2026-10-03: approved credit overloads);
 * undefined when nothing usable is left. */
function validTermList(v: unknown): Term[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v.filter((t) => validTerm(t)).map((t) => ({ season: (t as Term).season, year: (t as Term).year }));
  return out.length > 0 ? out : undefined;
}

/** The entryTermInferred flag of a saved file, when well-formed; otherwise
 * undefined — a file that carries no flag was saved by a student who set (or
 * accepted) the term, so it must NOT inherit emptyStudent()'s "assumed". */
function validInferred(v: unknown): Student['entryTermInferred'] {
  const f = v as Record<string, unknown> | undefined;
  if (!f || typeof f !== 'object' || typeof f['how'] !== 'string') return undefined;
  const alt = f['alternative'] as Record<string, unknown> | undefined;
  if (alt && typeof alt === 'object' && validTerm(alt['term']) && typeof alt['why'] === 'string') {
    // The other-program mark (DGS 2026-10-09, item 11 (b)) is kept: without
    // it, every load turned the entry note and Next step back to the generic
    // check and its "Looks right" (red-team RT-163, 2026-12-10).
    return { how: f['how'], alternative: { term: alt['term'], why: alt['why'], ...(alt['otherProgram'] === true ? { otherProgram: true as const } : {}) } };
  }
  return { how: f['how'] };
}

/** "Bachelor's degree awarded" (2026-09-06): a term when well-formed, else
 * unknown; its inferred-from-a-transcript flag never survives without it. */
function validBachelors(v: unknown): Student['entryTerm'] | undefined {
  return validTerm(v) ? { season: v.season, year: v.year } : undefined;
}
function validBachelorsInferred(v: unknown, term: Student['entryTerm'] | undefined): Student['bachelorsAwardedInferred'] {
  const f = v as Record<string, unknown> | undefined;
  if (!(term && f && typeof f === 'object' && typeof f['how'] === 'string')) return undefined;
  const before = validTerm(f['before']) ? { season: (f['before'] as Term).season, year: (f['before'] as Term).year } : undefined;
  return { how: f['how'], ...(before ? { before } : {}) };
}

/** An earlier Notre Dame master's degree (2026-09-09). Presence is the fact
 * ("this student already holds the MSCSE"); the term is optional, since a
 * student may tick the box without one. A malformed term is dropped rather
 * than throwing — the fact still stands. */
/** The earlier-degrees answer (2026-09-22): both questions well-formed, else unanswered. */
function validBackground(v: unknown): Student['background'] {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const bachelors = o['bachelors'];
  const graduate = o['graduate'];
  if (bachelors !== 'nd-cse' && bachelors !== 'nd-other' && bachelors !== 'elsewhere') return undefined;
  if (graduate !== 'none' && graduate !== 'nd-mscse' && graduate !== 'nd-4plus1' && graduate !== 'nd-mscse-transfer' && graduate !== 'nd-other' && graduate !== 'elsewhere') return undefined;
  return {
    bachelors,
    ...(bachelors === 'nd-cse' && typeof o['ndIntegrated'] === 'boolean' ? { ndIntegrated: o['ndIntegrated'] as boolean } : {}),
    // The 4+1 admission term (2026-10-04): kept only beside a "yes".
    ...(bachelors === 'nd-cse' && o['ndIntegrated'] === true && validTerm(o['integratedAdmittedTerm'])
      ? { integratedAdmittedTerm: { season: (o['integratedAdmittedTerm'] as Term).season, year: (o['integratedAdmittedTerm'] as Term).year } }
      : {}),
    graduate,
    // "Same university as the bachelor's" is No beside a Notre Dame bachelor's
    // (red-team RT-125, 2026-12-10): a file that says Yes there has no
    // "master's or Ph.D.?" answer, and the page asks it.
    ...(graduate === 'elsewhere' ? { samePlace: o['samePlace'] === true && bachelors === 'elsewhere', finished: o['finished'] === true } : {}),
    // The rows' two answers (DGS 2026-12-08): a file from before then has
    // none, and the page asks them again.
    ...(graduate === 'elsewhere' && typeof o['oneTranscript'] === 'boolean' ? { oneTranscript: o['oneTranscript'] as boolean } : {}),
    // A 4+1 or 5+1, or a separate program there (DGS 2026-12-27): a file from
    // before then does not say, and the page asks.
    ...(graduate === 'elsewhere' && bachelors === 'elsewhere' && o['samePlace'] === true && typeof o['combinedProgram'] === 'boolean' ? { combinedProgram: o['combinedProgram'] as boolean } : {}),
    ...((graduate === 'elsewhere' || (asksAlsoElsewhere(graduate) && o['alsoElsewhere'] === true)) && isElsewhereDegree(o['elsewhereDegree']) ? { elsewhereDegree: o['elsewhereDegree'] } : {}),
    // A degree at Notre Dame in another department asks "finished?" since
    // 2026-10-03; a file from before then has no answer, and the dialog asks.
    ...(graduate === 'nd-other' && typeof o['finished'] === 'boolean' ? { finished: o['finished'] as boolean } : {}),
    // The transfer term (2026-09-28): kept when well-formed, dropped otherwise — the answer stands without it.
    ...(graduate === 'nd-mscse-transfer' && validTerm(o['transferredTerm']) ? { transferredTerm: { season: (o['transferredTerm'] as Term).season, year: (o['transferredTerm'] as Term).year } } : {}),
    // A degree elsewhere beside the Notre Dame MSCSE (2026-10-07,
    // P3-prior-programs-2 and -1). A file from before then has no answer: it
    // reads as before (no earlier program elsewhere), and the Change dialog asks.
    ...(asksAlsoElsewhere(graduate) && typeof o['alsoElsewhere'] === 'boolean' ? { alsoElsewhere: o['alsoElsewhere'] as boolean } : {}),
    ...(asksAlsoElsewhere(graduate) && o['alsoElsewhere'] === true && typeof o['finished'] === 'boolean' ? { finished: o['finished'] as boolean } : {}),
  };
}
/** A master's, a Ph.D. or one of each (DGS 2026-12-08). */
function isElsewhereDegree(v: unknown): v is 'masters' | 'phd' | 'both' {
  return v === 'masters' || v === 'phd' || v === 'both';
}
/** The incomplete earlier-degrees answer (2026-10-08, Option 1): each known
 * field kept when well-formed, the rest dropped. */
function validBackgroundDraft(v: unknown): Student['backgroundDraft'] {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const out: NonNullable<Student['backgroundDraft']> = {};
  if (o['bachelors'] === 'nd-cse' || o['bachelors'] === 'nd-other' || o['bachelors'] === 'elsewhere') out.bachelors = o['bachelors'];
  if (['none', 'nd-mscse', 'nd-4plus1', 'nd-mscse-transfer', 'nd-other', 'elsewhere'].includes(o['graduate'] as string)) out.graduate = o['graduate'] as NonNullable<Student['backgroundDraft']>['graduate'];
  for (const k of ['ndIntegrated', 'samePlace', 'combinedProgram', 'finished', 'alsoElsewhere', 'oneTranscript'] as const) if (typeof o[k] === 'boolean') out[k] = o[k] as boolean;
  if (isElsewhereDegree(o['elsewhereDegree'])) out.elsewhereDegree = o['elsewhereDegree'];
  for (const k of ['integratedAdmittedTerm', 'transferredTerm'] as const) if (validTerm(o[k])) out[k] = { season: (o[k] as Term).season, year: (o[k] as Term).year };
  return Object.keys(out).length > 0 ? out : undefined;
}
/** Where each read part came from (2026-10-08): strings only, for known keys. */
function validBackgroundRead(v: unknown): Student['backgroundRead'] {
  if (!v || typeof v !== 'object') return undefined;
  const out: NonNullable<Student['backgroundRead']> = {};
  for (const k of ['bachelors', 'ndIntegrated', 'integratedAdmittedTerm', 'graduate', 'samePlace', 'finished', 'transferredTerm', 'alsoElsewhere', 'oneTranscript', 'elsewhereDegree'] as const) {
    const s = (v as Record<string, unknown>)[k];
    if (typeof s === 'string' && s.length <= 300) out[k] = s;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
function validBackgroundReadFrom(v: unknown): Student['backgroundReadFrom'] {
  if (!v || typeof v !== 'object') return undefined;
  const out: NonNullable<Student['backgroundReadFrom']> = {};
  for (const k of ['bachelors', 'ndIntegrated', 'integratedAdmittedTerm', 'graduate', 'samePlace', 'finished', 'transferredTerm', 'alsoElsewhere', 'oneTranscript', 'elsewhereDegree'] as const) {
    const s = (v as Record<string, unknown>)[k];
    if (s === 'nd' || s === 'bachelors' || s === 'masters' || s === 'phd') out[k] = s;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
/** The skipped "Next step" ids (DGS 2026-11-07): short id strings only, each
 * once; anything else — or an empty list — is dropped. An id the page no
 * longer has is harmless (it matches no step). */
function validSkippedSteps(v: unknown): Student['skippedSteps'] {
  if (!Array.isArray(v)) return undefined;
  const ids = [...new Set(v.filter((x): x is string => typeof x === 'string' && /^[a-z][a-z.:-]{0,40}$/.test(x)))].slice(0, 40);
  return ids.length > 0 ? ids : undefined;
}

/** The courses the student left out (DGS 2026-12-29). A note with no transcript
 * or no course is dropped, and so is any part of one that is malformed: nothing
 * counts by it. */
function validLeftOut(v: unknown): Student['leftOut'] {
  if (!Array.isArray(v)) return undefined;
  const out = v.flatMap((raw): LeftOutCourse[] => {
    const r = raw as Record<string, unknown> | null;
    if (r === null || typeof r !== 'object') return [];
    const text = (k: string): string | undefined => (typeof r[k] === 'string' && r[k].trim() !== '' ? r[k].trim() : undefined);
    const [courseId, title, institution, mark, term] = [text('courseId'), text('title'), text('institution'), text('mark'), r['term']];
    if (courseId === undefined || !['nd', 'bachelors', 'masters', 'phd'].includes(r['transcript'] as string)) return [];
    const changed = Array.isArray(r['changed']) ? IMPORTED_FIELDS.filter((f: ImportedField) => (r['changed'] as unknown[]).includes(f)) : [];
    return [
      {
        transcript: r['transcript'] as LeftOutCourse['transcript'],
        ...(institution !== undefined ? { institution } : {}),
        courseId,
        ...(title !== undefined ? { title } : {}),
        // Another university prints more credits than Notre Dame gives one course (RT-310).
        ...(inRange(r['credits'], r['transcript'] === 'nd' ? COURSE_CREDITS_RANGE : PRINTED_CREDITS_RANGE) ? { credits: r['credits'] as number } : {}),
        ...(validTerm(term) ? { term: { season: term.season, year: term.year } } : {}),
        ...((GRADES as readonly unknown[]).includes(r['grade']) ? { grade: r['grade'] as Grade } : {}),
        ...(mark !== undefined ? { mark } : {}),
        ...(changed.length > 0 ? { changed } : {}),
      },
    ];
  });
  return out.length > 0 ? out : undefined;
}

function validNdMasters(v: unknown): Student['ndMasters'] {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const term = validTerm(o['term']) ? { season: (o['term'] as Student['entryTerm']).season, year: (o['term'] as Student['entryTerm']).year } : undefined;
  const inf = o['inferred'] as Record<string, unknown> | undefined;
  return {
    ...(term ? { term } : {}),
    ...(inf && typeof inf === 'object' && typeof inf['how'] === 'string' ? { inferred: { how: inf['how'] } } : {}),
  };
}

/** The Notre Dame transcript's dated degree conferrals (2026-09-10). Malformed
 * entries are dropped, not thrown on: they are a convenience for re-reading
 * ndMasters, never the student's own answer. */
function validNdDegrees(v: unknown): Student['ndDegrees'] {
  if (!Array.isArray(v)) return undefined;
  const out = v.flatMap((raw) => {
    const d = raw as Record<string, unknown> | undefined;
    const level = d?.['level'];
    const date = d?.['date'];
    // A calendar date, not only its shape (red-team RT-305, 2026-12-10).
    return d && typeof date === 'string' && isIsoDate(date) && (level === 'bachelors' || level === 'masters' || level === 'phd')
      ? [{ level: level as 'bachelors' | 'masters' | 'phd', date }]
      : [];
  });
  return out.length > 0 ? out : undefined;
}

/** The Notre Dame transcript's transferred-credit totals (DGS 2026-12-26).
 * Malformed entries are dropped, as validNdDegrees drops them: they are read
 * off the transcript, never typed. */
function validNdTransferLumps(v: unknown): Student['ndTransferLumps'] {
  if (!Array.isArray(v)) return undefined;
  const out = v.flatMap((raw) => {
    const d = raw as Record<string, unknown> | undefined;
    const institution = d?.['institution'];
    const credits = d?.['credits'];
    const level = d?.['level'];
    const term = d?.['term'];
    return d && typeof institution === 'string' && institution.trim() !== '' && typeof credits === 'number' && Number.isFinite(credits) && credits > 0 && credits <= 60 && validTerm(term) && (level === undefined || level === 'graduate' || level === 'undergraduate')
      ? [{ institution: institution.trim(), term: { season: term.season, year: term.year }, credits, ...(level !== undefined ? { level: level as 'graduate' | 'undergraduate' } : {}) }]
      : [];
  });
  return out.length > 0 ? out : undefined;
}

/** A value a saved record carried that the app will not keep: the field it
 * belongs to (its `data-key` in the form), the text as it stood, and the
 * sentence the student is shown. */
export type Refusal = { key: string; text: string; message: string };

/** Structural check for imported files — plain-English error on mismatch.
 *
 * `refusals` collects the values this file carried that the app will not keep
 * but that are not worth refusing the whole record over (interface review R1,
 * 2026-09-18): the caller shows each sentence to the student and puts the
 * value back in its own field to be corrected. A file is the student's own
 * work, so one impossible number drops out of it rather than taking the other
 * ninety with it — and `loadLocal()` reads the same code, where throwing would
 * silently discard everything already on the device. */
/** Files from before 2026-09-27 recorded the DGS's approvals as three
 * record-level boxes. Each ticked box is mapped onto the courses the engine
 * of that day honoured it for, and the box is cleared — so nothing counts
 * that did not before (credit-transfer review 2026-10-28, #10: the mapping
 * also ticked another university's courses, and own-MSCSE and 4+1 rows, that
 * no box ever covered, and read only "CSE" written one way and "Notre Dame"
 * spelled one way). Where a course cannot be told apart, nothing is ticked —
 * as round 5 (item 29 (b)) did. */
function migrateApprovalBoxes(d: { courses: Record<string, unknown>[]; attestations?: Record<string, unknown> }): void {
  const old = d.attestations;
  if (!old) return;
  const fourk = old['dgsApproved4xxxx'] === true;
  const noncse = old['dgsApprovedNonCse'] === true;
  const transfer = old['transferApproved'] === true;
  if (!fourk && !noncse && !transfer) return;
  for (const c of d.courses) {
    const id = canonicalCourseId(String(c['courseId'] ?? ''));
    const level = Number(/\b(\d)\d{4}\b/.exec(id)?.[1]);
    const cse = id.split(' ')[0] === 'CSE';
    const fromNd = c['origin'] === 'nd' || isNotreDameInstitution(String(c['institution'] ?? ''));
    // The transfer box covered §5.2 candidates from another university.
    const graduateTransfer = c['origin'] === 'transfer' && c['degreeLevel'] !== 'bachelors' && !fromNd;
    // The non-CSE box cleared the rules sheet's case-by-case verdict of a
    // Notre Dame course outside CSE, never another university's transfer —
    // nor an undergraduate-career row, whose tick now also answers the
    // questions only such a row asks (DGS 2026-10-08).
    const undergraduateRow = c['degreeLevel'] === 'bachelors' || c['registeredLevel'] === 'undergraduate';
    if ((fourk && fromNd && cse && (level === 4 || level === 5)) || (noncse && fromNd && !cse && !undergraduateRow) || (transfer && graduateTransfer)) c['dgsApproved'] = true;
  }
  delete old['dgsApproved4xxxx'];
  delete old['dgsApprovedNonCse'];
  delete old['transferApproved'];
}

/** The §4.4 extension became a NUMBER of semesters on 2026-10-03 (DGS: "DGS may
 * give any number of semesters as extensions"); a ticked box from before
 * reads as one semester. */
function migrateExtensionBox(attestations: Record<string, unknown> | undefined): void {
  if (!attestations) return;
  if (attestations['qualifierExtensionGranted'] === true && typeof attestations['qualifierExtensionSemesters'] !== 'number') {
    attestations['qualifierExtensionSemesters'] = 1;
  }
  delete attestations['qualifierExtensionGranted'];
  const n = attestations['qualifierExtensionSemesters'];
  if (n !== undefined && !inRange(n, SEMESTER_COUNT_RANGE)) delete attestations['qualifierExtensionSemesters']; // the box's own range (red-team RT-155)
  if (attestations['transferRecorded'] !== undefined && typeof attestations['transferRecorded'] !== 'boolean') delete attestations['transferRecorded'];
  // The transfers that tick covers (credit-transfer review 2026-10-28, #31).
  const covered = attestations['transferRecordedCourses'];
  if (covered !== undefined && !(Array.isArray(covered) && covered.every((k) => typeof k === 'string'))) delete attestations['transferRecordedCourses'];
  if (attestations['dualPlanApproved'] !== undefined && typeof attestations['dualPlanApproved'] !== 'boolean') delete attestations['dualPlanApproved'];
  for (const k of ['examsBeforeInterruptionStand', 'mscseBeforeInterruptionStand', 'oceConfirmedByDgs', 'wantsMsAlongTheWay']) if (attestations[k] !== undefined && typeof attestations[k] !== 'boolean') delete attestations[k];
}

/** One term per leave or accommodation, by position (P3-ac-5a-1, 2026-10-05):
 * a malformed slot becomes "not given yet" (null), and slots beyond the count
 * are dropped. */
function validTermSlots(raw: unknown, count: number | undefined): (Term | null)[] | undefined {
  if (!Array.isArray(raw) || count === undefined || count === 0) return undefined;
  const out = raw.slice(0, count).map((t) => (validTerm(t) ? { season: (t as Term).season, year: (t as Term).year } : null));
  return out.some((t) => t !== null) ? out : undefined;
}

/** A small whole number of semesters (leaves, accommodations), or undefined. */
function validSemesterCount(v: unknown): number | undefined {
  return inRange(v, SEMESTER_COUNT_RANGE) ? v : undefined; // the boxes' own range (red-team RT-147)
}

/** The milestone dates a saved file may carry, with the name its toast gives
 * each (the Milestones card's labels, shortened). The ones the page stopped
 * reading on 2026-12-19 are still listed: each is still checked on load, so
 * the record never holds a string that is no date (validMilestones). */
const MILESTONE_DATE_LABELS: Record<string, string> = {
  advisorIdentified: 'Advisor identified',
  researchQualifierPassed: 'Research qualifier passed',
  researchQualifierFailed: 'Research qualifier failed',
  qualifierFormFiled: 'Qualifier completion recorded',
  candidacyPassed: 'Oral Candidacy Exam (OCE) passed',
  candidacyAdmitted: 'Admitted to doctoral candidacy',
  rcrTrainingCompleted: 'Responsible Conduct of Research training completed',
  defensePassed: 'Dissertation defense passed',
  dissertationSubmitted: 'Final dissertation submitted',
  thesisTopicApproved: 'Thesis topic approved',
  thesisDefensePassed: 'Thesis defense passed',
  thesisDefenseFailed: 'Thesis defense failed',
  thesisSubmitted: 'Final thesis submitted',
  projectReportAccepted: 'Project report accepted',
  msCandidacyApplied: 'Master’s candidacy application submitted',
};

/** The attestations as loaded, with the Graduate School extension's term
 * (2026-10-04) kept only when well-formed. */
function validAttestationTerms(a: Student['attestations'] | undefined): Student['attestations'] {
  const out: Student['attestations'] = { ...(a ?? {}) };
  const t = (out as Record<string, unknown>)['timeLimitExtendedThrough'];
  if (t !== undefined) {
    if (validTerm(t)) out.timeLimitExtendedThrough = { season: t.season, year: t.year };
    else delete out.timeLimitExtendedThrough;
  }
  return out;
}

/** The per-term GPA figures an import stored (2026-10-04). */
function validTermGpas(raw: unknown): Student['termGpas'] {
  if (!Array.isArray(raw)) return undefined;
  const out = raw.flatMap((t) => {
    if (!t || typeof t !== 'object') return [];
    const r = t as Record<string, unknown>;
    if (!validTerm(r['term'])) return [];
    const term = { season: (r['term'] as Term).season, year: (r['term'] as Term).year };
    const termGpa = inRange(r['termGpa'], GPA_RANGE) ? (r['termGpa'] as number) : undefined;
    const cumulativeGpa = inRange(r['cumulativeGpa'], GPA_RANGE) ? (r['cumulativeGpa'] as number) : undefined;
    if (termGpa === undefined && cumulativeGpa === undefined) return [];
    return [{ term, ...(termGpa !== undefined ? { termGpa } : {}), ...(cumulativeGpa !== undefined ? { cumulativeGpa } : {}) }];
  });
  return out.length > 0 ? out : undefined;
}

/** A real calendar date written YYYY-MM-DD — what a date box stores (and
 * all it stores: a date box refuses anything else, red-team RT-301). */
export function isIsoDate(v: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/** Milestone dates are checked on load like every other figure (review of the
 * candidacy split, 2026-10-04): a hand-edited "2028-13-45" read Met with a
 * blank date box, and an empty string printed "Admitted to doctoral candidacy
 * ." with its field hidden. An empty value is "not entered" and is dropped
 * silently; anything else that is not a real YYYY-MM-DD date is dropped and
 * reported. The advisor names are trimmed, and one of only spaces is dropped
 * — it is no name, and read "Advisor:." under a Met pill (red-team RT-151,
 * 2026-12-10); any key this version does not know passes through.
 *
 * A date the page does not read (types.ts milestoneIsRead — the defense, the
 * research component …, and on a Ph.D. record the date the advisor was
 * identified) is kept when it is a real date, so an older file saves back what it held; one that is no
 * date is dropped WITHOUT a word: nothing reads it, and "enter it again under
 * Milestones" would send the student to a box the page no longer has. */
function validMilestones(raw: unknown, refusals: Refusal[], program: Program): Student['milestones'] {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
  // The readers'-approval dates, removed on 2026-10-04 (DGS: the committee
  // approves the dissertation and passes the defense at the same time; "Apply
  // the same to MSCSE thesis"): a file that still carries one loads without
  // it, silently — the defense date stands for both.
  delete out['dissertationApprovedForDefense'];
  delete out['thesisApprovedByReaders'];
  // The faculty-status answers — the advisor's and the thesis readers'
  // (2026-10-04): one of three words or nothing.
  for (const k of ['advisorTtt', 'advisorTtt2', 'thesisReadersTtt']) if (out[k] !== undefined && !['yes', 'no', 'unsure'].includes(out[k] as string)) delete out[k];
  for (const k of ['advisorName', 'advisorName2']) {
    const v = out[k];
    if (v === undefined) continue;
    if (typeof v !== 'string') {
      // Text or nothing (red-team RT-181, 2026-12-10): a number loaded as
      // "Advisor: 4242", and both "Send summary to advisor" buttons threw.
      delete out[k];
      if (v !== null) refusals.push({ key: `advisor.${k}`, text: String(v), message: `${k === 'advisorName' ? 'Advisor name' : 'Second advisor (co-advisor)'}: “${String(v)}” in the file is not a name, so it was not loaded — enter it again under Milestones.` });
      continue;
    }
    if (v.trim() === '') delete out[k];
    else out[k] = v.trim();
  }
  for (const [key, label] of Object.entries(MILESTONE_DATE_LABELS)) {
    const v = out[key];
    if (v === undefined) continue;
    if (typeof v === 'string' && isIsoDate(v)) continue;
    delete out[key];
    if (v === null || v === '') continue;
    if (!milestoneIsRead(program, key as keyof Milestones)) continue;
    refusals.push({ key: `milestone.${key}`, text: String(v), message: `${label}: “${String(v)}” in the file is not a date (YYYY-MM-DD), so it was not loaded — enter it again under Milestones.` });
  }
  return out as Student['milestones'];
}

/** What opening a record took out of it, for the page to say once. */
export interface LoadCleanup {
  /** Rows "Load example" put there (2026-10-17: the example is gone). */
  exampleRowsRemoved?: number;
}

/** The example student "Load example" put on a record, and what is left of
 * it after the button was removed (DGS 2026-10-17: "remove 'Load example'
 * button and the function"; asked what becomes of a record that still holds
 * the example's rows: "Remove automatically"). The rows it flagged go; its
 * advisor (the three values it filled in) and its approval tick go only
 * where they still hold the example's values — what "Remove the example
 * rows" took back (R5, 2026-09-18) — and only on a record that had its rows.
 * The two flags go from every record. Returns the number of rows removed. */
const EXAMPLE_MILESTONES: Record<string, string> = { advisorIdentified: '2026-09-10', advisorName: 'Prof. Example', advisorTtt: 'yes' };
export function dropExampleRows(student: Student): number {
  const flagged = (c: CourseEntry): boolean => (c as CourseEntry & { fromExample?: unknown }).fromExample === true;
  const removed = student.courses.filter(flagged).length;
  student.courses = student.courses.filter((c) => !flagged(c));
  for (const c of student.courses) delete (c as CourseEntry & { fromExample?: unknown }).fromExample;
  delete (student as Student & { isExample?: unknown }).isExample;
  if (removed > 0) {
    const milestones = student.milestones as Record<string, unknown>;
    for (const [k, v] of Object.entries(EXAMPLE_MILESTONES)) if (milestones[k] === v) delete milestones[k];
    if (student.attestations.advisorApprovedPlan === true) delete student.attestations.advisorApprovedPlan;
  }
  return removed;
}

/** What opening a record that still held the example's rows says, once
 * (W-CL528; DGS 2026-10-17: "remove 'Load example' button and the function",
 * and its rows "Remove automatically"). */
export function exampleRowsRemovedNote(n: number): string {
  return `${n} example course ${n === 1 ? 'row was' : 'rows were'} removed from this record: the example student is no longer part of the app.`;
}


/** A saved course as an error names it: by its title when it has no number
 * (`courseName`, DGS 2026-12-07). */
/** A probation letter's deadline a file carries: a calendar date, or nothing
 * (red-team RT-305, 2026-12-10). The shape alone was checked, so "2027-13-45"
 * was printed on the cards and compared with today as text while the date
 * box, which cannot hold it, stayed blank. Anything else is dropped and said,
 * as a milestone date is, and shown back at its box (refusals.ts). */
function validProbationDeadline(v: unknown, refusals: Refusal[]): string | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v === 'string' && isIsoDate(v)) return v;
  refusals.push({ key: 'standing.probation', text: String(v), message: `Deadline in your probation letter: “${String(v)}” in the file is not a date (YYYY-MM-DD), so it was not loaded — enter it again under Your standing.` });
  return undefined;
}

/** The M.S. option a file carries: one of its three words, or nothing — an
 * unknown one is dropped and said (red-team RT-181, 2026-12-10; R1 (b)). */
function validMsOption(v: unknown, refusals: Refusal[]): Student['msOption'] {
  if (v === undefined || v === null) return undefined;
  if (v === 'project' || v === 'thesis' || v === 'undecided') return v;
  refusals.push({ key: 'msOption', text: String(v), message: `Project or thesis option: “${String(v)}” in the file is not one this page knows, so it was not loaded — choose it again under Milestones.` });
  return undefined;
}

/** A file the loader refuses, said in a plain sentence (red-team RT-181,
 * 2026-12-10): only this error's text reaches the student. Anything else a
 * load throws — a value the checks below missed, breaking the first render —
 * is said as "That file could not be read." (the page's catch), never as the
 * exception's own text ("r.trim is not a function"). */
export class FileRefusal extends Error {
  override name = 'FileRefusal';
}

/** A saved file's text, parsed — or refused in the loader's sentence when it
 * is not JSON at all (red-team RT-181: JSON.parse's own words reached the
 * toast, "Unexpected token 'C', …"). */
export function parseSavedFile(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new FileRefusal('This file is not a saved audit (not JSON).');
  }
}

function nameOfSaved(e: Record<string, unknown>): string {
  return courseName({ courseId: String(e['courseId']), title: typeof e['title'] === 'string' ? e['title'] : undefined });
}
export function validateStudent(data: unknown, refusals: Refusal[] = [], cleanup: LoadCleanup = {}): Student {
  const d = data as Partial<Student> & { state?: unknown };
  if (d && typeof d === 'object' && 'student' in (d as object)) {
    // accept { savedAt, student } wrapper from exportFile()
    return validateStudent((d as { student: unknown }).student, refusals, cleanup);
  }
  if (!d || typeof d !== 'object') throw new FileRefusal('This file is not a saved audit (not a JSON object).');
  // Half a character (a title cut inside one, or a hand-edited file) is made
  // whole — U+FFFD — before anything is kept: the email links refused it with
  // a URIError (red-team RT-288).
  wellFormedStrings(d);
  // Every file this page saves carries schemaVersion 1, so a JSON file with no
  // version number — {}, a list, another app's object, a version in quotes —
  // is no saved audit (red-team RT-306, 2026-12-10: it read "schemaVersion
  // undefined — this app reads version 1"). The version sentence is for a
  // file that carries another version number.
  if (Array.isArray(d) || typeof d.schemaVersion !== 'number') throw new FileRefusal('This file is not a saved audit from this page.');
  if (d.schemaVersion !== 1) {
    throw new FileRefusal(
      `This file has schemaVersion ${String((d as { schemaVersion?: unknown }).schemaVersion)} — this app reads version 1.`,
    );
  }
  if (d.program !== 'mscse' && d.program !== 'phd') throw new FileRefusal("This file has no program ('mscse' or 'phd').");
  if (!validTerm(d.entryTerm)) {
    throw new FileRefusal('This file has no valid entry term.');
  }
  // Admissions are in fall and spring only (DGS 2026-10-03): a summer entry
  // term in an older record is an early start whose official matriculation is
  // that year's fall, so it is read as the fall — the engine's own
  // normalisation, applied to the stored value so the form shows what counts.
  if (d.entryTerm.season === 'summer') d.entryTerm = { season: 'fall', year: d.entryTerm.year };
  if (!Array.isArray(d.courses)) throw new FileRefusal('This file has no course list.');
  // The prior-graduate-study answer decides the §5.2 transfer caps, so a value
  // the app does not know is refused, never guessed (red-team RT-181,
  // 2026-12-10: "partly" broke the first render). A file without it is a
  // record that never answered: emptyStudent's "none" stands.
  const rawPrior = (d as Record<string, unknown>)['priorMs'];
  if (rawPrior !== undefined && rawPrior !== 'none' && rawPrior !== 'unfinished' && rawPrior !== 'completed')
    throw new FileRefusal("This file has no valid prior graduate study ('none', 'unfinished' or 'completed').");
  // Which degrees a course has already counted toward (2026-09-10). A value
  // the app does not know is dropped, never thrown on — an unanswered course
  // simply counts nothing until the student answers.
  const COUNTED_TOWARD = ['bs', 'mscse', 'both', 'neither'];
  // Deep-check each course — a malformed entry accepted here would crash every
  // later page load, since the file is saved to localStorage.
  d.courses.forEach((c: unknown, i: number) => {
    const e = c as Record<string, unknown>;
    const where = `Course ${i + 1} in the file`;
    if (!e || typeof e !== 'object') throw new FileRefusal(`${where} is not an object.`);
    if (typeof e['courseId'] !== 'string' || e['courseId'].trim() === '')
      throw new FileRefusal(`${where} has no course number.`);
    if (typeof e['credits'] !== 'number' || !Number.isFinite(e['credits']))
      throw new FileRefusal(`${where} (${nameOfSaved(e)}) has no numeric credits value.`);
    // Fifteen credits is the most any single course may be worth (DGS
    // 2026-09-18), so a record carrying more than that — which the pre-R1
    // build accepted, and which put "1005 pending review/approval" on the
    // 60-credit row — is corrected on load rather than refused: the course
    // stays, its credits go to 0, and the student is told. Zero is already the
    // app's own "counts toward nothing" state, with its own warning on the
    // course line, so the row says what is wrong where the student can fix it.
    // A previous university's row keeps its printed figure, up to the reader's
    // ceiling, for the audit to convert (red-team RT-310, Q2; DGS 2026-12-11):
    // what an import accepted loads again unchanged. Notre Dame rows, a Notre
    // Dame transfer row included, keep the fifteen.
    const creditsRange = e['origin'] === 'transfer' && !isNotreDameInstitution(String(e['institution'] ?? '')) ? PRINTED_CREDITS_RANGE : COURSE_CREDITS_RANGE;
    if (!inRange(e['credits'], creditsRange)) {
      refusals.push({
        key: `course.${String(e['courseId'])}.credits`,
        text: String(e['credits']),
        message: `${nameOfSaved(e)}: ${rangeRefusal(e['credits'], creditsRange, 'loaded')} It is on your list with 0 credits until you enter them.`,
      });
      e['credits'] = 0;
    }
    const term = e['term'] as Record<string, unknown> | undefined;
    if (!term || !isUsableYear(term['year']) || !SEASONS.includes(term['season'] as never)) // a whole year (RT-179), up to 9999 (RT-145)
      throw new FileRefusal(`${where} (${nameOfSaved(e)}) has no valid term.`);
    if (typeof e['grade'] !== 'string') throw new FileRefusal(`${where} (${nameOfSaved(e)}) has no grade.`);
    // A course's title and university are text or nothing (red-team RT-181,
    // 2026-12-10): a number there loaded and broke the first render with the
    // exception's own words ("r.trim is not a function"). Neither is dropped
    // in silence — another university's course is decided by its id AND title
    // (the ExternalCourses tab), and the university says Notre Dame or not —
    // so the file is refused in the loader's sentence. A null is nothing there.
    for (const [field, label] of [['title', 'title'], ['institution', 'university name']] as const) {
      if (e[field] === null) delete e[field];
      else if (e[field] !== undefined && typeof e[field] !== 'string') throw new FileRefusal(`${where} (${nameOfSaved(e)}) has no valid ${label}.`);
    }
    if (e['origin'] !== 'nd' && e['origin'] !== 'transfer')
      throw new FileRefusal(`${where} (${nameOfSaved(e)}) has no origin ('nd' or 'transfer').`);
    if (e['degreeLevel'] !== undefined && !['bachelors', 'masters', 'phd'].includes(e['degreeLevel'] as string))
      throw new FileRefusal(`${where} (${nameOfSaved(e)}) has an unrecognized degreeLevel.`);
    if (e['registeredLevel'] !== undefined && !['undergraduate', 'graduate'].includes(e['registeredLevel'] as string))
      delete e['registeredLevel']; // a hint only — drop a malformed one rather than refuse the file
    if (e['fromNdTranscript'] !== undefined && e['fromNdTranscript'] !== true)
      delete e['fromNdTranscript']; // likewise a hint (which rows the transcript import added)
    if (e['ndNonDegreeStatus'] !== undefined && e['ndNonDegreeStatus'] !== true) delete e['ndNonDegreeStatus']; // the transcript's non-degree status (2026-12-09)
    if (e['fromExample'] !== undefined && e['fromExample'] !== true) delete e['fromExample']; // "Load example"'s rows, which dropExampleRows takes out
    if (e['fromUnofficialTranscript'] !== undefined && e['fromUnofficialTranscript'] !== true) delete e['fromUnofficialTranscript']; // and which came from an unofficial transcript
    if (e['transcriptMark'] !== undefined && (typeof e['transcriptMark'] !== 'string' || e['transcriptMark'].trim() === '')) delete e['transcriptMark']; // the mark as the transcript printed it
    if (e['creditSystemChosen'] !== undefined && e['creditSystemChosen'] !== true) delete e['creditSystemChosen']; // who chose the credit system (2026-10-10)
    // Where the row came from (2026-10-11, item 6) — labels only, so a malformed one is dropped.
    if (e['imported'] !== undefined) {
      const m = e['imported'] as Record<string, unknown> | null;
      const ok = m !== null && typeof m === 'object' && ['nd', 'bachelors', 'masters', 'phd'].includes(m['transcript'] as string) && typeof m['on'] === 'string' && isIsoDate(m['on']) && typeof m['app'] === 'string';
      if (!ok) delete e['imported'];
    }
    if (e['changedOnImport'] !== undefined) {
      const f = e['changedOnImport'];
      if (!Array.isArray(f) || !f.every((x) => (IMPORTED_FIELDS as readonly unknown[]).includes(x)) || f.length === 0) delete e['changedOnImport'];
    }
    if (e['gradeRead'] !== undefined && (!(GRADES as readonly unknown[]).includes(e['gradeRead']) || e['gradeRead'] === e['grade'])) delete e['gradeRead']; // the transcript's grade beside the student's (2026-12-22)
    if (e['typedByStudent'] !== undefined && e['typedByStudent'] !== true) delete e['typedByStudent'];
    if (e['countedToward'] !== undefined && !COUNTED_TOWARD.includes(e['countedToward'] as string)) delete e['countedToward'];
    if (e['dgsApproved'] !== undefined && e['dgsApproved'] !== true) delete e['dgsApproved']; // the DGS's approval of this course (2026-09-27)
    if (e['dgsHoldApproved'] !== undefined && e['dgsHoldApproved'] !== true) delete e['dgsHoldApproved']; // the DGS's ruling on a held course (round 5, item 29 (b))
    if (e['sharedWithOtherDegree'] !== undefined && e['sharedWithOtherDegree'] !== true) delete e['sharedWithOtherDegree']; // also counts toward a second program (2026-10-04)
    // Transfer credit the Notre Dame record shows as accepted (P3-import-1,
    // 2026-10-05). The engine counts it, so a malformed mark is dropped — the
    // row then reads as entered, and the next Notre Dame import marks it again.
    if (e['ndPosted'] !== undefined) {
      const p = e['ndPosted'] as Record<string, unknown> | null;
      const ok =
        e['origin'] === 'transfer' &&
        p !== null &&
        typeof p === 'object' &&
        validTerm(p['term']) &&
        inRange(p['credits'], COURSE_CREDITS_RANGE) &&
        (p['level'] === undefined || p['level'] === 'undergraduate' || p['level'] === 'graduate') &&
        (p['institution'] === undefined || typeof p['institution'] === 'string');
      if (!ok) delete e['ndPosted'];
      else {
        const t = p['term'] as Term;
        e['ndPosted'] = { term: { season: t.season, year: t.year }, credits: p['credits'], ...(p['level'] !== undefined ? { level: p['level'] } : {}), ...(p['institution'] !== undefined ? { institution: p['institution'] } : {}) };
      }
    }
  });
  migrateApprovalBoxes(d as unknown as { courses: Record<string, unknown>[]; attestations?: Record<string, unknown> });
  migrateExtensionBox((d as { attestations?: Record<string, unknown> }).attestations);
  // The cumulative GPA is the one number in a file the engine reads straight
  // through to a verdict, so it is range-checked here as well as in the form
  // (R1, 2026-09-18): a hand-edited 35 used to render "35.00 meets the 3.0
  // minimum", and a hand-edited "four point oh" threw on `.toFixed()`. An
  // impossible figure is dropped and reported; the rest of the record loads.
  const rawGpa = (d as Record<string, unknown>)['gpa'];
  // `null` means "not entered", not a figure: an older file can carry one, and
  // a null passed every `gpa !== undefined` test downstream and then threw on
  // `.toFixed()` in the §4.5 candidacy gate. It becomes undefined, silently —
  // nothing was refused, there was nothing there.
  const hasGpa = rawGpa !== undefined && rawGpa !== null;
  const gpaRefused = hasGpa && !inRange(rawGpa, GPA_RANGE);
  if (gpaRefused) refusals.push({ key: 'courses.gpa', text: String(rawGpa), message: rangeRefusal(rawGpa, GPA_RANGE, 'loaded') });
  const gpa = hasGpa && !gpaRefused ? (rawGpa as number) : undefined;
  // gpaSource (2026-09-05) is a display hint — drop a malformed one, keep the
  // file. Its figures are numbers on the GPA scale or absent (red-team RT-181,
  // 2026-12-10: "three" threw on `.toFixed()`).
  const gs = (d as Record<string, unknown>)['gpaSource'] as Record<string, unknown> | undefined;
  const figuresOk = (g: Record<string, unknown>): boolean => ['transcriptGpa', 'programGpa', 'undergraduateGpa'].every((k) => g[k] === undefined || inRange(g[k], GPA_RANGE));
  const gpaSource =
    gpaRefused || !(gs && typeof gs === 'object' && (gs['basis'] === 'transcript-graduate' || gs['basis'] === 'program-only') && figuresOk(gs))
      ? undefined
      : (gs as Student['gpaSource']);
  const raw = d as Record<string, unknown>;
  const bachelorsAwarded = validBachelors(raw['bachelorsAwarded']);
  const student = {
    ...emptyStudent(d.entryTerm.year), // the file's own entry term replaces the base's
    ...d,
    ...(gpa === undefined ? { gpa: undefined } : { gpa }),
    gpaSource,
    entryTermInferred: validInferred(raw['entryTermInferred']),
    bachelorsAwarded,
    bachelorsAwardedInferred: validBachelorsInferred(raw['bachelorsAwardedInferred'], bachelorsAwarded),
    background: validBackground(raw['background']),
    // The incomplete answer and what was read from transcripts (2026-10-08): kept only while no complete answer exists.
    // Set explicitly: `...d` above would otherwise carry the raw values through.
    backgroundDraft: validBackground(raw['background']) === undefined ? validBackgroundDraft(raw['backgroundDraft']) : undefined,
    backgroundRead: validBackgroundRead(raw['backgroundRead']),
    backgroundReadFrom: validBackgroundReadFrom(raw['backgroundReadFrom']),
    skippedSteps: validSkippedSteps(raw['skippedSteps']),
    leftOut: validLeftOut(raw['leftOut']),
    ndMasters: validNdMasters(raw['ndMasters']),
    ...(typeof raw['integratedBsMs'] === 'boolean' ? { integratedBsMs: raw['integratedBsMs'] as boolean } : {}),
    ...(typeof raw['integratedBsMs'] === 'boolean' && raw['integratedBsMsInferred'] && typeof (raw['integratedBsMsInferred'] as Record<string, unknown>)['how'] === 'string'
      ? { integratedBsMsInferred: { how: (raw['integratedBsMsInferred'] as { how: string }).how } }
      : {}),
    ndDegrees: validNdDegrees(raw['ndDegrees']),
    ndTransferLumps: validNdTransferLumps(raw['ndTransferLumps']),
    // The policy review's standing facts (2026-10-03): leaves and
    // accommodations (semester counts), a readmission term, the non-degree
    // answer — each kept only when well-formed.
    leaveSemesters: validSemesterCount(raw['leaveSemesters']),
    otherLeaveSemesters: validSemesterCount(raw['otherLeaveSemesters']),
    accommodationSemesters: validSemesterCount(raw['accommodationSemesters']),
    leaveTerms: validTermSlots(raw['leaveTerms'], validSemesterCount(raw['leaveSemesters'])),
    accommodationEventTerms: validTermSlots(raw['accommodationEventTerms'], validSemesterCount(raw['accommodationSemesters'])),
    readmittedTerm: validTerm(raw['readmittedTerm']) ? { season: (raw['readmittedTerm'] as Term).season, year: (raw['readmittedTerm'] as Term).year } : undefined,
    // 2026-10-04: the semester of graduation, and the 4+1 admission term —
    // each kept only when well-formed.
    graduationTerm: validTerm(raw['graduationTerm']) ? { season: (raw['graduationTerm'] as Term).season, year: (raw['graduationTerm'] as Term).year } : undefined,
    integratedAdmitted: validTerm(raw['integratedAdmitted']) ? { season: (raw['integratedAdmitted'] as Term).season, year: (raw['integratedAdmitted'] as Term).year } : undefined,
    // 2026-10-30: the semester of the Ph.D. admission letter (DGS, question 5).
    phdAdmittedTerm: validTerm(raw['phdAdmittedTerm']) ? { season: (raw['phdAdmittedTerm'] as Term).season, year: (raw['phdAdmittedTerm'] as Term).year } : undefined,
    // Approved credit overloads (Academic Code §3.8, 2026-10-03): well-formed
    // terms only; an empty or malformed list is dropped.
    creditOverloadTerms: validTermList(raw['creditOverloadTerms']),
    // A probation letter's deadline (2026-10-04): an ISO date or nothing.
    // A Notre Dame transcript's per-term GPA figures (2026-10-04): well-formed
    // terms and figures on the 0.00–4.00 scale only; anything else is dropped.
    termGpas: validTermGpas(raw['termGpas']),
    probationLetterDeadline: validProbationDeadline(raw['probationLetterDeadline'], refusals),
    ...(typeof raw['ndNonDegree'] === 'boolean' ? { ndNonDegree: raw['ndNonDegree'] as boolean } : { ndNonDegree: undefined }),
    concurrentDegree: raw['concurrentDegree'] === true ? true : undefined,
    // Three more answers the spread above carried through unchecked (red-team
    // RT-181, 2026-12-10): the residency override's semesters, well-formed
    // ones only (validTermList); the M.S. option, one of its three words —
    // anything else reads as not chosen yet, and is said; and the inferred
    // flag, a hint, true or nothing.
    fullTimeTermOverrides: validTermList(raw['fullTimeTermOverrides']),
    msOption: validMsOption(raw['msOption'], refusals),
    priorMsInferred: raw['priorMsInferred'] === true ? true : undefined,
    milestones: validMilestones(d.milestones, refusals, d.program),
    attestations: validAttestationTerms(d.attestations),
    courses: d.courses,
  } as Student;
  // What is left of "Load example" goes (2026-10-17) — the page says so once.
  const exampleRowsRemoved = dropExampleRows(student);
  if (exampleRowsRemoved > 0) cleanup.exampleRowsRemoved = (cleanup.exampleRowsRemoved ?? 0) + exampleRowsRemoved;
  // An early start's summer courses are the program's own (P3-chg-other-1;
  // DGS 2026-10-05, option (a)): a record saved while they were filed as
  // earlier coursework gets them back, so the line stops refusing them.
  refileEarlyStartCourses(student);
  // …and a prior master's the app inferred past an answered earlier-degrees
  // question (the same finding's cse-3 variant) gives way to the answer.
  settleAnsweredPriorMs(student);
  return student;
}

export function loadLocal(refusals: Refusal[] = [], cleanup: LoadCleanup = {}): Student | undefined {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(LS_KEY);
    if (!raw) return undefined;
    return validateStudent(JSON.parse(raw), refusals, cleanup);
  } catch {
    // Corrupted local state: start fresh rather than crash — but set the
    // record aside first, for the page's first save would write over the only
    // copy (red-team RT-179, 2026-12-10; DECISIONS 2026-09-18, R1 (b)). What
    // the failed reading had noted belongs to no record on the page.
    if (raw) setAside(raw);
    refusals.splice(0);
    for (const k of Object.keys(cleanup)) delete (cleanup as Record<string, unknown>)[k];
    return undefined;
  }
}

/** Where a stored record the page could not read is kept (RT-179): the page
 * says so above everything and offers it as a file until the student deletes
 * it, or Reset clears this device. */
export const SET_ASIDE_KEY = 'cse-degree-audit/v1/unreadable';

function setAside(raw: string): void {
  try {
    localStorage.setItem(SET_ASIDE_KEY, raw);
  } catch {
    // Storage refused: nothing more can be kept.
  }
}

/** The record set aside, or null. */
export function setAsideRecord(): string | null {
  try {
    return localStorage.getItem(SET_ASIDE_KEY);
  } catch {
    return null;
  }
}

export function clearSetAside(): void {
  try {
    localStorage.removeItem(SET_ASIDE_KEY);
  } catch {
    // Nothing to do: the page reads it again at the next visit.
  }
}

/** Whether the record was stored. A refused write — site data blocked, the
 * origin's storage full (every page on the host shares it), a record too
 * large — must not break the page: Save to a file still works. But the page
 * says so (red-team RT-164, 2026-12-10), so false is returned to persist(). */
export function saveLocal(student: Student): boolean {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(student));
    return true;
  } catch {
    return false;
  }
}

/** Whether this browser lets the page store anything at all: reading
 * `localStorage` throws where site data is blocked, and a write can be
 * refused outright (red-team RT-164). A private window passes — the supported
 * browsers store there and discard it when the window closes. */
export function storageWorks(): boolean {
  try {
    const probe = 'cse-degree-audit/v1/probe';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

export function clearLocal(): void {
  try {
    localStorage.removeItem(LS_KEY);
  } catch {
    /* ignore */
  }
}

/** “In the same visit, ask only once” (DGS 2026-12-22, of the opening notice, which
 * had come up at every load since 2026-09-03 — so at every return from the course
 * rules, a tab of the same site since the new design). A visit is one browser tab
 * on one Notre Dame day: `sessionStorage` lives as long as its tab, reloads and the
 * way to the other page and back included, and the day is what is stored in it — so
 * a new tab, a tab reopened tomorrow, and a browser that stores nothing (Safari in a
 * frame) ask again. Only the day is kept, nothing about the student or the answer. */
const NOTICE_KEY = 'cse-degree-audit/v1/notice-seen';

/** Was the opening notice answered in this tab today? */
export function noticeSeen(todayIso: string): boolean {
  try {
    return sessionStorage.getItem(NOTICE_KEY) === todayIso;
  } catch {
    return false; // storage refused: ask, as before
  }
}

export function rememberNotice(todayIso: string): void {
  try {
    sessionStorage.setItem(NOTICE_KEY, todayIso);
  } catch {
    /* asked again at the next load */
  }
}

/** Reset: the next person starts from the notice. */
export function forgetNotice(): void {
  try {
    sessionStorage.removeItem(NOTICE_KEY);
  } catch {
    /* nothing was kept */
  }
}

/** "Continue without them for now" (DGS 2026-12-27; missing-transcripts.ts): the
 * results shown although a transcript is missing, for this visit — a visit as
 * the opening notice counts it, one tab on one Notre Dame day. The next visit
 * lists what is missing again. What is kept: the day, which transcripts, and
 * whether the record was empty; nothing of a course. A browser that stores
 * nothing keeps it until the page is left. */
const WITHOUT_KEY = 'cse-degree-audit/v1/without-transcripts';
let continuedHere: (ContinuedWithout & { day: string }) | undefined;

export function continuedWithout(todayIso: string): ContinuedWithout | undefined {
  let kept: unknown;
  try {
    kept = JSON.parse(sessionStorage.getItem(WITHOUT_KEY) ?? 'null');
  } catch {
    /* storage refused, or not ours to read */
  }
  kept ??= continuedHere; // what this page remembers, where nothing could be stored
  const k = kept as Partial<ContinuedWithout & { day: string }> | undefined;
  return k?.day === todayIso && Array.isArray(k.ids) ? { ids: k.ids.filter((id) => typeof id === 'string'), newRecord: k.newRecord === true } : undefined;
}

export function rememberContinued(todayIso: string, without: ContinuedWithout): void {
  continuedHere = { day: todayIso, ...without };
  try {
    sessionStorage.setItem(WITHOUT_KEY, JSON.stringify(continuedHere));
  } catch {
    /* kept in the page alone */
  }
}

/** Reset: the next person is shown what is missing. */
export function forgetContinued(): void {
  continuedHere = undefined;
  try {
    sessionStorage.removeItem(WITHOUT_KEY);
  } catch {
    /* nothing was kept */
  }
}

/** The record's file: when it was saved, what it was checked with and how
 * every row read then (the stamp — DGS 2026-10-11, item 8; `npm run
 * reproduce` re-runs it), and the record. Loading reads `student` alone.
 * `savedOn` (YYYY-MM-DD) names the file (U24). */
export function exportFile(student: Student, savedOn: string, stamp?: SavedStamp): void {
  downloadJson(selfCheckFileName(student.program, savedOn), { savedAt: new Date().toISOString(), ...(stamp ? { stamp } : {}), student });
}

/** Does a record hold anything the student entered — a course, or a
 * milestone answer (a date, a name, a yes/no)? What "Load a file" would
 * replace, and so what gets an Undo (blue-team review 2026-10-17, U23). */
export function recordHoldsEntries(s: Student): boolean {
  return s.courses.length > 0 || Object.values(s.milestones).some((v) => v !== undefined && v !== '');
}

/** The toast after a record file replaced the record on this device
 * (blue-team review 2026-10-17, U24 + U23): what the file says about itself
 * — the day it was saved, at Notre Dame like every date on the page, and
 * its course count — and what it replaced, when the record held entries:
 *   File loaded.
 *   File loaded — saved October 3, 2026 (3 courses).
 *   File loaded — it replaced the 8 courses that were on this device.
 *   File loaded — saved October 3, 2026 (3 courses). It replaced the 8 courses that were on this device.
 * `raw` is the file as parsed (`savedAt` read here, nothing else); `loaded`
 * the record it held; `replaced` the record that was on the device, when it
 * held entries (recordHoldsEntries) — else undefined and nothing is said. */
export function loadedRecordToast(raw: unknown, loaded: Student, replaced: Student | undefined): string {
  const savedAt = (raw as { savedAt?: unknown } | null)?.savedAt;
  const savedOn = formatDateLong(typeof savedAt === 'string' ? savedAt : undefined);
  const fileSays = savedOn ? `saved ${savedOn} (${plural(loaded.courses.length, 'course')})` : undefined;
  const n = replaced?.courses.length ?? 0;
  const went = replaced ? (n > 0 ? `the ${plural(n, 'course')} that ${n === 1 ? 'was' : 'were'} on this device` : 'the record that was on this device') : undefined;
  if (fileSays && went) return `File loaded — ${fileSays}. It replaced ${went}.`;
  if (fileSays) return `File loaded — ${fileSays}.`;
  if (went) return `File loaded — it replaced ${went}.`;
  return 'File loaded.';
}

/** Hand the browser a JSON file to save — the record's (exportFile) or, in
 * simulation mode, the planning copy's (src/ui/simulation.ts). */
export function downloadJson(fileName: string, payload: unknown): void {
  downloadText(fileName, JSON.stringify(payload, null, 2));
}

/** Hand the browser a text file to save, as it is (the record set aside,
 * RT-179, which may not be JSON at all). */
export function downloadText(fileName: string, text: string): void {
  const blob = new Blob([text], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(a.href);
}
