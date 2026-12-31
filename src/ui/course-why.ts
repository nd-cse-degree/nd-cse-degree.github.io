// Why a verdict reads as it does, from the course rules (DGS 2026-12-24: “Add
// ‘explainability’ to the app. Use the course rule site as the explanation to the verdicts
// given in the app. Keep the texts short and simple.”). `courseRule` says what the public
// lists of course rules answer for one course of the record, with the lists' own functions
// (course-answers.ts), and where its row stands there; the coursework table shows it behind
// the course's “Why?” (`whyFold`). `cardWhy` is the “Why?” of a card the course rules
// decide: the student's courses under each heading of the rules, with a few words where the
// card counts one in part or not at all.
//
// A course's own “Why?” says only what the rules say of the COURSE. What else decides — a
// grade, a cap that is full, an approval — is in the verdict's own line above it.
import { resolveRuleRow } from '../data/assemble.ts';
import { isCseNumber } from '../data/course-id.ts';
import { courseName, externalRuling, isNotreDameInstitution, normalizeCourseTitle, normalizeUniversity } from '../data/external.ts';
import type { Counts, ExternalRule, RuleCourse, Rules } from '../data/types.ts';
import { formatCredits } from '../engine/credits.ts';
import { decisionWording } from '../engine/decider.ts';
import { countedTowardNoDegree, isInProgress } from '../engine/grades.ts';
import { ndPostingOf } from '../engine/nd-posting.ts';
import { termLabel } from '../engine/term.ts';
import type { AuditReport, CourseEntry, CourseLine, MarkedLine, Student } from '../engine/types.ts';
import { LISTS, type Program, TYPE_LABEL, asAnswered, capNote, coreAreaOf, countsLabel, courseAnchor, cseUndecided, externalAnchor, outsideBelow60000, sharedCap, sharedCapExternal } from './course-answers.ts';
import { el } from './dom.ts';
import { isEmbedded } from './embed.ts';
import { siblingAnchorAttrs } from './sibling-links.ts';

const DEGREE: Record<Program, string> = { mscse: 'MSCSE', phd: 'Ph.D.' };
/** “Yes · regular course · 6-credit cap”: a dot never starts a line. */
const dots = (...parts: (string | undefined)[]): string => parts.filter((p) => p !== undefined).join('\u00a0· ');

/** The rows of the rules sheet that decide a course, as the engine reads them: Notre Dame's
 * in the version of the course's own semester, another university's ruling, and both for a
 * course of an earlier Notre Dame program (allocate.ts, classifyTransfer). */
interface Ruled {
  fromNd: boolean;
  nd?: RuleCourse;
  other?: ExternalRule;
}
function rowsOf(c: CourseEntry, rules: Rules): Ruled {
  const fromNd = c.origin === 'nd' || isNotreDameInstitution(c.institution);
  const nd = fromNd ? resolveRuleRow(rules, c.courseId, c.term) : undefined;
  const other = c.origin === 'nd' ? undefined : externalRuling(rules.external, c);
  const ruled = other !== undefined && [other.satisfiesCoreArea, other.transferablePhd, other.transferableMscse].some((x) => x !== undefined);
  return { fromNd, ...(nd ? { nd: asAnswered(nd) } : {}), ...(ruled ? { other } : {}) };
}
const transferOf = (r: ExternalRule | undefined, program: Program): Counts | undefined => (program === 'mscse' ? r?.transferableMscse : r?.transferablePhd);
/** Does its credit count for this degree? A transfer ruling comes before the course's own row. */
const creditOf = (x: Ruled, program: Program): Counts | undefined => transferOf(x.other, program) ?? (program === 'mscse' ? x.nd?.countsTowardMscse : x.nd?.countsTowardPhd);
/** The core-knowledge area; `null` for none, undefined while the DGS has not decided. */
function coreOf(x: Ruled): string | null | undefined {
  const [own, ruled] = [x.nd && coreAreaOf(x.nd), x.other?.satisfiesCoreArea];
  return own ?? ruled ?? (own === null || ruled === null ? null : undefined);
}

