// Print the requests to the Grad Admin (one per errand since 2026-12-19: the
// credit transfer, the qualifier's completion, the master's degree — each
// only when the record has something for it) and the advisor summary for a scenario's
// student on a given day (dev aid, 2026-09-28; from a scenario file since
// "Load example" was removed, 2026-10-17):
//   node --experimental-strip-types scripts/dev/ga-sample.mts [tests/scenarios/<name>.json] [YYYY-MM-DD]
// The day defaults to the scenario's own `today`.
import { readFileSync } from 'node:fs';
import { rulesFromCsvTexts, type CsvTexts } from '../../src/data/assemble.ts';
import { audit } from '../../src/engine/audit.ts';
import { termLabel } from '../../src/engine/term.ts';
import { advisorSummary } from '../../src/ui/advisor-summary.ts';
import { gradAdminRequests } from '../../src/ui/grad-admin-request.ts';
import { GRAD_ADMIN_REQUEST_KINDS } from '../../src/ui/request-items.ts';
import { validateStudent } from '../../src/ui/state.ts';

const file = process.argv[2] ?? 'tests/scenarios/clock-phd-qualifier-4-semesters-before.json';
const scenario = JSON.parse(readFileSync(file, 'utf8')) as { today?: string; student: unknown };
const today = process.argv[3] ?? scenario.today ?? '2026-09-28';
// The saved copy, read from disk as audit-impact.mts does (the browser fetches
// it since W1, 2026-10-22, so the loader no longer imports the file).
const snapshot = JSON.parse(readFileSync(new URL('../../data/snapshot.json', import.meta.url), 'utf8')) as { syncedAt: string; csv: CsvTexts };
const rules = rulesFromCsvTexts(snapshot.csv, { source: 'snapshot', syncedAt: snapshot.syncedAt, rulesDate: { kind: 'known', at: snapshot.syncedAt } });
const s = validateStudent(scenario.student);
const r = audit(s, rules, today);
const context = { todayIso: today, entryTerm: termLabel(s.entryTerm), priorStudy: 'No prior graduate study', gpa: s.gpa };
const g = gradAdminRequests(r, s, rules, context);
console.log(`=====GRAD ADMIN: ${g.items.count} request(s) ready — ${GRAD_ADMIN_REQUEST_KINDS.filter((k) => g.items.ready[k]).join(', ') || 'none'}`);
for (const k of GRAD_ADMIN_REQUEST_KINDS) {
  const request = g.requests[k];
  if (request === undefined) continue;
  console.log(`=====${k.toUpperCase()} TEXT`);
  console.log(request.text);
  console.log(`=====${k.toUpperCase()} HTML`);
  console.log(request.html);
}
// …and the advisor summary, in the same style (2026-09-28).
const a = advisorSummary(r, { ...context, advisors: [s.milestones.advisorName ?? 'Prof. Example'] });
console.log('=====ADVISOR TEXT');
console.log(a.text);
console.log('=====ADVISOR HTML');
console.log(a.html);
