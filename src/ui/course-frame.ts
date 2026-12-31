// What the three pages of course rules share (DGS 2026-12-22): the sheet's codes in
// words, the band with a tab to each list, the notices, the contacts and the footer.
// Moved out of courses-page.ts, bodies unchanged, when its one list became three pages
// (src/ui/course-lists.ts has which course is on which).
import type { NotreDameNow } from '../data/clock.ts';
import { ndDateOnly } from '../data/rules-date.ts';
import type { Counts, RuleCourse, Rules } from '../data/types.ts';
import type { Term } from '../engine/types.ts';
import { termLabel, termOfDate } from '../engine/term.ts';
import { LICENSE_URL, REPO_URL, contactCard, mailto, reportToDgs } from './contacts.ts';
import { type CourseList, type DegreeView, LISTS, LIST_ORDER, countsLabel, outsideBelow60000 } from './course-answers.ts';
import type { courseLists } from './course-lists.ts';
import { degreeSwitch, viewHere } from './degree-view.ts';
import { el } from './dom.ts';
import { isEmbedded, openFullPageLink, postScrollTo } from './embed.ts';
import { handbookLink, rulesDateLine } from './handbook.ts';
import { clockBanner, mastheadTop, semesterLine, titleLine } from './page-band.ts';
import { pageSemester } from './schedule-terms.ts';
import { coursesPageWarnings, pageSheetIssues, sheetWarningText } from './sheet-warnings.ts';
import { sectionRef } from './section-ref.ts';
import { SIBLING_PARAM, allowedHostPage, siblingAnchorAttrs } from './sibling-links.ts';
import { resultStamp, stampLine } from './stamp.ts';

// ---------- labels (sheet codes → words students understand; the answers' own are in course-answers.ts) ----------

// Both reviewers look alike (DGS 2026-12-23; until then blue for the DGS, purple for the ADGS): the words name them.
export const COUNTS_CLASS: Record<Counts, string> = { yes: 'yes', no: 'no', dgs_approval: 'approval', adgs_approval: 'approval' };

export const OFFERED_LABEL: Record<string, string> = {
  fall: 'Fall',
  spring: 'Spring',
  both: 'Fall and spring',
  varies: 'Varies',
};

const countsClass = (c: Counts | undefined): string => (c ? COUNTS_CLASS[c] : 'undecided');
/** The Yes / No / With … approval pill, wherever a credit verdict is shown. */
export const countsPill = (c: Counts | undefined): HTMLElement => el('span', { class: `pill ${countsClass(c)}` }, countsLabel(c));
/** The approvals a list's answers hold, for its key: the pills, and who approves — the
 * named reviewer, or the one there is (in one degree's view, that degree's). */
export function approvalsKey(answers: ReadonlySet<Counts | undefined>): { pills: (HTMLElement | string)[]; reviewer: string } {
  const held = (['dgs_approval', 'adgs_approval'] as const).filter((c) => answers.has(c));
  return { pills: held.flatMap((c, i) => [...(i > 0 ? [' / '] : []), countsPill(c)]), reviewer: held.length === 1 ? (held[0] === 'dgs_approval' ? 'the DGS' : 'the ADGS') : 'the named reviewer' };
}
/** What a course from outside CSE below the 60000 level earns, in the view's words. */
export const NO_CREDIT: Record<DegreeView, string> = {
  all: 'earns no credit toward either degree (§3.2, §4.2)',
  mscse: 'earns no credit toward the MSCSE (§3.2)',
  phd: 'earns no credit toward the Ph.D. (§4.2)',
};
/** An answer, and the credit cap it shares with other courses (“6-credit cap”) beside it. */
export const verdictOf = (c: Counts | undefined, cap: string | undefined): (HTMLElement | string)[] => [countsPill(c), ...(cap ? [' ', el('span', { class: 'cap-note' }, cap)] : [])];

/** Whether a course satisfies an area of the Ph.D. qualifier's core knowledge (§4.4.1):
 * Yes and the area's name, No (`null`), or not yet decided — in the credit answers' own
 * style (DGS 2026-12-23; until then an area's name alone, and a dash for none). */