/** Would a tab of the sheet that did not load have ruled on this course? */
const rulingNotLoaded = (c: CourseEntry, fromNd: boolean, rules: Rules): boolean => rules.tabsNotLoaded?.includes(fromNd ? 'noncse' : 'external') === true && !(fromNd && isCseNumber(c.courseId));

export interface CourseRule {
  /** Its row on the public lists, never with a query: only a fragment stays in the browser.
   * Absent for a ruling on an earlier Notre Dame program's course, which no list draws. */
  href?: string;
  /** The semester whose rules these are, when the course's rule has changed since. */
  of?: string;
  credit: Counts | undefined;
  /** The answers for this degree, in the lists' words; one without a name is a sentence. */
  answers: { of?: string; says: string }[];
}

/** Report cards need only the link. Use the same resolved rows as their
 * headings, without calculating the coursework table's full answers again. */
function courseHref({ nd, fromNd, other }: Ruled, program: Program): string | undefined {
  if (nd) return `./${LISTS[isCseNumber(nd.courseId) ? 'cse' : 'non-cse'].file}?view=${program}#${courseAnchor(nd.courseId)}`;
  if (!fromNd && other) return `./${LISTS['non-nd'].file}?view=${program}#${externalAnchor(other)}`;
  return undefined;
}

/** What the course rules answer for a course of the record; nothing where they have no row. */
export function courseRule(c: CourseEntry, program: Program, rules: Rules): CourseRule | undefined {
  const x = rowsOf(c, rules);
  const { nd, other } = x;
  if (nd === undefined && other === undefined) return undefined;
  const cseCodes = rules.parameters.codeList('cse_subject_codes');
  // A course that does not count has no more to say.
  const credit = (counts: Counts | undefined, ...more: (string | undefined)[]): string => (counts === 'no' || counts === undefined ? countsLabel(counts) : dots(countsLabel(counts), ...more));
  const transfer = transferOf(other, program);
  const answers: CourseRule['answers'] = [];
  if (nd) answers.push({ of: `${DEGREE[program]} credit`, says: credit(program === 'mscse' ? nd.countsTowardMscse : nd.countsTowardPhd, TYPE_LABEL[nd.courseType].toLowerCase(), capNote(rules, sharedCap(nd, program), program)) });
  if (other && (nd === undefined || transfer !== undefined)) answers.push({ of: nd ? 'Transfer credit' : `${DEGREE[program]} transfer credit`, says: credit(transfer, nd ? undefined : capNote(rules, sharedCapExternal(other, program, cseCodes), program)) });
  // Core knowledge and the specialization are the Ph.D. qualifier's, and ask for regular courses.
  if (program === 'phd' && (nd === undefined || nd.courseType === 'regular')) {
    const area = coreOf(x);
    answers.push({ of: 'Core knowledge', says: area ? dots('Yes', rules.coreAreas.find((a) => a.code === area)?.name ?? area) : area === null ? 'No' : 'Not yet decided' });
    if (nd) {
      const groups = rules.categoryGroups.filter((g) => nd.categoryGroups?.includes(g.code)).map((g) => g.name);
      answers.push({ of: 'Specialization', says: nd.categoryIneligible ? 'Ineligible' : groups.length === 0 ? 'No category listed' : dots('Yes', fitsAny(nd, rules) ? 'any one category' : groups.join(' or ')) });
    }
  }
  if (nd === undefined && cseUndecided(other!, cseCodes)) answers.push({ says: decisionWording(program, 'The DGS first decides whether it is a CSE course.') });
  const href = courseHref(x, program);
  return {
    // The list's page, for this degree (DGS 2026-12-29), at the course.
    ...(href !== undefined ? { href } : {}),
    ...(nd && (rules.courses.get(nd.courseId) ?? []).length > 1 ? { of: termLabel(c.term) } : {}),
    credit: creditOf(x, program),
    answers,
  };
}
/** A course the sheet lets fill whichever category the student needs (`any`). */
const fitsAny = (r: RuleCourse | undefined, rules: Rules): boolean => rules.categoryGroups.length > 1 && rules.categoryGroups.every((g) => r?.categoryGroups?.includes(g.code) === true);

