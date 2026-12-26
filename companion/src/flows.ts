export type Route = 'mixnet' | 'clearnet' | 'loopback';
export type Flow = { what: string; host: string; route: Route; ms: number; ok: boolean; reason: string };
export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<Response>;

function label(url: string, body: string | undefined): { what: string; reason: string } {
  if (body) {
    try {
      const method = (JSON.parse(body) as { method?: string }).method;
      if (method) return { what: `RPC ${method}`, reason: 'wallet or registry JSON-RPC' };
    } catch {
      /* not JSON-RPC */
    }
  }
  if (new URL(url).host === 'api.ipify.org') return { what: 'source IP check', reason: 'with and without proof for this report' };
  return new URL(url).pathname.endsWith('.js')
    ? { what: 'stranger script fetch', reason: 'the check itself' }
    : { what: 'stranger page fetch', reason: 'the check itself' };
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

export function createFlowLog() {
  const flows: Flow[] = [];
  const bypasses: string[] = [];
  const ips: { direct?: string; mixnet?: string } = {};
  const setup = new Set<string>();
  const mask = (ip: string | undefined) => (ip ? ip.replace(/^(\d+\.\d+)\..*/, '$1.x.x').replace(/^([0-9a-f]*:[0-9a-f]*):.*/i, '$1:…') : 'not measured');

  return {
    flows,
    bypasses,
    ips,
    setup,
    /** Wraps a fetch so every request is timed and recorded with its route. */
    logged(fetchLike: FetchLike, route: Route): FetchLike {
      return async (url, init) => {
        const start = performance.now();
        const record = (ok: boolean) =>
          flows.push({ ...label(url, init?.body), host: new URL(url).host, route, ms: Math.round(performance.now() - start), ok });
        try {
          const response = await fetchLike(url, init);
          record(response.ok);
          return response;
        } catch (error) {
          record(false);
          throw error;
        }
      };
    },
    report(): string {
      const groups = new Map<string, Flow[]>();
      for (const f of flows) {
        const key = `${f.what}|${f.host}|${f.route}`;
        groups.set(key, [...(groups.get(key) ?? []), f]);
      }
      const rows = [...groups.values()].map((g) => {
        const f = g[0]!;
        return `| ${f.what} | ${f.host} | ${f.route} | ${f.reason} | ${g.length} | ${median(g.map((x) => x.ms))} | ${g.filter((x) => !x.ok).length} |`;
      });
      const fixed = [
        `| reach the mixnet (Nym API, gateway) | ${[...setup].join(', ') || 'none recorded'} | clearnet | needed to build the tunnel | | | |`,
        '| extension to companion, wallet to RPC proxy | 127.0.0.1 | loopback | never leaves this machine | | | |',
        "| the browser loading the dApp | the dApp's hosts | clearnet | it is the thing under test, not a Twoface request | | | |",
        "| the wallet extension's own services | wallet vendor | clearnet | outside Twoface's control | | | |",
      ];
      return [
        '# Nym routing report',
        '',
        `Source IP without the mixnet: ${mask(ips.direct)}. Through the mixnet: ${mask(ips.mixnet)}.`,
        '',
        '| Flow | Host | Route | Reason | Count | Median ms | Failed |',
        '|---|---|---|---|---|---|---|',
        ...rows,
        ...fixed,
        '',
        '## Bypass prevention',
        '',
        'After tunnel set-up the companion destroys any new TCP socket to a host or address it did not use during set-up',
        "(Node's `net.client.socket` diagnostics channel). UDP is not covered.",
        `Blocked attempts in this run: ${bypasses.length}${bypasses.length ? ` (${bypasses.join(', ')})` : ''}.`,
        '',
      ].join('\n');
    },
  };
}

export type FlowLog = ReturnType<typeof createFlowLog>;
