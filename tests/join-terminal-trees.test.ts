import { expect, test } from "bun:test"
import { KiCadRoutingToolsAutorouter } from "../src/index"

test("joining two routed trees connects their nearest terminals", () => {
  const [a, b, c, d] = [-3, -1, 1, 3].map(x => ({ x, y: 0, layer: "top" }))
  const traces = new KiCadRoutingToolsAutorouter({
    layerCount: 1,
    minTraceWidth: 0.1,
    bounds: { minX: -4, maxX: 4, minY: -2, maxY: 2 },
    obstacles: [],
    connections: [
      { name: "left", rootConnectionName: "net", pointsToConnect: [a, b] },
      { name: "right", rootConnectionName: "net", pointsToConnect: [c, d] },
      { name: "join", rootConnectionName: "net", pointsToConnect: [a, d] },
    ],
  }).solveSync()
  expect(traces).toHaveLength(3)
  const join = traces.find(trace => trace.connection_name === "join")!
  expect(join.route[0]).toMatchObject(b)
  expect(join.route.at(-1)).toMatchObject(c)
})
