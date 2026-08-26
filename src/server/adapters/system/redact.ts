/**
 * Redaction helpers applied before any process/system detail leaves the backend.
 *
 * Braniac never exposes command lines, arguments, environment values, user
 * names, or absolute paths through its API. Only a bounded executable name is
 * published.
 */

const MAX_NAME_LENGTH = 48;

/** A quoted image path at the start of a command line. */
const QUOTED_IMAGE = /^"([^"]+)"/;

/** The end of the image path in an unquoted Windows command line. */
const EXECUTABLE_SUFFIX = /^(.*?\.exe)\b/i;

/** Whitespace followed by something that looks like a command-line argument. */
const ARGUMENT_START = /\s+[-/]\S/;

/**
 * Reduce a process identifier to a bounded, path-free executable name.
 *
 * Accepts what platform probes actually return: a bare name (`chrome`,
 * `Memory Compression`), a full image path (`C:\...\chrome.exe`), or a full
 * command line. Directories and arguments are discarded — arguments routinely
 * carry tokens, connection strings, and file paths — while a legitimate name
 * that simply contains a space is preserved intact.
 */
export function redactProcessName(raw: unknown): string {
  if (typeof raw !== 'string') return 'unknown';

  let name = raw.trim();
  if (name === '') return 'unknown';

  const quoted = QUOTED_IMAGE.exec(name);
  if (quoted) {
    name = quoted[1];
  } else {
    const executable = EXECUTABLE_SUFFIX.exec(name);
    if (executable) name = executable[1];
  }

  // Strip any directory component from either path flavour.
  const lastSeparator = Math.max(name.lastIndexOf('\\'), name.lastIndexOf('/'));
  if (lastSeparator >= 0) {
    name = name.slice(lastSeparator + 1);
  }

  // Anything from the first argument-looking token onward is dropped.
  const argument = ARGUMENT_START.exec(name);
  if (argument) name = name.slice(0, argument.index);

  name = name.replace(/\.exe$/i, '').trim();
  if (name === '') return 'unknown';

  return name.length > MAX_NAME_LENGTH ? `${name.slice(0, MAX_NAME_LENGTH - 1)}…` : name;
}

/**
 * Reduce an adapter failure to a short, non-sensitive summary.
 *
 * Raw stderr from a spawned probe can echo paths, arguments, or environment
 * content, so only the first line is kept and path-like tokens are removed.
 */
export function redactErrorMessage(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'unknown error';

  const firstLine = raw.split(/\r?\n/, 1)[0] ?? 'unknown error';
  const scrubbed = firstLine
    .replace(/[A-Za-z]:[\\/][^\s"']*/g, '<path>')
    .replace(/\/(?:home|Users|root)\/[^\s"']*/g, '<path>')
    .trim();

  const message = scrubbed === '' ? 'unknown error' : scrubbed;
  return message.length > 160 ? `${message.slice(0, 159)}…` : message;
}
