import { expect, test } from "bun:test"
import { KiCadRoutingToolsAutorouter } from "../src/index"

const input = {
  layerCount: 1,
  minTraceWidth: 0.1,
  bounds: { minX: -5, maxX: 5, minY: -1, maxY: 1 },
  obstacles: [],
  connections: [{ name: "signal", pointsToConnect: [
    { x: -4, y: 0, layer: "top" },
    { x: 4, y: 0, layer: "top" },
  ] }],
}

test("a capped search reports the limit and can earn more budget", () => {
  expect(() => new KiCadRoutingToolsAutorouter(input, {
    maxIterations: 10,
  }).solveSync()).toThrow("search limit reached")
  const traces = new KiCadRoutingToolsAutorouter(input, {
    maxIterations: 10, maxIterationsCeiling: 200,
  }).solveSync()
  expect(traces).toHaveLength(1)
  expect(traces[0].route.at(-1)).toMatchObject({ x: 4, y: 0 })
})

test("an exhausted search does not recommend a larger iteration budget", () => {
  expect(() => new KiCadRoutingToolsAutorouter({ ...input,
    obstacles: [{ type: "rect", center: { x: 0, y: 0 }, width: 1,
      height: 4, layers: ["top"], connectedTo: [] }],
  }, { maxIterations: 100_000 }).solveSync()).toThrow("search exhausted without a legal path")
})
