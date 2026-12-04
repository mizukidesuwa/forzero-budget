// @ts-check
/** @typedef {{vertices:Float64Array,indices:Uint32Array}} SurfaceMesh */
/** @type {(() => Blob) | undefined} */
let source;
/** @param {() => Blob} create */
export function setSurfaceWorkerSource(create) { source = create; }

/** @returns {Promise<SurfaceMesh[]> | null} */
export function requestSurfaceMeshes() {
  if (!source || typeof Worker === 'undefined') return null;
  const url = URL.createObjectURL(source());
  return new Promise((resolve, reject) => {
    let worker;
    try { worker = new Worker(url); }
    catch (error) { URL.revokeObjectURL(url); reject(error); return; }
    const finish = () => { worker.terminate(); URL.revokeObjectURL(url); };
    worker.onmessage = ({ data }) => {
      finish();
      if (Array.isArray(data) && data.length === 2) resolve(data);
      else reject(new Error(data?.error ?? 'Invalid surface mesh'));
    };
    worker.onerror = worker.onmessageerror = () => { finish(); reject(new Error('Surface worker failed')); };
    worker.postMessage(null);
  });
}