export const coreAnswer = (area: string | null | undefined): (HTMLElement | string)[] =>
  area ? [countsPill('yes'), ' ', el('span', { class: 'core-area' }, area)] : [countsPill(area === null ? 'no' : undefined)];

/** What a course's own row can tell a reader beyond its columns. The DGS's
 * `notes` are NOT part of it (DGS 2026-09-09): they are the DGS's working
 * notes, and students should not read them. */
// `shownFor`: the term whose rule version the row on screen holds — a
// schedule card shows its own semester's version, so the note names that
// semester, not today's (red-team RT-197, 2026-12-11).
export function versionSentence(rules: Rules, r: RuleCourse, shownFor: Term): string | undefined {
  const versions = rules.courses.get(r.courseId) ?? [];
  if (versions.length <= 1) return undefined;
  return `This course has ${versions.length} rule versions (effective ${versions
    .map((v) => (v.effectiveTerm ? termLabel(v.effectiveTerm) : 'always'))
    .join(', ')}); the one in effect for ${termLabel(shownFor)} is shown. If you took it in another semester, that semester’s rule applies to you.`;
}
export const RETIRED_SENTENCE = 'Retired: no longer offered, still recognized for students who took it.';
/** The same two facts printed IN the row (red-team RT-201, 2026-12-11): the
 * hover card is never seen on a touch screen, and All courses rows have none,
 * so a phone reader was not told that a course's rule changes, or that a
 * retired course still counts for those who took it. Same sentences as the
 * card; the card keeps them too. */
export function rowNotes(rules: Rules, r: RuleCourse, shownFor: Term): HTMLElement[] {
  const notes: HTMLElement[] = [];
  const versions = versionSentence(rules, r, shownFor);
  if (versions) notes.push(el('span', { class: 'row-note' }, versions));
  if (!r.active) notes.push(el('span', { class: 'row-note' }, RETIRED_SENTENCE));
  return notes;
}

/** A heading's § chip, which shows the handbook's text (DGS 2026-10-05). Only the first
 * list has any today; the chip is drawn from here, the file every list loads, so that
 * section-ref.ts stays in the one file all pages share. Drawn from courses-page.ts it
 * became a file of its own: one more request for the self-check and for courses.html. */
export const sectionChip = (section: string, dataKey: string): HTMLElement => sectionRef(section, { className: 'cite', dataKey });

// ---------- what a list leaves on the window ----------

/** Listeners of the list on screen that sit on the window, the document or a media
 * query. Each would hold its whole list — ten thousand elements — for as long as the
 * page is open, one more at every change of tab (as red-team RT-166 found of the
 * self-check's mastheads), and go on acting on a list nobody sees. */
let ofThisList: (() => void)[] = [];
type Listens = { addEventListener?: (type: string, f: (e: Event) => void, opts?: boolean | AddEventListenerOptions) => void; removeEventListener?: (type: string, f: (e: Event) => void, opts?: boolean | EventListenerOptions) => void };
export function whileShown(target: object | undefined, type: string, f: (e: Event) => void, opts?: AddEventListenerOptions): void {
  const t = target as Listens | undefined; // an old browser's media query has neither method
  t?.addEventListener?.(type, f, opts);
  ofThisList.push(() => t?.removeEventListener?.(type, f, opts));
}
/** Before another list is drawn (course-rules.ts). */
export function leaveList(): void {
  for (const off of ofThisList) off();
  ofThisList = [];
}

// ---------- the tabs ----------

/** Goes to another list without loading the page again (course-rules.ts): true when
 * it does, so the link the reader pressed stays put. */
export interface GoToList {
  (list: CourseList, href: string, opts?: { toList?: boolean }): boolean;
  /** The press on a link has begun: a list whose code is not here is fetched now, a
   * tenth of a second before the click. */
  pressed?(list: CourseList): void;
}

/** The address of a list, carrying what the reader is doing there: the search, the
 * degree the page is shown for, and the frame's own two parameters. With a search, the
 * first page opens at its list, which stands below the qualifier cards and the schedule. */
export function listHref(list: CourseList, query: string): string {
  const here = new URLSearchParams(window.location.search);
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  params.set('view', viewHere());
  if (isEmbedded()) params.set('embed', '1');
  const host = here.get(SIBLING_PARAM['self-check'])?.trim();
  if (host && allowedHostPage(host)) params.set(SIBLING_PARAM['self-check'], host);
  const qs = params.toString();
  return `./${LISTS[list].file}${qs ? `?${qs}` : ''}${list === 'cse' && query.trim() ? '#all-courses' : ''}`;
}

