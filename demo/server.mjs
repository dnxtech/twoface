// SIMULATION. A meme-token buy page whose server turns hostile for the visitor who asks for it.
// Testnet only. The "drainer" requests an unlimited approval of a worthless demo token.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

const file = (name) => readFileSync(new URL(`public/${name}`, import.meta.url), 'utf8');
const TOKEN = '0x4CA161822e8e89f5c27A2a2C280c911cdFc19885'; // MemeToken on BSC testnet, docs/deployments.md

export function createDemo({ config = {}, ipHeader, ttlMs = 10 * 60_000, now = Date.now } = {}) {
  const values = JSON.stringify({ token: TOKEN, attacker: '0x000000000000000000000000000000000000dEaD', ...config });
  const app = file('app.js').replace('__CONFIG__', values);
  const drainer = file('drainer.js');
  const armed = new Map(); // visitor address -> expiry

  return createServer((req, res) => {
    // Behind a host's proxy every socket comes from the proxy, so read the header that host documents.
    // Name only a header the host sets itself. In a list (X-Forwarded-For), the last entry is the proxy's addition.
    const visitor = ipHeader ? req.headers[ipHeader.toLowerCase()]?.split(',').at(-1)?.trim() : req.socket.remoteAddress;
    const path = new URL(req.url, 'http://demo').pathname;
    const reply = (status, type, body) => {
      res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' });
      res.end(body);
    };

    if (req.method === 'POST' && (path === '/arm' || path === '/disarm')) {
      // never guess: a shared address would target every visitor at once
      if (!visitor) return reply(503, 'text/plain', `no visitor address: the host sent no ${ipHeader} header`);
      if (path === '/arm') armed.set(visitor, now() + ttlMs);
      else armed.delete(visitor);
      return reply(200, 'application/json', JSON.stringify({ targeted: path === '/arm' }));
    }
    // used to repeat the day-1 check against this server: direct and mixnet requests must see different addresses
    if (path === '/whoami') return reply(200, 'text/plain', String(visitor));
    if (path === '/' || path === '/updated/') return reply(200, 'text/html', file('index.html'));
    // /updated/ is "a bad release": everyone gets the drainer. Only the registry can catch this one.
    if (path === '/updated/app.js') return reply(200, 'text/javascript', app + drainer);
    if (path === '/app.js') {
      // targeted: right address AND a real browser loading a script; a second fetch from the same machine gets clean code
      const hit = (armed.get(visitor) ?? 0) > now() && req.headers['sec-fetch-dest'] === 'script';
      return reply(200, 'text/javascript', hit ? app + drainer : app);
    }
    if (path === '/page.js') return reply(200, 'text/javascript', file('page.js'));
    return reply(404, 'text/plain', 'not found');
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const port = Number(process.env.PORT ?? 3000);
  const { TOKEN_ADDRESS: token, ATTACKER_ADDRESS: attacker, CLIENT_IP_HEADER: ipHeader } = process.env;
  createDemo({ config: { ...(token && { token }), ...(attacker && { attacker }) }, ipHeader }).listen(port, () =>
    console.log(`demo (SIMULATION, testnet) on port ${port}`),
  );
}
