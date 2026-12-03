import assert from 'node:assert/strict';
import { NetClient, type NetEvent } from '../../src/net/client.ts';
import { memoryStore } from '../../src/net/storage.ts';
import { ContractServer, waitFor } from '../../test/net/contract-server.ts';
import type { Example, Scenario } from './scenarios.ts';

export const network: Scenario = {
  title: 'Ağ',
  async run(): Promise<Example[]> {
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
        { label: 'Hatalı kod', input: { 'Oyuncu adı': wrong.name, 'Oyun kodu': wrong.code },
          steps: [`NetClient.hello("${wrong.name}", "${wrong.code}")`],
          output: { 'Alınan olay': refused.t, 'Ret nedeni': refused.reason } },
        { label: 'Doğru kod ve takım seçimi',
          input: { 'Oyuncu adı': correct.name, 'Oyun kodu': correct.code, 'Seçilen takım': correct.team },
          steps: [`NetClient.hello("${correct.name}", "${correct.code}") → welcome`, `NetClient.join(${correct.team})`],
          output: { 'Alınan olaylar': `${welcome.t} → ${joined.t}`, 'Atanan takım': joined.player.team,
            'Takım rengi': joined.player.color } },
      ];
    } finally {
      client.close();
      await server.stop();
    }
  },
};
