import assert from 'node:assert/strict';
import { NetClient, type NetEvent } from '../../src/net/client.ts';
import { memoryStore } from '../../src/net/storage.ts';
import { ContractServer, waitFor } from '../../test/net/contract-server.ts';
import type { Scenario } from './scenarios.ts';

export const network: Scenario = {
  title: 'Ağ',
  async run() {
    const server = await ContractServer.start();
    const client = new NetClient({ url: server.url, store: memoryStore() });
    const events: NetEvent[] = [];
    client.subscribe((event) => events.push(event));
    try {
      const wrong = { name: 'Kurye', code: '000000' };
      client.hello(wrong.name, wrong.code);
      const refused = await waitFor(() => events.find((event) => event.t === 'refused'));
      assert.equal(refused.reason, 'bad_code');

      const correct = { name: 'Kurye', code: server.code, team: 2 };
      client.hello(correct.name, correct.code);
      const welcome = await waitFor(() => events.find((event) => event.t === 'welcome'));
      assert.ok(client.join(correct.team));
      const joined = await waitFor(() => events.find((event) => event.t === 'joined'));
      assert.equal(joined.player.team, correct.team);
      assert.equal(joined.player.color, 'purple');
      return [
        { label: 'Hatalı kod', input: wrong, output: { yanıt: refused.t, neden: refused.reason } },
        { label: 'Doğru kod ve takım seçimi', input: correct,
          output: { yanıtlar: [welcome.t, joined.t], takım: joined.player.team, renk: joined.player.color } },
      ];
    } finally {
      client.close();
      await server.stop();
    }
  },
};
