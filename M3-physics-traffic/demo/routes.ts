import assert from 'node:assert/strict';
import { RoutePlanner, type Route } from '../src/traffic/routes/routePlanner.js';
import { CITY_PLAN } from '../test/fakes/cityPlan.js';
import { bar, decimal, type Report } from './report.js';

export function routes(report: Report) {
  const planner = new RoutePlanner(CITY_PLAN);
  const { team, node } = CITY_PLAN.stores[0];
  const destination = 1;
  const road = 0;
  const roadIds = (route: Route) => route.edgeIds.map((edge) => planner.graph.edges[edge].roadId);

  report.section('Aynı hedef, farklı yol koşulları', `Takım ${team} · Mağaza düğümü ${node} · Hedef #${destination}`);
  report.note('Örnek yol hızı ölçümleri planlayıcıya girdi olarak veriliyor.');
  const open = planner.routeToCandidate(node, destination);
  planner.update([], new Map([[road, 8]]));
  const moderate = planner.routeToCandidate(node, destination);
  planner.update([], new Map([[road, 3]]));
  const slow = planner.routeToCandidate(node, destination);
  planner.update([{ id: 1, type: 'roadWork', roadId: road }]);
  const closed = planner.routeToCandidate(node, destination);
  assert(open && moderate && slow && closed, 'Teslimat hedefine rota bulunamadı.');
  const comparisons: [string, Route][] = [
    ['Serbest', open],
    ['Ölçülen hız 8 m/s', moderate],
    ['Ölçülen hız 3 m/s', slow],
    ['Yol çalışması', closed],
  ];
  report.table(['Yol #0 girdisi', 'Seçilen yollar', 'ETA sn', 'Süre'], comparisons.map(([input, route]) => [
    input, roadIds(route).join(' → '), decimal(route.seconds), bar(route.seconds, closed.seconds),
  ]));
  assert(roadIds(open).includes(road) && roadIds(moderate).includes(road) &&
    !roadIds(slow).includes(road) && !roadIds(closed).includes(road) &&
    moderate.seconds > open.seconds && slow.seconds > moderate.seconds && closed.seconds > open.seconds,
    'Yol yavaşladığında veya kapandığında beklenen rota ve süre hesaplanmadı.');

  report.section('ETA tablosu', 'Hedef #0 kapanan yolun üzerinde. Yol açılınca iki ETA da güncelleniyor.');
  const blocked = planner.travelTimes();
  planner.update([]);
  const reopened = planner.travelTimes();
  const closedRow = blocked.find((entry) => entry.team === team);
  const openRow = reopened.find((entry) => entry.team === team);
  assert(closedRow && openRow, 'Takım ETA tablosunda yok.');
  const eta = (value: number | null) => value === null ? 'Erişilemiyor' : decimal(value);
  report.table(['Girdi', 'Hedef #0', 'Hedef #1'], [
    ['Yol kapalı', eta(closedRow.times_s[0]), eta(closedRow.times_s[destination])],
    ['Yol yeniden açık', eta(openRow.times_s[0]), eta(openRow.times_s[destination])],
  ]);
  report.note(`Tablo boyutu  ${blocked.length} takım × ${Object.keys(closedRow.times_s).length} hedef`);
  assert(closedRow.times_s[0] === null && openRow.times_s[0] !== null && closedRow.times_s[destination] === closed.seconds &&
    openRow.times_s[destination] === open.seconds, 'ETA tablosu yol kapanması ve açılmasıyla güncellenmedi.');
  return `Yol kapalıyken ETA ${decimal(open.seconds)} → ${decimal(closed.seconds)} sn`;
}
