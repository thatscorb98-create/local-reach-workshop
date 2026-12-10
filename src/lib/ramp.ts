// The send ramp. The cap moves up only on evidence: a full day at the current
// cap with no bounce and no complaint. The state is set by hand in
// config/limits.json; the code reads the cap of that state and refuses more.
import limitsJson from '../../config/limits.json';

export interface RampStep {
  state: string;
  cap: number;
  gate: string;
}

export interface RampConfig {
  state: string;
  ceiling: number;
  steps: RampStep[];
  bounceOrComplaint?: string;
}

export const rampConfig = (limitsJson as unknown as { ramp: RampConfig }).ramp;

export function rampStep(state = rampConfig.state): { current: RampStep; next?: RampStep } {
  const steps = rampConfig.steps;
  const index = Math.max(0, steps.findIndex((s) => s.state === state));
  return { current: steps[index], next: steps[index + 1] };
}

export function capFitsRamp(cap: number, state = rampConfig.state): boolean {
  return Number.isFinite(cap) && cap >= 1 && cap <= rampStep(state).current.cap;
}
