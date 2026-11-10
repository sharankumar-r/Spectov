/**
 * ShadowBench Phase 1 Smoke Benchmark
 * Validates baseline execution overhead and micro-task timing.
 */
import { performance } from 'node:perf_hooks';

console.log('[ShadowBench] Running smoke benchmark...');

const iterations = 10_000;
const start = performance.now();

let checksum = 0;
for (let i = 0; i < iterations; i++) {
  checksum += (i * 31) ^ (i >> 3);
}

const durationMs = performance.now() - start;
const opsPerSec = Math.round((iterations / durationMs) * 1000);

console.log(`[ShadowBench] Iterations: ${iterations}`);
console.log(`[ShadowBench] Duration: ${durationMs.toFixed(3)} ms`);
console.log(`[ShadowBench] Throughput: ${opsPerSec.toLocaleString()} ops/sec`);
console.log(`[ShadowBench] Checksum: ${checksum}`);
console.log('[ShadowBench] Smoke benchmark PASSED.');
process.exit(0);
