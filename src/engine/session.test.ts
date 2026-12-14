import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { JACKPOT_PRIZE, generateBoard, SYMBOLS } from "./game";
import { createSessionStore } from "./session";

let nextDatabase = 0;
const databaseName = () => `session-test-${++nextDatabase}`;
const noLegacy = () => ({ getItem: () => null });
const allLions = () => generateBoard(() => 0);
const losingBoard = () => [
  ["leopard", "elephant", "buffalo", "elephant", "diamond"],
  ["diamond", "diamond", "silver", "rhino", "elephant"],
  ["diamond", "lion", "silver", "silver", "lion"],
].map(row => row.map(id => SYMBOLS.find(symbol => symbol.id === id)!));

describe("IndexedDB game state", () => {
  it("migrates the three stored legacy values once and preserves preferences on reload", async () => {
    const name = databaseName();
    const legacy = vi.fn(() => ({
      getItem: (key: string) => new Map([
        ["safari-balance", "1234"],
        ["safari-sound", "off"],
        ["safari-notify", "on"],
      ]).get(key) ?? null,
    }));
    const first = createSessionStore(name, legacy);
    expect(await first.load()).toMatchObject({ balance: 1234, sound: false, notify: true });
    await first.preferences({ bet: 500, speed: "Quick", autoSpins: 25, notify: false });
    expect(await createSessionStore(name, legacy).load()).toMatchObject({
      balance: 1234, bet: 500, speed: "Quick", autoSpins: 25, sound: false, notify: false,
    });
    expect(legacy).toHaveBeenCalledTimes(1);
  });

  it("defaults individual malformed legacy values and still plays when legacy storage is blocked", async () => {
    const malformed = createSessionStore(databaseName(), () => ({
      getItem: (key: string) => key === "safari-balance" ? "-500" : "invalid",
    }));
    expect(await malformed.load()).toMatchObject({ balance: 10000, sound: true, notify: true });

    const blocked = createSessionStore(databaseName(), () => { throw new Error("Blocked"); }, losingBoard);
    const state = await blocked.load();
    expect((await blocked.spin(state.revision)).state.balance).toBe(9900);
  });

  it("plays a combo's free spins at no cost and does not retrigger them", async () => {
    const store = createSessionStore(databaseName(), noLegacy, allLions);
    const { revision } = await store.load();
    const paid = (await store.spin(revision)).state;
    // The paid combo awards 5 spins. Each free spin pays out and leaves the balance untouched.
    expect(paid).toMatchObject({ balance: 20820, freeSpins: 5 });
    const free = (await store.spin(paid.revision)).state;
    expect(free).toMatchObject({ balance: 20820 + 10920, freeSpins: 4 });
    expect(free.history[0]).toMatchObject({ free: true, bet: 0, payout: 10920, net: 10920 });
    expect(free.totals).toMatchObject({ spins: 2, bet: 100 });
  });

  it("settles a jackpot at its fixed prize and keeps the free-spin count", async () => {
    // Middle row is five diamonds; the outer rows alternate so they pay nothing.
    const ids = [
      ["lion", "gold", "lion", "gold", "lion"],
      ["diamond", "diamond", "diamond", "diamond", "diamond"],
      ["gold", "lion", "gold", "lion", "gold"],
    ];
    const diamonds = () => ids.map(row => row.map(id => SYMBOLS.find(symbol => symbol.id === id)!));
    const store = createSessionStore(databaseName(), noLegacy, diamonds);
    const { revision } = await store.load();
    const { state } = await store.spin(revision);
    expect(state.result).toMatchObject({ jackpot: true });
    expect(state.balance).toBe(10000 - 100 + JACKPOT_PRIZE);
    expect(state.freeSpins).toBe(0);
  });

  it("recovers a committed winning board and settlement repeatedly without drawing again", async () => {
    const name = databaseName();
    const draw = vi.fn(allLions);
    const first = createSessionStore(name, noLegacy, draw);
    const { revision } = await first.load();
    const { state } = await first.spin(revision);
    expect(state).toMatchObject({
      balance: 20820,
      board: allLions(),
      result: { total: 10920, combo: true },
      history: [{ round: 1, bet: 100, payout: 10920, net: 10820, combo: true, free: false }],
      totals: { spins: 1, bet: 100, payout: 10920, wins: 1 },
    });
    const reopened = createSessionStore(name, noLegacy, draw);
    expect(await reopened.load()).toEqual(state);
    expect(await reopened.spin(revision)).toEqual({ state, applied: false });
    expect(await reopened.load()).toEqual(state);
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it("serializes simultaneous tabs and prevents negative balances and stale resets", async () => {
    const name = databaseName();
    const legacy = () => ({ getItem: (key: string) => key === "safari-balance" ? "100" : null });
    const draw = vi.fn(losingBoard);
    const first = createSessionStore(name, legacy, draw);
    const second = createSessionStore(name, legacy, draw);
    const { revision } = await first.load();
    const results = await Promise.all([first.spin(revision), second.spin(revision)]);
    expect(results.filter(result => result.applied)).toHaveLength(1);
    const current = await second.load();
    expect(current).toMatchObject({ balance: 0, totals: { spins: 1, bet: 100 } });
    expect(await first.reset(revision)).toEqual({ state: current, applied: false });
    expect(await first.spin(current.revision)).toEqual({ state: current, applied: false });
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it("aborts failed outcomes and merges concurrent preference changes", async () => {
    const name = databaseName();
    const first = createSessionStore(name, noLegacy, () => { throw new Error("Draw failed"); });
    const second = createSessionStore(name, noLegacy);
    const before = await first.load();
    await expect(first.spin(before.revision)).rejects.toThrow("Draw failed");
    expect(await second.load()).toEqual(before);
    await Promise.all([first.preferences({ bet: 500 }), second.preferences({ sound: false })]);
    expect(await first.load()).toMatchObject({ bet: 500, sound: false });
  });

  it("keeps lifetime totals after history rolls over and clears both on reset", async () => {
    const store = createSessionStore(databaseName(), noLegacy, losingBoard);
    let state = (await store.preferences({ speed: "Turbo" })).state;
    for (let count = 0; count < 51; count++) {
      state = (await store.spin(state.revision)).state;
    }
    expect(state.history).toHaveLength(50);
    expect(state.history[0].round).toBe(51);
    expect(state.totals).toEqual({ spins: 51, bet: 5100, payout: 0, wins: 0 });
    await store.reset(state.revision);
    expect(await store.load()).toMatchObject({
      balance: 10000, speed: "Turbo", result: null, history: [],
      totals: { spins: 0, bet: 0, payout: 0, wins: 0 },
    });
  });
});
