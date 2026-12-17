import { resolve } from "node:path"
import { KiCadRoutingToolsAutorouter, getKiCadRoutingToolsVersion } from "../src/index"
import { findUnrepresentedNets } from "./find-unrepresented-nets"

const [checkpointModule, evaluator, board, output] = process.argv.slice(2)
if (!checkpointModule || !evaluator || !board || !output) {
  throw new Error(
    "Usage: bun benchmarks/replay-krt-portfolio.ts <benchmark WASM grid_router.js> <autorouter checkout> <board SRJ> <output JSON>",
  )
}

const { evaluateRelaxedDrc } = await import(resolve(evaluator, "lib/testing/evaluate-relaxed-drc.ts"))
const input = await Bun.file(board).json()
const base = { clearance: 0.1, maxIterations: 2_000_000, maxRouteAttempts: 12 }
const profiles = [
  { ...base, gridStep: 0.05 },
  {
    ...base,
    gridStep: 0.075,
    maxIterations: 900_000,
    layerDirectionPreferences: Array.from({ length: input.layerCount ?? 2 }, (_, layer) => layer % 2),
    directionPreferenceCost: 1_300,
    viaCost: 15_000,
  },
  {
    ...base,
    gridStep: 0.075,
    maxIterations: 1_300_000,
    maxRouteAttempts: 1,
    maxRipUpAttempts: 100,
    ripUpCongestionCost: 7_000,
    viaCost: 18_000,
  },
]

for (const [index, options] of profiles.entries()) {
  let traces
  try {
    traces = new KiCadRoutingToolsAutorouter(input, options).solveSync()
  } catch (error) {
    if (!String(error).startsWith("KRT GridRouter exhausted route-plan retries")) throw error
    continue
  }
  const { errors, circuitJson } = evaluateRelaxedDrc({
    inputSrj: input,
    srjWithPointPairs: input,
    routedTraces: traces,
  })
  if (errors.length || findUnrepresentedNets(input, traces).length) continue
  await Bun.write(output, JSON.stringify({
    board,
    kernel: getKiCadRoutingToolsVersion(),
    profile: index + 1,
    options,
    traces,
    circuitJson,
  }))
  console.log(`KRT profile ${index + 1} passed benchmark DRC and net coverage`)
  process.exit(0)
}

const checkpointRunner = resolve(import.meta.dir, "recover-branches.ts")
const recovery = Bun.spawn([process.execPath, checkpointRunner, checkpointModule, evaluator, board, output], {
  stdout: "inherit",
  stderr: "inherit",
})
process.exit(await recovery.exited)
