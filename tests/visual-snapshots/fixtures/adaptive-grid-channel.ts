const point = (x: number) => ({ x, y: 0.05, layer: "top" })

export const adaptiveGridChannel = {
  layerCount: 1,
  minTraceWidth: 0.1,
  bounds: { minX: -1, maxX: 1, minY: -1, maxY: 1 },
  obstacles: [-0.72, 0.82].map(y => ({
    type: "rect" as const,
    center: { x: 0, y },
    width: 3,
    height: 1,
    layers: ["top"],
    connectedTo: [],
  })),
  connections: [{ name: "signal", pointsToConnect: [point(-0.8), point(0.8)] }],
}