/** A link to a list: a real address, so it opens in a new tab as any link does; a
 * plain click changes the list in place. */
export function listLink(list: CourseList, query: string, go: GoToList | undefined, attrs: Record<string, string>, opts?: { toList?: boolean }, ...children: (Node | string)[]): HTMLAnchorElement {
  const a = el('a', { ...attrs, href: listHref(list, query) }, ...children) as HTMLAnchorElement;
  a.addEventListener('pointerdown', (e) => {
    if (e.button === 0) go?.pressed?.(list);
  });
  a.addEventListener('click', (e) => {
    if (plainClick(e) && go?.(list, a.getAttribute('href')!, opts)) e.preventDefault();
  });
  return a;
}
/** A click that would load the page here, not in a new tab or window. */
export const plainClick = (e: MouseEvent): boolean => !(e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);

export interface ListTabs {
  nav: HTMLElement;
  /** Show what `query` finds in each list, and carry it in the tabs' addresses. */
  show(query: string): void;
}

/** One tab a list, on the bar's upper edge, each with its number of courses — or,
 * while a search is on, how many of them it finds, so a course that is on another
 * list is not taken for one the DGS has not ruled on. */
export function listTabs(here: CourseList, count: ReturnType<typeof courseLists>['count'], go: GoToList | undefined): ListTabs {
  const parts = LIST_ORDER.map((list) => {
    const n = el('span', { class: 'tab-count' });
    const words: (Node | string)[] = [LISTS[list].name.replace(/ courses$/, ''), el('span', { class: 'tab-word' }, ' courses'), ' ', n];
    const tab = list === here ? el('span', { class: 'list-tab', 'aria-current': 'page', tabindex: '-1', 'data-key': 'list.here' }, ...words) : listLink(list, '', go, { class: 'list-tab', 'data-key': `list.${list}` }, undefined, ...words);
    return { list, n, tab };
  });
  const show = (query: string): void => {
    const counts = count(query);
    const searching = query.trim() !== '';
    for (const { list, n, tab } of parts) {
      const c = counts[list];
      n.replaceChildren(c === undefined ? '–' : String(c), el('span', { class: 'visually-hidden' }, c === undefined ? ' not loaded' : searching ? ' found' : ' listed'));
      tab.classList.toggle('none-found', searching && c === 0);
      if (tab instanceof HTMLAnchorElement) tab.setAttribute('href', listHref(list, query));
    }
  };
  show('');
  return { nav: el('nav', { class: 'list-tabs', 'aria-label': 'Course lists' }, ...parts.map((p) => p.tab)), show };
}

/** Where else a search finds something: each of those lists, with the search. */
function elsewhere(here: CourseList, query: string, count: ReturnType<typeof courseLists>['count'], go: GoToList | undefined): { lead: string; words: string; links: (Node | string)[] } {
  const counts = query.trim() === '' ? undefined : count(query);
  const others = LIST_ORDER.filter((l) => l !== here && (counts?.[l] ?? 0) > 0);
  const words = (l: CourseList): string => `${counts![l]} in ${LISTS[l].name}`;
  return { lead: `Found on ${others.length > 1 ? 'other lists' : 'another list'}: `, words: others.map(words).join(' · '), links: others.flatMap((l, i) => [...(i > 0 ? [' · '] : []), listLink(l, query, go, { 'data-key': `also.${l}` }, { toList: true }, words(l))]) };
}
/** What a search finds on the other lists, on a line under the count: “Also found: 2 in
 * Non-ND courses.” When this list has nothing, the box in its place has the links
 * (nothingFound), and the line says it to a screen reader alone. */
export function showAlsoFound(line: HTMLElement, empty: boolean, ...search: Parameters<typeof elsewhere>): void {
  const { lead, words, links } = elsewhere(...search);
  line.classList.toggle('visually-hidden', empty);
  line.replaceChildren(...(links.length === 0 ? [] : empty ? [`${lead}${words}.`] : ['Also found: ', ...links, '.']));
}
/** For the box a search leaves when it finds nothing on this list: where the course is,
 * if another list has it; else what its absence means. A course the DGS has not ruled on
 * must not read as one that does not count, nor a course that can never count as one that
 * waits for a review. `advice`: how this list's search is best asked. */
