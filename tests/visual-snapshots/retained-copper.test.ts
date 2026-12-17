import { expect, test } from "bun:test"
import "./fixtures/svg-snapshot-matcher"
import { renderRoutingRepro, type RoutingReproInput } from "./fixtures/render-routing-repro"

const topPoint = (x: number, y: number) => ({ x, y, layer: "top" as const })

const inputSrj: RoutingReproInput = {
  layerCount: 1,
  minTraceWidth: 0.15,
  bounds: { minX: -5, maxX: 5, minY: -5, maxY: 5 },
  obstacles: [],
  connections: [{ name: "signal", pointsToConnect: [topPoint(-4, 0), topPoint(4, 0)] }],
  traces: [{
    type: "pcb_trace",
    pcb_trace_id: "pcb_trace_fixed",
    connection_name: "foreign",
    route: [topPoint(0, -4), topPoint(0, 4)].map((point) => ({
      ...point, route_type: "wire", width: 0.2,
    })),
  }],
}
const routingOptions = { clearance: 0.2 }

test("routes around retained copper", async () => {
  await expect(renderRoutingRepro({ inputSrj, routingOptions })).toMatchSvgSnapshot(import.meta.path, { tolerance: 0 })
})
