// The page frame of the self-check (index.html): the masthead, the two notice
// strips, the saved-copy banner, the sheet-diagnostics box and the footer.
// Moved out of src/ui/app.ts on 2026-10-22 (blue-team review 2026-10-17, W11)
// with their bodies unchanged: none of them reads the mutable record or calls
// update/render/persist — each takes the values and prebuilt nodes it draws
// (the handoff's 2026-09-20 rule: passed per call, never captured). The tools
// row's six controls are built in app.ts, where their closures live, and
// arrive here as nodes.
import type { NotreDameNow } from '../data/clock.ts';
import type { Rules, SheetIssue } from '../data/types.ts';
import { ndDateOnly } from '../data/rules-date.ts';
import { clockNotice } from './clock-notice.ts';
import { termLabel, termOfDate } from '../engine/term.ts';
import type { Program } from '../engine/types.ts';
import { LICENSE_URL, REPO_URL, mailto, reportToDgs } from './contacts.ts';
import { brandLockup } from './brand.ts';
import { el } from './dom.ts';
import { isEmbedded, openFullPageLink } from './embed.ts';
import { BETA_NOTICE, BETA_SCOPE_NOTICE, RULES_ACCURACY_NOTICE, handbookLink, rulesDateLine } from './handbook.ts';
import { sheetSourceLine, sheetSourceNote } from './sheet-source.ts';
import { diagnosticsContent, tabsNotLoadedNotice } from './sheet-warnings.ts';
import { type SiblingPage, siblingAnchorAttrs } from './sibling-links.ts';
import { type ResultStamp, checkedWithLine } from './stamp.ts';
import { themeToggle } from './theme.ts';

/** What the masthead draws: values, the contact card's host node, the
 * Simulation chip (null outside the mode) and the tools row's controls. */
export interface MastheadArgs {
  program: Program;
  rules: Rules;
  /** The real date at Notre Dame — the rules' date is a fact about the sheet, real even in simulation mode (D5). */
  realTodayIso: string;
  /** The Who-to-contact card's desk-width host (app.ts builds and fills it). */
  contactHost: HTMLElement;
  simulationChip: HTMLElement | null;
  /** Save to a file, Load a file, Print, the advisor summary, Simulate / Exit, Reset — in that order (app.ts mastheadTools). */
  tools: HTMLElement[];
  /** The line for a student whose record is at the old address (moved-note.ts), or null. */
  movedNote: HTMLElement | null;
}

// ---------- masthead ----------

export function masthead({ program, rules, realTodayIso, contactHost, simulationChip, tools, movedNote }: MastheadArgs): HTMLElement {
  // The two program buttons expose their pressed state (item 5): a screen
  // reader says "M.S. in CSE §3, toggle button, pressed".
  // The program tabs are gone (DGS 2026-09-22): the degree is chosen in the
  // opening dialog, and Reset brings that dialog back.
  // Embedded (?embed=1), the host page already carries the ND masthead and
  // its own heading: the gold eyebrow goes and the <h1> stays only for screen
  // readers and the document outline (DGS 2026-09-16, same treatment as the
  // course-rules page). Everything else — the tabs, the tools, the notices,
  // the whole FERPA footer — stays exactly as it is.
  const embed = isEmbedded();
  return el(
    'header',
    { class: 'masthead' },
    // The band across the top of both pages (DGS 2026-12-22): cse.nd.edu's
    // own — navy under a gold rule — with the department, the two pages as
    // tabs, the title and the contacts in it. In a frame it is only a wrapper:
    // no ground, no name (style-base.css, html.embed).
    el(
      'div',
      { class: 'masthead-band' },
      mastheadTop('self-check', program),
      el(
        'div',
        { class: 'masthead-body' },
        el(
          'div',
          { class: 'masthead-main' },
          el('h1', embed ? { tabindex: '-1', class: 'visually-hidden' } : { tabindex: '-1' }, 'Graduate Degree Requirement Simulation Tool'),
          // Embedded, the WordPress page carries its own introduction: none of
          // the masthead text is shown (DGS 2026-09-16, "get rid of the texts at
          // the top"). The storage warning below stays — it is a safety note.
          ...(embed
            ? []
            : [
                el(
                  'p',
                  { class: 'sub' },
                  // No "enter your coursework" above the card that imports it
                  // (trim review 2026-09-18, P-25). The sentence that led to the
                  // course rules page is the band's tab now (DGS 2026-12-22).
                  'See where you stand, requirement by requirement, against the ',
                  handbookLink(),
                  '.',
                ),
                // Which document a section is from, once (DGS 2026-10-03). On a
                // phone the report's "Terms used here" carries it alone, as in the
                // frame (DGS 2026-12-22; style-base.css hides this line there).
                el('p', { class: 'sub-note' }, 'Every check cites its section: CSE § is that handbook; Academic Code § and DGS Handbook § are the Graduate School’s.'),
                el('p', { class: 'effective' }, rulesDateLine(rules, termLabel(termOfDate(realTodayIso)), realTodayIso)), // the rules' date is a fact about the sheet: real even in simulation mode (D5)
                // The rules spreadsheet, linked with its faculty-only note (DGS, 2026-09-04).
                sheetSourceLine(),
              ]),
          // Framed, this tool is saving into the FRAME's storage, which is not the
          // same store as the tool opened on its own — and Safari blocks it for an
          // embedded page outright. The work is never lost (the file save always
          // works), but the student has to be told where it is going before they
          // spend an hour on it (DGS 2026-09-16).
          embed
            ? el(
                'p',
                { class: 'banner embed-storage', role: 'note' },
                // 55 words → 30 (embed review 2026-09-19): the fact, the risk,
                // the two ways out — the first thing on the page has to be short.
                el('strong', {}, 'This is the tool inside another page. '),
                'Your entries may not be here when you come back (Safari saves nothing for an embedded page). Use ',
                el('strong', {}, '“Save to a file”'), // the button's label since 2026-09-03 (trim review 2026-09-18, P-62)
                ', or ',
                openFullPageLink('open the full page'),
                '.',
              )
            : null,
        ),
        // The Who-to-contact card's desk-width host (DGS 2026-09-30) — the
        // band's right-hand column, as on the course rules page. Below
        // 900 px and in the frame the card is at the end of the page instead
        // (B1 of 2026-09-18 kept for those).
        embed ? null : contactHost,
      ),
    ),
    // The white bar on the band's lower edge: the program, then the tools.
    el(
      'div',
      { class: 'masthead-tools' },
      el('span', { class: 'program-name-wrap' }, el('span', { class: 'program-name' }, program === 'mscse' ? 'M.S. in CSE (Handbook §3)' : 'Ph.D. (Handbook §4)'), simulationChip),
      // The tools row — Save to a file, Load a file, Print, the advisor
      // summary, Simulate / Exit, Reset — built in app.ts (mastheadTools),
      // where the record and the simulation state live.
      el('div', { class: 'tools' }, ...tools),
    ),
    movedNote,
  );
}

