import { expect, test } from "bun:test"
import "./fixtures/svg-snapshot-matcher"
import { renderRoutingRepro, type RoutingReproInput } from "./fixtures/render-routing-repro"

const pad = ({ x, y, width, height }: { x: number; y: number; width: number; height: number }) => ({
  type: "rect" as const, center: { x, y }, width, height, layers: ["top"], connectedTo: [],
})

const inputSrj: RoutingReproInput = {
  layerCount: 2,
  minTraceWidth: 0.1,
  bounds: { minX: -1, maxX: 4, minY: -1, maxY: 1 },
  obstacles: [{ ...pad({ x: 0, y: 0, width: 1, height: 1 }), connectedTo: ["pcb_port_input"] }],
  connections: [{
    name: "signal",
    source_trace_id: "source_trace_input",
    pointsToConnect: [
      { x: 0, y: 0, layers: ["top", "bottom"], pcb_port_id: "pcb_port_input" },
      { x: 3, y: 0, layer: "bottom" },
    ],
  }],
}

test("honors the pad layer identified by pcb_port_id", async () => {
  await expect(renderRoutingRepro({ inputSrj })).toMatchSvgSnapshot(import.meta.path, { tolerance: 0 })
})
