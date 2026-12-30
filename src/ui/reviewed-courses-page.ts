// “ND non-CSE courses” and “Non-ND courses”: the courses of Notre Dame's other
// departments and of other universities that the DGS has ruled on (DGS 2026-12-22:
// “These are the courses the DGS has reviewed”). Which rows, and the search:
// course-lists.ts; the band, its tabs, the notices and the footer: course-frame.ts.
//
// Never shown: the ExternalCourses tab's `notes` (the DGS's working notes, DGS
// 2026-09-09), its `decided_on`, its bare `is_cse override` box and the sheet's own
// order, in which the rows pasted from one student's request stand together. What is
// left is the department's rulings, which name no student.
import type { NotreDameNow } from '../data/clock.ts';
import { isCseNumber } from '../data/course-id.ts';
import { hasNoCourseId } from '../data/external.ts';
import type { Counts, ExternalRule, RuleCourse, Rules } from '../data/types.ts';
import { termOfDate } from '../engine/term.ts';
import { labelCitationsIn } from './citations.ts';
import { applyContactOverrides } from './contacts.ts';
import { type CourseList, type DegreeView, TYPE_LABEL, capCredits, capNote, coreAreaOf, courseAnchor, cseUndecided, externalAnchor, listOfPath, sharedCap, sharedCapExternal, shows, universityAnchor } from './course-answers.ts';
import { type GoToList, NO_CREDIT, OFFERED_LABEL, approvalsKey, coreAnswer, countsPill, courseFrame, landOnHash, listHref, listTabs, nothingFound, rowNotes, showAlsoFound, verdictOf, whileShown } from './course-frame.ts';
import { type UniversityCourses, beyondOutsideCap, found, listCounter, ndCourses, searchableExternal, searchableNd, universityCourses, wordsOf } from './course-lists.ts';
import { clear, el } from './dom.ts';
import { isEmbedded, notifyEmbedHeight, startAnchorScrollRelay } from './embed.ts';
import { pageSemester } from './schedule-terms.ts';
import { siblingAnchorAttrs } from './sibling-links.ts';
import { sliceWhole } from '../data/unicode.ts';

/** What one of the two pages adds to the frame they share. */
interface ListBody {
  /** After “These are the courses the DGS has reviewed”: what a missing course means. */
  note: (Node | string)[];
  /** The answers the list holds, in order, for the key above it. */
  answers: ReadonlySet<Counts | undefined>;
  /** `approval`: what follows a “With … approval” pill, for whoever approves. */
  words: { yes: string; approval: (reviewer: string) => string; no: string };
  /** What the key is about, where not every column with these marks is meant. */
  keyTitle?: string;
  /** For the key, the limits that no row shows whole: “9-credit cap” and who shares it. */
  limits: [string, string][];
  /** The guide behind “How to read the columns”. */
  guide: [string, string][];
  searchLabel: string;
  placeholder: string;
  /** After a search that finds nothing on any list: how to ask better. */
  advice: string;
  /** The rows for these words, and the line that counts them. */
  draw(words: readonly string[]): { count: string; content: Node | null };
  /** Buttons beside the count. */
  actions?: HTMLElement[];
}

/** A transcript's title, free to break after a slash, a colon or an ampersand: some
 * print no space in 28 letters, wider than a phone leaves a title. */
const breakable = (title: string): (Node | string)[] =>
  title.split(/([/&:]+)/).flatMap((part, i, parts) => (i % 2 === 1 && /^\S/.test(parts[i + 1] ?? '') ? [part, el('wbr')] : [part]));

/** A table wider than its box scrolls inside it — enlarged text in a narrow window — and
 * then the keyboard must reach the box (WCAG 2.1.1). Only then: as a stop at every open
 * university, 25 stops led to tables that never scroll (review 2026-12-22). */
function reachScrollers(host: HTMLElement): void {
  for (const box of host.querySelectorAll<HTMLElement>('.table-scroll')) {
    const scrolls = box.scrollWidth > box.clientWidth && box.clientWidth > 0 && getComputedStyle(box).overflowX !== 'visible';
    const said: Record<string, string> = { tabindex: '0', role: 'region', 'aria-label': `${box.querySelector('caption')?.textContent ?? 'Courses'} (scrolls sideways)` };
    for (const [k, v] of Object.entries(said)) {
      if (scrolls) box.setAttribute(k, v);
      else box.removeAttribute(k);
    }
  }
}

