// Локальный сервер для tools/export.html: отдаёт файлы репозитория и сохраняет присланные страницей экспорта
// (PUT /assets/... и /docs/img/...). Запуск из корня репозитория: node tools/save-server.mjs → http://localhost:8792/tools/export.html
import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, dirname, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), PORT = +(process.env.PORT || 8792);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.md': 'text/markdown; charset=utf-8' };
const WRITABLE = /^\/(assets|docs\/img|post)\/[\w./-]+$/;

http.createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (path.includes('..')) { res.writeHead(400).end(); return; }
  try {
    if (req.method === 'PUT') {
      if (!WRITABLE.test(path)) { res.writeHead(403).end('только assets/ и docs/img/'); return; }
      const chunks = []; for await (const c of req) chunks.push(c);
      const file = join(ROOT, path); await mkdir(dirname(file), { recursive: true }); await writeFile(file, Buffer.concat(chunks));
      console.log('сохранён', path, Math.round(Buffer.concat(chunks).length / 1024), 'КБ'); res.writeHead(200).end('ok'); return;
    }
    const file = join(ROOT, path.endsWith('/') ? path + 'index.html' : path);
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
  } catch (e) { if (!res.headersSent) res.writeHead(404); res.end('нет файла'); }
}).listen(PORT, () => console.log(`http://localhost:${PORT}/tools/export.html`));
