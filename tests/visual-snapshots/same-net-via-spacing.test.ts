import { expect, test } from "bun:test"
import "./fixtures/svg-snapshot-matcher"
import { renderRoutingRepro, type RoutingReproInput } from "./fixtures/render-routing-repro"

const topPoint = (x: number, y: number) => ({ x, y, layer: "top" as const })

const inputSrj: RoutingReproInput = {
  layerCount: 2,
  minTraceWidth: 0.1,
  bounds: { minX: -1.7, maxX: 1.7, minY: -0.6, maxY: 0.6 },
  obstacles: [],
  connections: [{
    name: "signal",
    pointsToConnect: [topPoint(-1, 0), { x: 1, y: 0, layer: "bottom" }],
  }],
  traces: [{
    type: "pcb_trace",
    pcb_trace_id: "pcb_trace_fixed",
    connection_name: "signal",
    route: [{ route_type: "via", x: -0.8, y: 0, from_layer: "top", to_layer: "bottom" }],
  }],
}
const routingOptions = { clearance: 0.1, gridStep: 0.05 }

test("leaves clearance around a retained via on the same net", async () => {
  await expect(renderRoutingRepro({ inputSrj, routingOptions })).toMatchSvgSnapshot(import.meta.path, { tolerance: 0 })
})
