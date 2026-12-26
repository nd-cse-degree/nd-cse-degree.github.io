// Transfer credit the Notre Dame record lists only as a total from a school
// (DGS 2026-12-26: a Ph.D. student's Notre Dame transcript shows credit
// transferred from the master's school whose transcript was imported too, yet
// the page still read it "Graduate School approval pending" and offered the
// credit transfer request — "Fix it.").
//
// The transcript's "Transfer credit accepted" block can show the Graduate
// School's acceptance as one row — a TR row, the credits from a school —
// instead of a row per course (those are nd-posting.ts's). It
// names no course and no grade, so it is never a course itself and cannot be
// paired with one the way a block row is (P3-import-1, condition 2). What it
// does settle is that credit from that school was approved by the Graduate
// School and recorded (Academic Code §4.6 criterion 5; DGS Handbook §3.14:
// "An official transcript … is required before credits will be added to a
// student's record").
//
// So when the credits it shows are at least the credits this page counts from
// that school as decided transfer credit, every one of those courses is on the
// record: recorded, with nothing to send. When they are fewer, the record
// cannot say which courses they are, and none is read as recorded — the §5.2
// row says so instead (CLAUDE.md: never guess). The DGS's decisions are never
// changed by it: a course the course rules refuse, one still waiting for the
// DGS, or one a cap leaves out counts exactly as it would without the row.
//
// As for a block row (P3-import-1, conditions 1 and 3), a total the transcript
// files under an undergraduate record, or posted before this program began
// (it may have been accepted for an earlier program), is not read for it.
//
// The school is matched by name alone, so the names must be one school
// (lumpSchool): a near name is no match, and the courses stay as they were.
import { isNotreDameInstitution, normalizeUniversity } from '../data/external.ts';
import type { CourseAllocation } from './allocate.ts';
import { oneSchool } from './nd-posting.ts';
import { compareTerm, termIndex, termLabel } from './term.ts';
import { transferKey } from './transfer-recorded.ts';
import type { AuditReport, Student, Term } from './types.ts';

/** A school's transferred-credit total on the Notre Dame record: its name as
 * Notre Dame prints it, the credits, and the terms they were posted. */
export interface NdLumpCover {
  institution: string;
  credits: number;
  terms: Term[];
}

/** What the totals settle for this record. */
export interface NdLumpReading {
  /** Each counted transfer course a total covers, by transferKey. */
  covered: Map<string, NdLumpCover>;
  /** A total that covers nothing: fewer credits than this page counts from
   * its school (`counted`), or no course from a school by that name entered
   * (`entered` false). A school whose courses still wait for the DGS is
   * neither: once they are decided, the total is read against them. */
  uncovered: { cover: NdLumpCover; counted: number; entered: boolean }[];
}

/** The totals this program reads, one per school, in the record's order. */
export function programLumps(student: Pick<Student, 'ndTransferLumps'>, entry: Term): NdLumpCover[] {
  const out: NdLumpCover[] = [];
  for (const l of student.ndTransferLumps ?? []) {
    if (l.level === 'undergraduate' || compareTerm(l.term, entry) < 0 || !(l.credits > 0)) continue;
    const school = out.find((o) => normalizeUniversity(o.institution) === normalizeUniversity(l.institution));
    if (school === undefined) {
      out.push({ institution: l.institution, credits: l.credits, terms: [l.term] });
      continue;
    }
    school.credits += l.credits;
    if (!school.terms.some((t) => termIndex(t) === termIndex(l.term))) school.terms.push(l.term);
  }
  for (const o of out) o.terms.sort(compareTerm);
  return out;
}

/** The postal codes of the U.S. states, D.C. and Puerto Rico, spelled out:
 * Notre Dame's record may shorten a school's state to one ("Univ of OH
 * Lakeside" where the school's own transcript would print "University of Ohio
 * Lakeside"; "Univ" the name fold already spells out). */
const STATE_NAMES: Readonly<Record<string, string>> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
  PR: 'Puerto Rico', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas',
  UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};

/** A name as a total is compared: on the Notre Dame record's side its state's
 * postal code spelled out — only as the record writes one, two capitals among
 * words in lower case, so a name in capitals keeps its words — and on both
 * sides "at" before a campus left out ("University of Texas at Austin" and
 * "Univ of TX Austin" are one school). */
function lumpName(name: string, onRecord: boolean): string {
  const spelled = onRecord && /\p{Ll}/u.test(name) ? name.replace(/\b[A-Z]{2}\b/g, (code) => STATE_NAMES[code] ?? code) : name;
  return spelled.replace(/\bat\b/gi, ' ');
}

/** Whether a course's school is the one a total on the record names: one
 * school once the record's short forms are read (oneSchool), never merely one
 * name inside the other — that is enough for a block row, whose course number
 * confirms its twin (sameUniversity), but a total names no course, and
 * "Indiana University" is not "Indiana University of Pennsylvania". */
export function lumpSchool(recordName: string, institution: string | undefined): boolean {
  if (institution === undefined || isNotreDameInstitution(institution)) return false;
  return oneSchool(lumpName(recordName, true), lumpName(institution, false));
}

/** What the caps admitted of a course — the part a credit transfer request
 * would submit (transfer.ts `admitted`). */
const admitted = (p: CourseAllocation): number => p.countedRegular + p.countedOther - (p.overCapToTotal ?? 0);

/** Reads the record's totals against the courses the allocation counted. A
 * course is covered only when it is decided transfer credit the caps admitted
 * part of — counted toward §5.2, with nothing left for the DGS — and its
 * school's total is at least what is counted from that school. */
export function readNdLumps(student: Pick<Student, 'ndTransferLumps' | 'courses'>, entry: Term, perCourse: readonly CourseAllocation[]): NdLumpReading {
  const covered = new Map<string, NdLumpCover>();
  const uncovered: NdLumpReading['uncovered'] = [];
  for (const cover of programLumps(student, entry)) {
    const fromSchool = (institution: string | undefined): boolean => lumpSchool(cover.institution, institution);
    const decided = perCourse.filter((p) => {
      const c = p.course;
      return (
        c.entry.origin === 'transfer' &&
        fromSchool(c.entry.institution) &&
        c.caps.includes('transfer') &&
        c.ndPosting === undefined &&
        !c.superseded &&
        c.ineligibleReason === undefined &&
        c.approvalPending === undefined &&
        c.tier === 'definite' &&
        admitted(p) > 0
      );
    });
    const counted = decided.reduce((sum, p) => sum + admitted(p), 0);
    if (decided.length > 0 && cover.credits >= counted - 1e-9) {
      for (const p of decided) covered.set(transferKey(p.course.entry), cover);
      continue;
    }
    const entered = student.courses.some((c) => c.origin === 'transfer' && c.fromNdTranscript !== true && fromSchool(c.institution));
    if (decided.length > 0 || !entered) uncovered.push({ cover, counted, entered });
  }
  return { covered, uncovered };
}

/** The courses a report says the totals cover, for a classification of the
 * same record made outside audit() (the page's own, the Grad Admin request's). */
export function lumpCoverOf(report: Pick<AuditReport, 'ndLumpCovered'> | undefined): Map<string, NdLumpCover> | undefined {
  const list = report?.ndLumpCovered;
  if (list === undefined || list.length === 0) return undefined;
  return new Map(list.map(({ key, institution, credits, terms }) => [key, { institution, credits, terms }]));
}

/** "Spring 2027", or "Spring 2027 and Fall 2027": when a total was posted. */
export function postedTerms(cover: NdLumpCover): string {
  const all = cover.terms.map(termLabel);
  return all.length <= 1 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}`;
}