const heading = (label: string, sub = ''): HTMLElement => el('th', { scope: 'col' }, label, sub ? el('span', { class: 'th-sub' }, sub) : '');
const selfCheck = (): HTMLElement => el('a', siblingAnchorAttrs('self-check', window.location.search, isEmbedded()), 'degree simulation tool');

function renderList(root: HTMLElement, rules: Rules, today: NotreDameNow, view: DegreeView, list: CourseList, go: GoToList | undefined, body: ListBody): void {
  const frame = courseFrame(rules, today, 'a rule that changes with the semester may be the wrong one', view);
  const countIn = listCounter(rules, pageSemester(rules, today.iso).term, view);
  const tabs = listTabs(list, countIn, go);
  let query = sliceWhole(new URLSearchParams(window.location.search).get('q')?.trim() ?? '', 80);

  const wide = (): boolean => typeof window.matchMedia !== 'function' || window.matchMedia('not all and (max-width: 860px)').matches;

  const count = el('p', { class: 'muted small count', role: 'status', 'aria-live': 'polite' });
  const also = el('p', { class: 'muted small also-line', role: 'status', 'aria-live': 'polite' });
  const host = el('div', { class: 'table-host' });
  let urlTimer: ReturnType<typeof setTimeout> | undefined;
  let drawTimer: ReturnType<typeof setTimeout> | undefined;
  const draw = (): void => {
    clearTimeout(drawTimer);
    const words = wordsOf(query);
    const drawn = body.draw(words);
    // The search is named beside the count, as on the first list: a printout has no search box.
    count.textContent = `${drawn.count}${words.length > 0 && drawn.count ? ` Filters: search “${query.trim()}”.` : ''}`;
    showAlsoFound(also, drawn.content === null, list, query, countIn, go);
    host.replaceChildren(drawn.content ?? el('p', { class: 'nothing-found' }, el('strong', {}, `No course here matches “${query.trim()}”. `), ...nothingFound(rules, body.advice, list, query, countIn, go)));
    labelCitationsIn(host);
    tabs.show(query);
    clearHere.classList.toggle('hidden', words.length === 0);
    reachScrollers(host);
    notifyEmbedHeight();
    // The search is in the address, as on the first list, so it can be sent (item 29,
    // 2026-09-05): on a timer, since Safari's engine refuses more than about 100
    // rewrites in 10 seconds (review B-33, 2026-09-18).
    clearTimeout(urlTimer);
    urlTimer = setTimeout(() => {
      if (!root.isConnected || !host.isConnected || listOfPath(window.location.pathname) !== list) return; // another list is on screen, or on its way there
      try {
        window.history.replaceState(null, '', `${listHref(list, query)}${window.location.hash}`);
      } catch {
        /* file://, a sandboxed page, or the throttle */
      }
    }, 250);
  };
  const search = el('input', {
    type: 'search',
    id: 'bar-search',
    'data-key': 'bar.search',
    value: query,
    placeholder: body.placeholder,
    'aria-label': body.searchLabel,
    oninput: () => {
      query = search.value;
      clearTimeout(drawTimer);
      drawTimer = setTimeout(draw, 120); // a pause, not every key (blue-team review 2026-10-17, W7)
    },
  }) as HTMLInputElement;
  const clearHere = el(
    'button',
    {
      class: 'btn tiny clear-search hidden',
      'data-key': 'filter.clear.here',
      onclick: () => {
        query = search.value = '';
        draw();
        // On a phone the box is out of sight, and focus would open the keyboard over the list.
        (wide() ? search : document.getElementById('list'))?.focus({ preventScroll: true });
      },
    },
    'Clear search',
  );
  const bar = el(
    'div',
    { class: 'page-bar search-only' },
    el(
      'form',
      {
        class: 'bar-find',
        role: 'search',
        'aria-label': 'Find a course',
        onsubmit: (e: Event) => {
          e.preventDefault();
          query = search.value;
          draw();
          const section = document.getElementById('list');
          (wide() ? section : count)?.scrollIntoView({ block: 'start' }); // on a phone, past the note and the key
          section?.focus({ preventScroll: true }); // not a box: on a phone that opens the keyboard over the rows
        },
      },
      search,
      el('button', { class: 'btn primary', type: 'submit', 'data-key': 'bar.find' }, 'Find a course'),
    ),
  );

  // The key names only the answers the list holds.
  const has = (...cs: (Counts | undefined)[]): boolean => cs.some((c) => body.answers.has(c));
  const { pills: approvals, reviewer } = approvalsKey(body.answers);
  const entries: (Node | string)[][] = [
    ...(has('yes') ? [[countsPill('yes'), ` ${body.words.yes}`]] : []),
    ...(approvals.length > 0 ? [[...approvals, ` ${body.words.approval(reviewer)}`]] : []),
    ...(has('no') ? [[countsPill('no'), ` ${body.words.no}`]] : []),
    ...(has(undefined) ? [[countsPill(undefined), ' ask first']] : []),
    ...(body.answers.size > 0 ? body.limits.map(([label, text]) => [el('strong', {}, label), `: ${text}`]) : []),
  ];
  const guide = el('details', { class: 'legend' }, el('summary', {}, 'How to read the columns'), el('ul', {}, ...body.guide.map(([term, text]) => el('li', {}, el('strong', {}, term), ' — ', text))));
  // Printed open: the sentences that qualify the answers go with them (trim review P-32, 2026-09-18).
  let wasOpen = false;
  whileShown(window, 'beforeprint', () => {
    wasOpen = guide.open;
    guide.open = true;
  });
  whileShown(window, 'afterprint', () => {
    guide.open = wasOpen;
  });

  clear(root);
  root.classList.add('courses-page');
  root.append(
    el('a', { class: 'skip-link', href: '#list' }, 'Skip to the course list'),
    frame.masthead(tabs, bar),
    el(
      'main',
      { id: 'main' },
      ...frame.notices(),
      el(
        'section',
        { class: 'reviewed', id: 'list', tabindex: '-1' },
        el('h2', {}, 'These are the courses the DGS has reviewed'),
        el('p', { class: 'reviewed-note' }, ...body.note),
        // Nothing listed (the tab did not load, or is empty): no answers to explain, no columns to read.
        entries.length === 0
          ? ''
          : el(
              'div',
              { class: 'legend-block' },
              el('p', { class: 'legend-key muted small' }, `${body.keyTitle ?? 'Key'}: `, ...entries.map((parts, i) => el('span', { class: 'legend-entry' }, ...parts, i < entries.length - 1 ? ' · ' : '.'))),
              guide,
            ),
        el('div', { class: 'count-row' }, count, ...(body.actions ?? []), clearHere),
        also,
        host,
      ),
      frame.contactsAtEnd,
    ),
    frame.footer(),
  );
  draw();
  whileShown(window, 'resize', () => reachScrollers(host));
  labelCitationsIn(root); // "CSE §3.2": which document each section is from (DGS 2026-10-03)
  if (isEmbedded()) {
    startAnchorScrollRelay(root);
    notifyEmbedHeight();
  }
}

