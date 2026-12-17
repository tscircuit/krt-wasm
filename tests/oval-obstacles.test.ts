import {expect, test} from "bun:test"
import {KiCadRoutingToolsAutorouter} from "../src/index"
const board = {layerCount: 1,minTraceWidth: 0.1,
  bounds: {minX: 0,maxX: 0.5,minY: 0,maxY: 0.5},
  connections: [{name: "diagonal",pointsToConnect: [
    {x: 0,y: 0,layer: "top"}, {x: 0.5,y: 0.5,layer: "top"},
  ]}]}
const pads = (diameter: number) => [{x: 0.5,y: 0},{x: 0,y: 0.5}].map(center => ({
  type: "oval",center,width: diameter,height: diameter,layers: ["top"],connectedTo: [],
}))
test("circular pad clearance leaves a valid diagonal channel open", () => {
  const traces = new KiCadRoutingToolsAutorouter({...board,obstacles: pads(0.25)},
    {gridStep: 0.05,clearance: 0.1}).solveSync()
  expect(traces).toHaveLength(1)
  const route = traces[0].route
  for (let segment=1;segment<route.length;segment++) {
    const start=route[segment-1],end=route[segment]
    for (let i=0;i<=100;i++) for (const pad of pads(0.25)) {
      const x=start.x+(end.x-start.x)*i/100,y=start.y+(end.y-start.y)*i/100
      expect(Math.hypot(x-pad.center.x,y-pad.center.y)-0.125-0.05).toBeGreaterThanOrEqual(0.1)
    }
  }
})
test("overlapping circular keepouts still prevent routing", () => {
  expect(() => new KiCadRoutingToolsAutorouter({...board,obstacles: pads(0.45)},
    {gridStep: 0.05,clearance: 0.1}).solveSync()).toThrow()
})
