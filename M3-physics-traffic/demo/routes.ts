import assert from 'node:assert/strict';
import { RoutePlanner, type Route } from '../src/traffic/routes/routePlanner.js';
import { CITY_PLAN } from '../test/fakes/cityPlan.js';

export function routes() {
  const planner = new RoutePlanner(CITY_PLAN);
  const { team, node } = CITY_PLAN.stores[0];
  const destination = 1;
  const closedRoad = 0;
  const roadIds = (route: Route) => route.edgeIds.map((edge) => planner.graph.edges[edge].roadId);
  const describe = (route: Route | null) =>
    route ? `yollar ${roadIds(route).join(' → ')}, tahmini süre=${route.seconds.toFixed(2)} s` : 'rota yok';

  console.log(`  Girdi  takım=${team}, mağaza düğümü=${node}, hedef=${destination}, yollar açık`);
  const open = planner.routeToCandidate(node, destination);
  console.log(`  Çıktı  ${describe(open)}`);

  console.log(`  Girdi  aynı hedef, yol #${closedRoad} kapalı`);
  const changed = planner.update([{ id: 1, type: 'roadWork', roadId: closedRoad }]);
  const detour = planner.routeToCandidate(node, destination);
  console.log(`  Çıktı  ${describe(detour)}`);
  assert(changed && open && detour && roadIds(open).includes(closedRoad) &&
    !roadIds(detour).includes(closedRoad) && detour.seconds > open.seconds, 'Kapanan yol rotadan çıkarılmadı veya süre artmadı.');

  const blockedDestination = 0;
  console.log(`  Girdi  yol #${closedRoad} kapalı, o yolun üzerindeki hedef=${blockedDestination}`);
  const blocked = planner.routeToCandidate(node, blockedDestination);
  const table = planner.travelTimes();
  const row = table.find((entry) => entry.team === team);
  console.log(`  Çıktı  ${describe(blocked)} · ETA tablosu ${table.length} takım × ${Object.keys(row?.times_s ?? {}).length} hedef, bu hücre=${row?.times_s[blockedDestination]}`);
  assert(blocked === null && row?.times_s[blockedDestination] === null && row.times_s[destination] === detour.seconds,
    'ETA tablosu hesaplanan rotalarla uyuşmuyor.');
}