/** What a course's “Why?” says, or nothing where it would repeat the verdict's own line: a
 * course no row decides, unless it is another university's and waits — its line does not say
 * that the rules lack it — or the tab that rules on it did not load. */
export function courseWhy(c: CourseEntry, program: Program, rules: Rules, line: Pick<CourseLine, 'mark' | 'qualifier'> | undefined): { lead: string; rule?: CourseRule } | undefined {
  const rule = courseRule(c, program, rules);
  if (rule === undefined) {
    // Its credit, or its core knowledge.
    const waits = [line, line?.qualifier, ...(line?.qualifier?.also ?? [])].some((l) => l?.mark === 'pending');
    if (!waits) return undefined;
    const fromNd = c.origin === 'nd' || isNotreDameInstitution(c.institution);
    if (rulingNotLoaded(c, fromNd, rules)) return { lead: `The DGS’s rulings on ${fromNd ? 'Notre Dame courses outside CSE' : 'courses of other universities'} could not be loaded just now.` };
    return fromNd ? undefined : { lead: decisionWording(program, 'Not in the course rules yet: the DGS decides.') };
  }
  // Beside “not counted”, a bare “Yes” read as a contradiction: the course may count, and
  // something else decided this time (its grade, a cap, when it was taken).
  const itself = line?.mark === 'excluded' && rule.credit !== undefined && rule.credit !== 'no' ? 'The course itself can count. ' : '';
  // The Graduate School's acceptance stands, whatever the rules say today.
  const accepted = line?.mark === 'counts' && rule.credit === 'no' && ndPostingOf(c) !== undefined ? 'Already accepted on your Notre Dame record. ' : '';
  return { lead: `${itself}${accepted}${rule.of ? `For ${rule.of}, the` : 'The'} course rules say:`, rule };
}

/** A course's “Why?” under its verdict: a line per answer, and the way to its row. */
export function whyFold(c: CourseEntry, key: string, program: Program, rules: Rules, line: Pick<CourseLine, 'mark' | 'qualifier'> | undefined): HTMLElement | null {
  const why = courseWhy(c, program, rules, line);
  if (why === undefined) return null;
  const { lead, rule } = why;
  const unseen = (text: string): HTMLElement => el('span', { class: 'visually-hidden' }, ` ${text}`);
  return el(
    'details',
    { class: 'why', 'data-key': key },
    el('summary', {}, 'Why?', unseen(`What the course rules say of ${courseName(c)}`)),
    el('p', {}, lead),
    rule ? el('ul', {}, ...rule.answers.map((a) => el('li', {}, a.of ? el('strong', {}, `${a.of}: `) : null, a.says))) : null,
    rule?.href === undefined
      ? null
      : // In a frame, to the ND page that frames the course rules, as every link between the
        // two sites (DGS 2026-09-30): a frame cannot be sent to a row.
        isEmbedded()
        ? el('a', { class: 'course-link', ...siblingAnchorAttrs('course-rules', window.location.search, true) }, 'Open the course rules\u00a0→')
        : el('a', { class: 'course-link', href: rule.href }, rule.of ? 'See today’s rule\u00a0→' : 'See it in the course rules\u00a0→', unseen(courseName(c))),
  );
}

// ---------- a card of the report ----------

/** One heading of the course rules (a core-knowledge area, a specialization category, an
 * answer), and the student's courses under it. */
