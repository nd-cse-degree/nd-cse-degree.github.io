// The student's situation — asked once in the opening dialog, changed from
// the Transcripts card, reset with the record (DGS 2026-09-22). Two facts
// with their follow-ups decide which transcript rows a student needs and
// settle the standing card's prior-degree facts (§5.2 caps, the Notre Dame
// MSCSE already held, the Integrated 4+1), which used to be controls of
// their own. A Notre Dame degree of either kind is on the same insideND
// transcript as the current program, so it never needs a row of its own.
import { asksElsewhereDegree as asksElsewhereDegreeOf, combinedProgramElsewhere } from '../engine/allocate.ts';
import { LAST_YEAR, TERM_YEAR_RANGE, inRange, inputRefusal } from '../engine/ranges.ts';
import { seasonName, termLabel } from '../engine/term.ts';
import type { Program, Season, Student, Term } from '../engine/types.ts';
import { labelCitationsIn } from './citations.ts';
import { openModal, returnFocusTo } from './dialogs.ts';
import { el, option } from './dom.ts';
import { clearInvalid, errorLine, markInvalid } from './form-helpers.ts';
import { asksAlsoElsewhere, priorMsOfBackground } from './prior-nd.ts';
import { SEASONS } from './state.ts';

export type BachelorsFrom = 'nd-cse' | 'nd-other' | 'elsewhere';
/** `nd-mscse-transfer` (DGS 2026-09-26): no degree — the student began in the
 * Notre Dame MSCSE and transferred into the Ph.D. before finishing it. It
 * settles nothing about caps (no prior degree), but §4.5's eighth semester is
 * counted from the MSCSE start: the entry term is the MSCSE's. */
export type GraduateBefore = 'none' | 'elsewhere' | 'nd-mscse' | 'nd-4plus1' | 'nd-mscse-transfer' | 'nd-other';
export interface Background {
  bachelors: BachelorsFrom;
  /** An MSCSE student with a Notre Dame CSE bachelor's: in the Integrated
   * B.S. + M.S. (4+1) program now? (§3.5.) */
  ndIntegrated?: boolean;
  /** MSCSE, 4+1 "yes": when the student was admitted (matriculated) into the
   * Integrated program, from the admission letter (Graduate School 4+1
   * guidance — policy review 2026-10-04, P2-fourplusone-1). Optional: courses
   * beyond the six shared credits wait for it. */
  integratedAdmittedTerm?: Term;
  graduate: GraduateBefore;
  /** A graduate degree elsewhere: a master's at the same university as the
   * bachelor's — in one program with it, or in one of its own. */
  samePlace?: boolean;
  /** …and which of the two (DGS 2026-12-27: some students did the bachelor's
   * and the master's separately): one integrated program for both degrees, a
   * 4+1 or 5+1 (true), or a program begun after the bachelor's (false). The
   * question before that day named only the 4+1, so a "Yes" from then does not
   * say, and the student is asked. */
  combinedProgram?: boolean;
  /** A graduate degree elsewhere: finished (the §5.2 cap is 24 credits) or
   * not (6). */
  finished?: boolean;
  /** The Ph.D.'s master's at the same university as the bachelor's
   * (DGS 2026-12-08: "ask questions about these, and depending on the
   * results, hide/show import functions"): that university's ONE transcript
   * covers both degrees (true) — imported once, in the Master's row, with no
   * Undergraduate row — or each degree has its own (false). Two separate
   * programs can be on one transcript too (DGS 2026-12-27). */
  oneTranscript?: boolean;
  /** A graduate degree at another university that is not a master's at the
   * bachelor's university (or one beside the Notre Dame MSCSE): a master's, a
   * Ph.D., or one of each (DGS 2026-12-08: "Yes, ask it") — only that row is
   * shown. */
  elsewhereDegree?: ElsewhereDegree;
  /** `nd-mscse-transfer` only (DGS 2026-09-28): when the student moved into
   * the Ph.D. — named on the copied emails beside the MSCSE entry term. */
  transferredTerm?: Term;
  /** The three Notre Dame MSCSE answers only (`asksAlsoElsewhere`; policy
   * review round 3, P3-prior-programs-2 and -1; DGS 2026-10-07: option (a)):
   * a graduate degree at another university as well, held or started — "Did
   * you finish it?" follows. The single answer used to record such a student
   * as having no earlier program elsewhere (a 6-credit meter, every outside
   * course held), or, answered "another university", turned their own MSCSE
   * into transfer credit or lost the transfer term. */
  alsoElsewhere?: boolean;
}
export type PriorSlot = 'bachelors' | 'masters' | 'phd';
export type ElsewhereDegree = 'masters' | 'phd' | 'both';

/** "Which degree was it?", of a graduate degree at another university. One
 * question since 2026-12-27 (DGS: a bachelor's and a master's at one university
 * need not be a 4+1; make the choices and the wording clear, and simpler if
 * possible). Two asked it before, and the first, "Was it at the same university
 * as your bachelor's (a 4+1 or 5+1 program)?", had no right answer for two
 * separate programs at one university. `same` and `combined` are a master's at
 * the bachelor's university, and only a bachelor's from another university has
 * them. */
export type DegreeChoice = ElsewhereDegree | 'same' | 'combined';
/** An answer as its row shows it: a bold line, and a lighter one under it where it needs one. */
export interface Choice<V extends string = string> {
  value: V;
  head: string;
  sub?: string;
}
/** The answers, with a line under the one that needs it. The most probable stands first (DGS
 * 2026-10-08); the combined program stands before the separate one, because a 4+1 student could stop at
 * "a master's at the same university", which is true of them too. */
export function degreeOptions(b: Partial<Background>): Choice<DegreeChoice>[] {
  return [
    ...(asksWhichUniversity(b)
      ? ([
          { value: 'masters', head: 'A master’s, at a different university from my bachelor’s' },
          { value: 'combined', head: 'A combined bachelor’s and master’s program, such as a 4+1 or 5+1' },
          { value: 'same', head: 'A separate master’s, at the same university as my bachelor’s', sub: 'you finished the bachelor’s, then started the master’s' },
        ] as const)
      : ([{ value: 'masters', head: 'A master’s' }] as const)),
    { value: 'phd', head: 'A Ph.D.' },
    { value: 'both', head: 'Both a master’s and a Ph.D.' },
  ];
}
/** Whether the answer also says how a master's went with the bachelor's: not
 * beside a Notre Dame bachelor's, where a degree "at another university" cannot
 * be at the bachelor's (red-team RT-125), nor beside the Notre Dame MSCSE. */
