import { simulateRtp } from "../src/engine/rtp.ts";

const [, , spins = "1000000", seed = "42"] = process.argv;
console.log(JSON.stringify(simulateRtp(Number(spins), Number(seed)), null, 2));