/** The band's first line, the same on both pages (DGS 2026-12-22): the
 * department, the two pages as tabs — the one you are on marked, the other a
 * link — and the Auto · Light · Dark switch (night mode, DGS 2026-10-04 —
 * src/ui/theme.ts). In a frame the switch is alone on it: the host page has a
 * name and a menu of its own. The course-rules tab opens on this student's
 * degree view, as the sentence it replaced did (blue-team review 2026-10-17, U29). */
export function mastheadTop(page: SiblingPage, program?: Program): HTMLElement {
  const embed = isEmbedded();
  const tab = (to: SiblingPage, label: string): HTMLElement =>
    to === page
      ? el('span', { class: 'site-tab', 'aria-current': 'page' }, label)
      : el('a', { class: 'site-tab', ...siblingAnchorAttrs(to, window.location.search, embed, to === 'course-rules' && program ? { view: program } : undefined) }, label);
  return el(
    'div',
    { class: 'masthead-top' },
    embed ? null : brandLockup({ linked: true }),
    embed ? null : el('nav', { class: 'site-nav', 'aria-label': 'Pages' }, tab('self-check', 'Degree self-check'), tab('course-rules', 'Course rules')),
    themeToggle(),
  );
}

/** Two slim strips (DGS 2026-09-19): red for the alpha status, green for
 * privacy — the alpha line and the privacy line, each ONE sentence above
 * the fold (blue-team B1, 2026-09-18 — the first control must stay on the
 * first screen), each with a "Details" expander that holds the full
 * DGS-worded paragraph unchanged; both paragraphs are also in the footer
 * and the copied summary. The privacy strip keeps its place right under
 * the alpha text (DGS placement, 2026-09-03). They were one strip from the
 * usability review (2026-09-05, item 8 — two stacked banners folded into
 * one) until the split. */
