#!/usr/bin/env node
/**
 * 零依赖静态服务器 —— 启动.bat 在没有 Python 时的兜底方案。
 *
 * 用法：  node tools/serve.js [端口]        默认 8000
 * 作用：  把项目根目录（本文件的上一级）以 http://localhost:端口/ 提供出来，
 *         这样浏览器就不会触发 file:// 的本地文件限制。
 *
 * 只用 Node 内置模块，不需要 npm install，也不需要联网。
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const port = Number(process.argv[2] || 8000);
const root = path.resolve(__dirname, '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.hdr': 'application/octet-stream',
  '.bin': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8'
};

function send(res, status, body, headers) {
  res.writeHead(status, Object.assign({
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-cache'
  }, headers || {}));
  res.end(body);
}

const server = http.createServer((req, res) => {
  let urlPath;
  try {
    urlPath = decodeURIComponent((req.url || '/').split('?')[0].split('#')[0]);
  } catch (error) {
    send(res, 400, '400 Bad Request');
    return;
  }

  if (urlPath === '/' || urlPath === '') urlPath = '/index.html';

  const filePath = path.normalize(path.join(root, urlPath));

  // 目录穿越防护：解析后必须仍位于项目根目录内
  if (filePath !== root && !filePath.startsWith(root + path.sep)) {
    send(res, 403, '403 Forbidden');
    return;
  }

  fs.stat(filePath, (statError, stat) => {
    let target = filePath;
    if (!statError && stat.isDirectory()) target = path.join(filePath, 'index.html');

    fs.readFile(target, (readError, data) => {
      if (readError) {
        send(res, 404, '404 Not Found: ' + urlPath);
        return;
      }
      const type = MIME[path.extname(target).toLowerCase()] || 'application/octet-stream';
      send(res, 200, data, {
        'Content-Type': type,
        'Content-Length': data.length,
        'Cache-Control': 'no-cache'
      });
    });
  });
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error('[error] port ' + port + ' is already in use.');
    console.error('[error] close the program using it, or run: node tools\\serve.js 8001');
  } else {
    console.error('[error] failed to start: ' + error.message);
  }
  process.exit(1);
});

server.listen(port, '127.0.0.1', () => {
  // 说明：这里刻意只输出 ASCII —— 控制台代码页可能是 936 或 65001，
  // 中文会变成乱码；中文提示统一由 启动.bat 负责。
  console.log('[ok] static server: http://localhost:' + port + '/');
  console.log('[ok] root: ' + root);
  console.log('[ok] keep this window open; press Ctrl+C to stop.');
});
