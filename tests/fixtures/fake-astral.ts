import http from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A deterministic stand-in for the local Astral Bridge HTTP runtime.
 *
 * It speaks the same MCP Streamable HTTP surface Braniac's client uses, so
 * integration tests exercise the real client, normalization, and adapter code
 * without depending on a live Astral. Fixture data lives here and here only —
 * it is never a runtime fallback.
 */

export interface FakeWorkspace {
  root: string;
  workspaceId: string;
  /** `git status --porcelain -b` text. */
  gitStatus: string;
  head?: string | null;
  branch?: string | null;
  activeSpec?: string | null;
  activeSlice?: string | null;
  recoveryState?: string;
  currentStep?: string | null;
  nextAction?: string | null;
  changedFiles?: string[];
  additions?: number;
  deletions?: number;
  /** Make this workspace's reads fail, leaving the others healthy. */
  failOpen?: boolean;
  /**
   * The workspace is not a Git repository, so Astral reports no porcelain at
   * all rather than an empty one — the two are different and must not be
   * conflated into "clean".
   */
  noGit?: boolean;
  /** No recovery checkpoint exists, so no current specification or slice. */
  noPointer?: boolean;
}

export interface FakeAstralOptions {
  workspaces: FakeWorkspace[];
  defaultRoot?: string;
  version?: string;
  toolMode?: string;
  /** Require `Authorization: Bearer <token>`. */
  token?: string | null;
  /** Artificial delay on every MCP call. */
  latencyMs?: number;
}

export class FakeAstral {
  private server: http.Server | null = null;
  private options: FakeAstralOptions;
  /** Every tool name Braniac has called, in order. */
  readonly calls: string[] = [];
  /** Flip to make the runtime behave as if it had gone away. */
  down = false;
  /** Return unparsable bodies to exercise the protocol error path. */
  malformed = false;

  constructor(options: FakeAstralOptions) {
    this.options = options;
  }

  update(patch: Partial<FakeAstralOptions>): void {
    this.options = { ...this.options, ...patch };
  }

  /** Replace one workspace's fixture, e.g. to simulate a commit or an edit. */
  setWorkspace(root: string, patch: Partial<FakeWorkspace>): void {
    this.options.workspaces = this.options.workspaces.map((workspace) =>
      workspace.root === root ? { ...workspace, ...patch } : workspace,
    );
  }

  removeWorkspace(root: string): void {
    this.options.workspaces = this.options.workspaces.filter(
      (workspace) => workspace.root !== root,
    );
  }

  async listen(): Promise<string> {
    this.server = http.createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', resolve));
    const address = this.server.address() as AddressInfo;
    return `http://127.0.0.1:${address.port}`;
  }

  async close(): Promise<void> {
    if (this.server === null) return;
    await new Promise<void>((resolve) => {
      this.server!.close(() => resolve());
      this.server!.closeAllConnections?.();
    });
    this.server = null;
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (this.down) {
      res.socket?.destroy();
      return;
    }

    if (this.options.token != null && req.headers.authorization !== `Bearer ${this.options.token}`) {
      res.writeHead(401, { 'content-type': 'text/plain' });
      res.end('Unauthorized');
      return;
    }

    const url = new URL(req.url ?? '/', 'http://localhost');

    if (url.pathname === '/healthz') {
      this.json(res, 200, {
        ok: true,
        name: 'Astral Bridge',
        defaultRoot: this.options.defaultRoot ?? this.options.workspaces[0]?.root,
        allowedRoots: this.options.workspaces.map((workspace) => workspace.root),
        toolMode: this.options.toolMode ?? 'standard',
        writeMode: 'off',
        authEnabled: this.options.token != null,
      });
      return;
    }

    if (url.pathname !== '/mcp') {
      res.writeHead(404);
      res.end();
      return;
    }

    const body = await this.readBody(req);
    if (this.options.latencyMs !== undefined) {
      await new Promise((resolve) => setTimeout(resolve, this.options.latencyMs));
    }
    if (this.malformed) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('not json at all');
      return;
    }

    let message: { id?: number; method?: string; params?: Record<string, unknown> };
    try {
      message = JSON.parse(body) as typeof message;
    } catch {
      this.json(res, 400, { error: 'bad json' });
      return;
    }

    // Notifications carry no id and expect no reply.
    if (message.id === undefined) {
      res.writeHead(202);
      res.end();
      return;
    }

