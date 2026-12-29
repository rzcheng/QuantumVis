// phase helpers shared by views that draw complex amplitudes. colour is never the only cue: pair it with a hand or a number.

export const PHASE_LIGHTNESS = 0.78;
// largest round chroma that stays inside srgb at every hue for this lightness.
export const PHASE_CHROMA = 0.11;
// phase 0 sits near the site's teal accent; hue then turns once per 2π.
const HUE_AT_ZERO = 185;

// below this magnitude a phase is not meaningful, as in the recorded demo.
export const ZERO_MAGNITUDE = 1e-12;

const TURN = 2 * Math.PI;

export function phaseColor(radians: number): string {
  const degrees = HUE_AT_ZERO + (radians / TURN) * 360;
  // wrap after rounding so 0 and 2π give the same string.
  const hundredths = Math.round(degrees * 100) % 36000;
  const hue = (hundredths < 0 ? hundredths + 36000 : hundredths) / 100;
  return `oklch(${PHASE_LIGHTNESS} ${PHASE_CHROMA} ${hue})`;
}

// atan2 in (−π, π], or null where the amplitude is too small to have a phase.
export function phaseOf(real: number, imag: number): number | null {
  return Math.hypot(real, imag) < ZERO_MAGNITUDE ? null : Math.atan2(imag, real);
}

export function formatPhase(radians: number, digits = 4): string {
  const turns = radians / Math.PI;
  const text = Math.abs(turns).toFixed(digits);
  // rounding noise can land just above −π or below 0; both ends read as +1 and 0.
  const negative = turns < 0 && Number(text) !== 0 && Number(text) !== 1;
  return `${negative ? '−' : ''}${text}π`;
}