function asksWhichUniversity(b: Partial<Background>): boolean {
  return b.graduate === 'elsewhere' && !notreDameBachelors(b);
}
/** The answer the record holds; undefined while it does not say. */
export function degreeChoiceOf(b: Partial<Background>): DegreeChoice | undefined {
  if (!asksWhichUniversity(b) || samePlaceOf(b) === false) return b.elsewhereDegree;
  if (samePlaceOf(b) === undefined || b.combinedProgram === undefined) return undefined;
  return b.combinedProgram ? 'combined' : 'same';
}
/** …and the answer put on it. */
export function chooseDegree(b: Partial<Background>, v: DegreeChoice): void {
  const atBachelors = v === 'same' || v === 'combined';
  b.samePlace = asksWhichUniversity(b) ? atBachelors : undefined;
  b.combinedProgram = atBachelors ? v === 'combined' : undefined;
  b.elsewhereDegree = atBachelors ? undefined : v;
  if (!atBachelors) b.oneTranscript = undefined; // another degree is on no transcript the bachelor's shares
}
/** Whether there is such a degree to ask about: the graduate degree itself, or
 * one beside the Notre Dame MSCSE. */
export function asksDegree(b: Partial<Background>): boolean {
  return b.graduate === 'elsewhere' || (asksAlsoElsewhere(b.graduate) && b.alsoElsewhere === true);
}
/** A master's at the same university as a bachelor's from another university. */
export function mastersAtBachelors(b: Partial<Background>): boolean {
  return b.graduate === 'elsewhere' && samePlaceOf(b) === true;
}
/** …through one program for both degrees, a 4+1 or 5+1. A record from before
 * 2026-12-27 is taken for one until the student has said: its question named
 * no other. The engine's test, since it decides a transfer by the same answer. */
export function isFourPlusOne(b: Partial<Background>): boolean {
  return combinedProgramElsewhere(b);
}
/** What the bachelor's award does not decide of such a program (DGS
 * 2026-12-27), said beside the box that asks for its semester. */
export const TOGETHER_EXCEPTION = ', unless both degrees were awarded together: then the DGS decides';
/** The Ph.D.'s "one transcript or two?" (DGS 2026-12-08): asked of a master's
 * at the same university as a bachelor's from another university — a 4+1 or
 * 5+1 or, since 2026-12-27 (DGS), two separate programs. The MSCSE has no
 * Undergraduate row, so its answer would show nothing different there; it is
 * not asked. */
export function asksOneTranscript(b: Partial<Background>, program: Program): boolean {
  return program === 'phd' && mastersAtBachelors(b);
}
/** Whether the degree elsewhere is a master's at the bachelor's university
 * (red-team RT-125, 2026-12-10): beside a Notre Dame bachelor's a degree "at
 * another university" cannot be, whatever a draft or a saved file holds. A
 * Ph.D., or one of each, is its own answer. */
export function samePlaceOf(b: Partial<Background>): boolean | undefined {
  return notreDameBachelors(b) || b.elsewhereDegree === 'phd' || b.elsewhereDegree === 'both' ? false : b.samePlace;
}
export function notreDameBachelors(b: Partial<Background>): boolean {
  return b.bachelors === 'nd-cse' || b.bachelors === 'nd-other';
}
/** Whether the record names the degree, a master's or a Ph.D. (DGS 2026-12-08):
 * one at another university that is not a master's at the bachelor's
 * university, or one held beside the Notre Dame MSCSE. */
export function asksElsewhereDegree(b: Partial<Background>): boolean {
  // The engine's test, which also decides whether an unfinished earlier
  // program was a Ph.D. (red-team RT-060).
  return asksElsewhereDegreeOf({ ...b, samePlace: samePlaceOf(b) });
}
/** The graduate rows a degree elsewhere needs: the Master's for a master's at
 * the bachelor's university; otherwise the degree the answer names, and both
 * rows while it names none. */
function graduateSlotsFor(b: Partial<Background>): PriorSlot[] {
  if (mastersAtBachelors(b)) return ['masters'];
  if (asksElsewhereDegree(b) && b.elsewhereDegree !== undefined) return b.elsewhereDegree === 'both' ? ['masters', 'phd'] : [b.elsewhereDegree];
  return ['masters', 'phd'];
}
/** The Undergraduate row is not needed beside one transcript covering both
 * degrees: that transcript goes in the Master's row, once. */
function oneTranscriptForBoth(b: Partial<Background>, program: Program): boolean {
  return asksOneTranscript(b, program) && b.oneTranscript === true;
}

export const BACHELORS_OPTIONS: [BachelorsFrom, string][] = [
  ['elsewhere', 'Another university'],
  ['nd-cse', 'Notre Dame — Computer Science and Engineering'],
  ['nd-other', 'Notre Dame — another department'],
];
/** The graduate-degree answers a program can give: an MSCSE student cannot
 * already hold the MSCSE. The Ph.D.'s four at Notre Dame are asked in two steps
 * since 2026-12-27 (DGS: simpler, if possible): "Yes, at Notre Dame", then
 * "Which one?" — five long choices with a grey note under each stood in one
 * list. Each still says whether it means a FINISHED degree (DGS 2026-10-08: a
 * student who moved from the MSCSE into the Ph.D. "did start the MSCSE at Notre
 * Dame" and could pick the finished one); the others ask it next. */
export function graduateOptions(program: Program): [GraduateBefore, string][] {
  return [
    ['none', 'No'],
    ['elsewhere', 'Yes, at another university'],
    ...(program === 'phd'
      ? ([
          ['nd-mscse', 'The MSCSE, finished'],
          ['nd-4plus1', 'The MSCSE through the Integrated 4+1, finished'],
          ['nd-mscse-transfer', 'The MSCSE, not finished: I transferred into the Ph.D.'],
          ['nd-other', 'A degree in another department'],
        ] as [GraduateBefore, string][])
      : ([['nd-other', 'Yes, at Notre Dame in another department']] as [GraduateBefore, string][])),
  ];
}
/** Whether a graduate-degree answer is still possible beside the bachelor's
 * answer and the 4+1 follow-up (DGS 2026-10-08: "if 'Yes' was chosen to 'are
 * you ND CSE 4+1?', then the ineligible options … should become hidden";
 * likewise after a "No", and after a bachelor's from another university,
 * "since Notre Dame does not accept students seeking a second bachelor's
 * degree"). An answer that is not possible is not shown, and one already
 * given is dropped when a later answer rules it out. */
export function graduatePossible(v: GraduateBefore, b: Partial<Background>, program: Program): boolean {
  const inFourPlusOne = wasInFourPlusOne(b);
  // The MSCSE through the Integrated 4+1 is CSE's program for its own
  // undergraduates (§3.5: "For current undergraduate students, an optimal
  // route to earning the MSCSE degree is through the Department's Integrated
  // B.S. + M.S. program"): a bachelor's from another university or another
  // department rules it out, as does "No" to the 4+1 follow-up.
  if (v === 'nd-4plus1') return b.bachelors === undefined || (b.bachelors === 'nd-cse' && b.ndIntegrated !== false);
  // A 4+1 student who finished the MSCSE finished it through the 4+1, not as
  // a regular master's student; and the 4+1 IS a graduate program started —
  // "either the student finished 4+1 and entered PhD fresh, or they started
  // MSCSE through 4+1 but transferred to PhD" (DGS 2026-10-08, later), so a
  // Ph.D. student who was in it cannot answer "No".
  if (v === 'nd-mscse') return !inFourPlusOne;
  if (v === 'none' && program === 'phd') return !inFourPlusOne;
  // An MSCSE student in the 4+1 now was admitted while an undergraduate, so
  // no graduate degree — anywhere — came before this program.
  if (program === 'mscse' && inFourPlusOne) return v === 'none';
  return true;
}
/** The graduate answers in the order a student is most likely to need them
 * (DGS 2026-10-08: "show the most common/probable choices first. If someone
 * started a degree program (4+1 or MS or PhD), the most common case is that
 * they finished the program"): the finished Notre Dame MSCSE before the
 * unfinished one, and after a "Yes" to the 4+1 the MSCSE through the 4+1
 * first of all. The answers the other answers rule out are left out here. */
