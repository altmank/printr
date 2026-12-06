import { describe, expect, it } from 'vitest';
import { UpdateError } from '@/platform/types';
import { updateErrorText } from './UpdateRow';

describe('updateErrorText', () => {
  it('asks for the Android install permission', () => {
    expect(updateErrorText(new UpdateError('permission-denied', 'x'), 'system-installer')).toMatch(/Allow PrintR to install updates/);
  });
  it('explains a debug build that cannot take a release APK', () => {
    expect(updateErrorText(new UpdateError('verify-failed', 'APK signed with a different key'), 'system-installer')).toBe(
      'This update can’t install over this copy of PrintR.',
    );
  });
  it('treats other verify failures as a failed safety check', () => {
    expect(updateErrorText(new UpdateError('verify-failed', 'sha256 mismatch'), 'restart')).toMatch(/safety check/);
  });
  it('falls back to a network message for unknown errors', () => {
    expect(updateErrorText(new Error('boom'), 'restart')).toMatch(/update server/);
    expect(updateErrorText(null, 'restart')).toMatch(/update server/);
  });
});
