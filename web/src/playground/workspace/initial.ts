// the circuit a page visit starts from: the shared link when there is one, otherwise a bell pair.
import { PRESETS } from '../model/presets';
import { parseShareUrl } from '../model/share';
import type { Circuit } from '../types';

export interface Start {
  readonly circuit: Circuit;
  readonly step: number;
  readonly linkError: string | null;
}

const FALLBACK: Circuit = { numQubits: 2, operations: [] };

export const DEFAULT_START: Start = {
  circuit: PRESETS.find(preset => preset.id === 'bell')?.circuit ?? FALLBACK,
  step: 0,
  linkError: null,
};

export function readStart(url: string): Start {
  try {
    const shared = parseShareUrl(url);
    return shared ? { ...shared, linkError: null } : DEFAULT_START;
  } catch (error) {
    const linkError = error instanceof Error ? error.message : 'This circuit link could not be read.';
    return { ...DEFAULT_START, linkError };
  }
}