function graduateOrder(b: Partial<Background>, program: Program): GraduateBefore[] {
  if (program === 'mscse') return ['none', 'elsewhere', 'nd-other'];
  if (b.bachelors === 'nd-cse') {
    if (wasInFourPlusOne(b)) return ['nd-4plus1', 'nd-mscse-transfer', 'elsewhere', 'nd-other'];
    if (b.ndIntegrated === false) return ['none', 'nd-mscse', 'nd-mscse-transfer', 'elsewhere', 'nd-other'];
    return ['none', 'nd-4plus1', 'nd-mscse', 'nd-mscse-transfer', 'elsewhere', 'nd-other'];
  }
  if (b.bachelors === 'nd-other') return ['none', 'nd-mscse', 'nd-mscse-transfer', 'elsewhere', 'nd-other'];
  // Another university, or not answered yet.
  return ['none', 'elsewhere', 'nd-mscse', 'nd-4plus1', 'nd-mscse-transfer', 'nd-other'];
}
/** Was the student in Notre Dame's Integrated 4+1: the follow-up's "Yes", or
 * the graduate answer "the MSCSE through the 4+1", which says the same thing
 * (DGS 2026-10-08: choosing that answer used to clear the follow-up, and the
 * options went back to the order for a 4+1 still open). */
function wasInFourPlusOne(b: Partial<Background>): boolean {
  return b.bachelors === 'nd-cse' && (b.ndIntegrated === true || b.graduate === 'nd-4plus1');
}
/** The graduate-degree options still possible for a partial answer, most
 * probable first (`graduateOrder`). */
export function graduateOptionsFor(b: Partial<Background>, program: Program): [GraduateBefore, string][] {
  const labels = new Map(graduateOptions(program));
  const order = graduateOrder(b, program);
  // Any option the order forgets still shows, last.
  const all = [...order, ...[...labels.keys()].filter((v) => !order.includes(v))];
  return all.filter((v) => labels.has(v) && graduatePossible(v, b, program)).map((v) => [v, labels.get(v)!]);
}
/** The first step of the graduate question: the answers still possible, the
 * Ph.D.'s four at Notre Dame as the one "Yes, at Notre Dame", which stands where
 * the most probable of them does. */
export type GraduateStep = GraduateBefore | 'nd';
export function graduateSteps(b: Partial<Background>, program: Program): Choice<GraduateStep>[] {
  const steps = new Map<GraduateStep, string>();
  for (const [value, head] of graduateOptionsFor(b, program)) {
    if (inNotreDameList(value, program)) steps.set('nd', 'Yes, at Notre Dame');
    else steps.set(value, head);
  }
  return [...steps].map(([value, head]) => ({ value, head }));
}
/** Whether a graduate answer is one of the second step's, "Which one?". */
function inNotreDameList(v: GraduateBefore | undefined, program: Program): boolean {
  return program === 'phd' && v !== undefined && v !== 'none' && v !== 'elsewhere';
}
/** One selectable option row (DGS 2026-09-29: the opening dialog's radios
 * were long sentences beside bare buttons). The whole row is the label — a
 * bold head, a lighter note under it — and CSS paints the chosen one. The
 * input keeps the data-key the drivers click. */
export function choiceRow(opts: { name: string; value: string; head: string; sub?: string; dataKey: string; checked: boolean; onChange: () => void }): HTMLElement {
  const input = el('input', { type: 'radio', name: opts.name, value: opts.value, 'data-key': opts.dataKey, onchange: opts.onChange }) as HTMLInputElement;
  input.checked = opts.checked;
  return el('label', { class: 'choice' }, input, el('span', { class: 'choice-text' }, el('span', { class: 'choice-head' }, opts.head), ...(opts.sub ? [el('span', { class: 'choice-sub' }, opts.sub)] : [])));
}

/** A complete answer for this program, or undefined while a question that
 * applies is still open. */
/** Which bachelor's answers ask the Integrated 4+1 follow-up: a Notre Dame
 * CSE bachelor's, for BOTH programs since 2026-10-03 (a Ph.D. student whose
 * master's year became the Ph.D.'s first could not say they were in the 4+1,
 * and lost every senior-year graduate course — policy review). Until
 * 2026-10-08 a Ph.D. student who chose the MSCSE through the 4+1 was not
 * asked (the answer was implied); now the follow-up stays, answered "Yes" by
 * that choice, so the one fact has one place to be changed. */
function asksIntegratedFor(b: Partial<Background>, _program: Program): boolean {
  return b.bachelors === 'nd-cse';
}
/** Which graduate answers ask "Did you finish it?": a degree elsewhere, and a
 * degree at Notre Dame in another department (2026-10-03) — the Academic
 * Code's §4.6 caps run on a FINISHED master's or Ph.D. (9 / 24) against an
 * unfinished one (6), and another Notre Dame department is "another graduate
 * program at Notre Dame" (DGS: "they need to be properly treated as another
 * graduate program"). */
function asksFinishedFor(b: Partial<Background>): boolean {
  // …and an outside degree beside the Notre Dame MSCSE (P3-prior-programs-1/-2).
  return b.graduate === 'nd-other' || asksDegree(b);
}
/** An MSCSE student in Notre Dame's 4+1 has only one answer to the graduate
 * question, "No" (`graduatePossible`), so it is not asked (2026-12-27; the
 * student had to click the one choice shown). */
function graduateImplied(b: Partial<Background>, program: Program): boolean {
  return program === 'mscse' && wasInFourPlusOne(b);
}

