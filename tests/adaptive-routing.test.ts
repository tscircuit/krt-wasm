import { expect, test } from "bun:test"
import { createKiCadRoutingToolsAutorouter } from "../src/index"
import { adaptiveGridChannel } from "./visual-snapshots/fixtures/adaptive-grid-channel"

const point = (x: number, y: number) => ({ x, y, layer: "top" })

test("the default autorouter refines the grid while preserving clearance", async () => {
  const fixed = await createKiCadRoutingToolsAutorouter({ adaptiveRouting: false })(adaptiveGridChannel)
  expect(() => fixed.solveSync()).toThrow("without a legal path")

  const router = await createKiCadRoutingToolsAutorouter()(adaptiveGridChannel)
  const [trace] = await router.solve()
  expect(trace.route).toEqual([
    { route_type: "wire", ...point(-0.8, 0.05), width: 0.1 },
    { route_type: "wire", ...point(0.8, 0.05), width: 0.1 },
  ])

  const tighter = await createKiCadRoutingToolsAutorouter({ clearance: 0.23 })(adaptiveGridChannel)
  expect(() => tighter.solveSync()).toThrow("without a legal path")
})

test("branch recovery returns every connection or fails with retained copper in place", async () => {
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
  const options = { gridStep: 0.025, maxRouteAttempts: 1 }
  const fixed = await createKiCadRoutingToolsAutorouter(options)(input)
  expect(() => fixed.solveSync()).toThrow("without a legal path")

  const adaptive = createKiCadRoutingToolsAutorouter({ ...options, adaptiveRouting: true })
  const complete = await (await adaptive(input)).solve()
  expect(complete.map(trace => trace.connection_name).sort()).toEqual(["crossing", "long"])

  const [long, crossing] = input.connections
  const retained = await createKiCadRoutingToolsAutorouter(options)({ ...input, connections: [long] })
  const blocked = await adaptive({ ...input, connections: [crossing], traces: retained.solveSync() })
  expect(() => blocked.solveSync()).toThrow("Branch recovery reached 0/1 branches")
})

test("two distinct terminals require copper even if they round to the same cell", async () => {
  const input = {
    layerCount: 1,
    minTraceWidth: 0.04,
    bounds: { minX: -1, maxX: 1, minY: -1, maxY: 1 },
    obstacles: [],
    connections: [{ name: "signal", pointsToConnect: [point(0.01, 0), point(0.04, 0)] }],
  }
  const fixed = await createKiCadRoutingToolsAutorouter({ adaptiveRouting: false })(input)
  expect(() => fixed.solveSync()).toThrow("distinct terminals")

  const [trace] = await (await createKiCadRoutingToolsAutorouter()(input)).solve()
  expect(trace.route).toEqual([
    { route_type: "wire", ...point(0, 0), width: 0.04 },
    { route_type: "wire", ...point(0.05, 0), width: 0.04 },
  ])
})

test("terminals on shared pad copper need no extra wire", async () => {
  const router = await createKiCadRoutingToolsAutorouter({ adaptiveRouting: false })({
    layerCount: 1,
    minTraceWidth: 0.1,
    bounds: { minX: -1, maxX: 1, minY: -1, maxY: 1 },
    obstacles: [{ type: "rect", center: { x: 0, y: 0 }, width: 0.3, height: 0.2, layers: ["top"], connectedTo: ["signal"] }],
    connections: [{ name: "signal", pointsToConnect: [point(0.01, 0), point(0.04, 0)] }],
  })
  expect(await router.solve()).toEqual([])
})

test("the routing preset uses the board's clearance without overriding a stricter rule", async () => {
  const fixedGrid = createKiCadRoutingToolsAutorouter({ adaptiveRouting: false })
  const declared = await fixedGrid({ ...adaptiveGridChannel, defaultObstacleMargin: 0.1 })
  expect(await declared.solve()).toHaveLength(1)

  const requested = createKiCadRoutingToolsAutorouter({ clearance: 0.1 })
  const stricter = await requested({ ...adaptiveGridChannel, defaultObstacleMargin: 0.23 })
  expect(() => stricter.solveSync()).toThrow("without a legal path")
})
