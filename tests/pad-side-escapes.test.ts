import { expect, test } from "bun:test"
import { KiCadRoutingToolsAutorouter } from "../src/index"
test("an SMD pad can escape its short side when both long-axis exits are blocked", () => {
  const input = {layerCount: 1, minTraceWidth: 0.1,
    bounds: {minX: -5, maxX: 5, minY: -2, maxY: 5},
    obstacles: [{type: "rect", center: {x: 0, y: 0}, width: 2, height: 1, layers: ["top"], connectedTo: ["P"]},
      ...[-1.3, 1.3].map(x => ({type: "rect", center: {x, y: 0}, width: 0.4, height: 0.4, layers: ["top"], connectedTo: ["other"]}))],
    connections: [{name: "signal", pointsToConnect: [{x: 0, y: 0, layer: "top", pointId: "P"}, {x: 0, y: 3, layer: "top"}]}]}
  const traces = new KiCadRoutingToolsAutorouter(input, {clearance: 0.1, gridStep: 0.1}).solveSync()
  expect(traces).toHaveLength(1)
  expect(traces[0].route.filter(p => p.route_type === "wire").every(p => p.x === 0)).toBe(true)
})
