import { setSurfaceWorkerSource } from './world/maps/shunde2/surface-worker.js';

// Both offline formats can start the worker from their own bundle without another URL or copy on disk.
export function startRuntime(bundle) {
  if (typeof document !== 'undefined') {
    setSurfaceWorkerSource(() => new Blob(['(', bundle.toString(), ')()'], { type: 'text/javascript' }));
    void import('./entry.js');
  } else {
    self.onmessage = async () => {
      try {
        const { generatePark2SurfaceMeshes } = await import('./world/maps/shunde2.js');
        const meshes = generatePark2SurfaceMeshes();
        self.postMessage(meshes, meshes.flatMap(mesh => [mesh.vertices.buffer, mesh.indices.buffer]));
      } catch (error) {
        self.postMessage({ error: String(error) });
      }
    };
  }
}
