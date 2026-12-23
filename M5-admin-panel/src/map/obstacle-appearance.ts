import type { ObstacleType } from './types.ts';

export const OBSTACLE_APPEARANCE = {
  heavy_traffic: { label: 'Yoğun trafik', icon: '🚗', color: '#fdd835' },
  road_work: { label: 'Yol çalışması', icon: '🚧', color: '#ff9800' },
  accident: { label: 'Kaza', icon: '💥', color: '#ff7875' },
  puddle: { label: 'Su birikintisi', icon: '💧', color: '#64b5f6' },
} satisfies Record<ObstacleType, { label: string; icon: string; color: string }>;

export function obstacleAppearance(type: string): { label: string; icon: string; color: string } {
  return Object.hasOwn(OBSTACLE_APPEARANCE, type)
    ? OBSTACLE_APPEARANCE[type as ObstacleType]
    : { label: type, icon: '⚠️', color: '#cbd5e1' };
}
