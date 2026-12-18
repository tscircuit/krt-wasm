import { resolve } from "node:path"
import { KiCadRoutingToolsAutorouter } from "../src/index"
import { expandObstacleConnectedToSameNetIds } from "../src/routing-input"
import { finishRouting } from "../src/recovery/finish-routing"
import { findUnrepresentedNets } from "./find-unrepresented-nets"

const [checkpointModule, evaluator, board, output] = process.argv.slice(2)
if (!checkpointModule || !evaluator || !board || !output) {
  throw new Error("Usage: bun benchmarks/recover-branches.ts <benchmark WASM grid_router.js> <autorouter checkout> <board SRJ> <output JSON>")
}

const { routeBranchCheckpoint, upstream_version } = await import(resolve(checkpointModule))
const { evaluateRelaxedDrc } = await import(resolve(evaluator, "lib/testing/evaluate-relaxed-drc.ts"))
const input = await Bun.file(board).json()
const checkpointOptions = {
  gridStep: 0.075, clearance: 0.1, maxIterations: 500_000,
  viaCost: 24_000, ripUpCongestionCost: 4_000, hWeight: 1.8,
}
const maxBranchAttempts = 420
const start = performance.now()
const checkpoint = routeBranchCheckpoint(expandObstacleConnectedToSameNetIds(input), checkpointOptions, maxBranchAttempts)
const repaired = finishRouting(input, checkpoint.traces, checkpointOptions.clearance, checkpointOptions.gridStep / 2,
  (localInput, options) => new KiCadRoutingToolsAutorouter(localInput, options).solveSync())
if (!repaired) throw new Error(`KRT recovery exhausted at ${checkpoint.routedBranches}/${checkpoint.plannedBranches} branches`)

const { traces } = repaired
const { errors: drcErrors } = evaluateRelaxedDrc({
  inputSrj: input, srjWithPointPairs: input, routedTraces: traces,
})
const unrepresentedNets = findUnrepresentedNets(input, traces)
const summary = {
  board, kernel: upstream_version(),
  initialBranches: checkpoint.routedBranches, plannedBranches: checkpoint.plannedBranches,
  options: { checkpointOptions, maxBranchAttempts },
  attempts: repaired.attempts, recoveryAttempts: repaired.recoveryAttempts, recoveryCandidates: repaired.recoveryCandidates,
  elapsedMs: performance.now() - start, drcErrors, unrepresentedNets,
}
if (drcErrors.length || unrepresentedNets.length) {
  console.error(JSON.stringify(summary, null, 2))
  process.exit(1)
}
await Bun.write(output, JSON.stringify({ ...summary, traces }))
console.log(JSON.stringify(summary, null, 2))
