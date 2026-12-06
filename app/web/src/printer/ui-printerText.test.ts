import { describe, expect, it } from 'vitest';
import type { PrintJob } from './types';
import {
  cardStatus, chipAriaLabel, keepAliveText, releaseIn, chipLabel, chipState, chipTooltip, currentProblem, dotTone, isWaitingForPrinter, jobFraction, jobHeadline,
  signalLevel,
} from './ui-printerText';

const job = (over: Partial<PrintJob>): PrintJob => ({ id: 1, total: 10, done: 2, labelProgress: 0.5, status: 'running', ...over });
const device = { id: 'a', name: 'P1L-3A1F' };
const NOW = 1_000_000;

describe('ui-printerText', () => {
  it('maps rssi to 4 bars', () => {
    expect([-50, -60, -61, -70, -75, -80, -81, -95].map(signalLevel)).toEqual([4, 4, 3, 3, 2, 2, 1, 1]);
  });

  it('colours the dot by state, errors win', () => {
    expect(dotTone('connected', false)).toBe('success');
    expect(dotTone('printing', false)).toBe('busy');
    expect(dotTone('connecting', false)).toBe('pending');
    expect(dotTone('scanning', false)).toBe('pending');
    expect(dotTone('connected', true)).toBe('danger');
    expect(dotTone('off', false)).toBe('neutral');
  });

  it('labels the chip', () => {
    const base = { battery: null, lastError: null, job: null, releaseAt: null };
    expect(chipLabel({ ...base, state: 'disconnected', device: null }, NOW)).toBe('No printer');
    expect(chipLabel({ ...base, state: 'connected', device }, NOW)).toBe('P1L-3A1F');
    expect(chipLabel({ ...base, state: 'printing', device, job: job({}) }, NOW)).toBe('Printing 3 of 10');
    expect(chipAriaLabel({ ...base, state: 'connected', device, battery: 12 }, NOW)).toBe('Printer P1L-3A1F, connected, battery 12 percent, low');
  });

  it('computes determinate progress', () => {
    expect(jobFraction(job({}))).toBeCloseTo(0.25);
    expect(jobFraction(job({ status: 'queued', done: 0 }))).toBe(0);
    expect(jobFraction(job({ status: 'done', done: 10 }))).toBe(1);
  });

  it('waits for a printer only when nothing is connecting', () => {
    const q = job({ status: 'queued', done: 0 });
    expect(isWaitingForPrinter(q, 'disconnected')).toBe(true);
    expect(isWaitingForPrinter(q, 'connecting')).toBe(false);
    expect(jobHeadline(q, 'disconnected')).toBe('Waiting for printer…');
    expect(jobHeadline(job({ status: 'done', done: 1, total: 1 }), 'connected')).toBe('Printed 1 label');
  });

  it('leads with availability problems; unsupported is a calm note, not a problem', () => {
    expect(currentProblem({ state: 'unsupported', lastError: null })).toBeNull();
    expect(currentProblem({ state: 'off', lastError: null })?.action).toBe('turn-on-bluetooth');
    const err = { code: 'timeout', title: 'Printer not found', message: 'Is it on?', action: 'scan' as const };
    expect(currentProblem({ state: 'disconnected', lastError: err })).toMatchObject({ kind: 'error', dismissible: true, action: 'scan' });
    expect(currentProblem({ state: 'connected', lastError: null })).toBeNull();
  });

  it('ready looks like connected and stays steady through the silent reconnect', () => {
    const base = { battery: null, lastError: null, job: null, device, releaseAt: null };
    expect(dotTone('ready', false)).toBe('muted');
    expect(chipLabel({ ...base, state: 'ready' }, NOW)).toBe('P1L-3A1F');
    const queued = job({ status: 'queued', done: 0, labelProgress: 0 });
    expect(chipState({ state: 'connecting', device, job: queued })).toBe('connected');
    expect(chipState({ state: 'connected', device, job: null })).toBe('connected');
    expect(chipState({ state: 'printing', device, job: job({}) })).toBe('printing');
    expect(chipState({ state: 'connecting', device, job: null })).toBe('connecting');
    expect(cardStatus({ state: 'ready', job: null })).toBe('Ready, connects when you print');
    expect(isWaitingForPrinter(queued, 'ready')).toBe(false);
    expect(jobHeadline(queued, 'ready')).toBe('Starting…');
  });

  it('offline is calm: muted dot, no problem panel, waits by name', () => {
    const base = { battery: null, lastError: null, job: null, device, releaseAt: null };
    expect(dotTone('offline', true)).toBe('neutral');
    expect(chipLabel({ ...base, state: 'offline' }, NOW)).toBe('Printer offline');
    expect(chipTooltip({ ...base, state: 'offline' }, NOW)).toBe('Switch the printer on. It reconnects by itself.');
    expect(chipAriaLabel({ ...base, state: 'offline' }, NOW)).toBe('Printer P1L-3A1F, offline, Switch the printer on. It reconnects by itself.');
    expect(currentProblem({ state: 'offline', lastError: null })).toBeNull();
    const queued = job({ status: 'queued', done: 0, labelProgress: 0 });
    expect(isWaitingForPrinter(queued, 'offline')).toBe(true);
    expect(jobHeadline(queued, 'offline', 'P1L-3A1F')).toBe('Waiting for P1L-3A1F…');
  });

  it('counts down the idle connection', () => {
    const snap = { state: 'connected' as const, releaseAt: NOW + 4 * 60_000 };
    expect(releaseIn(snap, NOW)).toBe('4 min');
    expect(releaseIn(snap, NOW + 3.5 * 60_000)).toBe('<1 min');
    expect(releaseIn({ state: 'connected', releaseAt: null }, NOW)).toBeNull();
    expect(releaseIn({ state: 'printing', releaseAt: NOW + 60_000 }, NOW)).toBeNull();
    const base = { battery: null, lastError: null, job: null, device };
    expect(chipLabel({ ...base, ...snap }, NOW)).toBe('P1L-3A1F · 4 min');
    expect(chipAriaLabel({ ...base, ...snap }, NOW)).toBe('Printer P1L-3A1F, connected, stays connected for 4 minutes');
    expect(keepAliveText(snap, NOW)).toBe('Stays connected for 4 more min');
    expect(keepAliveText({ state: 'connected', releaseAt: null }, NOW)).toBe('Stays connected');
    expect(keepAliveText({ state: 'ready', releaseAt: null }, NOW)).toBeNull();
  });

  it('unsupported is calm on the chip', () => {
    const base = { battery: null, lastError: null, job: null, device: null, releaseAt: null, state: 'unsupported' as const };
    expect(dotTone('unsupported', false)).toBe('neutral');
    expect(chipLabel(base, NOW)).toBe('No printing here');
    expect(chipTooltip(base, NOW)).toBe('Printing needs the PrintR app. Design and library work here.');
  });
});
