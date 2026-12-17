import { expect, test } from "bun:test"
import { KiCadRoutingToolsAutorouter } from "../src/index"

const point = (x: number, y: number) => ({ x, y, layer: "top" })
const input = {
  layerCount: 1,
  minTraceWidth: 0.1,
  bounds: { minX: -3, maxX: 3, minY: -2, maxY: 2 },
  obstacles: [],
  connections: [
    { name: "long", pointsToConnect: [point(-3, 0), point(3, 0)] },
    { name: "crossing", pointsToConnect: [point(0, -1), point(0, 1)] },
  ],
}
const options = { gridStep: 0.1, clearance: 0.1, maxRouteAttempts: 1 }

test("recover a blocked connection by moving its blocker and restoring both nets", () => {
  expect(() => new KiCadRoutingToolsAutorouter(input, options).solveSync()).toThrow()
  const traces = new KiCadRoutingToolsAutorouter(input, {
    ...options, maxRipUpAttempts: 2,
  }).solveSync()
  expect(traces).toHaveLength(2)
  expect(traces.find(trace => trace.connection_name === "long")?.route
    .some(point => Math.abs(point.y) >= 1.2)).toBe(true)
  expect(traces.find(trace => trace.connection_name === "crossing")?.route)
    .toHaveLength(2)
})

test("retained traces cannot be ripped up to complete an impossible connection", () => {
  const [long, crossing] = input.connections
  const [fixed] = new KiCadRoutingToolsAutorouter({ ...input, connections: [long] },
    options).solveSync()
  expect(() => new KiCadRoutingToolsAutorouter({
    ...input, connections: [crossing], traces: [fixed],
  }, { ...options, maxRipUpAttempts: 2 }).solveSync()).toThrow()
})
