import { expect, test } from "bun:test"
import { KiCadRoutingToolsAutorouter } from "../src/index"
const makeInput = (sameNet: boolean) => {
  const points = [-4, 4, -3, 3].map((x, i) => ({x, y: 0, layer: "top", pointId: `p${i}`}))
  return {
    layerCount: 1, minTraceWidth: 0.15,
    bounds: {minX: -5, maxX: 5, minY: -0.1, maxY: 0.1},
    obstacles: points.map((p, i) => ({type: "rect", center: {x: p.x, y: 0}, width: 0.2,
      height: 0.2, layers: ["top"], connectedTo: [`p${i}`, sameNet || i < 2 ? "signal" : "other"]})),
    connections: [{name: "a", pointsToConnect: points.slice(0, 2)},
      {name: "b", pointsToConnect: points.slice(2)}],
  }
}
test("same-net copper remains connectable across disjoint connection aliases", () => {
  const input = makeInput(true)
  const before = JSON.stringify(input)
  const traces = new KiCadRoutingToolsAutorouter(input, {clearance: 0.1, gridStep: 0.05}).solveSync()
  expect(traces).toHaveLength(2)
  expect(traces.map(t => t.connection_name)).toEqual(["a", "b"])
  expect(JSON.stringify(input)).toBe(before)
})
test("different electrical nets still block each other", () => {
  expect(() => new KiCadRoutingToolsAutorouter(makeInput(false), {clearance: 0.1, gridStep: 0.05}).solveSync()).toThrow()
})
