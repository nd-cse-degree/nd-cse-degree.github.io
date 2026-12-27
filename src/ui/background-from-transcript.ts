// The readings background-read.ts folds into the earlier-degrees answer (DGS
// 2026-10-08, Option 1): what one transcript says of the student's earlier
// degrees. Its own file since 2026-12-24: only the two imports make a reading
// (nd-upload.ts, external-upload.ts), and they load when a transcript is
// imported, while the folding is in every visitor's first download.
//
// What a Notre Dame unofficial transcript can settle (insideND's layout, seen
// on two redacted transcripts the DGS provided): every term's level (its
// "Term Totals (Undergraduate | Graduate)"), college and major. It prints no
// degrees awarded, no program (M.S. or Ph.D.), no move from the MSCSE into
// the Ph.D., and nothing about the Integrated 4+1. So it answers:
//   - where the bachelor's is from — undergraduate terms mean a Notre Dame
//     bachelor's, the LAST undergraduate term's major names the department
//     (none is not read as another university: the transcript does not say
//     which levels it covers);
//   - a graduate program in another Notre Dame department — graduate terms
//     under another department's major before the CSE ones.
// Only a positive reading is evidence: a placeholder ("Undeclared",
// "Non-Degree"), a fragment of a wrapped cell or a standing value reads
// nothing. Everything else (the 4+1, the MSCSE, a transfer into the Ph.D.,
// whether an earlier program was finished) stays for the student to answer on
// the page. A transcript from another university, imported into a previous
// row, says the student's bachelor's or graduate degree was there, and
// whether it was conferred when its transcript says so.
import { termLabel } from '../engine/term.ts';
import { normalizeUniversity } from '../data/external.ts';
import { isCseMajor, isOtherDepartmentMajor } from '../transcript/majors.ts';
import type { TranscriptTerm } from '../transcript/parse.ts';
import type { BackgroundReading } from './background-read.ts';

/** What a Notre Dame transcript's terms settle. Empty when the transcript
 * does not mark its terms' levels (an older layout) — nothing is guessed. */
export function readBackgroundFromNdTerms(terms: readonly TranscriptTerm[] | undefined): BackgroundReading {
  const out: BackgroundReading = { answer: {}, how: {}, source: 'nd' };
  if (!terms || !terms.some((t) => t.level !== undefined)) return out;
  const undergrad = terms.filter((t) => t.level === 'undergraduate');
  // No undergraduate terms is NOT read as a bachelor's elsewhere: insideND's
  // transcript does not say which levels it covers, so a print limited to the
  // graduate level looks the same (review of Option 1, 2026-10-08 — "never
  // guess").
  if (undergrad.length > 0) {
    // The department is the LAST undergraduate term's major (a first-year
    // "Computer Science" may become another major later) — when that term's
    // major can be read as one. An unread last major reads nothing: an
    // earlier term's major may not be the one the degree was in.
    const last = undergrad[undergrad.length - 1]!;
    if (isCseMajor(last.major) || isOtherDepartmentMajor(last.major)) {
      out.answer.bachelors = isCseMajor(last.major) ? 'nd-cse' : 'nd-other';
      out.how.bachelors = `your Notre Dame transcript shows undergraduate terms through ${termLabel(last.term)}, majoring in ${last.major}`;
    }
  }
  // A graduate program in another Notre Dame department: graduate terms under
  // another department's major before the first CSE term — a graduate one, or
  // the term in progress (a student's first CSE semester). Whether it was
  // finished is not on the transcript; the student answers it.
  const firstCse = terms.findIndex((t) => t.level !== 'undergraduate' && isCseMajor(t.major));
  const otherBefore = (firstCse < 0 ? [] : terms.slice(0, firstCse)).filter((t) => t.level === 'graduate' && isOtherDepartmentMajor(t.major));
  if (otherBefore.length > 0) {
    out.answer.graduate = 'nd-other';
    out.how.graduate = `your Notre Dame transcript shows graduate terms in ${otherBefore[0]!.major} from ${termLabel(otherBefore[0]!.term)}, before your CSE terms`;
  }
  return out;
}

/** Two university names for "the same university?": equal names (after the
 * usual normalisation) are, names that do not overlap are not, and names of
 * which one contains the other ("Purdue University" / "Purdue University
 * Fort Wayne", "Indiana University" / "Indiana University of Pennsylvania")
 * are not decided (review of Option 1, 2026-10-08). */
