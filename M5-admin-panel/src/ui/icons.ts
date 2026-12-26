import {
  Activity, CarFront, ChartNoAxesColumnIncreasing, CircuitBoard, Construction, LayoutDashboard, List,
  Map as MapIcon, Maximize2, Package, Scooter, SlidersHorizontal, Wifi, createElement, createIcons,
} from 'lucide';

const metricIcons = {
  courier: Scooter,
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
