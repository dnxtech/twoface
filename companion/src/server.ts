import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Sessions } from './session.ts';
import type { Judgement, Script } from './verdict.ts';

export type CheckRequest = { tabId: number; pageUrl: string; scripts: Script[] };
export type ServerDeps = {
  token: string;
  chainId: number;
  sessions: Sessions;
  check: (request: CheckRequest) => Promise<Judgement>;
  forwardRpc: (call: unknown) => Promise<unknown>;
  report: () => string;
  broadcastTimeoutMs?: number;
};
type RpcCall = { jsonrpc: '2.0'; id: unknown; method: string; params?: unknown[] };

const BROADCAST = new Set(['eth_sendRawTransaction', 'eth_sendRawTransactionSync', 'eth_sendTransaction']);
const MAX_BODY = 20 * 1024 * 1024;

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new Error('body too large');
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

function send(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(value));
}

export function createTwofaceServer(deps: ServerDeps): Server {
  const call = async (rpc: RpcCall): Promise<unknown> => {
    if (rpc.method === 'eth_chainId') return { jsonrpc: '2.0', id: rpc.id, result: `0x${deps.chainId.toString(16)}` };
    if (rpc.method === 'net_version') return { jsonrpc: '2.0', id: rpc.id, result: String(deps.chainId) };
    if (BROADCAST.has(rpc.method)) {
      const gate = await deps.sessions.mayBroadcast(deps.broadcastTimeoutMs ?? 120_000);
      if (!gate.ok) return { jsonrpc: '2.0', id: rpc.id, error: { code: -32003, message: `Twoface blocked this transaction: ${gate.why}` } };
    }
    return deps.forwardRpc(rpc);
  };

  const server = createServer((req, res) => {
    void (async () => {
      const port = (server.address() as AddressInfo).port;
      const origin = req.headers.origin;
      const extension = /^(chrome|moz)-extension:\/\//.test(origin ?? '');
      // Host check stops DNS rebinding; no CORS headers are ever sent.
      if (req.headers.host !== `127.0.0.1:${port}` && req.headers.host !== `localhost:${port}`) return send(res, 403, { error: 'bad host' });
      if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });

      if (req.url === '/rpc') {
        if (origin !== undefined && !extension) return send(res, 403, { error: 'web pages may not call this' });
        const body = (await readJson(req)) as RpcCall | RpcCall[];
        return send(res, 200, Array.isArray(body) ? await Promise.all(body.map(call)) : await call(body));
      }

      if (!extension || req.headers['x-twoface-token'] !== deps.token) return send(res, 401, { error: 'not the Twoface extension' });
      const body = (await readJson(req)) as CheckRequest;
      switch (req.url) {
        case '/v1/check': {
          const judgement = await deps.sessions.run(body.tabId, () => deps.check(body));
          return send(res, 200, { ...judgement, held: deps.sessions.held(body.tabId) });
        }
        case '/v1/override':
          return send(res, 200, { ok: deps.sessions.override(body.tabId) });
        case '/v1/close':
          deps.sessions.close(body.tabId);
          return send(res, 200, { ok: true });
        case '/v1/dismiss':
          deps.sessions.dismiss(body.tabId);
          return send(res, 200, { ok: true });
        case '/v1/report':
          return send(res, 200, { markdown: deps.report() });
        default:
          return send(res, 404, { error: 'not found' });
      }
    })().catch((error: unknown) => send(res, 502, { error: String(error) }));
  });
  return server;
}