export interface Listed {
  name: string;
  /** Where to find a course for it, while the card still asks for one: the public list with
   * only this heading's courses. */
  href?: string;
  courses: {
    name: string;
    href?: string;
    /** The card counts it: now, or once it is passed or approved. */
    counted: boolean;
    /** In a few words: what part of it counts, or why it does not. */
    says?: string;
    /** Several registrations of one number that the card treats alike. */
    times?: number;
  }[];
}

/** The limit that stopped a course, from its own line (allocate.ts, capLabel): “over the
 * 9-credit non-CSE cap”, “over the 15-credit semester maximum for Fall 2026”. `beyondNine`:
 * the non-CSE cap is not the reason, as on the Ph.D.'s total credits, toward which Notre
 * Dame's credits over the nine still count (§4.2). */
function overLimit(line: CourseLine | undefined, beyondNine: boolean): string | undefined {
  for (const text of [...(line?.also ?? []).map((l) => l.text), line?.text ?? '']) {
    const said = /\bover the ([^(;—]+?)(?= \(| —|;|$)/.exec(text)?.[1] ?? /\(the ([^()]+?) limits the rest\)/.exec(text)?.[1];
    const limit = beyondNine ? said?.replace(/^\S+ non-CSE cap(?: and |$)/, '') : said;
    if (limit) return `over the ${limit}`;
  }
  return undefined;
}

type RecordCourses = Pick<Student, 'courses' | 'program'>;
type Report = Pick<AuditReport, 'courseLines' | 'requirements'>;
interface Course extends Ruled {
  c: CourseEntry;
  index: number;
  line: CourseLine | undefined;
}

/** Index the audited record once for all of this report's cards. A new draw
 * gets a fresh index, including when the simulation omits future courses. */
export function listingsFor(student: RecordCourses, rules: Rules, report: Report): (card: string) => Listed[] | undefined {
  const lineOf = new Map(report.courseLines.map((l) => [l.entryIndex, l]));
  const all = student.courses.map((c, index) => ({ c, index, line: lineOf.get(index), ...rowsOf(c, rules) }));
  return (card) => listedFor(card, student.program, rules, report, all);
}

/** How the course rules list the record's courses, for the question a card asks, with what
 * the card makes of each. Undefined where they explain nothing: a card they do not decide,
 * no course entered, and the total credits while every course simply counts (“Courses
 * counted” lists them already). */
function listedFor(card: string, program: Program, rules: Rules, report: Report, all: Course[]): Listed[] | undefined {
  if (!/^(phd\.qualifier\.(core|categories)|(phd|ms)\.credits\.(regular|total))$/.test(card)) return undefined;
  const unread = (x: Course): boolean => rulingNotLoaded(x.c, x.fromNd, rules);
  const feeds = (x: Course, id: string): boolean => x.line?.counts.some((k) => k.id === id) === true;
  const isOpen = (id: string): boolean => ['unmet', 'in_progress', 'needs_dgs_review', 'cannot_evaluate'].includes(report.requirements.find((r) => r.id === id)?.status ?? '');
  /** Why a course the rules list does not count, whichever the card. Never a grade, nor a
   * word that stands for one: the Print file shows none (results-page.ts). */
  const refused = (x: Course): string | undefined => (countedTowardNoDegree(x.c.grade) || /^not counted — a passed grade below /.test(x.line?.text ?? '') ? 'earns no credit' : /Incomplete \(I\) past its deadline/.test(x.line?.text ?? '') ? 'no final grade' : undefined);

  /** A heading with the courses `of` picks. */
  const under = (name: string, of: (x: Course) => boolean, counted: (x: Course) => boolean, says: (x: Course) => string | undefined): Listed => {
    // Taken again: the attempt the card counts, else the one that replaced the others.
    // Research, seminars and projects add up instead: each registration is its own.
    const attempts = new Map<string, Course[]>();
    for (const x of all.filter(of)) {
      const same = x.nd !== undefined && x.nd.courseType !== 'regular' ? `${x.index}` : x.fromNd ? (x.nd?.courseId ?? courseName(x.c)) : [courseName(x.c), normalizeUniversity(x.c.institution ?? ''), normalizeCourseTitle(x.c.title)].join('|');
      attempts.set(same, [...(attempts.get(same) ?? []), x]);
    }
    const courses: Listed['courses'] = [];
    for (const list of attempts.values()) {
      const [counting, last] = [list.filter(counted), list.filter((x) => !/^superseded by|credits count once|^not counted here — the same course as/.test(x.line?.text ?? ''))];
      for (const x of counting.length > 0 ? counting : last.length > 0 ? last : list) {
        const [name, words, yes] = [courseName(x.c), says(x), counted(x)];
        const alike = courses.find((y) => y.name === name && y.says === words && y.counted === yes);
        if (alike) alike.times = (alike.times ?? 1) + 1;
        else {
          const href = courseHref(x, program);
          courses.push({ name, ...(href !== undefined ? { href } : {}), counted: yes, ...(words !== undefined ? { says: words } : {}) });
        }
      }
    }
    return { name, courses };
  };
  // An area or a category asks for one course: how often it was taken says nothing, and
  // beside the one the card counts, or on a card that asks for no more, another needs no
  // word. While it is open, the way to its courses.
  const NOT_HERE = 'not counted here';
  const oneEach = (g: Listed, open: boolean, address: string): Listed => {
    const filled = !open || g.courses.some((c) => c.counted);
    return { name: g.name, ...(filled ? {} : { href: `./${LISTS.cse.file}?${address}&view=phd#all-courses` }), courses: g.courses.map(({ says, times: _, ...c }) => (says === undefined || (filled && says === NOT_HERE) ? c : { ...c, says })) };
  };
  /** A heading without a course is worth a line only while a course is still asked for. */
  const worth = (list: Listed[]): Listed[] | undefined => (list.some((g) => g.courses.length > 0) ? list.filter((g) => g.courses.length > 0 || g.href !== undefined) : undefined);

  if (card === 'phd.qualifier.core')
    return worth(
      rules.coreAreas.map((a) => {
        const id = `${card}.${a.code}`;
        // One being taken at another university is on the card, and in no line's `counts`.
        const here = (x: Course): boolean => feeds(x, id) || (!x.fromNd && isInProgress(x.c.grade) && coreOf(x) === a.code);
        // A course no row decides may still wait for the area its title names.
        const says = (x: Course): string | undefined => (!here(x) ? (refused(x) ?? NOT_HERE) : coreOf(x) === a.code ? undefined : unread(x) ? 'ruling not loaded' : 'not decided yet');
        return oneEach(under(a.name, (x) => coreOf(x) === a.code || here(x), here, says), isOpen(id), `core=${encodeURIComponent(a.code)}`);
      }),
    );

  if (card === 'phd.qualifier.categories') {
    // Notre Dame's courses only, an earlier program's too (§4.4.2; phd.ts, categoriesRow).
    const role = (x: Course): MarkedLine | undefined => [x.line?.qualifier, ...(x.line?.qualifier?.also ?? [])].find((l) => l?.text.startsWith('specialization course'));
    // A retake under way counts here before its credit does: only its own line says so.
    const here = (x: Course): boolean => feeds(x, card) || role(x)?.mark === 'in_progress';
    // A grade below the floor is said in the words of the course's own line, which the Print file rewrites.
    const belowFloor = (x: Course): string | undefined => (role(x)?.mark === 'excluded' ? /not counted — (.+)$/.exec(role(x)!.text)?.[1] : undefined);
    // A course that fits several stands under the one the card counts it for.
    const row = report.requirements.find((r) => r.id === card);
    const groups = (x: Course): string[] => (x.nd?.categoryGroups ?? []).filter((g) => rules.categoryGroups.some((c) => c.code === g));
    const placed = (x: Course): string | undefined => row?.placedIn?.[x.c.courseId];
    const others = (x: Course): string => (fitsAny(x.nd, rules) ? 'fits any one category' : `fits ${groups(x).map((g) => rules.categoryGroups.find((c) => c.code === g)!.name).join(' or ')}`);
    const says = (x: Course): string | undefined => (!here(x) ? (refused(x) ?? belowFloor(x) ?? NOT_HERE) : placed(x) !== undefined ? others(x) : undefined);
    // While courses in progress complete it, or once three are passed late, no more is asked for.
    const open = row?.status === 'unmet' || row?.status === 'cannot_evaluate';
    const any = under('Any one category', (x) => fitsAny(x.nd, rules) && placed(x) === undefined, here, says);
    const under1 = (code: string) => (x: Course): boolean => (placed(x) !== undefined ? placed(x) === code : !fitsAny(x.nd, rules) && groups(x).includes(code));
    return worth([...rules.categoryGroups.map((g) => oneEach(under(g.name, under1(g.code), here, says), open, `category=${encodeURIComponent(g.code)}`)), oneEach(any, false, '')]);
  }

  const total = card.endsWith('.total');
  const degree = `the ${DEGREE[program]}`;
  // What the card counts of each registration: its own list, now or once passed or approved.
  const given = new Map((report.requirements.find((r) => r.id === card)?.contributions ?? []).map((k) => [k.entryIndex, k]));
  const here = (x: Course): boolean => given.has(x.index);
  const answer = (x: Course): Counts | undefined => creditOf(x, program) ?? (x.fromNd && x.line?.mark === 'excluded' && neverCounts(x.c.courseId, program) ? 'no' : undefined);
  const can = (x: Course): boolean => answer(x) !== undefined && answer(x) !== 'no';
  const inTotal = (x: Course): boolean => feeds(x, card.replace('regular', 'total'));
  const limit = (x: Course): string | undefined => overLimit(x.line, total && program === 'phd' && x.fromNd);
  /** Credit the Graduate School has accepted counts whatever the rules say; where a record
   * holds the course twice, only the line says so. */
  const accepted = (x: Course): boolean => (here(x) || inTotal(x)) && !can(x) && (ndPostingOf(x.c) !== undefined || /\bon your Notre Dame record\b/.test(x.line?.text ?? ''));
  const waits = (x: Course): boolean => x.line?.mark === 'pending';
  /** A bachelor's course only where Notre Dame's rules let it count all the same (§3.5;
   * Academic Code §4.6): it counts, waits, or was stopped by a limit. */
  const asked = (x: Course): boolean => x.c.degreeLevel !== 'bachelors' || here(x) || (x.fromNd && (waits(x) || limit(x) !== undefined));
  const says = (x: Course): string | undefined => {
    const counts = given.get(x.index);
    if (counts === undefined) return refused(x) ?? limit(x) ?? (waits(x) ? 'not counted yet' : !total && inTotal(x) ? 'total credits only' : x.fromNd ? 'not counted' : 'does not transfer');
    const whole = x.line?.ndCredits ?? x.c.credits;
    if (counts.credits < whole - 1e-6) return [`${formatCredits(counts.credits)} of ${formatCredits(whole)} credits`, limit(x)].filter((w) => w !== undefined).join(', the rest ');
    // It would count in full, and waits: for the approval the rules ask for (the total's own
    // heading), or for a decision on this student's.
    if (counts.kind === 'plan') return 'once the Graduate School agrees';
    if (counts.kind !== 'waiting') return undefined;
    return answer(x) === 'yes' ? decisionWording(program, 'once the DGS agrees') : total || answer(x) === undefined ? undefined : countsLabel(answer(x)).replace(/^W/, 'w');
  };
  const heading = (name: string, of: (x: Course) => boolean, words = says): Listed => under(name, (x) => asked(x) && !accepted(x) && of(x), here, words);
  const plain = `Can count for ${degree}`; // “Counts” stood beside “(not counted)”
  const listed = [
    ...(total
      ? (['yes', 'dgs_approval', 'adgs_approval'] as const).map((a) => heading(`${plain}${a === 'yes' ? '' : a === 'dgs_approval' ? ' with DGS approval' : ' with ADGS approval'}`, (x) => answer(x) === a))
      : [
          heading('Regular course', (x) => can(x) && x.nd?.courseType === 'regular'),
          heading('Not a regular course', (x) => can(x) && x.nd !== undefined && x.nd.courseType !== 'regular', (x) => TYPE_LABEL[x.nd!.courseType].toLowerCase()),
          heading('Transfer credit', (x) => can(x) && x.nd === undefined),
        ]),
    under('Accepted on your Notre Dame record', accepted, here, says),
    heading(`Does not count for ${degree}`, (x) => answer(x) === 'no', () => undefined),
    heading('Not decided yet', (x) => answer(x) === undefined && (here(x) || waits(x)) && !unread(x), () => undefined),
    heading('Rulings not loaded', (x) => answer(x) === undefined && (here(x) || waits(x)) && unread(x), () => undefined),
  ];
  return total && listed.every((g) => g.courses.every((c) => g.name === plain && c.says === undefined)) ? undefined : worth(listed);
}
/** A Notre Dame number the handbooks refuse by itself, so that no row is needed: from outside
 * CSE below 60000 (§3.2, §4.2), below 40000 (Academic Code §4.1), and for the MSCSE a
 * 50000-level CSE course (§3.6.1). */
const neverCounts = (courseId: string, program: Program): boolean => outsideBelow60000(courseId) !== undefined || /^\D*[1-3]\d{4}\b/.test(courseId) || (program === 'mscse' && /^CSE\W*5\d{4}\b/i.test(courseId));

/** A card's “Why?”: a line per heading, with the student's courses under it. */
export function cardWhy(student: RecordCourses, rules: Rules, report: Report): (card: string) => HTMLElement | null {
  const list = listingsFor(student, rules, report);
  return (card) => renderCardWhy(card, list(card));
}

function renderCardWhy(card: string, listed: Listed[] | undefined): HTMLElement | null {
  if (listed === undefined) return null;
  const course = (c: Listed['courses'][number]): (Node | string)[] => {
    const more = [c.says, c.times === undefined ? undefined : `${c.times} times`].filter((w) => w !== undefined).join(', ');
    const num = /^\S{1,10} \S{1,10}$/.test(c.name) ? 'num' : ''; // a course number stays on one line; a longer name may wrap
    // In a frame no list can be opened at a row.
    return [c.href !== undefined && !isEmbedded() ? el('a', { class: `rule-link ${num}`.trim(), href: c.href }, c.name) : el('span', { class: num }, c.name), more === '' ? '' : ` (${more})`];
  };
  return el(
    'details',
    // The sheet names the reviewer of each course: “DGS” is not rewritten for the MSCSE here.
    { class: 'req-why', 'data-key': `why.${card}`, 'data-keep-dgs': '' },
    el('summary', {}, 'Why?'),
    el('p', {}, 'Your courses in the course rules:'),
    el(
      'ul',
      {},
      ...listed.map((g) =>
        el(
          'li',
          {},
          `${g.name}: `,
          ...(g.courses.length === 0 ? ['none yet'] : g.courses.flatMap((c, i) => [i === 0 ? '' : ', ', ...course(c)])),
          // Which course would count? The list answers, for an area that is still open.
          g.href !== undefined && !isEmbedded() ? el('span', { class: 'course-links' }, ' — ', el('a', { class: 'rule-link', href: g.href }, 'see its courses', el('span', { class: 'visually-hidden' }, `: ${g.name}`))) : null,
        ),
      ),
    ),
  );
}
