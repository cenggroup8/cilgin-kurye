import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import QRCode from 'qrcode';
import { demoCode } from '../../test/fake-server/fakeServer.ts';
import { runScenarios } from './scenarios.ts';

export function openPresentation(url: string) {
  if (process.env.DEMO_OPEN === '0') return;
  const [command, args] = process.platform === 'win32' ? ['cmd.exe', ['/c', 'start', '', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  const child = spawn(command, args, { stdio: 'ignore' });
  child.on('error', () => console.log(`Sunumu tarayıcıda açın: ${url}`));
  child.unref();
}

export function startPresentation(phone: string) {
  const json = 'application/json; charset=utf-8';
  const results = runScenarios().then((data) => JSON.stringify(data));
  const ride = (phone ? QRCode.toDataURL(phone, { margin: 1 }) : Promise.resolve(''))
    .then((qr) => JSON.stringify({ phone, qr, code: demoCode }));
  const files = new Map([
    ['/demo', { type: 'text/html; charset=utf-8', body: readFile(new URL('index.html', import.meta.url)) }],
    ['/demo.css', { type: 'text/css; charset=utf-8', body: readFile(new URL('style.css', import.meta.url)) }],
    ['/demo.js', { type: 'text/javascript; charset=utf-8', body: readFile(new URL('page.js', import.meta.url)) }],
    ['/demo/scenarios', { type: json, body: results }],
    ['/demo/ride', { type: json, body: ride }],
  ]);
  return async (path: string, res: ServerResponse) => {
    const file = files.get(path);
    if (!file) return false;
    const body = await file.body;
    res.writeHead(200, { 'Content-Type': file.type, 'Cache-Control': 'no-store' }).end(body);
    return true;
  };
}
