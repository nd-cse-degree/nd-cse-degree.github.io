// The loading card shown while the course rules come from the sheet (DGS
// choice 2026-09-01, "Option A"): a step list that ticks as each tab arrives
// (and says when a stalled request is being asked again), a bar against the
// ~30-second budget and an elapsed counter. When the load fails the same card
// explains why and suggests RELOADING first; the copy saved in the app is
// offered as a second choice and is never shown automatically.
import { deviceNow, notreDameNow, type NotreDameNow } from '../data/clock.ts';
import { RulesLoadError, TAB_LABELS, loadLiveRules, rulesFromSnapshot, siteAnswer, snapshotSavedOn, type LoadProgress, type TabName } from '../data/load.ts';
import type { Rules } from '../data/types.ts';
import { DGS, mailto } from './contacts.ts';
import { clear, el } from './dom.ts';
import { failureAdvice } from './load-advice.ts';
import { BUDGET_S, type StepName } from './loading-card.ts';

/** What the loading card establishes before the page renders: the rules, and
 * the date the whole self-check runs against (DGS 2026-09-07). */
export interface LoadedStart {
  rules: Rules;
  today: NotreDameNow;
}

/** Take over the loading card in `root` (the page's own HTML holds it,
 * src/ui/loading-card.ts), load the rules, and resolve with them and with
 * today's date at Notre Dame: the live rules, or the saved copy if the student
 * chooses it after a failure.
 * The caller clears `root` and renders the page when this resolves. */
