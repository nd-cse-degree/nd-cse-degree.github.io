// Scenario runner: one JSON fixture per student case (tests/scenarios/*.json).
// Each fixture pins "today", the rules (base fixture + optional inline patch),
// a full Student object, and the expected status per requirement id.
//
// Tests run on node's built-in runner (`node --test`), not vitest — see the
// `//scripts-note` in package.json. Vite still does the build; node runs the
// TypeScript tests directly (type stripping).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { audit, REQUIREMENT_IDS } from '../src/engine/audit.ts';
import { courseCellLines } from '../src/engine/course-lines.ts';
import { coursesNeedingDgsReview } from '../src/engine/review.ts';
import { actionItems } from '../src/ui/advisor-summary.ts';
import { allScenarios, buildRules } from './helpers.ts';

const scenarios = allScenarios();

describe('scenarios', () => {
  for (const sc of scenarios) {
    it(sc.name, () => {
      const rules = buildRules(sc.rules.patch);
      const report = audit(sc.student, rules, sc.today);
      const byId = new Map(report.requirements.map((r) => [r.id, r]));

      for (const [id, exp] of Object.entries(sc.expect)) {
        const row = byId.get(id);
        assert.ok(row, `requirement ${id} missing from the ${sc.student.program} report`);
        assert.equal(row.status, exp.status, `status of ${id} (detail: ${row.detail})`);
        // `statusLabel` (2026-10-03): the chip's override wording, when the fixture pins it.
        if (exp.statusLabel !== undefined) assert.equal(row.statusLabel, exp.statusLabel, `statusLabel of ${id}`);
        for (const sub of exp.detailIncludes ?? []) {
          assert.ok(
            row.detail.includes(sub),
            `detail of ${id} should mention "${sub}" — got: ${row.detail}`,
          );
        }
        // `detailExcludes` (2026-09-12): a reminder or hint that must NOT be
        // shown in this state (e.g. "file the form" while §4.2 blocks the qualifier).
        for (const sub of exp.detailExcludes ?? []) {
          assert.ok(!row.detail.includes(sub), `detail of ${id} must not mention "${sub}" — got: ${row.detail}`);
        }
        // `deadlineState` (2026-09-29): the chip's state — what the pill's
        // "Overdue" and the deadline alert hang on.
        const wantDeadline = (exp as { deadlineState?: string }).deadlineState;
        if (wantDeadline !== undefined) assert.equal(row.deadline?.state ?? 'none', wantDeadline, `deadline state of ${id}`);
        // `dueLabel` (2026-12-19): a date line — a date the page shows and does
        // not check (the research component, the Oral Candidacy Exam, admission
        // to candidacy, the time limit). Its own words, exactly, so every
        // computed date stays pinned; null for a line that shows no date. Such
        // a row has no status to speak of and never a `deadline` of its own.
        if ('dueLabel' in exp) {
          assert.equal(row.deadlineOnly, true, `${id} should be a date line`);
          assert.equal(row.deadline, undefined, `a date line carries no deadline state (${id})`);
          assert.equal(row.dueLine?.label ?? null, exp.dueLabel, `the date line of ${id}`);
        }
        // `deadlineLabelIncludes` (2026-10-07): the chip's words.
        const wantLabel = (exp as { deadlineLabelIncludes?: string }).deadlineLabelIncludes;
        if (wantLabel !== undefined) assert.ok((row.deadline?.label ?? '').includes(wantLabel), `deadline label of ${id}: ${row.deadline?.label}`);
      }

      if (sc.expectTracks !== undefined) {
        assert.deepEqual(report.tracks.map((t) => t.section), sc.expectTracks);
      }

      // `expectReviewEmpty`: the DGS review request has nothing to ask (2026-09-11).
      if (sc.expectReviewEmpty === true) {
        const pending = coursesNeedingDgsReview(sc.student, rules, sc.today);
        assert.deepEqual(pending.map((p) => `${p.course.entry.courseId} — ${p.reason}`), [], 'the review request must be empty');
      }
      for (const id of sc.expectAbsent ?? []) {
        assert.ok(!byId.has(id), `requirement ${id} should not be in this report at all — got: ${byId.get(id)?.detail}`);
      }

      if (sc.expectGraduation !== undefined) {
        assert.ok(report.graduation, 'the report has no semester of graduation');
        assert.equal(report.graduation.registered, sc.expectGraduation.registered, 'registered in the semester of graduation');
        if (sc.expectGraduation.registeredCredits !== undefined) assert.equal(report.graduation.registeredCredits, sc.expectGraduation.registeredCredits, 'credits entered for it');
      }

      for (const [key, subs] of Object.entries(sc.expectCourseLines ?? {})) {
        // "ECE 59500 | Some Title" picks the row with that title as entered —
        // two topics under one number (red-team RT-056, 2026-12-10).
        const [courseId, title] = key.split(' | ');
        const lines = report.courseLines.filter((l) => l.courseId === courseId && (title === undefined || (l.entryIndex !== undefined && sc.student.courses[l.entryIndex]?.title === title)));
        assert.ok(lines.length > 0, `no course line for ${key}`);
        // The credit line and, since 2026-09-27, the qualifier line together.
        const whole = (l: (typeof lines)[number]): string => courseCellLines(l).map((x) => x.text).join(' ');
        const hit = lines.some((l) => subs.every((s) => whole(l).includes(s)));
        assert.ok(
          hit,
          `no line for ${key} contains all of ${JSON.stringify(subs)}; got: ${lines
            .map(whole)
            .join(' | ')}`,
        );
      }

      // Course ids whose lines offer no approval box (red-team RT-071, 2026-12-10).
      for (const courseId of sc.expectNoBox ?? []) {
        const boxed = report.courseLines.find((l) => l.courseId === courseId && l.approvable === true);
        assert.ok(!boxed, `${courseId}'s line offers an approval box: ${boxed?.text}`);
      }

      // Warnings (2026-10-06): what the report says at the top, not a row.
      for (const sub of sc.expectWarnings ?? []) assert.ok(report.warnings.some((w) => w.includes(sub)), `no warning contains "${sub}"; got: ${report.warnings.join(' | ')}`);
      for (const sub of sc.expectNoWarnings ?? []) assert.ok(!report.warnings.some((w) => w.includes(sub)), `a warning contains "${sub}": ${report.warnings.find((w) => w.includes(sub))}`);

      // The advisor email's to-do lines (2026-10-07).
      if (sc.expectEmailItems !== undefined) {
        const todo = actionItems(report);
        const lines = [...todo.student, ...todo.advisor, ...todo.dgs, ...todo.gradAdmin];
        for (const sub of sc.expectEmailItems.includes ?? []) assert.ok(lines.some((l) => l.includes(sub)), `no email to-do contains "${sub}"; got: ${lines.join(' | ')}`);
        for (const sub of sc.expectEmailItems.excludes ?? []) assert.ok(!lines.some((l) => l.includes(sub)), `an email to-do contains "${sub}": ${lines.find((l) => l.includes(sub))}`);
      }
    });
  }
});

describe('requirement id registry', () => {
  const registry = new Set<string>(REQUIREMENT_IDS);
  const usedIds = new Set(scenarios.flatMap((sc) => Object.keys(sc.expect)));

  it('every fixture id exists in the engine registry', () => {
    for (const id of usedIds) {
      assert.ok(registry.has(id), `fixture id ${id} is not a registered requirement`);
    }
  });

  it('every registered requirement is asserted by at least one fixture', () => {
    for (const id of registry) {
      assert.ok(usedIds.has(id), `registered requirement ${id} is never asserted by a scenario`);
    }
  });
});
