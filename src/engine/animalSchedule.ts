import { WHEEL_SIZE } from "./animal";

/**
 * Animation timing for an Animal Spin. The pointer moves in stages, each a number
 * of segment steps per second: fast for five seconds, then slower each stage.
 *
 *   50 steps/s for 5 s, then 25, 10, 5, 3 and 1 steps/s (one second each).
 *
 * The fast stage is padded so the pointer stops exactly on the stored segment.
 * The result is decided before the animation starts; this only shows it.
 */

export const SPIN_STAGES = [
  { stepsPerSecond: 50, steps: 0 }, // fast stage; its length is set below
  { stepsPerSecond: 25, steps: 25 },
  { stepsPerSecond: 10, steps: 10 },
  { stepsPerSecond: 5, steps: 5 },
  { stepsPerSecond: 3, steps: 3 },
  { stepsPerSecond: 1, steps: 1 },
] as const;

export const FAST_STAGE_SECONDS = 5;

export interface SpinStep {
  /** Segment under the pointer after this step. */
  segment: number;
  /** Milliseconds from the start of the spin to this step. */
  atMs: number;
}

/** Builds the full list of pointer steps, ending exactly on `target`. */
export function buildSpinSchedule(from: number, target: number, wheelSize = WHEEL_SIZE): SpinStep[] {
  const slowSteps = SPIN_STAGES.slice(1).reduce((sum, stage) => sum + stage.steps, 0);
  const fastBase = FAST_STAGE_SECONDS * SPIN_STAGES[0].stepsPerSecond;
  // Pad the fast stage so that from + total steps lands on the target segment.
  const baseTotal = fastBase + slowSteps;
  const pad = (((target - from - baseTotal) % wheelSize) + wheelSize) % wheelSize;
  const fastSteps = fastBase + pad;

  const plan = [
    { stepsPerSecond: SPIN_STAGES[0].stepsPerSecond, steps: fastSteps },
    ...SPIN_STAGES.slice(1).map(stage => ({ stepsPerSecond: stage.stepsPerSecond, steps: stage.steps })),
  ];

  const steps: SpinStep[] = [];
  let atMs = 0;
  let position = from;
  for (const stage of plan) {
    const interval = 1000 / stage.stepsPerSecond;
    for (let i = 0; i < stage.steps; i++) {
      position = (position + 1) % wheelSize;
      atMs += interval;
      steps.push({ segment: position, atMs: Math.round(atMs) });
    }
  }
  return steps;
}