export function completeBackground(given: Partial<Background> | undefined, program: Program): Background | undefined {
  if (!given || given.bachelors === undefined) return undefined;
  const b: Partial<Background> = given.graduate === undefined && graduateImplied(given, program) ? { ...given, graduate: 'none' } : given;
  if (b.bachelors === undefined || b.graduate === undefined) return undefined;
  if (program === 'mscse' && (b.graduate === 'nd-mscse' || b.graduate === 'nd-4plus1' || b.graduate === 'nd-mscse-transfer')) return undefined;
  // A graduate answer the other answers rule out (2026-10-08) — a record
  // saved before the rule, or a draft a later answer contradicts — is open
  // again until the student picks one that is possible.
  if (!graduatePossible(b.graduate, b, program)) return undefined;
  const asksIntegrated = asksIntegratedFor(b, program);
  // The MSCSE through the 4+1 answers the 4+1 question (a record saved before
  // 2026-10-08 holds that answer without the follow-up's).
  const integrated = b.ndIntegrated ?? (b.graduate === 'nd-4plus1' ? true : undefined);
  if (asksIntegrated && integrated === undefined) return undefined;
  if (asksAlsoElsewhere(b.graduate) && b.alsoElsewhere === undefined) return undefined;
  if (asksDegree(b) && degreeChoiceOf(b) === undefined) return undefined;
  if (asksOneTranscript(b, program) && b.oneTranscript === undefined) return undefined;
  if (asksFinishedFor(b) && b.finished === undefined) return undefined;
  return {
    bachelors: b.bachelors,
    ...(asksIntegrated ? { ndIntegrated: integrated === true } : {}),
    // The 4+1 admission term (2026-10-04): asked of an MSCSE "yes", optional.
    ...(asksIntegrated && program === 'mscse' && b.ndIntegrated === true && b.integratedAdmittedTerm ? { integratedAdmittedTerm: b.integratedAdmittedTerm } : {}),
    graduate: b.graduate,
    ...(b.graduate === 'elsewhere' ? { samePlace: samePlaceOf(b) === true, finished: b.finished === true } : {}),
    ...(b.graduate === 'nd-other' ? { finished: b.finished === true } : {}),
    // The transfer term is asked but not required: the answer is complete
    // without it, and the emails then say "term not entered".
    ...(b.graduate === 'nd-mscse-transfer' && b.transferredTerm ? { transferredTerm: b.transferredTerm } : {}),
    ...(asksAlsoElsewhere(b.graduate) ? { alsoElsewhere: b.alsoElsewhere === true, ...(b.alsoElsewhere ? { finished: b.finished === true } : {}) } : {}),
    ...(asksOneTranscript(b, program) ? { oneTranscript: b.oneTranscript === true } : {}),
    ...(mastersAtBachelors(b) ? { combinedProgram: b.combinedProgram === true } : {}),
    ...(asksElsewhereDegree(b) ? { elsewhereDegree: b.elsewhereDegree } : {}),
  };
}

/** Which previous-transcript rows this student needs. No answer yet → every
 * row, as before the questions existed. The MSCSE has no Undergraduate row
 * (DGS 2026-10-27: "In the MS tab, remove the prior undergrad transcript"):
 * an undergraduate course counts toward nothing there — its credits do not
 * transfer (§5.2), and core knowledge (§4.4.1) is the Ph.D.'s. */
export function priorSlotsFor(b: Background | undefined, program: Program): PriorSlot[] {
  const bachelors = program === 'phd';
  if (!b) return bachelors ? ['bachelors', 'masters', 'phd'] : ['masters', 'phd'];
  const slots: PriorSlot[] = [];
  // A master's at the bachelor's university keeps the Undergraduate row when that
  // university issued a transcript per degree, and drops it when one covers both (DGS
  // 2026-12-08: the questions decide, where a note used to say which row
  // takes which shape).
  if (bachelors && b.bachelors === 'elsewhere' && !oneTranscriptForBoth(b, program)) slots.push('bachelors');
  if (b.graduate === 'elsewhere' || (asksAlsoElsewhere(b.graduate) && b.alsoElsewhere === true)) slots.push(...graduateSlotsFor(b));
  return slots;
}

/** The rows for an answer still being given (2026-10-08, Option 1): a row
 * stays until the answer rules it out — the Undergraduate row (Ph.D. only)
 * unless the bachelor's is known to be Notre Dame's, the Master's and Ph.D.
 * rows unless the earlier graduate history is known to hold nothing from
 * elsewhere. */
export function priorSlotsForDraft(b: Partial<Background> | undefined, program: Program): PriorSlot[] {
  if (!b) return program === 'phd' ? ['bachelors', 'masters', 'phd'] : ['masters', 'phd'];
  const slots: PriorSlot[] = [];
  if (program === 'phd' && (b.bachelors === undefined || b.bachelors === 'elsewhere') && !oneTranscriptForBoth(b, program)) slots.push('bachelors');
  const noneElsewhere = b.graduate === 'none' || b.graduate === 'nd-other' || (asksAlsoElsewhere(b.graduate) && b.alsoElsewhere === false);
  if (!noneElsewhere) slots.push(...graduateSlotsFor(b));
  return slots;
}

/** The "Did you finish …?" question, as its legend reads. It names the degree and
 * nothing else since 2026-12-27 (DGS: simpler): how many credits a finished or an
 * unfinished one may bring (§5.2), and what moving into CSE from an unfinished
 * one at Notre Dame is (DGS Handbook §3.15), is said beside the answer on the
 * page (app.ts `backgroundConsequence`), with no figure for an unfinished Ph.D.
 * there either (P4-transfer-4; DGS 2026-10-12). */
export function finishQuestion(b: Partial<Background>): string {
  const degree = asksDegree(b) ? degreeChoiceOf(b) : undefined;
  if (degree === undefined) return 'Did you finish it?';
  return degree === 'both' ? 'Did you finish both?' : `Did you finish the ${degree === 'phd' ? 'Ph.D.' : 'master’s'}?`;
}
/** After one of each (red-team RT-061; DGS 2026-12-11, question 7: answer (a)): a
 * student who finished one and left the other had no true answer to one "Did
 * you finish that degree?". No means at least one was left; with courses from
 * both, every one waits for the DGS (allocate.ts earlierTransferPrograms). */
export function finishHint(b: Partial<Background>): string | undefined {
  return asksDegree(b) && degreeChoiceOf(b) === 'both' ? 'Answer No if you left either one.' : undefined;
}

/** One line for the cards: "Bachelor’s: another university · Graduate degree before this program: none". */
export function describeBackground(b: Background): string {
  const bs =
    b.bachelors === 'elsewhere'
      ? 'another university'
      : b.bachelors === 'nd-cse'
        ? `Notre Dame CSE${b.ndIntegrated ? ' (Integrated B.S. + M.S.)' : ''}`
        : 'Notre Dame, another department';
  // A degree elsewhere beside the MSCSE held (P3-prior-programs-1).
  const kind = b.elsewhereDegree === 'phd' ? 'a Ph.D.' : b.elsewhereDegree === 'both' ? 'a master’s and a Ph.D.' : b.elsewhereDegree === 'masters' ? 'a master’s' : 'a graduate degree';
  // One of each (RT-061): "not both finished" — never "finished" for a degree the student left.
  const both = b.elsewhereDegree === 'both';
  const done = both ? (b.finished ? 'both finished' : 'not both finished') : b.finished ? 'finished' : 'not finished';
  const elsewhereToo = b.alsoElsewhere ? `, and ${kind} at another university (${done})` : '';
  const grad =
    b.graduate === 'none'
      ? 'none'
      : b.graduate === 'nd-mscse'
        ? `the MSCSE at Notre Dame${elsewhereToo}`
        : b.graduate === 'nd-4plus1'
          ? `the MSCSE at Notre Dame (4+1)${elsewhereToo}`
          : b.graduate === 'nd-mscse-transfer'
          ? `${b.alsoElsewhere ? (both ? `${kind} (${done}) at another university; and ` : `${done}, at another university; and `) : 'none — '}transferred into the Ph.D. from the Notre Dame MSCSE${b.transferredTerm ? ` in ${termLabel(b.transferredTerm)}` : ''} (the §4.3 and §4.5 clocks and admission to candidacy count from the MSCSE start, the §4.4 qualifier clocks and the first-year seminars ${transferClocksClause(b.transferredTerm, { start: 'the MSCSE start' })})`
          : b.graduate === 'nd-other'
            ? `Notre Dame, another department (${b.finished ? 'finished' : 'not finished'})`
            : samePlaceOf(b)
              ? `a master’s, ${b.finished ? 'finished' : 'not finished'}, at the same university as the bachelor’s (${isFourPlusOne(b) ? 'a 4+1 or 5+1' : 'a separate program'})${b.oneTranscript === true ? ', one transcript for both' : b.oneTranscript === false ? ', a transcript for each' : ''}`
              : both
                ? `${kind} (${done}), at another university`
                : `${b.elsewhereDegree !== undefined ? `${kind}, ` : ''}${done}, at another university`;
  return `Bachelor’s: ${bs} · Graduate degree before this program: ${grad}`;
}

