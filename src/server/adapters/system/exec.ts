import { execFile } from 'node:child_process';

export interface BoundedExecOptions {
  timeoutMs: number;
  maxBufferBytes?: number;
}

export interface BoundedExecResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  /** Already-redacted failure reason; null on success. */
  error: string | null;
}

const DEFAULT_MAX_BUFFER = 2 * 1024 * 1024;

/**
 * Run a fixed argv probe with a hard timeout and bounded output.
 *
 * Never uses a shell: the argument vector is passed directly so no user- or
 * config-supplied string can be interpreted as a command. This is the only
 * place the system adapter is allowed to leave the process.
 */
export function boundedExec(
  file: string,
  args: string[],
  options: BoundedExecOptions,
): Promise<BoundedExecResult> {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      {
        timeout: options.timeoutMs,
        maxBuffer: options.maxBufferBytes ?? DEFAULT_MAX_BUFFER,
        windowsHide: true,
        killSignal: 'SIGKILL',
      },
      (error, stdout, stderr) => {
        if (error) {
          resolve({
            ok: false,
            stdout: String(stdout ?? ''),
            stderr: String(stderr ?? ''),
            error: describeExecError(file, error),
          });
          return;
        }
        resolve({ ok: true, stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), error: null });
      },
    );
  });
}

interface ExecErrorLike {
  code?: string | number;
  killed?: boolean;
  signal?: string | null;
}

/** Stable, non-sensitive description of why a probe failed. */
function describeExecError(file: string, error: unknown): string {
  const err = error as ExecErrorLike;
  if (err.killed === true || err.signal === 'SIGKILL') return `${file} probe timed out`;
  if (err.code === 'ENOENT') return `${file} is not available on this system`;
  if (typeof err.code === 'number') return `${file} exited with code ${err.code}`;
  if (typeof err.code === 'string') return `${file} failed (${err.code})`;
  return `${file} failed`;
}
