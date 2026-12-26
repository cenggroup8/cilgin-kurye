import { CarFront, Construction, Droplets, TriangleAlert, CircleAlert, type IconNode } from 'lucide';
import type { ObstacleType } from './types.ts';

export interface ObstacleAppearance { label: string; icon: IconNode; color: string }

export const OBSTACLE_APPEARANCE: Record<ObstacleType, ObstacleAppearance> = {
  heavy_traffic: { label: 'Yoğun trafik', icon: CarFront, color: '#ffc21a' },
  road_work: { label: 'Yol çalışması', icon: Construction, color: '#ff9540' },
  accident: { label: 'Kaza', icon: TriangleAlert, color: '#ff7a70' },
  puddle: { label: 'Su birikintisi', icon: Droplets, color: '#62ccff' },
};

export function obstacleAppearance(type: string): ObstacleAppearance {
  return Object.hasOwn(OBSTACLE_APPEARANCE, type)
    ? OBSTACLE_APPEARANCE[type as ObstacleType]
    : { label: type, icon: CircleAlert, color: '#cbd5e1' };
}
