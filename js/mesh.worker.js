import { prepareMesh } from './geometry.js';

self.onmessage = ({ data: { id, rgb, depth, w, h, plate } }) => {
  const mesh = prepareMesh(rgb, depth, w, h, plate);
  self.postMessage(
    { id, mesh },
    [
      mesh.rgb,
      mesh.depth,
      mesh.geometry,
      mesh.indices,
      mesh.back,
      mesh.hist,
      mesh.subject,
      mesh.plate?.mask,
      mesh.plate?.color,
      mesh.continuous,
      mesh.plate?.continuous,
    ]
      .filter(Boolean)
      .map((a) => a.buffer),
  );
};
