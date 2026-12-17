import { expect, test } from "bun:test"
import type { SimpleRouteJson, SimplifiedPcbTrace } from "tscircuit"
import { findUnrepresentedNets } from "../benchmarks/find-unrepresented-nets"

test("benchmark coverage rejects a trace with two coincident wire points", () => {
  const board: SimpleRouteJson = {
    bounds: { minX: 0, minY: 0, maxX: 2, maxY: 2 },
    layerCount: 2,
    minTraceWidth: 0.1,
    obstacles: [],
    connections: [
      {
        name: "signal",
        pointsToConnect: [
          { x: 0, y: 0, layer: "top", pcb_port_id: "port_a" },
          { x: 1, y: 0, layer: "top", pcb_port_id: "port_b" },
        ],
      },
    ],
  }
  const wire = { route_type: "wire", x: 0, y: 0, layer: "top", width: 0.1 } as const
  const trace: SimplifiedPcbTrace = {
    type: "pcb_trace",
    pcb_trace_id: "pcb_trace_empty",
    connection_name: "signal",
    route: [wire, { ...wire }],
  }

  expect(findUnrepresentedNets(board, [trace])).toEqual(["signal"])
})