/** "from the transfer" — what the §4.4 qualifier clocks and the first-year
 * seminars count from after a move from the unfinished Notre Dame MSCSE. With
 * the transfer's semester not entered (red-team RT-134, 2026-12-10) the
 * engine counts them from the entry term, the MSCSE start (audit.ts
 * `qualifierEntry`), and the sentence says so instead of naming a transfer
 * date the page does not use. `start` names that entry term as the sentence's
 * context does. */
export function transferClocksClause(transferredTerm: Term | undefined, o: { your?: boolean; start: string }): string {
  const transfer = o.your ? 'your transfer' : 'the transfer';
  return transferredTerm ? `from ${transfer}` : `from ${transfer} — its semester is not entered, so until it is they count from ${o.start} too`;
}

/** What an answer settles on the record — the facts the standing card's
 * prior-degree controls used to hold (removed 2026-09-22). Imports no longer
 * infer these once an answer exists. */
export function applyBackground(s: Student, b: Background): void {
  s.background = b;
  // A graduate degree elsewhere, or at Notre Dame in another department
  // (2026-10-03), is a prior graduate program under §5.2: 9 / 24 credits after
  // a finished degree, 6 after an unfinished one. The CSE MSCSE is not —
  // the Graduate School treats it as the same program as the Ph.D.
  s.priorMs = priorMsOfBackground(b);
  s.priorMsInferred = undefined;
  const holdsNdMscse = s.program === 'phd' && (b.graduate === 'nd-mscse' || b.graduate === 'nd-4plus1');
  s.ndMasters = holdsNdMscse ? { ...(s.ndMasters?.term ? { term: s.ndMasters.term } : {}) } : undefined;
  // Integrated 4+1: the MSCSE through the 4+1, or the answer to the follow-up
  // (asked of every student with a Notre Dame CSE bachelor's since 2026-10-03).
  s.integratedBsMs = b.graduate === 'nd-4plus1' || (b.bachelors === 'nd-cse' && b.ndIntegrated === true);
  s.integratedBsMsInferred = undefined;
  // The 4+1 admission term (2026-10-04) — the MSCSE's, beside a "yes".
  s.integratedAdmitted = s.program === 'mscse' && b.bachelors === 'nd-cse' && b.ndIntegrated === true ? b.integratedAdmittedTerm : undefined;
}

/** The questions as fieldsets, for `program`; `onChange` gets the current
 * partial answer after every click. `prefix` keeps the radio groups and
 * data-keys distinct between the opening dialog and the change dialog. */
