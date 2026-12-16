import {expect, test} from "bun:test"
import {KiCadRoutingToolsAutorouter} from "../src/index"

test("blocked-net priorities solve a board that all four fixed orderings trap", () => {
  const connection = (name: string, points: number[][]) => ({name,
    pointsToConnect: points.map(([x,y]) => ({x,y,layer: "top"}))})
  const input = {layerCount: 1, minTraceWidth: 0.1,
    bounds: {minX: -5, maxX: 5, minY: -3, maxY: 3},
    obstacles: [
      {type: "rect", center: {x: 0, y: 0}, width: 2, height: 10, layers: ["top"], connectedTo: []},
      {type: "rect", center: {x: 3.5, y: 0}, width: 3, height: 10, layers: ["top"], connectedTo: []},
    ], connections: [
      connection("A", [[-5,0],[-1.2,0]]),
      connection("B", [[-3,-1],[-3,1]]),
      connection("D", [[1.5,-1],[1.5,1]]),
      connection("C", [[1.2,0],[1.8,0]]),
    ]}
  const options = {gridStep: 0.05, clearance: 0.1, maxIterations: 100_000}
  expect(() => new KiCadRoutingToolsAutorouter(input, {...options, maxRouteAttempts: 4}).solveSync()).toThrow()
  const traces = new KiCadRoutingToolsAutorouter(input, {...options, maxRouteAttempts: 5}).solveSync()
  expect(traces).toHaveLength(4)
  expect(traces.find(t => t.connection_name === "A")!.route.some(p => Math.abs(p.y) > 1)).toBe(true)
})