    res.setHeader('mcp-session-id', 'fake-session');
    this.json(res, 200, {
      jsonrpc: '2.0',
      id: message.id,
      result: this.result(message.method ?? '', message.params ?? {}),
    });
  }

  private result(method: string, params: Record<string, unknown>): unknown {
    if (method === 'initialize') {
      return {
        protocolVersion: '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'Astral Bridge', version: this.options.version ?? '0.31.0' },
      };
    }
    if (method === 'tools/list') {
      return {
        tools: ['open_workspace', 'astral_resume', 'show_changes', 'astral_info'].map((name) => ({
          name,
        })),
      };
    }
    if (method !== 'tools/call') return {};

    const name = String(params.name ?? '');
    const args = (params.arguments ?? {}) as Record<string, unknown>;
    this.calls.push(name);
    return { content: [{ type: 'text', text: JSON.stringify(this.tool(name, args)) }] };
  }

  private tool(name: string, args: Record<string, unknown>): unknown {
    const byRoot = (root: unknown) =>
      this.options.workspaces.find((workspace) => workspace.root === root);
    const byId = (id: unknown) =>
      this.options.workspaces.find((workspace) => workspace.workspaceId === id);

    switch (name) {
      case 'open_workspace': {
        const workspace = byRoot(args.root);
        if (workspace === undefined) return { error: 'AstralBridgeError: root is not allowed' };
        if (workspace.failOpen === true) {
          return { error: 'AstralBridgeError: workspace could not be opened' };
        }
        return workspace.noGit === true
          ? {
              workspace_id: workspace.workspaceId,
              selected_workspace_id: workspace.workspaceId,
              root: workspace.root,
            }
          : {
              workspace_id: workspace.workspaceId,
              selected_workspace_id: workspace.workspaceId,
              root: workspace.root,
              git_status: workspace.gitStatus,
            };
      }
      case 'astral_resume': {
        const workspace = byId(args.workspace_id);
        if (workspace === undefined) return { error: 'AstralBridgeError: unknown workspace' };
        if (workspace.noPointer === true) {
          return {
            recovery_state: 'MISSING',
            branch: workspace.branch ?? null,
            head: workspace.head ?? null,
          };
        }
        return {
          recovery_state: workspace.recoveryState ?? 'MISSING',
          branch: workspace.branch ?? null,
          head: workspace.head ?? null,
          current_step: workspace.currentStep ?? null,
          next_action: workspace.nextAction ?? null,
          authority: {
            active_spec: workspace.activeSpec ?? null,
            active_slice: workspace.activeSlice ?? null,
          },
        };
      }
      case 'show_changes': {
        const workspace = byId(args.workspace_id);
        if (workspace === undefined) return { error: 'AstralBridgeError: unknown workspace' };
        if (workspace.noGit === true) {
          return { error: 'AstralBridgeError: not a git repository' };
        }
        const files = workspace.changedFiles ?? [];
        return {
          changed: files.length > 0,
          changed_files: files,
          additions: workspace.additions ?? 0,
          deletions: workspace.deletions ?? 0,
        };
      }
      default:
        return { error: `AstralBridgeError: action is not available: ${name}` };
    }
  }

  private readBody(req: http.IncomingMessage): Promise<string> {
    return new Promise((resolve) => {
      let data = '';
      req.on('data', (chunk) => (data += chunk));
      req.on('end', () => resolve(data));
    });
  }

  private json(res: http.ServerResponse, status: number, body: unknown): void {
    const payload = JSON.stringify(body);
    res.writeHead(status, {
      'content-type': 'application/json',
      'content-length': Buffer.byteLength(payload),
    });
    res.end(payload);
  }
}

/** Two distinct repositories, shaped like the owner's real environment. */
export function twoRepositoryFixture(): FakeWorkspace[] {
  return [
    {
      root: 'D:\\work\\alpha',
      workspaceId: 'ws_alpha',
      gitStatus: '## main...origin/main',
      branch: 'main',
      head: '1111111111111111111111111111111111111111',
      recoveryState: 'MISSING',
    },
    {
      root: 'D:\\work\\beta',
      workspaceId: 'ws_beta',
      gitStatus: '## feature/x...origin/feature/x [ahead 2, behind 1]\n M src/a.ts\n?? notes.md',
      branch: 'feature/x',
      head: '2222222222222222222222222222222222222222',
      recoveryState: 'VALID',
      activeSpec: 'docs/specs/beta.md',
      activeSlice: 'BETA-1',
      currentStep: 'implementing',
      nextAction: 'run tests',
      changedFiles: [' M src/a.ts', '?? notes.md'],
      additions: 12,
      deletions: 3,
    },
  ];
}

/**
 * The repository shapes BR-000A never encountered, each isolated in its own
 * workspace so one bad shape cannot explain another's behaviour.
 */
export function repositoryShapeFixture(): FakeWorkspace[] {
  return [
    {
      // Not a Git repository at all.
      root: 'D:\\shapes\\nogit',
      workspaceId: 'ws_nogit',
      gitStatus: '',
      noGit: true,
    },
    {
      // Valid Git, but no recovery checkpoint, so no current work is known.
      root: 'D:\\shapes\\nopointer',
      workspaceId: 'ws_nopointer',
      gitStatus: '## main...origin/main',
      branch: 'main',
      head: '3'.repeat(40),
      noPointer: true,
    },
    {
      // Detached HEAD: a real commit, no branch.
      root: 'D:\\shapes\\detached',
      workspaceId: 'ws_detached',
      gitStatus: '## HEAD (no branch)',
      head: '4'.repeat(40),
      recoveryState: 'MISSING',
    },
    {
      // A branch with no upstream configured.
      root: 'D:\\shapes\\noupstream',
      workspaceId: 'ws_noupstream',
      gitStatus: '## solo-branch',
      branch: 'solo-branch',
      head: '5'.repeat(40),
      recoveryState: 'MISSING',
    },
  ];
}
