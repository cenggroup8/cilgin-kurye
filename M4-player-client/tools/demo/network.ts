import assert from 'node:assert/strict';
import { NetClient, type NetEvent } from '../../src/net/client.ts';
import { memoryStore } from '../../src/net/storage.ts';
import { ContractServer, waitFor } from '../../test/net/contract-server.ts';
import type { Example, Scenario } from './scenarios.ts';

const TEAM = 2;

async function attempt(code: string): Promise<Example> {
  const server = await ContractServer.start();
  const client = new NetClient({ url: server.url, store: memoryStore() });
  const events: NetEvent[] = [];
  client.subscribe((event) => events.push(event));
  try {
    client.hello('Kurye', code);
    const first = await waitFor(() => events.find((event) => event.t === 'refused' || event.t === 'welcome'));
    const hello = `NetClient.hello("Kurye", "${code}")`;
    const input = { 'Oyuncu adı': 'Kurye', 'Oyun kodu': code, 'Seçilen takım': TEAM };
    if (first.t === 'refused') return {
      label: 'Hatalı kod', input, steps: [hello],
      output: { 'Alınan olay': first.t, 'Ret nedeni': first.reason },
    };

    assert.ok(client.join(TEAM));
    const joined = await waitFor(() => events.find((event) => event.t === 'joined'));
    return {
      label: 'Doğru kod ve takım seçimi', input,
      steps: [`${hello} → welcome`, `NetClient.join(${TEAM})`],
      output: { 'Alınan olay': `${first.t} → ${joined.t}`, 'Atanan takım': joined.player.team ?? '–',
        'Takım rengi': joined.player.color ?? '–' },
    };
  } finally {
    client.close();
    await server.stop();
  }
}

export const network: Scenario = {
  title: 'Ağ',
  async run(code) {
    if (code !== undefined) return [await attempt(String(code).padStart(6, '0'))];
    const wrong = await attempt('000000');
    const correct = await attempt('123456');
    assert.equal(wrong.output['Ret nedeni'], 'bad_code');
    assert.equal(correct.output['Atanan takım'], TEAM);
    assert.equal(correct.output['Takım rengi'], 'purple');
    return [wrong, correct];
  },
};
