import { setSurfaceWorkerSource } from './world/maps/shunde2/surface-worker.js';

// Both offline formats can start the worker from their own bundle without another URL or copy on disk.
export function startRuntime(bundle) {
  if (typeof document !== 'undefined') {
    setSurfaceWorkerSource(() => new Blob(['(', bundle.toString(), ')()'], { type: 'text/javascript' }));
    void import('./entry.js');
  } else {
    self.onmessage = async () => {
      try {
        const { preparePark2Layers } = await import('./world/maps/shunde2.js');
        const meshes = preparePark2Layers();
        const buffers = meshes.flatMap(mesh => [mesh.indices.buffer,
          ...mesh.channels.flatMap(channel => [channel.values.buffer, channel.ids.buffer])]);
        self.postMessage(meshes, [...buffers, meshes[0].materials.buffer]);
      } catch (error) {
        self.postMessage({ error: String(error) });
      }
    };
  }
}
