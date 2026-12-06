/**
 * Any transport's trace vs the real python/p1l print that fed properly (P1, docs/print-debug.md).
 * Check your own session: TRACE=path/to/your.trace.json pnpm --dir app/core exec vitest run test/printer/trace-compare
 * The trace is the JSON shape of src/transport/tracing.ts (`Trace`); write events need start/end/len/hex.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compareSchedule, PYTHON_EXACT, type Trace } from '../../src/transport/tracing.ts';

const load = (path: string | URL): Trace => JSON.parse(readFileSync(path, 'utf8')) as Trace;
const reference = load(new URL('fixtures/python-p1lok-real.trace.json', import.meta.url));
const pythonDry = load(new URL('fixtures/python-p1lok-dry.trace.json', import.meta.url));

describe('schedule vs the real python print', () => {
  it('python/p1l\'s own send loop (radio stubbed) is inside the envelope', () => {
    expect(compareSchedule(pythonDry, reference)).toEqual([]);
  });

  it('flags a wrong chunk size, a stall and a missing release', () => {
    const w = reference.events.filter((e) => e.kind === 'write');
    const bad: Trace = {
      ...reference,
      events: [
        ...w.slice(0, 3).map((e) => e),
        ...w.slice(3).map((e) => (e.kind === 'write' ? { ...e, start: e.start + 60, end: e.end + 60 } : e)),
      ],
    };
    expect(compareSchedule(bad, reference).some((p) => p.startsWith('release'))).toBe(false);
    const problems = compareSchedule(bad, reference, PYTHON_EXACT);
    expect(problems.some((p) => p.startsWith('gap before write 3'))).toBe(true);
    expect(problems.some((p) => p.startsWith('release'))).toBe(true);
    const small: Trace = { ...reference, events: [{ kind: 'write', start: 0, end: 1, len: 180, hex: '00' }] };
    expect(compareSchedule(small, reference)[0]).toMatch(/^chunk sizes/);
  });

  it.runIf(process.env.TRACE)('TRACE matches the reference', () => {
    expect(compareSchedule(load(process.env.TRACE!), reference)).toEqual([]);
  });
});