/** In the list's place when its tab of the sheet did not load: never “0 courses”. */
const notLoaded = (which: string): HTMLElement => el('p', { class: 'banner tabs-not-loaded', role: 'note' }, `The DGS’s rulings on ${which} could not be loaded just now. Reload the page to try again.`);

/** The nine credits that courses from outside CSE share, as the key names them: the
 * degree's shown; for both, one number, or each when they differ. `beyond`: what more of
 * them count toward. */
function outsideCapKey(rules: Rules, view: DegreeView, beyond?: string): [string, string] {
  const [ms, phd] = (['mscse', 'phd'] as const).map((p) => capCredits(rules, 'outside-cse', view === 'all' ? p : view));
  const label = ms === undefined || phd === undefined ? 'Credit cap' : ms === phd ? `${ms}-credit cap` : `Credit cap (${phd} credits for the Ph.D., ${ms} for the MSCSE)`;
  return [label, `all courses from outside CSE share it${beyond ? `; ${beyond}` : ''}`];
}
/** How many credits transfer in all: no row says it, and a plain Yes beside one with a
 * cap read as without limit (review 2026-12-22). §5.2: “A student transferring from an
 * unfinished M.S. program may not transfer more than six (6) semester credit hours …
 * If the student has completed a M.S. or Ph.D. program, they may transfer up to nine (9)
 * semester credit hours to a Notre Dame M.S. program and up to twenty-four (24) … to a
 * Notre Dame Ph.D. program.” The sheet's numbers; without one of them, no sentence. */
