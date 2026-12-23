import { once } from 'node:events';
import { createServer } from 'node:http';
import { decode, encode } from '@msgpack/msgpack';
import { WebSocket } from 'ws';
import { checkValue, serverError } from '../../src/params/paramModel.ts';
import type { Parameter } from '../../src/comm/protocol.ts';
import { attachFakeServer } from './fakeServer.ts';

// M5-2 demo in the terminal: what goes in and what comes out of the parameter manager,
// with the fake server (recorded game) in place of M1 and M2. `npm run demo:params`.
// The page does the same with the forms (`npm run fake-server`, "Parametreler").

const server = createServer();
const fake = attachFakeServer(server, { phase: 'playing' });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
if (!address || typeof address !== 'object') throw new Error('no port');
const url = `ws://127.0.0.1:${address.port}/ws/admin`;

/** An admin link that keeps every message it gets. */
async function connect() {
  const ws = new WebSocket(url);
  const got: any[] = [];
  ws.on('message', (data) => got.push(decode(data as Buffer)));
  await once(ws, 'open');
  const wait = async (match: (m: any) => boolean) => {
    for (let i = 0; i < 100; i++) {
      const m = got.find(match);
      if (m) return m;
      await new Promise((ok) => setTimeout(ok, 20));
    }
    throw new Error('no answer from the fake server');
  };
  return { ws, got, wait, send: (m: unknown) => ws.send(encode(m)) };
}

let id = 0;
let failed = 0;
function show(input: string, output: string, ok: boolean) {
  if (!ok) failed++;
  console.log(`${ok ? '✔' : '✘'} INPUT  ${input}`);
  console.log(`  OUTPUT ${output}`);
}

let admin = await connect();
admin.send({ t: 'snapshot_get' });
const snap = await admin.wait((m) => m.t === 'snapshot');
const list = snap.params as Parameter[];
const p = list.find((x) => x.name === 'game.penalty_s') ?? list[0];
const startValue = p.value;
console.log(`M5-2 demo: fake server (recorded game, phase ${snap.state?.phase ?? fake.phase}), ${list.length} parameters`);
console.log(`Parameter used: ${p.name} = ${p.value} (limits ${p.min}-${p.max}${p.integer ? ', whole numbers' : ''})\n`);

// 1. Checks on the page: a wrong value never leaves the page.
for (const raw of ['abc', String(p.max + 5), '4,5']) {
  const c = checkValue(p, raw);
  show(`form value "${raw}"`, c.ok ? `sent as ${c.value}` : `not sent, the form shows "${c.error}"`, raw === '4,5' ? c.ok : !c.ok);
}

// 2. A good value goes to the server and comes back to every admin page.
const good = Math.min(p.max, p.value + 1);
admin.send({ t: 'cmd', id: ++id, name: 'param_set', args: { name: p.name, value: good } });
const okReply = await admin.wait((m) => m.t === 'reply' && m.id === id);
const echo = await admin.wait((m) => m.t === 'param' && m.name === p.name);
show(`param_set ${p.name} = ${good}`, `reply ok=${okReply.ok}, every admin page gets {param ${echo.name} = ${echo.value}}`, okReply.ok && echo.value === good);

// 3. A value past the page checks: the server refuses it, the old value stays.
admin.send({ t: 'cmd', id: ++id, name: 'param_set', args: { name: p.name, value: p.max + 100 } });
const range = await admin.wait((m) => m.t === 'reply' && m.id === id);
show(`param_set ${p.name} = ${p.max + 100} (past the form)`, `reply ${range.error}, the page shows "${serverError(range.error)}", the value stays ${fake.param(p.name)?.value}`, !range.ok && fake.param(p.name)?.value === good);

// 4. A name the server does not know.
admin.send({ t: 'cmd', id: ++id, name: 'param_set', args: { name: 'game.no_such_param', value: 1 } });
const unknown = await admin.wait((m) => m.t === 'reply' && m.id === id);
show('param_set game.no_such_param = 1', `reply ${unknown.error}, the page shows "${serverError(unknown.error)}"`, !unknown.ok);

// 5. A broken message: the server answers with an error and keeps running.
admin.ws.send(Buffer.from([0xc1, 0xc1]), { binary: true });
const broken = await admin.wait((m) => m.t === 'error');
show('bytes that are not MessagePack', `{error ${broken.reason}}, the fake server keeps running`, broken.reason === 'bad_message');

// 6. The link drops; after the reconnect the snapshot has the new value.
await new Promise((ok) => setTimeout(ok, 1200)); // let the recorded game send some metrics
fake.drop();
await once(admin.ws, 'close');
admin = await connect();
admin.send({ t: 'snapshot_get' });
const again = await admin.wait((m) => m.t === 'snapshot');
const kept = (again.params as Parameter[]).find((x) => x.name === p.name)?.value;
show('the admin link drops, the page connects again', `snapshot: ${p.name} = ${kept}, ${again.metrics?.length ?? 0} metric samples of the last two minutes`, kept === good);

// 7. Back to the start values.
admin.send({ t: 'cmd', id: ++id, name: 'param_reset' });
const reset = await admin.wait((m) => m.t === 'reply' && m.id === id);
show('param_reset', `reply ok=${reset.ok}, ${p.name} = ${fake.param(p.name)?.value} again`, reset.ok && fake.param(p.name)?.value === startValue);

admin.ws.close();
fake.close();
server.close();
console.log(failed === 0 ? '\nAll steps gave the expected output.' : `\n${failed} step(s) did not give the expected output.`);
process.exit(failed === 0 ? 0 : 1);
