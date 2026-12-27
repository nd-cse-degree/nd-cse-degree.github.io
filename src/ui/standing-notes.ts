// What stands under the two semesters of "Your standing": when the student
// entered the program, and when the bachelor's degree was awarded.
//
// One short line says what to do. Where the semester was read, and every rule
// that counts from it, are behind "Relevant Policies" (DGS 2026-12-27, in
// Korean: the text of the two yellow boxes is too long; shorten it, and show
// the explanation on a click). What a student needs in order to answer — that
// the semester asked for is the MSCSE's, or that the transcript allows another
// one — is never only behind the click.
//
// Words only, no DOM: app.ts `standingNote` draws them.
import { combinedDegreesTogether, NON_DEGREE_CREDITS_MAX } from '../engine/allocate.ts';
import { termLabel } from '../engine/term.ts';
import type { Rules } from '../data/types.ts';
import type { Student } from '../engine/types.ts';
import { type Background, isFourPlusOne, TOGETHER_EXCEPTION, transferClocksClause } from './background.ts';
import { timeLimitYearsWord } from './sheet-numbers.ts';

export interface StandingNote {
  /** In view: what to do. Empty when there is nothing to do. */
  line: string;
  /** "Looks right" stands after the line: the semester can be confirmed as it is. */
  confirm: boolean;
  /** The student has something to do here: drawn as the yellow box. */
  waiting: boolean;
  /** Behind "Relevant Policies", a paragraph each. */
  more: string[];
}

const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1) + '.';

/** The Notre Dame MSCSE finished before the Ph.D. */
export const heldNdMscse = (b: Partial<Background> | undefined): boolean => b?.graduate === 'nd-mscse' || b?.graduate === 'nd-4plus1';

/** Whose semester this is, only for a student who came through the Notre Dame
 * MSCSE (DGS 2026-09-27, clarity proposal 5); both cases while the
 * earlier-degrees answer does not say which (UI review, 2026-10-08). */
function mscseClock(student: Student): string | undefined {
  if (student.program !== 'phd' || !(student.background?.graduate === 'nd-mscse-transfer' || student.ndMasters !== undefined)) return undefined;
  const g = (student.background ?? student.backgroundDraft)?.graduate;
  if (g === 'nd-mscse-transfer')
    return `You came into the Ph.D. from an unfinished Notre Dame MSCSE, so this is the semester you started the MSCSE (§4.3, §4.5 and admission to candidacy count from it; the §4.4 qualifier clocks and the first-year seminars ${transferClocksClause((student.background ?? student.backgroundDraft)?.transferredTerm, { your: true, start: 'this semester' })}).`;
  if (heldNdMscse({ graduate: g })) return 'You finished the MSCSE first, so this is the semester you started the Ph.D. (§4.5).';
  return 'Came into the Ph.D. from an unfinished Notre Dame MSCSE? Then this is the semester you started the MSCSE (§4.3, §4.5 and admission to candidacy count from it; the §4.4 qualifier clocks and the first-year seminars from your transfer). Finished the MSCSE first? Then it is the semester you started the Ph.D. (§4.5).';
}

/** When the other semester a transcript allows is the right one, from the
 * reader's own explanation of it (parse.ts `alternative.why`, which a saved
 * record keeps too). Undefined for an explanation in other words. */
function whenTheOther(why: string): string | undefined {
  if (/^your transcript states a later admission\b/.test(why)) return 'if you finished a master’s degree before your later admission';
  const degree = /^your transcript also shows a .+? awarded (\d{4}-\d{2}-\d{2})\./.exec(why);
  if (degree) return `if the degree awarded ${degree[1]} was from an earlier program`;
  const program = /^your transcript shows graduate terms in (.+?) from (?:Fall|Spring|Summer) \d{4}, before your first CSE term\./.exec(why);
  return program ? `if you moved into CSE from ${program[1]} without finishing there` : undefined;
}

/** Under "Entered the … program at Notre Dame … in". A wrong entry term shifts
 * every deadline without a word (bug report 2026-09-05), so a semester that is
 * only assumed, or read from a transcript, waits for the student. */