export function noticeStrip(program: Program): HTMLElement {
  const alphaDetails = el(
    'details',
    { class: 'notice-details', 'data-key': 'notice.details' },
    el('summary', {}, 'Details'),
    el(
      'p',
      { class: 'notice-full beta' },
      el('strong', {}, 'Alpha version under testing. '),
      BETA_NOTICE,
      ' ',
      // The link parenthetical folds into the bold sentence here (trim
      // review 2026-09-18, P-39); the constant keeps its period for the
      // footer and the copied summary, which render in their own order.
      el('strong', {}, RULES_ACCURACY_NOTICE.replace(/\.$/, '')),
      ' (see the ',
      el('a', siblingAnchorAttrs('course-rules', window.location.search, isEmbedded(), { view: program }), 'course rules page'), // the student's degree view (U29)
      '). ',
      BETA_SCOPE_NOTICE,
      ...reportToDgs(' Error reports, suggestions, and feedback are all welcome — please email'),
    ),
  );
  const privacyDetails = el(
    'details',
    { class: 'notice-details', 'data-key': 'privacy.details' },
    el('summary', {}, 'Details'),
    el(
      'p',
      { class: 'notice-full privacy' },
      el('strong', {}, 'Private by design. '),
      // The DGS's 2026-09-03 sentences plus the OCR clause, closing with the
      // approved W-P1 sentence (2026-09-18) that the save card and footer
      // also use. The five-request tally that used to follow was the
      // measurement behind W-P1 (see PRIVACY_LINE in handbook.ts), not the
      // claim (trim review 2026-09-18, P-7).
      'Everything you enter — and any transcript PDF you import, including the optional text recognition (OCR) of a scanned one — is processed and stored in this browser only. Nothing you enter is uploaded, transmitted, or stored anywhere else. The page itself loads from GitHub and reads the course rules from Google Sheets, so those two services see that someone opened the page; they never see what you enter.',
    ),
  );
  return el(
    'div',
    { class: 'notice-strips' },
    // The notice names the decider for THIS tab (ADGS on the MSCSE tab, DGS
    // on the Ph.D. tab — DGS 2026-09-15) by the same rewrite as the rest of
    // the page; the feedback address is the DGS's own and is kept as is.
    el(
      'div',
      { class: 'banner beta notice-strip', role: 'note' },
      // The same line on both tabs, with no exception (DGS 2026-11-05).
      el('p', { class: 'notice-line' }, el('strong', {}, 'Alpha — under testing. '), 'Informational only; the DGS decides.'),
      alphaDetails,
    ),
    el(
      'div',
      { class: 'banner privacy notice-strip', role: 'note' },
      el('p', { class: 'notice-line' }, el('strong', {}, 'Private by design — FERPA. '), 'Your coursework never leaves this browser.'),
      privacyDetails,
    ),
  );
}

/** The lasting "Today's date came from this device" notice (review R-6;
 * red-team RT-024): null when the date is Notre Dame's own. */
export function clockBanner(today: Pick<NotreDameNow, 'source' | 'zoneOk'>, isoDay: string, wrongToo: string): HTMLElement | null {
  const notice = clockNotice(today, isoDay, wrongToo);
  return notice ? el('div', { class: 'banner clock', role: 'note' }, el('strong', {}, notice.lead), notice.text) : null;
}

/** Part of the rules did not load this time (red-team RT-074). */
export function tabsNotLoadedBanner(rules: Pick<Rules, 'tabsNotLoaded'>): HTMLElement | null {
  const notice = tabsNotLoadedNotice(rules);
  return notice ? el('div', { class: 'banner tabs-not-loaded', role: 'note', 'data-key': 'rules.tabsNotLoaded' }, el('strong', {}, notice.lead), ' ', notice.text) : null;
}

export function snapshotBanner(syncedAt: string): HTMLElement {
  // Notre Dame's day, as the loading card's button and the masthead name it — the
  // UTC slice printed the next day for a copy synced in ND's evening (red-team
  // RT-171; review R-22 had fixed the other places). The DGS's edits stay the
  // DGS's on the MSCSE tab (RT-140).
  const date = ndDateOnly(syncedAt);
  return el(
    'div',
    { class: 'banner' },
    `You chose to continue with the copy of the rules saved on ${date} because the live spreadsheet could not be loaded — `,
    el('span', { 'data-keep-dgs': '' }, 'recent DGS edits may be missing'),
    '. Reload the page to try the live spreadsheet again.',
  );
}

// ---------- diagnostics ----------

export function diagnosticsCard(issues: readonly SheetIssue[]): HTMLElement | null {
  // Students see this only when the sheet has ERRORS (usability review
  // 2026-09-05, item 19); warnings alone are the DGS's business and are
  // printed by `npm run sync-sheet` — except those marked `onPage` (DGS
  // 2026-10-12: a row listed twice), which the box shows on their own
  // (src/ui/sheet-warnings.ts).
  const content = diagnosticsContent(issues);
  if (!content) return null;
  const details = el('details', { class: 'card diagnostics', 'data-key': 'diagnostics' });
  // The sheet is the DGS's to fix on either tab: the heading keeps "DGS"
  // through the MSCSE tab's rewrite; the messages below, some of which name
  // the decider, do not (round 5, item 18; DGS 2026-10-14).
  details.append(el('summary', { 'data-keep-dgs': '' }, content.summary));
  for (const i of content.issues) {
    details.append(el('div', { class: `issue ${i.severity}` }, `[${i.severity}] ${i.message}`));
  }
  return details;
}

