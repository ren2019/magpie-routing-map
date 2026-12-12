import { randomBytes, timingSafeEqual } from 'node:crypto';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import manifest from '../package.json' with { type: 'json' };

const root = resolve(import.meta.dir, '..');
const page = join(root, 'page');
const worker = join(root, 'generator', 'store_routing_snapshot.py');
const service = manifest.magpie.page.service;
const accessKey = process.env.MAGPIE_ROUTING_MAP_ACCESS_KEY;
const adminKey = process.env.MAGPIE_ROUTING_MAP_ADMIN_KEY;
const dataHome = process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share');
const dataDir = join(dataHome, 'magpie', 'routing-map');

const staticFiles = new Set(manifest.files.filter(path => path.startsWith('page/')).map(path => path.slice(5)));
const responseHeaders = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};
const apiHeaders = { ...responseHeaders, 'Access-Control-Allow-Origin': 'null', Vary: 'Origin' };
const keyHeader = 'X-Routing-Map-Key';
const keyFormat = /^[a-f0-9]{64}$/;
const routes = new Map([
  ['GET /api/snapshot', 'read'],
  ['POST /api/refresh', 'refresh'],
  ['POST /api/clear', 'clear'],
]);
const paths = new Set(['/api/snapshot', '/api/refresh', '/api/clear']);
const failures = new Map([
  [2, [503, 'collectorUnconfigured']],
  [3, [502, 'unauthorized']],
  [4, [503, 'serviceUnavailable']],
  [5, [404, 'snapshotMissing']],
  [6, [409, 'snapshotBusy']],
]);

function apiError(status, error) {
  return Response.json({ error }, { status, headers: apiHeaders });
}

async function runWorker(operation) {
  if (!isAbsolute(dataHome)) return failures.get(4);
  const environment = [
    'PATH', 'HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME', 'LANG', 'LC_ALL',
    'SSL_CERT_FILE', 'SSL_CERT_DIR', 'UV_PYTHON', 'UV_PYTHON_PREFERENCE', 'UV_PYTHON_INSTALL_DIR',
  ];
  if (operation === 'refresh') {
    environment.push('MAGPIE_ROUTING_MAP_GATEWAY_URL', 'MAGPIE_ROUTING_MAP_ADMIN_KEY');
  }
  const env = Object.fromEntries(environment
    .filter(name => process.env[name] !== undefined).map(name => [name, process.env[name]]));
  const args = ['python3', '-B', worker, operation, dataDir];
  if (operation === 'refresh') args.push(process.execPath);
  const child = Bun.spawn(args, {
    cwd: root, env, stdin: 'ignore', stdout: 'pipe', stderr: 'ignore',
  });
  const deadline = setTimeout(() => child.kill('SIGKILL'), 48_000);
  try {
    const [body, code] = await Promise.all([new Response(child.stdout).arrayBuffer(), child.exited]);
    if (code !== 0) return failures.get(code) ?? failures.get(4);
    return operation === 'clear' ? [204] : [200, body];
  } finally {
    clearTimeout(deadline);
  }
}

function workerRequest(operation) {
  return runWorker(operation).catch(() => failures.get(4));
}

function workerResponse([status, result]) {
  if (status === 204) return new Response(null, { status, headers: apiHeaders });
  if (status !== 200) return apiError(status, result);
  return new Response(result, {
    headers: { ...apiHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

async function servePage() {
  const nonce = randomBytes(18).toString('base64');
  const body = (await Bun.file(join(page, 'index.html')).text())
    .replace('<body>', '<body data-routing-map-service>')
    .replace('src="_magpie/bridge.js"', `src="../../_magpie/bridge.js" nonce="${nonce}"`);
  return new Response(body, {
    headers: {
      ...responseHeaders,
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': [
        "sandbox allow-scripts",
        "default-src 'none'",
        `script-src 'self' 'nonce-${nonce}'`,
        "style-src 'self' 'unsafe-inline'",
        "connect-src 'self'",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'self'",
      ].join('; '),
    },
  });
}

function handler(port) {
  let refresh;
  return async request => {
    const { pathname, search } = new URL(request.url);
    const { method } = request;
    const origin = request.headers.get('Origin');
    if (request.headers.get('Host') !== `127.0.0.1:${port}` || (origin !== null && origin !== 'null')) {
      return new Response(null, { status: 403, headers: responseHeaders });
    }
    if (!search && paths.has(pathname)) {
      if (origin !== 'null') return apiError(403, 'accessDenied');
      if (method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: {
            ...apiHeaders,
            'Access-Control-Allow-Methods': pathname === '/api/snapshot' ? 'GET' : 'POST',
            'Access-Control-Allow-Headers': keyHeader,
          },
        });
      }
      const operation = routes.get(`${method} ${pathname}`);
      if (!operation) return apiError(405, 'accessDenied');
      if (!accessKey || !keyFormat.test(accessKey) || accessKey === adminKey || accessKey === process.env.MAGPIE_WEB_KEY) {
        return apiError(503, 'accessUnconfigured');
      }
      const provided = request.headers.get(keyHeader);
      if (!provided || !keyFormat.test(provided) ||
          !timingSafeEqual(Buffer.from(provided), Buffer.from(accessKey))) {
        return apiError(401, 'accessDenied');
      }
      if (operation === 'refresh') {
        refresh ??= workerRequest(operation).finally(() => { refresh = undefined; });
        return workerResponse(await refresh);
      }
      if (operation === 'clear' && refresh) return apiError(409, 'snapshotBusy');
      return workerResponse(await workerRequest(operation));
    }
    if (!search && method === 'GET') {
      if (pathname === '/') return servePage();
      if (staticFiles.has(pathname.slice(1)) && pathname !== '/index.html') {
        return new Response(Bun.file(join(page, pathname.slice(1))), { headers: responseHeaders });
      }
    }
    return new Response(null, { status: 404, headers: responseHeaders });
  };
}

async function start(port) {
  const deadline = performance.now() + 16_000;
  for (;;) {
    try {
      return Bun.serve({ hostname: '127.0.0.1', port, idleTimeout: 50, fetch: handler(port) });
    } catch (error) {
      // A replaced Magpie plugin host can still be draining on the old port.
      if (error.code !== 'EADDRINUSE' || performance.now() >= deadline) throw error;
      await Bun.sleep(150);
    }
  }
}

let server;
export default async function RoutingMap(input, options) {
  const port = Number(options?.[service.option] ?? input?.magpie?.options?.[service.option] ?? service.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid Routing Map service port');
  server ??= start(port).catch(error => {
    server = undefined;
    throw error;
  });
  await server;
  return {};
}