function transferLimits(rules: Rules, view: DegreeView): [string, string][] {
  const [phd, ms, unfinished] = ['phd_transfer_completed_ms_credits_max', 'ms_transfer_completed_ms_credits_max', 'transfer_unfinished_ms_credits_max'].map((k) => rules.parameters.number(k));
  if (unfinished === undefined || (shows(view, 'phd') && phd === undefined) || (shows(view, 'mscse') && ms === undefined)) return [];
  const finished = { all: `${phd} credits transfer to the Ph.D. and ${ms} to the MSCSE`, phd: `${phd} credits transfer`, mscse: `${ms} credits transfer` }[view];
  return [['In all', `at most ${finished} from a finished graduate degree, ${unfinished} from an unfinished one (§5.2)`]];
}

// ---------- ND non-CSE courses ----------

export function renderNonCsePage(root: HTMLElement, rules: Rules, today: NotreDameNow, view: DegreeView, go?: GoToList): void {
  applyContactOverrides(rules.parameters);
  /** Whose columns and words are drawn (DGS 2026-12-29). */
  const [ofMscse, ofPhd] = [shows(view, 'mscse'), shows(view, 'phd')];
  const { term } = pageSemester(rules, today.iso);
  const loaded = !rules.tabsNotLoaded?.includes('noncse');
  // Current courses first, then the retired; each with the rule of the semester the band names.
  const rows = (loaded ? ndCourses(rules, term) : [])
    .filter((r) => !isCseNumber(r.courseId))
    .sort((a, b) => Number(b.active) - Number(a.active));
  const searchable = new Map(rows.map((r) => [r, searchableNd(r, rules, view)] as const));
  const core = new Map(rules.coreAreas.map((c) => [c.code, c.name]));
  const groups = (r: RuleCourse): string => rules.categoryGroups.filter((g) => r.categoryGroups?.includes(g.code)).map((g) => g.name).join(' or ');
  // Two columns of the first list, the Ph.D.'s, that no course here fills today: drawn when one does.
  const anyCore = ofPhd && rows.some((r) => r.coreArea);
  const anyGroup = ofPhd && rows.some((r) => groups(r) !== '');
  const cap = (r: RuleCourse, program: 'mscse' | 'phd'): string | undefined => capNote(rules, sharedCap(r, program), program);
  const row = (r: RuleCourse): HTMLElement =>
    el(
      'tr',
      { id: courseAnchor(r.courseId), class: r.active ? '' : 'retired' },
      el('th', { scope: 'row', class: 'course-id' }, r.courseId, r.active ? '' : el('span', { class: 'pill retired' }, 'Retired'), r.dgsReviewed ? '' : el('span', { class: 'pill pending' }, 'Pending')),
      el('td', { class: 'cell-title' }, r.title, ...rowNotes(rules, r, term)),
      el('td', { class: `cell-type${r.courseType === 'regular' ? ' is-regular' : ''}`, 'data-label': 'Type' }, TYPE_LABEL[r.courseType]),
      ...(ofMscse ? [el('td', { class: 'cell-verdict', 'data-label': 'MSCSE degree credit', 'data-short': 'MSCSE' }, ...verdictOf(r.countsTowardMscse, cap(r, 'mscse')))] : []),
      ...(ofPhd ? [el('td', { class: 'cell-verdict', 'data-label': 'Ph.D. degree credit', 'data-short': 'Ph.D.' }, ...verdictOf(r.countsTowardPhd, cap(r, 'phd')))] : []),
      ...(anyCore ? [el('td', { class: 'cell-verdict', 'data-label': 'Core knowledge (§4.4.1)', 'data-short': 'Core' }, ...coreAnswer(coreAreaOf(r) && (core.get(r.coreArea!) ?? r.coreArea)))] : []),
      ...(anyGroup ? [el('td', { class: groups(r) ? '' : 'muted', 'data-label': 'Specialization (§4.4.2)', 'data-short': 'Specialization' }, groups(r) || '—')] : []),
      el('td', { class: r.typicallyOffered ? 'cell-offered' : 'muted', 'data-label': 'Typically offered', 'data-short': 'Offered' }, r.typicallyOffered ? (OFFERED_LABEL[r.typicallyOffered] ?? r.typicallyOffered) : '—'),
    );
  renderList(root, rules, today, view, 'non-cse', go, {
    note: ['A course at the 60000 level or higher that is not here has not been reviewed yet; that is not the same as “does not count”. Enter it in the ', selfCheck(), ', which prepares the review request. Below the 60000 level, a course from outside CSE ', `${NO_CREDIT[view]}.`],
    answers: new Set(rows.flatMap((r) => [...(ofMscse ? [r.countsTowardMscse] : []), ...(ofPhd ? [r.countsTowardPhd] : [])])),
    words: { yes: 'counts', approval: (reviewer) => `counts once the advisor and ${reviewer} approve it`, no: 'does not count' },
    limits: rows.some((r) => (ofMscse && cap(r, 'mscse')) || (ofPhd && cap(r, 'phd'))) ? [outsideCapKey(rules, view, beyondOutsideCap(rules, view))] : [],
    guide: [
      ['Type', `only regular courses count toward the regular-course credits (${{ all: '§3.2, §4.2', mscse: '§3.2', phd: '§4.2' }[view]}); a seminar or an independent study counts toward the degree total instead.`],
      [{ all: 'MSCSE, Ph.D.', mscse: 'MSCSE', phd: 'Ph.D.' }[view], `whether the course’s credit counts toward ${view === 'all' ? 'that' : 'the'} degree.`],
      ...(anyCore || anyGroup ? ([['Core knowledge, Specialization', `parts of the Ph.D. Qualifying Examination (§4.4.1, §4.4.2) the course satisfies${ofMscse ? '; Ph.D. students only' : ''}.`]] as [string, string][]) : []),
      ['Typically offered', 'a planning hint from past schedules, not a promise — check the class search for the actual term.'],
    ],
    searchLabel: 'Find a course by number or title',
    placeholder: 'Number or title',
    advice: 'Check the spelling first. ',
    draw: (words) => {
      if (!loaded) return { count: '', content: notLoaded('Notre Dame courses outside CSE') };
      const shown = rows.filter((r) => found(words, searchable.get(r)!));
      return {
        count: `${shown.length} of ${rows.length} courses shown.`,
        content:
          shown.length === 0 && words.length > 0
            ? null
            : el(
                'div',
                { class: 'table-scroll' },
                el(
                  'table',
                  { class: 'course-rules' },
                  el('caption', { class: 'visually-hidden' }, 'Notre Dame courses from outside CSE that the DGS has reviewed, and how they count'),
                  el('thead', {}, el('tr', {}, heading('Course'), heading('Title'), heading('Type'), ...(ofMscse ? [heading('MSCSE', 'degree credit')] : []), ...(ofPhd ? [heading('Ph.D.', 'degree credit')] : []), ...(anyCore ? [heading('Core knowledge', 'Ph.D. Qual. §4.4.1')] : []), ...(anyGroup ? [heading('Specialization', 'Ph.D. Qual. §4.4.2')] : []), heading('Typically offered'))),
                  el('tbody', {}, ...shown.map(row)),
                ),
              ),
      };
    },
  });
  landOnHash();
}

