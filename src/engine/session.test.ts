import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { JACKPOT_PRIZE, generateBoard, SYMBOLS } from "./game";
import { WHEEL, WHEEL_SIZE, FREE_SPIN_AWARD, type AnimalId } from "./animal";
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

describe("Animal Spin in the saved game", () => {
  const withAnimalRng = (value: number) => () => value;
  /** An RNG value that lands on the first segment of the given symbol. */
  const landOn = (id: AnimalId) => withAnimalRng((WHEEL.indexOf(id) + 0.5) / WHEEL_SIZE);

  it("migrates older saves: keeps balance, history and casino totals, adds Animal Spin defaults", async () => {
    const name = databaseName();
    // A save written before Animal Spin existed.
    const older = {
      revision: 4,
      balance: 7500,
      board: allLions(),
      result: null,
      freeSpins: 0,
      bet: 200,
      speed: "Quick",
      autoSpins: 25,
      sound: false,
      notify: true,
      history: [{ round: 1, bet: 100, payout: 0, net: -100, combo: false, free: false }],
      totals: { spins: 1, bet: 100, payout: 0, wins: 0 },
    };
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore("session");
      request.onsuccess = () => {
        const tx = request.result.transaction("session", "readwrite");
        tx.objectStore("session").put(older, "current");
        tx.oncomplete = () => { request.result.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
      request.onerror = () => reject(request.error);
    });
    const state = await createSessionStore(name, noLegacy, undefined, withAnimalRng(0)).load();
    expect(state).toMatchObject({
      balance: 7500,
      bet: 200,
      sound: false,
      game: "casino",
      history: [{ round: 1, net: -100 }],
      totals: { spins: 1, bet: 100 },
      animal: { stakes: [], result: null, history: [], totals: { spins: 0, stake: 0, payout: 0, wins: 0 } },
    });
  });

  it("debits the stake, pays the winner and stores the result in one step", async () => {
    const store = createSessionStore(databaseName(), noLegacy, undefined, landOn("lion"));
    const { revision } = await store.load();
    const selected = await store.setAnimalStakes([{ segment: WHEEL.indexOf("lion"), amount: 100 }, { segment: WHEEL.indexOf("rhino"), amount: 100 }]);
    const { state, applied } = await store.spinAnimal(selected.state.revision, [{ segment: WHEEL.indexOf("lion"), amount: 100 }, { segment: WHEEL.indexOf("rhino"), amount: 100 }]);
    // Two segments at TZS 100 each cost 200. Lion lands and pays 2760.
    expect(applied).toBe(true);
    expect(state.balance).toBe(10000 - 200 + 2760);
    expect(state.animal.result).toMatchObject({ winner: "lion", win: true, stake: 200, payout: 2760, segment: WHEEL.indexOf("lion"), round: 1 });
    expect(state.animal.totals).toMatchObject({ spins: 1, stake: 200, payout: 2760, wins: 1 });
    expect(state.totals.spins).toBe(0); // casino totals untouched
    expect(revision).toBe(0);
  });

  it("records a loss without paying out", async () => {
    const store = createSessionStore(databaseName(), noLegacy, undefined, landOn("buffalo"));
    const { revision } = await store.load();
    const { state } = await store.spinAnimal(revision, [{ segment: WHEEL.indexOf("lion"), amount: 100 }]);
    expect(state.animal.result).toMatchObject({ winner: "buffalo", win: false, payout: 0 });
    expect(state.balance).toBe(9900);
  });

  it("refuses insufficient credits, invalid selections and stale revisions without changing anything", async () => {
    // A losing draw leaves 9900. Stakes totalling 10000 are then more than the balance.
    const poor = createSessionStore(databaseName(), noLegacy, undefined, withAnimalRng(0.999));
    const before = await poor.load();
    const lost = await poor.spinAnimal(before.revision, [{ segment: WHEEL.indexOf("lion"), amount: 100 }]);
    expect(lost.state.balance).toBe(9900);
    const { applied: noCredit, state: unchanged } = await poor.spinAnimal(lost.state.revision, [{ segment: WHEEL.indexOf("lion"), amount: 10000 }]);
    expect(noCredit).toBe(false);
    expect(unchanged.balance).toBe(9900);

    const store = createSessionStore(databaseName(), noLegacy, undefined, withAnimalRng(0));
    const { revision } = await store.load();
    const invalid = await store.spinAnimal(revision, [{ segment: 99, amount: 100 }]);
    expect(invalid.applied).toBe(false);
    expect(invalid.state.balance).toBe(10000);
    const stale = await store.spinAnimal(revision + 5, [{ segment: WHEEL.indexOf("lion"), amount: 100 }]);
    expect(stale.applied).toBe(false);
    expect(stale.state.animal.result).toBeNull();
  });

  it("recovers the same winner and balance after a refresh, without another draw", async () => {
    const name = databaseName();
    const draw = vi.fn(withAnimalRng(0.5));
    const first = createSessionStore(name, noLegacy, undefined, draw);
    const { revision } = await first.load();
    const { state } = await first.spinAnimal(revision, [{ segment: WHEEL.indexOf("leopard"), amount: 100 }]);
    expect(draw).toHaveBeenCalledTimes(1);

    const reopened = createSessionStore(name, noLegacy, undefined, draw);
    expect(await reopened.load()).toEqual(state);
    // Replaying the same revision does not debit, draw or pay again.
    expect(await reopened.spinAnimal(revision, [{ segment: WHEEL.indexOf("leopard"), amount: 100 }])).toEqual({ state, applied: false });
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it("lets only one tab settle a spin from the same revision", async () => {
    const name = databaseName();
    const draw = vi.fn(landOn("lion"));
    const tabA = createSessionStore(name, noLegacy, undefined, draw);
    const tabB = createSessionStore(name, noLegacy, undefined, draw);
    const { revision } = await tabA.load();
    const results = await Promise.all([
      tabA.spinAnimal(revision, [{ segment: WHEEL.indexOf("lion"), amount: 100 }]),
      tabB.spinAnimal(revision, [{ segment: WHEEL.indexOf("lion"), amount: 100 }]),
    ]);
    expect(results.filter(result => result.applied)).toHaveLength(1);
    expect(draw).toHaveBeenCalledTimes(1);
    expect((await tabB.load()).balance).toBe(10000 - 100 + 2760);
  });

  it("adds free Casino spins when Free lands, debiting only the stake", async () => {
    const store = createSessionStore(databaseName(), noLegacy, undefined, landOn("free"));
    const { revision } = await store.load();
    const { state } = await store.spinAnimal(revision, [{ segment: WHEEL.indexOf("free"), amount: 100 }]);
    expect(state.animal.result).toMatchObject({ winner: "free", win: true, payout: 0, freeSpins: FREE_SPIN_AWARD });
    expect(state.freeSpins).toBe(FREE_SPIN_AWARD);
    expect(state.balance).toBe(9900);
  });

  it("lets the last stake be removed by saving an empty list", async () => {
    const store = createSessionStore(databaseName(), noLegacy, undefined, withAnimalRng(0));
    const { state: set } = await store.setAnimalStakes([{ segment: 1, amount: 700 }]);
    const { state: cleared } = await store.setAnimalStakes([]);
    expect(set.animal.stakes).toEqual([{ segment: 1, amount: 700 }]);
    expect(cleared.animal.stakes).toEqual([]);
  });

  it("clears results and stakes on reset, and keeps the chosen game", async () => {
    const store = createSessionStore(databaseName(), noLegacy, undefined, withAnimalRng(0));
    const { revision } = await store.load();
    const { state: selected } = await store.setAnimalStakes([{ segment: WHEEL.indexOf("lion"), amount: 100 }]);
    const { state: played } = await store.spinAnimal(selected.revision, [{ segment: WHEEL.indexOf("lion"), amount: 100 }]);
    const { state } = await store.reset(played.revision);
    expect(state).toMatchObject({ balance: 10000, animal: { result: null, history: [], stakes: [] } });
    expect(revision).toBe(0);
  });

  it("saves the game choice and rejects an unknown game", async () => {
    const store = createSessionStore(databaseName(), noLegacy, undefined, withAnimalRng(0));
    expect((await store.preferences({ game: "animal" })).state.game).toBe("animal");
    expect((await store.preferences({ game: "poker" as never })).state.game).toBe("animal");
  });
});
