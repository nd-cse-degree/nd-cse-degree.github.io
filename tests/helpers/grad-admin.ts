// The requests to the Grad Admin, for the tests. Until 2026-12-19 there was
// one "processing request" that every record could build; since then there is
// one request per errand (credit transfer, the qualifier's completion, the
// master's degree — src/ui/grad-admin-request.ts), built only while the record
// has something for it. `gradAdminAll` gives a test what is ready (`items`),
// each built request (`requests`, by kind; `list`, in button order), and the
// built requests joined (`text`, `html`, `subject`) for the checks that hold
// of every email whichever it is — no handbook section, never the word
// "audit", the record block. Empty strings when nothing is ready.
import type { Rules } from '../../src/data/types.ts';
import type { ClassifiedCourse } from '../../src/engine/allocate.ts';
import type { AuditReport, Student } from '../../src/engine/types.ts';
import { gradAdminRequests, requirementTables, type BuiltGradAdminRequest, type CountedCourse, type GradAdminRequestOptions, type GradAdminRequests, type StandingTable } from '../../src/ui/grad-admin-request.ts';
import { scoredRows } from '../../src/ui/report.ts';
import { GRAD_ADMIN_REQUEST_KINDS } from '../../src/ui/request-items.ts';

export interface GradAdminAll extends GradAdminRequests {
  list: BuiltGradAdminRequest[];
  subject: string;
  text: string;
  html: string;
  /** Every request's numbered actions, and the card's lines, in button order. */
  actions: string[];
  lines: string[];
}

export function gradAdminAll(report: AuditReport, student: Student, rules: Rules, opts: GradAdminRequestOptions, classified?: readonly ClassifiedCourse[]): GradAdminAll {
  const built = gradAdminRequests(report, student, rules, opts, classified);
  const list = GRAD_ADMIN_REQUEST_KINDS.flatMap((k) => (built.requests[k] !== undefined ? [built.requests[k]!] : []));
  return {
    ...built,
    list,
    subject: list.map((r) => r.subject).join('\n'),
    text: list.map((r) => r.text).join('\n'),
    html: list.map((r) => r.html).join(''),
    actions: GRAD_ADMIN_REQUEST_KINDS.flatMap((k) => built.items.actions[k]),
    lines: GRAD_ADMIN_REQUEST_KINDS.flatMap((k) => built.items.lines[k]),
  };
}

/** Everything above the "(You may edit anything above this line)" marker —
 * the part the student may revise. */
export function editablePart(text: string): string {
  return text.split('(You may edit anything above this line)')[0] ?? '';
}

/** Every scored requirement's table, and every course those rows count —
 * what the one processing request tabled until 2026-12-19. The tests of the
 * tables' own cells (a course a cap cuts in part, the registration a row
 * counts) read it; each request prints only the rows it rests on. */
export function allTables(report: AuditReport, student: Student, rules: Rules): { rows: StandingTable[]; courses: CountedCourse[] } {
  // …without the §5.2 transfer row, as then: transfer credit has its own
  // tables in the credit transfer request.
  return requirementTables(report, student, rules, scoredRows(report).map((r) => r.id).filter((id) => !id.endsWith('.transfer')));
}