export function entryTermNote(student: Student, rules: Rules): StandingNote {
  const phd = student.program === 'phd';
  const inferred = student.entryTermInferred;
  const term = termLabel(student.entryTerm);
  const answer = student.background ?? student.backgroundDraft;
  // A move from the unfinished MSCSE keeps the MSCSE's clock: the field, whose
  // label names the Ph.D., holds the semester the MSCSE started. So its line
  // says that in every state.
  const mscseStart = phd && answer?.graduate === 'nd-mscse-transfer';
  // The four deadlines are each a report row with a Deadline chip; the §s stay
  // (trim review 2026-09-18, P-11). "A transfer" is a move before finishing,
  // which keeps the clock (W-CL103).
  const counted = phd
    ? 'The residency count (§4.3) and every deadline (§4.2’s first-year seminars, §4.3, §4.4, §4.4.3, §4.5 and admission to candidacy) are counted from this term — your matriculation at the Graduate School, which a transfer from another Notre Dame program does not reset.'
    : `The residency count and the ${timeLimitYearsWord(rules, 'mscse')}-year limit on completing the degree (§3.3) are counted from this term.`;
  const clock = mscseClock(student);
  const rule = [counted, ...(clock ? [clock] : [])];
  if (inferred === undefined) return { line: mscseStart ? 'This is the semester you started the MSCSE.' : '', confirm: false, waiting: false, more: rule };
  // …an ASSUMED term can be confirmed too (DGS 2026-12-08: "I don't see a
  // button to confirm this. Add a button for students to confirm.").
  if (inferred.how === 'assumed') return { line: `${term} is assumed — set the semester you ${mscseStart ? 'started the MSCSE' : 'entered the program'}.`, confirm: true, waiting: true, more: rule };

  const read = `How it was read: ${inferred.how}.`;
  const stated = /admit-term|admission/.test(inferred.how);
  const other = inferred.alternative;
  // A non-degree semester read as the program's start (policy review round 3,
  // P3-dh-front-1-2-3, part (1)): said where the import picked an earlier
  // admission or the first graduate-level term. The import keeps the earlier
  // term, and this is how a non-degree student corrects it (DGS 2026-10-07,
  // option (a)).
  const nonDegree =
    other !== undefined || /first graduate-level term|earlier of the admit-term lines/.test(inferred.how)
      ? [`If you were a non-degree (unclassified or departmental non-degree) student at Notre Dame before your degree admission, set the entry term to that admission; up to ${NON_DEGREE_CREDITS_MAX} non-degree credits may count (Academic Code §2.3).`]
      : [];
  // The Notre Dame MSCSE finished before the Ph.D. (blue/red-team review of
  // Option 1, 2026-10-08): the Ph.D.'s clocks start at the Ph.D. admission (DGS
  // 2026-09-10, 2026-09-26), which insideND's transcript does not show — its
  // first graduate term is the MSCSE's. A degree awarded mid-record suggests
  // the Ph.D.'s start (red-team RT-297): hedged, since it need not be the MSCSE.
  if (phd && !stated && heldNdMscse(answer))
    return {
      line: `${term} is your MSCSE’s first semester. Set the semester you entered the Ph.D.${other ? `: your transcript suggests ${termLabel(other.term)}` : ' (your transcript does not show it)'}.`,
      confirm: false,
      waiting: true,
      more: [
        read,
        `Your earlier degrees say you finished the Notre Dame MSCSE before the Ph.D.${other ? ` ${termLabel(other.term)} is the first graduate semester after a degree your transcript shows awarded.` : ''}`,
        counted,
        ...nonDegree,
      ],
    };
  // A move into CSE from an UNFINISHED program in another Notre Dame department
  // (UI review item 11; DGS 2026-10-09: option (b)): the term read is the first
  // CSE term; the transfer keeps the earlier clock (DGS Handbook §3.15), so the
  // line asks for that program's first term, which the transcript shows.
  if (other?.otherProgram === true && answer?.graduate === 'nd-other' && answer.finished === false)
    return {
      line: `${term} is your first CSE semester. Set the semester you entered your earlier Notre Dame program: ${termLabel(other.term)} on your transcript.`,
      confirm: false,
      waiting: true,
      more: [read, 'Your earlier degrees say you moved into CSE from an unfinished program in another Notre Dame department — a program transfer, which keeps that program’s clock (DGS Handbook §3.15).', ...rule, ...nonDegree],
    };
  // Another semester the transcript allows. After a finished degree in the
  // other department the CSE term stands: there is nothing to choose.
  const settled = other?.otherProgram === true && answer?.graduate === 'nd-other' && answer.finished === true;
  const when = other && whenTheOther(other.why);
  const check = other && !settled ? `Check it: ${when ? `${when}, it is ${termLabel(other.term)}` : `${termLabel(other.term)} is also possible`}.` : mscseStart ? 'Check that you started the MSCSE then.' : 'Check it.';
  return {
    line: `${term} was read from your transcript. ${check}`,
    // A Ph.D. reading that may be the MSCSE's start waits for the
    // earlier-degrees answer, which says whether it is (UI review, 2026-10-08).
    confirm: !phd || student.background !== undefined || stated,
    waiting: true,
    more: [read, ...(other ? [sentence(other.why)] : []), ...rule, ...nonDegree],
  };
}