// ---------- Non-ND courses ----------

export function renderNonNdPage(root: HTMLElement, rules: Rules, today: NotreDameNow, view: DegreeView, go?: GoToList): void {
  applyContactOverrides(rules.parameters);
  const [ofMscse, ofPhd] = [shows(view, 'mscse'), shows(view, 'phd')];
  const loaded = !rules.tabsNotLoaded?.includes('external');
  const universities = loaded ? universityCourses(rules.external) : [];
  const all = universities.flatMap((u) => u.rows);
  const searchable = new Map(all.map((r) => [r, searchableExternal(r, rules, view)] as const));
  const core = new Map(rules.coreAreas.map((c) => [c.code, c.name]));
  const cseCodes = rules.parameters.codeList('cse_subject_codes');
  const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
  const cap = (r: ExternalRule, program: 'mscse' | 'phd'): string | undefined => capNote(rules, sharedCapExternal(r, program, cseCodes), program);
  const row = (r: ExternalRule): HTMLElement =>
    el(
      'tr',
      { id: externalAnchor(r) }, // where the self-check's “Why?” lands (DGS 2026-12-24)
      el('th', { scope: 'row', class: 'course-id' }, hasNoCourseId(r.courseId) ? el('span', { class: 'no-number' }, 'No number') : r.courseId),
      el('td', { class: 'cell-title' }, ...(r.title ? breakable(r.title) : ['Every course with this number']), r.ndCredits !== undefined ? el('span', { class: 'row-note' }, `Counts as ${plural(r.ndCredits, 'credit')} at Notre Dame.`) : '', cseUndecided(r, cseCodes, view) ? el('span', { class: 'row-note' }, 'The DGS first decides whether it is a CSE course.') : ''),
      ...(ofMscse ? [el('td', { class: 'cell-verdict', 'data-label': 'MSCSE transfer credit', 'data-short': 'MSCSE' }, ...verdictOf(r.transferableMscse, cap(r, 'mscse')))] : []),
      ...(ofPhd
        ? [
            el('td', { class: 'cell-verdict', 'data-label': 'Ph.D. transfer credit', 'data-short': 'Ph.D.' }, ...verdictOf(r.transferablePhd, cap(r, 'phd'))),
            // An answer like the two before it, so it stands on a phone's line of answers. An
            // area not decided yet says why (DGS 2026-12-23).
            el('td', { class: 'cell-verdict', 'data-label': 'Core knowledge (§4.4.1)', 'data-short': 'Core' }, ...coreAnswer(r.satisfiesCoreArea && (core.get(r.satisfiesCoreArea) ?? r.satisfiesCoreArea)), r.satisfiesCoreArea === undefined && !r.coreAreaUnread ? el('span', { class: 'row-note' }, 'The DGS needs more information from students.') : ''),
          ]
        : []),
    );

  /** The columns, for their widths, and their headings — on paper under the university's
   * name, which a browser then repeats on every sheet: fifteen courses stood on a sheet
   * without one (review 2026-12-22). */
  const width = 2 + (ofMscse ? 1 : 0) + (ofPhd ? 2 : 0);
  const columns = (): HTMLElement => el('colgroup', { class: `of-${width}` }, ...Array.from({ length: width }, () => el('col', {})));
  const headings = (u?: UniversityCourses): HTMLElement =>
    el('thead', {}, u ? el('tr', { class: 'paper-name' }, el('th', { colspan: String(width) }, ...nameAndCount(u, u.rows))) : '', el('tr', {}, heading('Course'), heading('Title'), ...(ofMscse ? [heading('MSCSE', 'transfer credit')] : []), ...(ofPhd ? [heading('Ph.D.', 'transfer credit'), heading('Core knowledge', 'Ph.D. Qual. §4.4.1')] : [])));
  // The name as its transcripts print it and the sheet has it — never tidied (DGS 2026-10-07).
  const nameAndCount = (u: UniversityCourses, rows: ExternalRule[]): (Node | string)[] => [el('span', { class: 'university-name' }, u.university), ' ', el('span', { class: 'university-count' }, rows.length < u.rows.length ? `${rows.length} of ${plural(u.rows.length, 'course')}` : plural(rows.length, 'course'))];

  /** What a search finds: one table under one set of headings, a university's name
   * before its courses. As sections of their own, most of a page of answers was the
   * same five headings, one set per course found. */
  const foundTable = (shown: { u: UniversityCourses; rows: ExternalRule[] }[]): HTMLElement =>
    el(
      'div',
      { class: 'table-scroll' },
      el(
        'table',
        { class: 'course-rules by-university' },
        el('caption', { class: 'visually-hidden' }, 'Courses of other universities that match the search, and how they count'),
        columns(),
        headings(),
        ...shown.map(({ u, rows }) => el('tbody', { id: universityAnchor(u.key) }, el('tr', { class: 'university-row' }, el('th', { scope: 'rowgroup', colspan: String(width) }, ...nameAndCount(u, rows))), ...rows.map(row))),
      ),
    );

  /** Without a search: the universities, each closed until the reader opens it. */
  const opened = new Set<string>();
  let onScreen: { key: string; box: HTMLDetailsElement }[] = [];
  const openAll = el('button', {
    class: 'btn tiny open-all',
    'data-key': 'universities.open',
    onclick: () => {
      const open = !onScreen.every(({ box }) => box.open);
      for (const { box } of onScreen) box.open = open; // `toggle` follows, and keeps the button's words true
    },
  });
  const nameOpenAll = (): void => {
    openAll.textContent = onScreen.length > 0 && onScreen.every(({ box }) => box.open) ? 'Close all' : 'Open all';
  };
  const university = (u: UniversityCourses): HTMLElement => {
    const box = el(
      'details',
      { class: 'university', id: universityAnchor(u.key), open: opened.has(u.key) },
      el('summary', {}, ...nameAndCount(u, u.rows)),
      el(
        'div',
        { class: 'table-scroll' },
        el(
          'table',
          { class: 'course-rules' },
          el('caption', { class: 'visually-hidden' }, `Courses of ${u.university} that the DGS has reviewed`),
          columns(),
          headings(u),
          el('tbody', {}, ...u.rows.map(row)),
        ),
      ),
    ) as HTMLDetailsElement;
    box.addEventListener('toggle', () => {
      if (box.open) opened.add(u.key);
      else opened.delete(u.key);
      nameOpenAll();
      reachScrollers(box);
      notifyEmbedHeight();
    });
    onScreen.push({ key: u.key, box });
    return box;
  };
  // On paper every course is on the sheet.
  let closed: HTMLDetailsElement[] = [];
  whileShown(window, 'beforeprint', () => {
    closed = onScreen.map(({ box }) => box).filter((b) => !b.open);
    for (const b of closed) b.open = true;
  });
  whileShown(window, 'afterprint', () => {
    for (const b of closed) b.open = false;
    closed = [];
  });

  renderList(root, rules, today, view, 'non-nd', go, {
    note: ['A course that is not here has not been reviewed yet; that is not the same as “does not transfer”. Import your transcript in the ', selfCheck(), ', which prepares the review request.'],
    answers: new Set(all.flatMap((r) => [...(ofMscse ? [r.transferableMscse] : []), ...(ofPhd ? [r.transferablePhd] : [])])),
    keyTitle: 'Key to the transfer credit', // “Yes” in the Core knowledge column is another answer
    words: { yes: 'may transfer', approval: () => 'decided for each student', no: 'does not transfer' },
    limits: [...(all.some((r) => (ofMscse && cap(r, 'mscse')) || (ofPhd && cap(r, 'phd'))) ? [outsideCapKey(rules, view)] : []), ...transferLimits(rules, view)],
    guide: [
      ['University', 'each stands under the name its transcript prints.'],
      ['Course', 'a course is its number and its title: the same number under another title is another course.'],
      [{ all: 'MSCSE, Ph.D.', mscse: 'MSCSE', phd: 'Ph.D.' }[view], `whether the course’s credit may transfer to ${view === 'all' ? 'that' : 'the'} degree (§5.2). “Yes” is for every student who meets the conditions of §5.2, within its limits; you still send the credit transfer request, and the Graduate School approves it.`],
      ...(ofPhd ? ([['Core knowledge', `the area of the Ph.D. Qualifying Examination the course satisfies (§4.4.1)${ofMscse ? '; Ph.D. students only' : ''}. A course taken as an undergraduate can satisfy an area although its credit does not transfer. “No” means it satisfies none.`]] as [string, string][]) : []),
    ],
    searchLabel: `Find a course by university, ${ofPhd ? 'number, title or area' : 'number or title'}`,
    placeholder: `University, ${ofPhd ? 'number, title or area' : 'number or title'}`,
    advice: `Check the spelling, or write the university’s name in full, as its transcript prints it; without a search, all ${universities.length} universities are listed. `,
    actions: loaded ? [openAll] : [],
    draw: (words) => {
      onScreen = [];
      if (!loaded) return { count: '', content: notLoaded('courses of other universities') };
      const searching = words.length > 0;
      openAll.classList.toggle('hidden', searching || universities.length === 0);
      if (!searching) {
        const content = el('div', { class: 'universities' }, ...universities.map(university));
        nameOpenAll();
        return { count: `${plural(all.length, 'course')} from ${plural(universities.length, 'university', 'universities')}.`, content };
      }
      const shown = universities.map((u) => ({ u, rows: u.rows.filter((r) => found(words, searchable.get(r)!)) })).filter((x) => x.rows.length > 0);
      const n = shown.reduce((sum, x) => sum + x.rows.length, 0);
      return {
        count: `${n} of ${all.length} courses shown${n > 0 ? `, from ${plural(shown.length, 'university', 'universities')}` : ''}.`,
        content: n === 0 ? null : foundTable(shown),
      };
    },
  });
  landOnHash();
}
