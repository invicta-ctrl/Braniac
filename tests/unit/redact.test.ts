import { describe, expect, it } from 'vitest';

import {
  redactErrorMessage,
  redactProcessName,
} from '../../src/server/adapters/system/redact.js';

describe('redactProcessName', () => {
  it('keeps a plain executable name', () => {
    expect(redactProcessName('chrome')).toBe('chrome');
  });

  it('strips a Windows directory and the .exe suffix', () => {
    expect(redactProcessName('C:\\Program Files\\Google\\Chrome\\chrome.exe')).toBe('chrome');
  });

  it('strips a POSIX directory', () => {
    expect(redactProcessName('/usr/local/bin/node')).toBe('node');
  });

  it('preserves a real process name that legitimately contains a space', () => {
    // Windows reports e.g. "Memory Compression"; truncating it would misreport
    // the biggest consumer on the machine.
    expect(redactProcessName('Memory Compression')).toBe('Memory Compression');
  });

  it('drops arguments from a POSIX command line with no .exe suffix', () => {
    expect(redactProcessName('/usr/bin/psql --password=hunter2')).toBe('psql');
  });

  it('drops arguments from a bare command with no path', () => {
    expect(redactProcessName('node --token=SECRET')).toBe('node');
  });

  it('handles an unquoted Windows path that contains spaces', () => {
    expect(redactProcessName('C:\\Program Files\\Google\\Chrome\\chrome.exe --flag')).toBe('chrome');
  });

  it('discards command-line arguments that could carry secrets', () => {
    expect(
      redactProcessName('C:\\tools\\node.exe server.js --token=SUPERSECRET --db=postgres://u:p@h/db'),
    ).toBe('node');
  });

  it('discards arguments after a quoted image path', () => {
    expect(redactProcessName('"C:\\Program Files\\app\\svc.exe" --api-key ABC123')).toBe('svc');
  });

  it('bounds an absurdly long name', () => {
    const redacted = redactProcessName('a'.repeat(500));
    expect(redacted.length).toBeLessThanOrEqual(48);
  });

  it('falls back to unknown for unusable input', () => {
    expect(redactProcessName('')).toBe('unknown');
    expect(redactProcessName('   ')).toBe('unknown');
    expect(redactProcessName(null)).toBe('unknown');
    expect(redactProcessName(undefined)).toBe('unknown');
    expect(redactProcessName(42)).toBe('unknown');
  });
});

describe('redactErrorMessage', () => {
  it('keeps only the first line', () => {
    expect(redactErrorMessage(new Error('probe failed\n  at deep/internal/frame.js:12'))).toBe(
      'probe failed',
    );
  });

  it('removes Windows paths', () => {
    expect(redactErrorMessage('cannot read C:\\Users\\owner\\secrets\\token.txt')).toBe(
      'cannot read <path>',
    );
  });

  it('removes POSIX home paths', () => {
    expect(redactErrorMessage('ENOENT /home/owner/.ssh/id_rsa missing')).toBe(
      'ENOENT <path> missing',
    );
  });

  it('bounds the message length', () => {
    expect(redactErrorMessage('x'.repeat(400)).length).toBeLessThanOrEqual(160);
  });

  it('handles non-error input', () => {
    expect(redactErrorMessage(undefined)).toBe('unknown error');
    expect(redactErrorMessage({})).toBe('unknown error');
  });
});