export function backgroundQuestions(
  current: Partial<Background> | undefined,
  prefix: string,
  program: Program,
  /** Called after every change with the answer so far, and with the box a
   * refused year sits in (red-team RT-135), which holds the dialog's
   * Continue / Save until it is corrected or emptied. */
  onChange: (b: Partial<Background>, refusedYear?: string) => void,
  /** One question at a time (the opening dialog, DGS 2026-09-23): the next
   * family appears only once the one before it is answered. The Change
   * dialog shows them all, since its answers already exist. */
  sequential = false,
  /** Which answers were read from transcripts, and from where (2026-10-08,
   * Option 1): each such question says so, for the student to check. */
  read: Partial<Record<keyof Background, string>> = {},
): HTMLElement {
  /** "Read from your transcripts: … — change it if it is wrong." under a
   * question; `open`: what was read leaves the answer to the student. */
  const readNote = (k: keyof Background, how: string | undefined = read[k], open = false): HTMLElement[] =>
    how ? [el('p', { class: 'hint read-from', id: `${prefix}-read-${k}`, 'data-key': `${prefix}.read.${k}` }, open ? `From your transcripts: ${how}. Choose the answer that fits.` : `Read from your transcripts: ${how} — change it if it is wrong.`)] : [];
  /** Each choice of a question with a read note is described by it, so a
   * screen reader says it with the choice (review of Option 1, 2026-10-08). */
  const describedByRead = (box: HTMLElement, k: keyof Background, how: string | undefined = read[k]): HTMLElement => {
    if (how) for (const i of box.querySelectorAll('input')) i.setAttribute('aria-describedby', `${prefix}-read-${k}`);
    return box;
  };
  const state: Partial<Background> = { ...(current ?? {}) };
  if (program === 'mscse' && (state.graduate === 'nd-mscse' || state.graduate === 'nd-4plus1' || state.graduate === 'nd-mscse-transfer')) state.graduate = undefined;
  // A year refused in the transfer or the 4+1 box (red-team RT-135,
  // 2026-12-10; interface review R1): its typed text and sentence, kept here
  // because renderFollowUps rebuilds both boxes on every follow-up answer.
  // The term on the answer stays as it was — a saved one is not erased — and
  // the dialog holds Continue / Save while the box shows it.
  const refusedYears: { transferred?: { text: string; message: string }; admitted?: { text: string; message: string } } = {};
  /** The box a refused year sits in, while that box is asked. */
  const refusedBox = (): string | undefined =>
    refusedYears.transferred && state.graduate === 'nd-mscse-transfer'
      ? 'the year of the transfer'
      : refusedYears.admitted && program === 'mscse' && state.ndIntegrated === true
        ? 'the year you were admitted to the Integrated program'
        : undefined;
  const changed = (b: Partial<Background>): void => onChange(b, refusedBox());
  /** A season and a year for `slot`, kept on the answer only with a whole year
   * of 2000 or later (TERM_YEAR_RANGE — no ceiling but the technical 9999: DGS 2026-09-18, RT-145); an
   * emptied box clears the term (it is optional), and any other year is
   * refused in place, as every other year box refuses it. */
  const yearTermControls = (slot: 'transferred' | 'admitted', seasonLabel: string, yearLabel: string, get: () => Term | undefined, set: (t: Term | undefined) => void): HTMLElement => {
    const current = get();
    const season = el('select', { 'data-key': `${prefix}.${slot}.season`, 'aria-label': seasonLabel }) as HTMLSelectElement;
    season.append(...SEASONS.map((se) => option(se, seasonName(se), (current?.season ?? 'fall') === se)));
    const year = el('input', { type: 'number', min: String(TERM_YEAR_RANGE.min), max: String(LAST_YEAR), step: '1', 'data-key': `${prefix}.${slot}.year`, 'aria-label': yearLabel, placeholder: 'year' }) as HTMLInputElement;
    // In the dialog, beside its box: the page's toasts sit outside the modal
    // and are inert while it is open, so the line is its own alert.
    const error = errorLine(`${prefix}-${slot}-year-error`);
    const refused = refusedYears[slot];
    if (refused) {
      year.value = refused.text;
      markInvalid(year, error, refused.message);
    } else if (current) year.value = String(current.year);
    const pick = (): void => {
      const text = year.value.trim();
      if (text !== '' && !inRange(Number(text), TERM_YEAR_RANGE)) {
        refusedYears[slot] = { text: year.value, message: inputRefusal(year.value, TERM_YEAR_RANGE) };
        markInvalid(year, error, refusedYears[slot]!.message);
        changed(state);
        return; // NOT written to the answer
      }
      const wasRefused = refusedYears[slot] !== undefined;
      refusedYears[slot] = undefined;
      clearInvalid(year, error);
      const next = text === '' ? undefined : { season: season.value as Season, year: Number(text) };
      // A semester picked before the year changes nothing yet; on the page a
      // change re-renders the questions and would put the semester back to
      // Fall (review of Option 1, 2026-10-08).
      if (JSON.stringify(next) === JSON.stringify(get())) {
        if (wasRefused) changed(state);
        return;
      }
      set(next);
      changed(state);
    };
    season.onchange = pick;
    year.onchange = pick;
    return el('div', { class: 'term-pick-box' }, el('div', { class: 'term-pick' }, season, ' ', year), error);
  };
  // Option rows (choiceRow), one per answer; a yes/no pair sits side by side.
  // `group`: a radio group of its own, for the list that shares another's keys.
  const radios = (key: string, options: Choice[], chosen: string | undefined, pick: (v: string) => void, o: { inline?: boolean; group?: string } = {}): HTMLElement => {
    const box = el('div', { class: o.inline ? 'choices inline' : 'choices' });
    for (const { value, head, sub } of options) {
      box.append(choiceRow({ name: `${prefix}-${o.group ?? key}`, value, head, sub, dataKey: `${prefix}.${key}.${value}`, checked: chosen === value, onChange: () => pick(value) }));
    }
    return box;
  };
  const yesNo = (key: string, chosen: boolean | undefined, pick: (v: boolean) => void, no = 'No'): HTMLElement =>
    radios(key, [{ value: 'yes', head: 'Yes' }, { value: 'no', head: no }], chosen === undefined ? undefined : chosen ? 'yes' : 'no', (v) => pick(v === 'yes'), { inline: true });
  // The follow-ups nest under the answer that asks them (a left rule, no number of their own).
  const followUp = (): HTMLElement => el('fieldset', { class: 'field group background-followup' });
  /** The question of a follow-up, with a line under it where it needs one,
   * which a screen reader says with the question. */
  const ask = (box: HTMLElement, id: string, question: string, hint: string | undefined, ...rest: HTMLElement[]): void => {
    if (hint === undefined) box.removeAttribute('aria-describedby');
    else box.setAttribute('aria-describedby', `${prefix}-${id}-hint`);
    box.replaceChildren(el('legend', { class: 'followup-title' }, question), ...(hint === undefined ? [] : [el('p', { class: 'hint', id: `${prefix}-${id}-hint` }, hint)]), ...rest);
  };
  const integratedBox = followUp();
  /** The Ph.D.'s second step: which graduate degree at Notre Dame. */
  const notreDameBox = followUp();
  // A degree elsewhere beside the Notre Dame MSCSE (P3-prior-programs-2).
  const alsoElsewhereBox = followUp();
  // Which degree it was, and, for a master's at the bachelor's university, one
  // transcript or two (DGS 2026-12-08, 2026-12-27): the answers that decide
  // which rows show.
  const degreeBox = followUp();
  const transcriptsBox = followUp();
  const finishedBox = followUp();
  const transferBox = followUp();
  const renderFollowUps = (): void => {
    // The boxes are rebuilt here, before the page's own render can remember
    // focus: a follow-up answer (the 4+1, "Which degree was it?") would drop
    // focus to the top of the page (UI review, 2026-10-08). The focused choice
    // is found again by its data-key.
    const focusedKey = (document.activeElement as HTMLElement | null)?.dataset?.['key'];
    renderFollowUpBoxes();
    if (focusedKey?.startsWith(`${prefix}.`)) questions?.querySelector<HTMLElement>(`[data-key="${CSS.escape(focusedKey)}"]`)?.focus({ preventScroll: true });
  };
  /** After an answer: what it asks next, and the record. */
  const answered = (): void => {
    renderFollowUps();
    changed(state);
  };
  const renderFollowUpBoxes = (): void => {
    syncGraduateRows();
    // Asked of every student with a Notre Dame CSE bachelor's (2026-10-03);
    // for the Ph.D. it sits under the graduate-degree question, which may
    // already have answered it (the MSCSE through the 4+1).
    integratedBox.hidden = !asksIntegratedFor(state, program);
    ask(
      integratedBox,
      'integrated',
      `${program === 'mscse' ? 'Are' : 'Were'} you in Notre Dame’s Integrated B.S. + M.S. (4+1) program? (§3.5)`,
      // The timing, so a student admitted to the MSCSE after the bachelor's
      // does not answer yes (Graduate School 4+1 guidance; 2026-10-04).
      program === 'mscse' ? 'Students are admitted to it before finishing the bachelor’s degree.' : undefined,
      // Read from the transcript's graduate-level senior courses (UI review,
      // 2026-10-08), said like every other reading.
      ...readNote('ndIntegrated'),
      describedByRead(
        yesNo('ndintegrated', state.ndIntegrated, (v) => {
          state.ndIntegrated = v;
          if (!v) state.integratedAdmittedTerm = undefined;
          answered();
        }),
        'ndIntegrated',
      ),
      ...(program === 'mscse' && state.ndIntegrated === true
        ? [
            el(
              'div',
              { class: 'followup-sub' },
              // Only an admission after the bachelor's changes which courses
              // count (DGS 2026-10-07, P3-fourplusone-1); the courses it
              // leaves out say so (allocate.ts).
              el('p', { class: 'label' }, 'When were you admitted to it? Your admission letter says.'),
              // The 4+1 admission term (2026-10-04, P2-fourplusone-1): optional; the entry term is not touched.
              yearTermControls('admitted', 'Semester you were admitted to the Integrated program', 'Year you were admitted to the Integrated program', () => state.integratedAdmittedTerm, (t) => void (state.integratedAdmittedTerm = t)),
            ),
          ]
        : []),
    );
    // A student with the Notre Dame MSCSE — held, or left for the Ph.D. — may
    // also hold, or have started, a master's elsewhere (policy review round 3,
    // P3-prior-programs-2 and -1; DGS 2026-10-07: option (a)) — §5.2's 24 or 6
    // then apply to it, and the questions about it follow a yes.
    alsoElsewhereBox.hidden = !asksAlsoElsewhere(state.graduate);
    ask(
      alsoElsewhereBox,
      'alsoelsewhere',
      'Did you also start a graduate degree at another university, finished or not?',
      undefined,
      ...readNote('alsoElsewhere'),
      describedByRead(
        yesNo('alsoelsewhere', state.alsoElsewhere, (v) => {
          state.alsoElsewhere = v;
          if (!v) {
            state.finished = undefined;
            state.elsewhereDegree = undefined;
          }
          answered();
        }),
        'alsoElsewhere',
      ),
    );
    // One question for the degree and where it was taken (DGS 2026-12-27;
    // `degreeOptions`). A transcript can say part of it: the same university,
    // but not whether the two programs were one.
    const degree = degreeChoiceOf(state);
    const degreeRead = [read.elsewhereDegree, read.samePlace].filter((how) => how !== undefined).join('; ') || undefined;
    degreeBox.hidden = !asksDegree(state);
    ask(
      degreeBox,
      'degree',
      'Which degree was it?',
      undefined,
      ...readNote('elsewhereDegree', degreeRead, degree === undefined),
      describedByRead(
        radios('elsewheredegree', degreeOptions(state), degree, (v) => {
          chooseDegree(state, v as DegreeChoice);
          answered();
        }),
        'elsewhereDegree',
        degreeRead,
      ),
    );
    transcriptsBox.hidden = !asksOneTranscript(state, program);
    ask(
      transcriptsBox,
      'transcripts',
      'Are both degrees on one transcript (one PDF)?',
      undefined,
      ...readNote('oneTranscript'),
      describedByRead(
        yesNo(
          'onetranscript',
          state.oneTranscript,
          (v) => {
            state.oneTranscript = v;
            answered();
          },
          'No, one for each',
        ),
        'oneTranscript',
      ),
    );
    // Asked for a degree elsewhere and for one at Notre Dame in another
    // department alike (2026-10-03: the other department is "another graduate
    // program at Notre Dame", with the Code's 9 / 24 after a finished degree).
    // The opening dialog asks it last, once it can name the degree.
    finishedBox.hidden = !asksFinishedFor(state) || (sequential && asksDegree(state) && (degree === undefined || (asksOneTranscript(state, program) && state.oneTranscript === undefined)));
    ask(
      finishedBox,
      'finished',
      finishQuestion(state),
      finishHint(state),
      ...readNote('finished'),
      describedByRead(
        yesNo('finished', state.finished, (v) => {
          state.finished = v;
          changed(state);
        }),
        'finished',
      ),
    );
    transferBox.hidden = state.graduate !== 'nd-mscse-transfer';
    ask(
      transferBox,
      'transfer',
      'When did you transfer into the Ph.D.?',
      'Your entry term stays the MSCSE’s. The qualifier (§4.4) and the first-year seminars count from the transfer, the other deadlines from the entry term.',
      // The transfer term (DGS 2026-09-28): optional; the entry term is not touched.
      yearTermControls('transferred', 'Semester of the transfer', 'Year of the transfer', () => state.transferredTerm, (t) => void (state.transferredTerm = t)),
    );
    // The graduate-degree family waits for the bachelor's answer (and, for
    // the MSCSE, the 4+1 follow-up); for the Ph.D. the 4+1 follow-up comes
    // after the graduate question, since that question may answer it. An MSCSE
    // student in the 4+1 is not asked: only "No" was left to answer.
    graduateBox.hidden = graduateImplied(state, program) || (sequential && (state.bachelors === undefined || (program === 'mscse' && state.bachelors === 'nd-cse' && state.ndIntegrated === undefined)));
    // These questions live in dialogs outside the page root, which the
    // after-render citation pass never reaches: label them here ("CSE §5.2",
    // DGS 2026-10-03, citations.ts).
    for (const box of [integratedBox, degreeBox, transcriptsBox, finishedBox, transferBox, alsoElsewhereBox]) labelCitationsIn(box);
    placeFollowUps();
  };
  // Each follow-up sits just below the answer that asked it (DGS 2026-10-07:
  // "Move these to where these selectors were triggered, just below them, so
  // that it's more intuitive"): the 4+1 question under "Notre Dame — Computer
  // Science and Engineering", "Which degree was it?" under "Yes, at another
  // university", and so on. A box with nothing asking it stays hidden where it
  // is.
  const placeFollowUps = (): void => {
    const under = (list: HTMLElement, value: string | undefined, boxes: HTMLElement[]): void => {
      let at: Element | undefined = value === undefined ? undefined : choiceRows(list).get(value);
      if (at === undefined) return;
      for (const box of boxes) {
        at.after(box);
        at = box;
      }
    };
    under(bachelorsChoices, state.bachelors, [integratedBox]);
    notreDameBox.hidden = !atNotreDame;
    if (atNotreDame) under(graduateChoices, 'nd', [notreDameBox]);
    const g = state.graduate;
    under(
      inNotreDameList(g, program) ? notreDameChoices : graduateChoices,
      g,
      g === 'elsewhere'
        ? [degreeBox, transcriptsBox, finishedBox]
        : g === 'nd-other'
          ? [finishedBox]
          : g === 'nd-mscse-transfer'
            ? [transferBox, alsoElsewhereBox, degreeBox, finishedBox]
            : asksAlsoElsewhere(g)
              ? [alsoElsewhereBox, degreeBox, finishedBox]
              : [],
    );
  };
  // A graduate answer, with the follow-up answers the old one held cleared.
  const setGraduate = (v: GraduateBefore | undefined): void => {
    state.graduate = v;
    if (v !== 'elsewhere') {
      state.samePlace = undefined;
      state.combinedProgram = undefined;
      state.oneTranscript = undefined;
    }
    if (v !== 'elsewhere' && (v === undefined || !asksAlsoElsewhere(v))) state.elsewhereDegree = undefined;
    if (v !== 'elsewhere' && v !== 'nd-other') state.finished = undefined;
    if (v !== 'nd-mscse-transfer') state.transferredTerm = undefined;
    if (v === undefined || !asksAlsoElsewhere(v)) state.alsoElsewhere = undefined;
  };
  /** A list's own rows by their value, in the order they stand (not those of a list nested in it). */
  const choiceRows = (list: HTMLElement): Map<string, HTMLElement> => {
    const rows = new Map<string, HTMLElement>();
    for (const row of list.children) if (row instanceof HTMLElement && row.matches('label.choice')) rows.set(row.querySelector('input')!.value, row);
    return rows;
  };
  // Only the graduate answers the bachelor's answer and the 4+1 follow-up
  // leave possible are shown, most probable first (DGS 2026-10-08); an answer
  // they rule out is dropped, so the record never holds a contradiction, and
  // the step waits for a new one. Every row is built, so the drivers'
  // data-keys stay; the rows are moved into order, not rebuilt.
  const syncGraduateRows = (): void => {
    if (state.graduate !== undefined && !graduatePossible(state.graduate, state, program)) setGraduate(undefined);
    const show = (list: HTMLElement, wanted: string[], chosen: string | undefined): void => {
      const rows = choiceRows(list);
      for (const [value, row] of rows) {
        row.hidden = !wanted.includes(value);
        row.querySelector('input')!.checked = value === chosen;
      }
      const inPlace = [...rows].filter(([, row]) => !row.hidden).every(([value], i) => value === wanted[i]);
      if (!inPlace) list.append(...wanted.map((value) => rows.get(value)!));
    };
    show(graduateChoices, graduateSteps(state, program).map((c) => c.value), atNotreDame ? 'nd' : state.graduate);
    show(notreDameChoices, graduateOptionsFor(state, program).map(([v]) => v).filter((v) => inNotreDameList(v, program)), state.graduate);
  };
  /** The Ph.D.'s "Yes, at Notre Dame": the first step of an answer the second
   * one completes, so it is not on the record by itself. */
  let atNotreDame = inNotreDameList(state.graduate, program);
  const pickGraduate = (v: string): void => {
    atNotreDame = v === 'nd' || inNotreDameList(v as GraduateBefore, program);
    if (v !== 'nd') setGraduate(v as GraduateBefore);
    else if (!inNotreDameList(state.graduate, program)) setGraduate(undefined);
    // The MSCSE through the 4+1 answers the Ph.D.'s 4+1 follow-up: "Yes"
    // (2026-10-08; it used to clear the follow-up, which reordered and
    // re-showed the options for a 4+1 still open).
    if (program === 'phd' && v === 'nd-4plus1') state.ndIntegrated = true;
    answered();
  };
  const graduateRows: Choice[] = graduateOptions(program).map(([value, head]) => ({ value, head }));
  const inSecondStep = (c: Choice): boolean => inNotreDameList(c.value as GraduateBefore, program);
  const graduateChoices = radios(
    'graduate',
    [...graduateRows.filter((c) => !inSecondStep(c)), ...(graduateRows.some(inSecondStep) ? graduateSteps({}, program).filter((c) => c.value === 'nd') : [])],
    state.graduate,
    pickGraduate,
  );
  const notreDameChoices = radios('graduate', graduateRows.filter(inSecondStep), state.graduate, pickGraduate, { group: 'graduate-nd' });
  ask(notreDameBox, 'nd', 'Which one?', undefined, describedByRead(notreDameChoices, 'graduate'));
  // A numbered step (CSS counts the visible ones): the question is the heading.
  const graduateBox = el(
    'fieldset',
    { class: 'field group step' },
    el('legend', { class: 'step-title' }, 'Did you start a graduate degree before this program, finished or not?'),
    ...readNote('graduate'),
    describedByRead(graduateChoices, 'graduate'),
  );
  const bachelorsChoices = radios('bachelors', BACHELORS_OPTIONS.map(([value, head]) => ({ value, head })), state.bachelors, (v) => {
    state.bachelors = v as BachelorsFrom;
    if (v !== 'nd-cse') state.ndIntegrated = undefined;
    // What was said of a master's and the bachelor's together was of the old answer.
    state.samePlace = undefined;
    state.combinedProgram = undefined;
    state.oneTranscript = undefined;
    answered();
  });
  // The follow-ups start parked at the end, hidden; placeFollowUps moves each
  // one under the answer that asks it.
  const questions = el(
    'div',
    { class: 'background-questions' },
    el('fieldset', { class: 'field group step' }, el('legend', { class: 'step-title' }, 'Where is your bachelor’s degree from?'), ...readNote('bachelors'), describedByRead(bachelorsChoices, 'bachelors')),
    graduateBox,
    integratedBox,
    notreDameBox,
    degreeBox,
    transcriptsBox,
    transferBox,
    alsoElsewhereBox,
    finishedBox,
  );
  renderFollowUps();
  labelCitationsIn(questions);
  return questions;
}