export function nothingFound(rules: Rules, advice: string, ...search: Parameters<typeof elsewhere>): (Node | string)[] {
  const [here, query] = search;
  const { lead, links } = elsewhere(...search);
  if (links.length > 0) return [lead, ...links, '.'];
  if (here !== 'non-nd' && outsideBelow60000(query)) return [`A course from outside CSE below the 60000 level ${NO_CREDIT[viewHere()]}.`];
  // A search has not looked where the sheet's tab did not load.
  const missed = ([['noncse', 'Notre Dame courses outside CSE'], ['external', 'The courses of other universities']] as const).filter(([tab]) => rules.tabsNotLoaded?.includes(tab)).map(([, which]) => `${which} could not be loaded just now, so they were not searched. `);
  return [advice, ...missed, 'A course that is on none of the three lists has not been reviewed yet; that is not the same as “does not count”, and the degree simulation tool prepares the review request.'];
}

// ---------- the frame ----------

export interface CourseFrame {
  /** Without tabs: the page that asks for the degree. */
  masthead(tabs?: ListTabs, bar?: HTMLElement | null): HTMLElement;
  notices(): HTMLElement[];
  /** The contact card's place at the end of <main>: a narrow window, or a frame. */
  contactsAtEnd: HTMLElement;
  footer(): HTMLElement;
  issues: ReturnType<typeof pageSheetIssues>;
}