export function loadRulesWithCard(root: HTMLElement, nowIso: string): Promise<LoadedStart> {
  return new Promise((resolve) => {
    const card = root.querySelector<HTMLElement>('.load-card')!;
    const part = (selector: string, of: HTMLElement = card): HTMLElement => of.querySelector<HTMLElement>(selector)!;
    card.classList.remove('first'); // the script is here: the web typefaces may download now (style-base.css)
    const title = part('.load-head strong');
    const subtitle = part('.load-sub');
    const headSpin = part('.load-head .spin');
    const bar = part('.load-bar');
    const barFill = part('i', bar);
    const elapsedNum = part('.elapsed span');

    type Step = { li: HTMLElement; dot: HTMLElement; detail: HTMLElement };
    const found: Partial<Record<StepName, Step>> = {};
    for (const li of card.querySelectorAll<HTMLElement>('[data-step]')) found[li.dataset.step as StepName] = { li, dot: part('.dot', li), detail: part('.detail', li) };
    const { clock, connect, check, ...tabSteps } = found as { clock: Step; connect: Step; check: Step } & Partial<Record<TabName, Step>>;
    const steps = { clock, connect, check };
    const setStep = (s: Step, state: 'pending' | 'active' | 'done' | 'failed', detail?: string) => {
      s.li.className = state;
      clear(s.dot);
      if (state === 'active') s.dot.append(el('span', { class: 'spin sm', 'aria-hidden': 'true' }));
      if (state === 'done') s.dot.textContent = '✓';
      if (state === 'failed') s.dot.textContent = '!';
      if (detail !== undefined) s.detail.textContent = detail;
    };

    // The date the whole self-check runs against (DGS 2026-09-07). Read from
    // the server this page was served by — same origin, no student data, no
    // third party — and shown in Notre Dame's own time zone, so a student
    // abroad or with a wrong device clock still gets Notre Dame's calendar.
    // The device clock is the fallback, and the card says when it was used.
    let today: NotreDameNow = deviceNow();
    const clockReady = notreDameNow(siteAnswer())
      .then((t) => {
        today = t;
      })
      .catch(() => undefined)
      .then(() => {
        const caveat = !today.zoneOk
          ? ' — this browser does not know Notre Dame’s time zone, so this device’s calendar was used'
          : today.source === 'device'
            ? ' — from this device’s clock; this site’s own server did not answer'
            : '';
        setStep(steps.clock, today.source === 'server' && today.zoneOk ? 'done' : 'failed', `${today.label}${caveat}`);
      });
    /** Resolve once the date is settled, so the page never renders against a
     * clock that is still being checked. */
    const finish = (rules: Rules): void => {
      void clockReady.then(() => resolve({ rules, today }));
    };

    const started = performance.now();
    const timer = window.setInterval(() => {
      const t = (performance.now() - started) / 1000;
      elapsedNum.textContent = t.toFixed(1);
      barFill.style.width = `${Math.min(t / BUDGET_S, 1) * 100}%`;
    }, 100);
    const stop = () => {
      window.clearInterval(timer);
      headSpin.remove();
    };

    // Once the load has failed (or succeeded) the card is the outcome: tabs still in flight keep
    // being retried and arriving, and must not rewrite it — a spinner under the failure, a "!"
    // turned ✓, each late change announced by the live region (red-team RT-078).
    let over = false;
    // How many tabs Google sent: one arrived means Google is reachable, so a failure is no
    // blocked network (RT-077) and the connection step has earned its ✓ (RT-080).
    let tabsArrived = 0;
    const onProgress = (p: LoadProgress) => {
      if (over) return;
      if (p.step === 'connect') return;
      if (p.step === 'retry') {
        // A stalled request: say so, so a 10-second wait is not a mystery.
        // (The "connecting" step stays as it is — a dropped connection is
        // retried too, and only a tab that arrives proves the connection.)
        const step = tabSteps[p.tab];
        if (step) setStep(step, 'active', p.hedged ? '— Google is slow; asking again' : `— still nothing; asking again (attempt ${p.attempt} of ${p.of})`);
        return;
      }
      if (p.step === 'tab') {
        tabsArrived += 1;
        // The first tab to arrive proves the connection works.
        if (steps.connect.li.className !== 'done') {
          setStep(steps.connect, 'done');
          for (const s of Object.values(tabSteps)) if (s.li.className !== 'done') setStep(s, 'active');
        }
        const step = tabSteps[p.tab];
        if (step) setStep(step, 'done', `(${p.rows.toLocaleString('en-US')} rows)`);
      }
      if (p.step === 'check') setStep(steps.check, 'active');
    };

    const fail = (err: unknown) => {
      stop();
      const e = err instanceof RulesLoadError ? err : new RulesLoadError('unreachable', undefined, 'Something went wrong while loading the rules.', true);
      card.classList.add('failed');
      bar.classList.add('warn');
      barFill.style.width = '100%';
      title.textContent = e.retryable ? 'The course rules could not be loaded' : 'The spreadsheet has a problem';
      subtitle.textContent = e.kind === 'timeout' ? 'Google did not answer in time' : 'nothing was changed on your side';
      // Mark what was still pending: the tab that failed, or everything not yet done.
      const pendingTabs = (Object.keys(tabSteps) as TabName[]).filter((tab) => tabSteps[tab]!.li.className !== 'done');
      const failedTabs: TabName[] = e.tab && pendingTabs.includes(e.tab) ? [e.tab] : pendingTabs;
      for (const tab of pendingTabs) setStep(tabSteps[tab]!, failedTabs.includes(tab) ? 'failed' : 'pending', failedTabs.includes(tab) ? '— not received' : '');
      // Google refused or vanished while this site's own server answered — a blocked host, not a
      // broken connection (review R-29) — but only when nothing came from Google (RT-077). The
      // clock has settled by now (RT-079), so `today.source` is its answer, not its starting value.
      const advice = failureAdvice({ kind: e.kind, retryable: e.retryable, clockSource: today.source, tabsArrived });
      const blockedNotUnreachable = advice.blocked;
      if (steps.connect.li.className !== 'done') setStep(steps.connect, advice.connectFailed ? 'failed' : 'done');
      if (e.kind === 'empty' && e.tab && tabSteps[e.tab]) setStep(tabSteps[e.tab]!, 'failed', '— empty');
      // The check that runs after every tab arrived never finished (RT-078).
      if (steps.check.li.className === 'active') setStep(steps.check, 'pending');
      // A tab refused while the others came: "check your internet connection" is untrue — name the
      // tab instead, as the timeout's sentence does (RT-077).
      const lead =
        e.kind === 'unreachable' && tabsArrived > 0 && e.tab
          ? `Google did not send ${TAB_LABELS[e.tab]}, though the rest of the course rules arrived.`
          : e.message;
      const reload = el('button', { class: 'btn primary', type: 'button', onclick: () => location.reload() }, 'Reload the page');
      // The saved copy is fetched from this site on the press (W1, 2026-10-22
      // — it is no longer compiled into the page). While it comes the button
      // is held; if it cannot come, one line says so and the button is live
      // again, so a second press asks again.
      let savedProblem: HTMLElement | undefined;
      const useSaved = el(
        'button',
        {
          class: 'btn use-saved',
          type: 'button',
          onclick: () => {
            useSaved.disabled = true;
            savedProblem?.remove();
            rulesFromSnapshot().then(finish, () => {
              useSaved.disabled = false;
              savedProblem = el('p', { class: 'load-note', role: 'alert' }, el('strong', {}, 'Could not load the saved copy — reload the page.'));
              actions.after(savedProblem);
            });
          },
        },
        'Continue with the copy saved in the app',
      );
      // The day the copy was made comes from a tiny file fetched beside the
      // rules; it is normally here long before the live load gives up, and
      // the label names it as soon as it is.
      void snapshotSavedOn().then((day) => {
        if (day) useSaved.textContent = `Continue with the copy saved on ${day}`;
      });
      const savedNote = ' — it may be missing recent DGS edits.';
      const actions =
        advice.reloadFirst
          ? el('div', { class: 'load-actions' }, reload, el('span', { class: 'or' }, 'or'), useSaved, el('span', { class: 'load-note' }, savedNote))
          : el('div', { class: 'load-actions' }, useSaved, el('span', { class: 'load-note' }, savedNote), el('span', { class: 'or' }, 'or'), reload);
      card.append(
        el(
          'div',
          { class: 'load-fail' },
          el(
            'p',
            {},
            // The page has just proved the network works: the clock step asked
            // this site's own server what time it is and got an answer. Telling
            // that reader to check their connection sends them after the wrong
            // thing, and "email the DGS if it keeps happening" is, for someone
            // behind a network that blocks Google, every visit and nothing the
            // DGS can fix (review R-29, 2026-09-18).
            el('strong', {}, (blockedNotUnreachable ? 'Google did not answer, although the rest of this site loaded. ' : lead + ' ') as string),
            blockedNotUnreachable
              ? 'Some networks — and some countries — block Google Sheets, which is where the course rules live. If that is where you are, the saved copy below is the way to read this page.'
              : e.retryable
                ? e.kind === 'timeout'
                  ? `This is usually temporary — please reload the page to try again.`
                  : 'Please reload the page to try again.'
                : 'Please let the DGS know.',
          ),
          actions,
          el(
            'p',
            { class: 'load-note' },
            blockedNotUnreachable ? 'If you are not on such a network, please email the DGS (' : e.retryable ? 'If this keeps happening, please email the DGS (' : 'Please email the DGS (',
            mailto(DGS.email),
            ').',
          ),
        ),
      );
    };

    loadLiveRules(nowIso, onProgress).then(
      (rules) => {
        over = true;
        stop();
        setStep(steps.check, 'done');
        finish(rules);
      },
      // The card is over at once (RT-078), but its words wait for the clock (at most its 2-second
      // limit): a refusal is the fastest failure, and judged before this site's own server had
      // answered, a reader behind a network that blocks Google was told to check their
      // connection (RT-079).
      (err) => {
        over = true;
        stop();
        void clockReady.then(() => fail(err));
      },
    );
  });
}