/** The "Change" dialog on the Transcripts and standing cards: the same
 * questions for the record's program, saved on "Save", left alone on Cancel
 * or Escape. (The program itself changes only through Reset.) */
export function openBackgroundDialog(student: Student, update: (fn: (s: Student) => void, opts?: { quiet?: boolean }) => void, returnKey: string): void {
  const program = student.program;
  // A record with no answer yet (a file loaded, an answer a question added
  // since left incomplete) starts from what it holds (DGS 2026-12-08).
  let answer: Partial<Background> | undefined = student.background ?? student.backgroundDraft;
  const save = el('button', { class: 'btn primary', 'data-key': 'background.save' }, 'Save');
  if (completeBackground(answer, program) === undefined) save.setAttribute('disabled', 'disabled');
  // A refused year holds Save, and says which box (red-team RT-135).
  const saveHint = el('span', { class: 'consent-hint', 'data-key': 'background.save.hint', hidden: 'hidden' });
  const dialog = el(
    'dialog',
    { class: 'consent background-dialog', 'aria-labelledby': 'background-title' },
    el(
      'div',
      { class: 'consent-box' },
      el('h2', { id: 'background-title' }, 'Your earlier degrees'),
      el('p', { class: 'hint' }, 'Your answers decide which transcripts to import. To change the degree you are working toward, use Reset.'),
      backgroundQuestions(
        answer,
        'background',
        program,
        (b, refusedYear) => {
          answer = b;
          if (completeBackground(b, program) && refusedYear === undefined) save.removeAttribute('disabled');
          else save.setAttribute('disabled', 'disabled');
          saveHint.textContent = refusedYear ? `Correct ${refusedYear} above, or empty its box, to save.` : '';
          saveHint.hidden = refusedYear === undefined;
        },
        false,
        student.backgroundRead ?? {},
      ),
      el('div', { class: 'save-buttons' }, save, el('button', { class: 'btn', 'data-key': 'background.cancel', onclick: () => close() }, 'Cancel'), saveHint),
    ),
  ) as HTMLDialogElement;
  const close = (): void => {
    if (dialog.open) dialog.close();
    dialog.remove();
    returnFocusTo(returnKey);
  };
  save.addEventListener('click', () => {
    const b = completeBackground(answer, program);
    // A changed answer finishes no step (quiet): the earlier-degrees step was
    // finished with Done, and a row or step the change takes off the page was
    // dropped, not done — counted as finished, it sent the page to the step
    // after it (DGS 2026-12-05; next-step.ts finishedIn).
    if (b)
      update(
        (s) => {
          // Saving is the student's check of what was read from transcripts:
          // no answer is "read" after it (2026-10-08, Option 1 — the notes show
          // in this dialog, under each question they concern).
          s.backgroundRead = undefined;
          s.backgroundReadFrom = undefined;
          applyBackground(s, b);
          s.backgroundDraft = undefined;
        },
        { quiet: true },
      );
    close();
  });
  dialog.addEventListener('close', () => dialog.remove());
  labelCitationsIn(dialog); // outside the root, like the toasts (citations.ts)
  document.body.append(dialog);
  // The answer already chosen, not the first radio in the page's order (red-team RT-227).
  if (openModal(dialog)) (dialog.querySelector<HTMLElement>('input[type=radio]:checked') ?? dialog.querySelector<HTMLElement>('input[type=radio]'))?.focus();
}