/** `view`: the degree the page is shown for; none while the page asks for it. */
export function courseFrame(rules: Rules, today: NotreDameNow, wrongClock: string, view?: DegreeView): CourseFrame {
  const todayIso = today.iso; // Notre Dame's date, settled on the loading card (2026-09-07)
  const currentTerm = termOfDate(todayIso);
  /** The sheet's issues and, beside them, a last_offered too late to be true
   * (DGS 2026-11-08: "show a warning on the webpage") and a course whose rows
   * disagree on its schedule (Q16, 2026-12-11) — dated by today. */
  const pageIssues = pageSheetIssues(rules, currentTerm);
  /** The semester the lists are for, named beside the title of all three pages
   * (DGS 2026-12-26). In a frame the title is the host page's: the line heads
   * the notices instead. */
  const semester = pageSemester(rules, todayIso);
  const thisSemester = (): HTMLElement => semesterLine(semester.coming ? 'Coming semester' : 'Current semester', semester.term);

  // The contact card lives in one of two places by width (trim review P-21).
  // Two empty hosts and one node moved between them, so there is only ever one
  // card in the document and no duplicate ids or headings.
  const contactHost = el('div', { class: 'contact-host' });
  const mainContactHost = el('div', { class: 'contact-host' });
  const contactNode = contactCard();
  // Moved only when its host changes: re-inserting the card drops keyboard
  // focus from a link inside it (which every print did, review 2026-10-10).
  const placeContact = (wide: boolean): void => {
    const host = wide ? contactHost : mainContactHost;
    if (contactNode.parentElement !== host) host.append(contactNode);
  };
  const wideEnough = typeof window.matchMedia === 'function' ? window.matchMedia('(min-width: 900px)') : undefined;
  placeContact(wideEnough ? wideEnough.matches : true);
  // While printing the card stays where the screen had it (cross-browser
  // review, 2026-10-10): Chrome lays a printout out at the paper's width and
  // fired this change mid-print, so the card moved after the pages were laid
  // out — a blank last sheet on landscape paper from a narrow window.
  let printingNow = false;
  whileShown(wideEnough, 'change', (ev) => {
    if (!printingNow) placeContact((ev as MediaQueryListEvent).matches);
  });
  whileShown(window, 'beforeprint', () => {
    printingNow = true;
  });
  whileShown(window, 'afterprint', () => {
    printingNow = false;
    placeContact(wideEnough ? wideEnough.matches : true);
  });
  function masthead(tabs?: ListTabs, bar?: HTMLElement | null): HTMLElement {
    // Embedded, the host page already carries the ND masthead and its own
    // heading, so ours would be the second of each on one screen: the gold
    // eyebrow goes, and the <h1> stays for screen readers and the document
    // outline but is taken out of the visual page (DGS 2026-09-16). The
    // "Who to contact" card moves to the end of the page — see the assembly
    // below — because a right-hand column has nowhere to sit in a ~700 px frame.
    const embed = isEmbedded();
    return el(
      'header',
      { class: 'masthead' },
      // The band the self-check page has too (DGS 2026-12-22, page-band.ts):
      // the department, the two pages as tabs, the title and the contacts.
      el(
        'div',
        { class: 'masthead-band' },
        mastheadTop('course-rules'),
        el(
          'div',
          { class: 'masthead-body' },
          el(
            'div',
            { class: 'masthead-main' },
            titleLine('Graduate Course Rules', thisSemester()),
            view && !embed ? degreeSwitch(view) : null,
            // Embedded, the WordPress page carries its own introduction: none of
            // the masthead text is shown (DGS 2026-09-16, "get rid of the texts at
            // the top"); the contact card and the dated line live in the footer. The page
            // that asks for the degree has none either: the question is what it is for,
            // and on a phone both answers are in the first window.
            ...(embed || !view
              ? []
              : [
                  el(
                    'p',
                    { class: 'sub' },
                    // "Official course rules", "These mappings" and "these same rules"
                    // were three names for one thing (trim review P-9, 2026-09-18).
                    el('strong', {}, 'Official course rules. '),
                    'The Graduate Studies Committee and the DGS set them under the ',
                    handbookLink(),
                    // Who does what (policy review 2026-10-03, P1-page-text-ui-10, DGS: apply
                    // the suggested fix; it replaces the 2026-09-01 wording that named the
                    // Grad Admin as a decider): the DGS decides, the Grad Admin processes.
                    `; ${{ phd: 'the DGS', mscse: 'the ADGS', all: 'the DGS (the ADGS for MSCSE students)' }[view]} uses them to decide whether your courses satisfy the degree requirements, and the Grad Admin processes what is decided. The `,
                    el('a', siblingAnchorAttrs('self-check', window.location.search, isEmbedded()), 'degree simulation tool'),
                    ' applies them to your coursework.',
                  ),
                  el('p', { class: 'effective' }, rulesDateLine(rules, termLabel(semester.term), todayIso)),
                  // A sheet warning the DGS asked the pages to show (SheetIssue
                  // `onPage`; DGS 2026-10-12: a university listed twice).
                  ...sheetWarnings('masthead'),
                ]),
          ),
          // On a narrow screen this card is not a right-hand column, it is 250 px
          // of names and addresses between the introduction and the first heading:
          // at 390 px the first screen held no course and no control (trim review
          // P-21, 2026-09-18). Above 900 px it stays where it was, at no vertical
          // cost. The node is moved on a width change rather than placed once, so
          // a rotated tablet or a dragged window is not frozen in the other
          // layout. (In embed mode it has been at the end since 2026-09-16.)
          embed ? null : contactHost,
        ),
      ),
      // One tab a list, then the page's own bar (DGS 2026-12-22).
      tabs?.nav,
      bar,
    );
  }

  /** A sheet warning the DGS asked the pages to show (SheetIssue `onPage`;
   * DGS 2026-10-12: a university listed twice; 2026-10-13: a Courses row):
   * under the rules-date line, and — the embedded page has no masthead — at
   * the head of the notices (round 5, item 17; DGS 2026-10-14). */
  function sheetWarnings(place: 'masthead' | 'notices'): HTMLElement[] {
    return coursesPageWarnings(pageIssues, isEmbedded())[place].map((i) => el('p', { class: 'issue warning sheet-warning', 'data-key': `sheet-warning.${i.tab}.${i.row ?? ''}` }, sheetWarningText(i)));
  }

  function notices(): HTMLElement[] {
    const out: HTMLElement[] = [
      ...(isEmbedded() ? [thisSemester(), ...(view ? [degreeSwitch(view)] : [])] : []),
      ...sheetWarnings('notices'),
      // Two sentences, at the DGS's request (2026-09-18): the caveats about
      // Pending rows, "typically offered" and the retired switch were cut —
      // each of those is explained where it appears (the legend's own entries,
      // the Pending pill, the empty-table text), and the banner is what a
      // reader meets first.
      el(
        'div',
        { class: 'banner official', role: 'note' },
        'Where this page and the handbook disagree, the handbook and the DGS decide.',
        ...reportToDgs(' Corrections and questions — please email'),
      ),
    ];
    if (rules.source === 'snapshot') {
      out.push(
        el(
          'div',
          { class: 'banner snapshot' },
          // Notre Dame's calendar date, the same spelling the loading card's
          // button and the masthead use — it was the UTC slice here (R-22).
          `You chose to continue with the copy of the rules saved on ${ndDateOnly(rules.syncedAt)} because the live spreadsheet could not be loaded — recent DGS edits may be missing. Reload the page to try the live spreadsheet again.`,
        ),
      );
    }
    // Every date on this page — the semester the cards name, the tags, "up-to-date
    // as of" — is computed from one instant. The loading card says where that
    // instant came from and is then wiped by the render, so a page built on a
    // wrong device clock looked exactly like a correct one (review R-6,
    // 2026-09-18). The banner appears only in the fallback cases.
    const clock = clockBanner(today, todayIso, wrongClock);
    if (clock) out.push(clock);
    return out;
  }

  function footer(): HTMLElement {
    // Embedded, the masthead's own source line already says where the data come
    // from, and the host page carries the department's footer — so only the
    // licence stays, under the way out of the frame. The licence is not
    // optional chrome: it is the University's notice and travels with the page
    // wherever the page goes (CLAUDE.md, "dual-licensed").
    const embed = isEmbedded();
    return el(
      'footer',
      { class: 'legal' },
      embed
        ? el('div', { class: 'embed-exit-line' }, openFullPageLink('Open the full course-rules page'), ' — the same list outside this page.')
        : null,
      // (The footer's "Source." paragraph went on 2026-09-18, trim review P-1 and
      // P-12. Its last sentence was the opening banner's first, word for word,
      // and the rest was the masthead's own source line again — the spreadsheet
      // named, linked and marked faculty-only, and the handbook linked. Both are
      // still on the page, above. The self-check page's footer is untouched:
      // `sheetSourceNote` is shared and still called there.)
      el(
        'div',
        { class: 'legal-license' },
        el('strong', {}, 'License. '),
        '© 2026 University of Notre Dame du Lac. Free for non-commercial (academic and research) use; commercial use requires a license from Notre Dame’s IDEA Center (',
        mailto('softwarelicensing@nd.edu'),
        '). Full terms: ',
        el('a', { href: LICENSE_URL, target: '_blank', rel: 'noopener noreferrer' }, 'LICENSE.md'),
        ' · source: ',
        el('a', { href: REPO_URL, target: '_blank', rel: 'noopener noreferrer' }, 'GitHub'),
        // (The DGS's address was here a third time — the banner and the contact
        // card both carry it, in both modes. Trim review P-34, 2026-09-18.)
        '.',
      ),
      // Which rules, handbook and build this page shows (DGS 2026-10-11, item
      // 8) — the self-check page's "Checked with" line; embedded too, since a
      // reader reporting a wrong row from the frame needs it most.
      el('p', { class: 'legal-stamp' }, `Version: ${stampLine(resultStamp(rules))}.`),
    );
  }

  return { masthead, notices, contactsAtEnd: isEmbedded() ? contactCard() : mainContactHost, footer, issues: pageIssues };
}

/** Land on the row or section the address names — a link an advisor sent
 * (#university-of-houston, #MATH-60210) is resolved by the browser while this page is
 * still the loading card, so by the time the row exists the fragment has been
 * forgotten (review B-7, 2026-09-18; courses-page.ts has its own, with its filters). */
export function landOnHash(): void {
  let id = window.location.hash.slice(1);
  try {
    id = decodeURIComponent(id);
  } catch {
    /* as written */
  }
  const target = id ? document.getElementById(id) : null;
  if (!target) return;
  for (let d = target.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true;
  if (isEmbedded()) postScrollTo(target); // the frame cannot scroll itself
  else target.scrollIntoView({ block: 'start' });
  target.classList.add('deep-linked');
  whileShown(window, 'hashchange', () => target.classList.remove('deep-linked'), { once: true });
}
