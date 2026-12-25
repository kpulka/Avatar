// Minimal static file server for a built `dist/` folder (in-process, ephemeral port, loopback only).
// Optional base path simulates GitHub Pages ("/Avatar/"): anything outside the base is a 404.
import { createServer, request } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
};

/** `proxy` maps a path to a local port, so one file can be answered by a special (slow, compressed) server. */
export async function serveDist(dir, base = '/', proxy = {}) {
  const root = resolve(dir);
  const misses = [];
  const server = createServer(async (req, res) => {
    const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
    if (proxy[url]) {
      request({ host: '127.0.0.1', port: proxy[url], path: url }, (up) => {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
      }).end();
      return;
    }
    const inside = url.startsWith(base) ? url.slice(base.length) : null;
    const file = inside === null ? null : normalize(join(root, inside === '' ? 'index.html' : inside));
    if (!file || !(file === root || file.startsWith(root + sep))) {
      misses.push(url);
      res.writeHead(404).end();
      return;
    }
    try {
      const body = await readFile(file);
      res.writeHead(200, {
        'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
        'content-length': body.length,
      });
      res.end(body);
    } catch {
      misses.push(url);
      res.writeHead(404).end();
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  return { url: `http://127.0.0.1:${port}`, base, misses, close: () => new Promise((r) => server.close(r)) };
}