/** Under "Bachelor's degree awarded" (DGS 2026-09-06; required since
 * 2026-09-07): §5.2 needs graduate student status, so a course dated in or
 * before it earns no transfer credit. */
export function bachelorsNote(student: Student): StandingNote {
  const awarded = student.bachelorsAwarded;
  const inferred = student.bachelorsAwardedInferred;
  const earlierGraduate = student.courses.filter((c) => c.origin === 'transfer' && c.degreeLevel !== 'bachelors');
  if (awarded === undefined) {
    const exception = student.background !== undefined && isFourPlusOne(student.background) ? TOGETHER_EXCEPTION : '';
    return {
      line: 'Enter the semester your bachelor’s degree was awarded.',
      confirm: false,
      waiting: true,
      more: [
        earlierGraduate.length > 0
          ? `Courses taken in or before it, even graduate-level ones, cannot transfer (§5.2)${exception === '' ? '; until' : `${exception}. Until`} it is set, every graduate-level course from before Notre Dame is taken as graduate coursework.`
          : `§5.2 counts a course as transfer credit only if it was taken after the bachelor’s degree${exception}.`,
      ],
    };
  }
  // A standalone master's transcript — or, since 2026-10-08, a Ph.D.'s (RT-127)
  // — says only that the award came BEFORE it starts (DGS 2026-09-20): nothing
  // to confirm, and the exact semester is the student's choice.
  const degree = /your Ph\.D\. transcript/.test(inferred?.how ?? '') ? 'Ph.D.' : 'master’s';
  if (inferred?.before) {
    return {
      line: `Set the exact semester only if you also have coursework from before your ${degree}.`,
      confirm: false,
      waiting: false,
      more: [`Your ${degree} transcript starts in ${termLabel(inferred.before)}, so your bachelor’s degree counts as awarded before then — which is all §5.2 needs for the courses on it.`],
    };
  }
  // A combined program that gave both degrees together (DGS 2026-12-27): all
  // its graduate courses are dated by then, and the DGS decides them (W-CL1201).
  const rule = earlierGraduate.some((c) => combinedDegreesTogether(student, c.institution))
    ? 'Every graduate course of your combined program was taken by then, so the DGS decides which of them you took as a graduate student (§5.2).'
    : 'Courses taken in or before this term, even graduate-level ones, are not counted as transfer credit (§5.2: graduate student status).';
  if (inferred === undefined) return { line: '', confirm: false, waiting: false, more: [rule] };
  // "Set the exact semester" was pressed: the box starts at the last semester
  // before that transcript, which no transcript states.
  const estimate = /^the first semester on your /.test(inferred.how);
  return { line: `${termLabel(awarded)} ${estimate ? `is assumed from the start of your ${degree} transcript` : 'was read from your transcript'}. Check it.`, confirm: true, waiting: true, more: [`How it was read: ${inferred.how}.`, rule] };
}
