import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";
import { portlariBosalt } from "./surec.mjs";

async function dinleyici(t, protokol, port) {
  const kod = `
    const { createServer } = require('node:net');
    const { createSocket } = require('node:dgram');
    const [protokol, port] = process.argv.slice(1);
    const sunucu = protokol === 'TCP' ? createServer() : createSocket('udp4');
    const baslat = protokol === 'TCP' ? sunucu.listen : sunucu.bind;
    baslat.call(sunucu, Number(port), '127.0.0.1', () => process.send(sunucu.address().port));
  `;
  const cocuk = spawn(process.execPath, ["-e", kod, protokol, String(port)], {
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  t.after(() => {
    if (cocuk.exitCode === null && cocuk.signalCode === null) cocuk.kill();
  });
  const cikis = once(cocuk, "exit");
  const [gercekPort] = await Promise.race([
    once(cocuk, "message"),
    cikis.then(() => { throw new Error(`${protokol} dinleyicisi başlatılamadı.`); }),
  ]);
  return { cocuk, port: gercekPort, cikis };
}

test("Yalnız seçilen protokolde portu tutan işlemi kapatır", { timeout: 10000 }, async (t) => {
  const tcp = await dinleyici(t, "TCP", 0);
  const udp = await dinleyici(t, "UDP", tcp.port);

  await portlariBosalt([], [udp.port]);
  await udp.cikis;
  assert.equal(tcp.cocuk.exitCode, null);
  assert.equal(tcp.cocuk.signalCode, null);

  await portlariBosalt([tcp.port]);
  await tcp.cikis;
});
