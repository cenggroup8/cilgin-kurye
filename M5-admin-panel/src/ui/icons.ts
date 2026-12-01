import {
  Activity, CarFront, ChartNoAxesColumnIncreasing, CircuitBoard, LayoutDashboard, List,
  Map as MapIcon, MapPin, Package, QrCode, Scooter, SlidersHorizontal, Wifi, ZoomIn, createElement, createIcons,
} from 'lucide';

const metricIcons = {
  courier: Scooter,
  signal: Wifi,
  traffic: CarFront,
  board: CircuitBoard,
  quake: Activity,
  pin: MapPin,
} as const;

export type IconName = keyof typeof metricIcons;

export function icon(name: IconName): SVGElement {
  return createElement(metricIcons[name], { class: 'icon', 'aria-hidden': 'true' });
}

export function mountPageIcons(): void {
  createIcons({
    icons: { Activity, ChartNoAxesColumnIncreasing, LayoutDashboard, List, Map: MapIcon, Package, QrCode, SlidersHorizontal, Wifi, ZoomIn },
    attrs: { 'aria-hidden': 'true' },
  });
}