export function sameUniversityReading(a: string, b: string): boolean | undefined {
  const x = normalizeUniversity(a);
  const y = normalizeUniversity(b);
  if (x === y) return true;
  if (x.includes(y) || y.includes(x)) return undefined;
  return false;
}

/** What a transcript from another university, imported into the Previous
 * Master's or Ph.D. row, settles: a graduate degree there, finished when the
 * transcript says it was conferred, and whether it was at the bachelor's
 * university when that is known — the bachelor's at Notre Dame (not the same
 * place), or a single earlier bachelor's transcript. A transcript that also
 * prints the bachelor's conferral (one transcript for a B.S. + M.S.) says the
 * bachelor's was there too. Whether those two were one program, a 4+1, or two
 * separate ones no transcript says (DGS 2026-12-27): the student answers it. A
 * Ph.D. is asked neither where the bachelor's was nor about its transcript. */
export function readBackgroundFromPriorGraduate(args: {
  university?: string;
  conferred?: boolean;
  /** The university of the one bachelor's transcript on file, if any. */
  bachelorsUniversity?: string;
  /** The answer so far says the bachelor's is Notre Dame's. */
  bachelorsAtNotreDame?: boolean;
  /** This transcript prints a bachelor's conferral as well. */
  bachelorsOnThisTranscript?: boolean;
  slot: 'masters' | 'phd';
}): BackgroundReading {
  const out: BackgroundReading = { answer: { graduate: 'elsewhere' }, how: {}, source: args.slot };
  const where = args.university ? ` from ${args.university}` : '';
  out.how.graduate = `you added a previous ${args.slot === 'phd' ? 'Ph.D.' : 'master’s'} transcript${where}`;
  // Which degree it was (DGS 2026-12-08): the row it was imported into.
  out.answer.elsewhereDegree = args.slot;
  out.how.elsewhereDegree = out.how.graduate;
  if (args.conferred === true) {
    out.answer.finished = true;
    out.how.finished = `that transcript says the degree was conferred`;
  }
  if (args.bachelorsOnThisTranscript) {
    out.answer.bachelors = 'elsewhere';
    out.how.bachelors = `your previous ${args.slot === 'phd' ? 'Ph.D.' : 'master’s'} transcript${where} also shows your bachelor’s degree conferred`;
  }
  if (args.slot === 'phd') return out;
  if (args.bachelorsOnThisTranscript) {
    out.answer.samePlace = true;
    out.how.samePlace = 'one transcript shows both degrees';
    out.answer.oneTranscript = true;
    out.how.oneTranscript = 'one transcript shows both degrees';
  } else if (args.bachelorsAtNotreDame) {
    out.answer.samePlace = false;
    out.how.samePlace = 'your bachelor’s is from Notre Dame';
  } else if (args.university && args.bachelorsUniversity) {
    const same = sameUniversityReading(args.university, args.bachelorsUniversity);
    if (same !== undefined) {
      out.answer.samePlace = same;
      out.how.samePlace = same ? 'your bachelor’s transcript is from the same university' : 'your bachelor’s transcript is from another university';
      // Two transcripts from one university: one for each degree.
      if (same) {
        out.answer.oneTranscript = false;
        out.how.oneTranscript = 'your bachelor’s and master’s transcripts are separate';
      }
    }
  }
  return out;
}

/** A transcript from another university imported into the Previous
 * Undergraduate row: the bachelor's was there — and, with a master's
 * transcript already on file from one university, whether that was the same
 * place. */
export function readBackgroundFromPriorBachelors(university: string | undefined, graduateUniversity?: string): BackgroundReading {
  const out: BackgroundReading = { answer: { bachelors: 'elsewhere' }, how: { bachelors: `you added a previous undergraduate transcript${university ? ` from ${university}` : ''}` }, source: 'bachelors' };
  if (university && graduateUniversity) {
    const same = sameUniversityReading(university, graduateUniversity);
    if (same !== undefined) {
      out.answer.samePlace = same;
      out.how.samePlace = same ? 'your master’s transcript is from the same university' : 'your master’s transcript is from another university';
      if (same) {
        out.answer.oneTranscript = false;
        out.how.oneTranscript = 'your bachelor’s and master’s transcripts are separate';
      }
    }
  }
  return out;
}
