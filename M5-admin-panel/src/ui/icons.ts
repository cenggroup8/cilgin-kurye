import {
  Activity, CarFront, ChartNoAxesColumnIncreasing, CircuitBoard, Construction, LayoutDashboard, List,
  Map as MapIcon, Maximize2, Package, SlidersHorizontal, Wifi, createElement, createIcons, type IconNode,
} from 'lucide';

/** The motorcycle of a courier with the delivery box on its back, on the 24 x 24 grid of lucide. */
export const CourierBike: IconNode = [
  ['rect', { x: 1.5, y: 3.5, width: 8.5, height: 7.5, rx: 1, fill: 'currentColor' }],
  ['path', { d: 'M2.5 14.5h9.5v4' }],
  ['path', { d: 'M8.3 18.5h5.2c2.4 0 4-1.6 4.7-4.8' }],
  ['path', { d: 'M13.5 5.5h2.5l3 10' }],
  ['circle', { cx: 5.5, cy: 18.5, r: 2.7 }],
  ['circle', { cx: 19.5, cy: 18.5, r: 2.7 }],
];

const metricIcons = {
  courier: CourierBike,
  traffic: CarFront,
  board: CircuitBoard,
  package: Package,
  obstacle: Construction,
} as const;

export type IconName = keyof typeof metricIcons;

export function icon(name: IconName): SVGElement {
  return createElement(metricIcons[name], { class: 'icon', 'aria-hidden': 'true' });
}

export function mountPageIcons(): void {
  createIcons({
    icons: { Activity, ChartNoAxesColumnIncreasing, LayoutDashboard, List, Map: MapIcon, Maximize2, SlidersHorizontal, Wifi },
    attrs: { 'aria-hidden': 'true' },
  });
}
