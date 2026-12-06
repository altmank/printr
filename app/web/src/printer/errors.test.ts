import { PrinterError, type PrinterErrorCode } from '@p1l/core';
import { describe, expect, it } from 'vitest';
import { PlatformError, type PlatformErrorCode } from '@/platform/types';
import { describeAvailability, describeError } from './errors';
import type { HumanError } from './types';

const PLATFORM_CODES: PlatformErrorCode[] = [
  'bluetooth-unavailable',
  'permission-denied',
  'device-not-found',
  'connect-failed',
  'disconnected',
  'write-failed',
  'timeout',
  'io',
];
const PRINTER_CODES: PrinterErrorCode[] = ['not-connected', 'disconnected', 'timeout', 'aborted', 'bad-bitmap', 'transport'];

function expectHuman(e: HumanError): void {
  expect(e.title.length).toBeGreaterThan(3);
  expect(e.title.length).toBeLessThanOrEqual(32);
  // One or two plain sentences, no jargon.
  expect(e.message).toMatch(/\.$/);
  expect(e.message.split(/(?<=\.) /).length).toBeLessThanOrEqual(2);
  expect(e.message).not.toMatch(/GATT|MTU|characteristic|DOMException|mock/i);
}

describe('describeError', () => {
  it.each(PLATFORM_CODES)('platform %s', (code) => {
    const e = describeError(new PlatformError(code, 'technical detail'));
    expect(e.code).toBe(code);
    expect(e.message).not.toContain('technical detail');
    expectHuman(e);
  });

  it.each(PRINTER_CODES)('printer %s', (code) => {
    const e = describeError(new PrinterError(code, 'technical detail'));
    expect(e.code).toBe(code);
    expectHuman(e);
  });

  it('suggests the matching fix', () => {
    const action = (err: unknown) => describeError(err).action;
    expect(action(new PlatformError('bluetooth-unavailable', ''))).toBe('turn-on-bluetooth');
    expect(action(new PlatformError('permission-denied', ''))).toBe('request-permission');
    expect(action(new PlatformError('device-not-found', ''))).toBe('scan');
    expect(action(new PlatformError('disconnected', ''))).toBe('reconnect');
    expect(action(new PlatformError('connect-failed', ''))).toBe('retry');
    expect(action(new PrinterError('not-connected', ''))).toBe('reconnect');
    expect(action(new PrinterError('aborted', ''))).toBeUndefined();
    expect(action(new PrinterError('bad-bitmap', ''))).toBeUndefined();
  });

  it('tells a sleeping printer to be woken', () => {
    expect(describeError(new PlatformError('device-not-found', '')).message).toContain('power button');
  });

  it('unwraps a transport failure to the platform error inside', () => {
    const cause = new PlatformError('write-failed', 'ae01 write rejected');
    const e = describeError(new PrinterError('transport', 'write failed', { cause }));
    expect(e.code).toBe('write-failed');
  });

  it.each([new Error('boom'), new DOMException('x', 'AbortError'), 'a string', null])('unknown %#', (err) => {
    const e = describeError(err);
    expect(e).toMatchObject({ code: 'unknown', action: 'retry' });
    expectHuman(e);
  });
});

describe('describeAvailability', () => {
  it.each([
    ['off', 'turn-on-bluetooth'],
    ['unauthorized', 'request-permission'],
  ] as const)('%s', (a, action) => {
    const e = describeAvailability(a);
    expect(e.action).toBe(action);
    expectHuman(e);
  });

  it('is calm in a plain browser: design and library work, print from the app, no action', () => {
    const e = describeAvailability('unsupported');
    expect(e.title).toBe('Printing needs the PrintR app');
    expect(e.message).toMatch(/Design and library work here/);
    expect(e.message).toMatch(/desktop app.*Android app/);
    expect(e.action).toBeUndefined();
    expectHuman(e);
  });
});
