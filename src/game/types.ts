export type CandyColor = 'red' | 'yellow' | 'purple' | 'orange' | 'green' | 'blue';
export type SpecialType = 'none' | 'striped-h' | 'striped-v' | 'wrapped' | 'color-bomb';

export interface CandyPieceData {
  id: number;
  color: CandyColor | 'rainbow';
  special: SpecialType;
  isNew?: boolean;
}

export type BoardState = (CandyPieceData | null)[];

export type ObjectiveMode = 'score' | 'jelly' | 'collect' | 'both';

export interface LevelConfig {
  level: number;
  mode: ObjectiveMode;
  moves: number;
  goalScore: number;
  starThresholds: [number, number, number];
  targetColor: CandyColor;
  targetCount: number;
  initialJelly: number[];
  totalJellyLayers: number;
  difficulty: 'easy' | 'medium' | 'hard';
}

export type BoosterType = 'hammer' | 'bomb' | 'rocket' | 'shuffle';

export interface Inventory {
  hammer: number;
  bomb: number;
  rocket: number;
}

export interface ParticleFX {
  id: string;
  row: number;
  col: number;
  color: string;
  tx: number;
  ty: number;
  size: number;
}

export interface BeamFX {
  id: string;
  orientation: 'h' | 'v';
  index: number; // row or col 0..7
  color: string;
}

export interface ShockwaveFX {
  id: string;
  row: number;
  col: number;
  color: string;
  large?: boolean;
}

export interface FloatingTextFX {
  id: string;
  row: number;
  col: number;
  text: string;
  color: string;
}

export interface District {
  ne: string;
  en: string;
  aliases: string[];
  lat: number;
  lon: number;
  hq: string;
}

export interface Place {
  name: string;
  type: string;
  lat: number;
  lon: number;
}

export interface Checkpoint {
  lat: number;
  lon: number;
  name: string;
  kind: string;
  real: boolean;
  info: string;
  elevation?: number;
  difficulty: 'easy' | 'medium' | 'hard';
}
