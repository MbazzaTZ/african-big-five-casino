import { describe, expect, it } from "vitest";
import { WHEEL_SIZE } from "./animal";
import { buildSpinSchedule } from "./animalSchedule";

describe("Animal Spin animation schedule", () => {
  it("lands exactly on the stored segment from any starting point", () => {
    for (let from = 0; from < WHEEL_SIZE; from++) {
      for (let target = 0; target < WHEEL_SIZE; target++) {
        const steps = buildSpinSchedule(from, target);
        expect(steps[steps.length - 1].segment).toBe(target);
      }
    }
  });

  it("starts at 50 steps per second and slows through 25, 10, 5, 3 and 1", () => {
    const steps = buildSpinSchedule(0, 7);
    const interval = (i: number) => steps[i].atMs - (i === 0 ? 0 : steps[i - 1].atMs);
    expect(interval(0)).toBe(20);
    expect(interval(steps.length - 1)).toBe(1000);
    const slowStart = steps.findIndex(step => step.atMs > 5000);
    expect(slowStart).toBeGreaterThan(0);
    // Fast stage lasts about five seconds.
    expect(steps[slowStart - 1].atMs).toBeGreaterThanOrEqual(5000);
    expect(steps[slowStart - 1].atMs).toBeLessThan(5000 + 20 * WHEEL_SIZE);
  });

  it("uses one step per second for the final stage", () => {
    const steps = buildSpinSchedule(3, 11);
    const last = steps.length - 1;
    expect(steps[last].atMs - steps[last - 1].atMs).toBe(1000);
    expect(steps[last - 1].atMs - steps[last - 2].atMs).toBe(333);
  });

  it("keeps the fast stage at least 250 steps", () => {
    const steps = buildSpinSchedule(0, 0);
    const fast = steps.filter(step => step.atMs <= 5000 + 20 * WHEEL_SIZE).length;
    expect(fast).toBeGreaterThanOrEqual(250);
  });
});
