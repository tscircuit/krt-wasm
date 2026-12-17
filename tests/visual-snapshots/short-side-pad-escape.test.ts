import { expect, test } from "bun:test"
import "./fixtures/svg-snapshot-matcher"
import { renderRoutingRepro, type RoutingReproInput } from "./fixtures/render-routing-repro"

const topPoint = (x: number, y: number) => ({ x, y, layer: "top" as const })

const pad = ({ x, y, width, height }: { x: number; y: number; width: number; height: number }) => ({
  type: "rect" as const, center: { x, y }, width, height, layers: ["top"], connectedTo: [],
})

const inputSrj: RoutingReproInput = {
  layerCount: 1,
  minTraceWidth: 0.1,
  bounds: { minX: -2, maxX: 2, minY: -1, maxY: 3.5 },
  obstacles: [
    { ...pad({ x: 0, y: 0, width: 2, height: 1 }), connectedTo: ["signal_pad"] },
    ...[-1.3, 1.3].map((x) => pad({ x, y: 0, width: 0.4, height: 0.4 })),
  ],
  connections: [{
    name: "signal",
    pointsToConnect: [{ ...topPoint(0, 0), pointId: "signal_pad" }, topPoint(0, 3)],
  }],
}
const routingOptions = { clearance: 0.1, gridStep: 0.1 }

test("escapes an SMD pad from its short side", async () => {
  await expect(renderRoutingRepro({ inputSrj, routingOptions })).toMatchSvgSnapshot(import.meta.path, { tolerance: 0 })
})