// ---------- footer ----------

/** The footer: `contactHost` is the contact card's narrow-width and embed
 * host node (app.ts builds and fills it), `stamp` the result stamp. */
export function footer({ program, stamp, contactHost }: { program: Program; stamp: ResultStamp; contactHost: HTMLElement }): HTMLElement {
  return el(
    'footer',
    { class: 'legal' },
    // The card's narrow-width and embed host (the desk host is in the
    // masthead) — first in the footer, not after the license (UI review,
    // 2026-10-08: on a phone the contacts were the last thing on the page).
    contactHost,
    // Five distinct things in one grey block of ~1,900 characters
    // (blue-team B9, 2026-09-18): scope, the alpha warning, where the rules
    // come from, privacy, and the licence. Each now has a heading, and the
    // two longest are disclosures — closed, the footer is five short lines.
    el(
      'div',
      { class: 'legal-scope' },
      el('h2', { class: 'legal-head' }, 'This is a self-check, not an official audit'),
      // Brought up to date on 2026-10-04 (DGS: "Not only CSE Grad Studies
      // Handbook was used. For GS academic code and DGS handbook, links are
      // not necessary"): the policy-compliance review added the Graduate
      // School's rules, and the facts the page now routes to the DGS.
      program === 'mscse' ? 'It applies Section 3 of the ' : 'It applies Section 4 of the ',
      handbookLink(),
      // Who decides and who processes is on the Grad Admin card, in the
      // glossary and in the contact card right below; the footer keeps its
      // one imperative (trim review 2026-09-18, P-21).
      // Shortened 2026-10-07 (DGS: "see any texts can be shortened without
      // losing its meaning"): the same four points — the sources, what is
      // sent to the DGS, approximate deadlines, confirm before relying.
      ' and the Graduate School’s Academic Code, DGS Handbook and 4+1 guidance. What this page cannot see — sign-offs, recommendations, Graduate School approvals and extensions, and facts you state yourself — goes to the DGS rather than being decided here. Deadlines are by semester and approximate; the Graduate School calendar sets the exact dates. ',
      // The same on both tabs, with no exception (DGS 2026-11-05; the Ph.D.
      // tab's along-the-way clause of 2026-10-11, P4-text-4, is gone).
      'Confirm with the DGS before you rely on this self-check.',
    ),
    // No alpha paragraph in the footer (DGS 2026-09-19, trim proposal P-3):
    // it was word for word the red strip's Details at the top of the page.
    // What the rules spreadsheet is and who can open it (DGS, 2026-09-04).
    el(
      'details',
      { class: 'legal-source', 'data-key': 'legal.source' },
      el('summary', {}, el('h2', { class: 'legal-head' }, 'Where the rules come from')),
      ...sheetSourceNote('app', siblingAnchorAttrs('course-rules', window.location.search, isEmbedded(), { view: program })),
    ),
    el(
      'div',
      { class: 'legal-privacy' },
      // One word (trim review 2026-09-18, P-56): the heading is inline and
      // ran straight into the sentence below, which says the claim itself.
      el('h2', { class: 'legal-head' }, 'Privacy'),
      // W-P1 (DGS 2026-09-18). The middle two sentences are his approved
      // wording verbatim; the FERPA sentence stays, as he asked.
      'Your coursework never leaves this browser: everything you enter — and any transcript PDF you import — is processed here and saved only on this computer. The page itself loads from GitHub and reads the course rules from Google Sheets, so those two services see that someone opened the page; they never see what you enter. Your FERPA-protected education records remain under your control.',
    ),
    el(
      'div',
      { class: 'legal-license' },
      el('h2', { class: 'legal-head' }, 'License'),
      '© 2026 University of Notre Dame du Lac. Free for non-commercial (academic and research) use; commercial use requires a license from Notre Dame\'s IDEA Center (',
      mailto('softwarelicensing@nd.edu'),
      '). Full terms: ',
      el('a', { href: LICENSE_URL, target: '_blank', rel: 'noopener noreferrer' }, 'LICENSE.md'),
      ' · source: ',
      el('a', { href: REPO_URL, target: '_blank', rel: 'noopener noreferrer' }, 'GitHub'),
      '.',
    ),
    // What this page's results were checked with (DGS 2026-10-11, item 8):
    // the same line the print header, the emails and the saved file carry.
    el('p', { class: 'legal-stamp' }, checkedWithLine(stamp)),
    // Embedded, the way out of the frame — and, with the contact card moved
    // off the top, the place the contacts now live (DGS 2026-09-16).
    isEmbedded() ? el('div', { class: 'embed-exit-line' }, openFullPageLink('Open the full self-check page'), ' — the same tool in its own window.') : null,
  );
}

