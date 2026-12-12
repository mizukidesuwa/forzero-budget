// @ts-check

/** @typedef {{vao: WebGLVertexArrayObject, material: number, texture: WebGLTexture, offset: number, count: number}} Mesh */
/** @typedef {[Mesh, Float32Array]} Entry */
/** @typedef {(mesh: Mesh, model: Float32Array, previous?: Mesh, previousModel?: Float32Array) => void} Bind */

/** Merge adjacent indices, then submit disjoint runs without sorting.
 * The buffers retain only numbers, never scene meshes or WebGL handles.
 * @param {WebGL2RenderingContext} gl @returns {(entries:Entry[],bind:Bind)=>void} */
export function createRangeDrawer(gl) {
  const extension = gl.getExtension('WEBGL_multi_draw');
  // Bound scratch space independently of map size. A full queue flushes in order.
  const counts = new Int32Array(64), offsets = new Int32Array(64);
  const bytes = Uint32Array.BYTES_PER_ELEMENT;

  /** @param {number} n */
  function flush(n) {
    if (extension && n > 1) {
      extension.multiDrawElementsWEBGL(gl.TRIANGLES, counts, 0, gl.UNSIGNED_INT, offsets, 0, n);
    } else {
      for (let i=0; i<n; i++) gl.drawElements(gl.TRIANGLES,counts[i],gl.UNSIGNED_INT,offsets[i]);
    }
  }

  return (entries,bind) => {
    let previous, previousModel;
    for (let i=0; i<entries.length;) {
      const entry=entries[i++], mesh=entry[0], model=entry[1];
      if (mesh.vao !== previous?.vao) gl.bindVertexArray(mesh.vao);
      bind(mesh,model,previous,previousModel);
      let offset=mesh.offset, count=mesh.count, n=0;
      while (i<entries.length) {
        const next=entries[i], part=next[0];
        if (part.vao!==mesh.vao || next[1]!==model || part.material!==mesh.material || part.texture!==mesh.texture) break;
        i++;
        if (part.offset===offset+count*bytes) {
          count+=part.count;
        } else {
          offsets[n]=offset;
          counts[n++]=count;
          if (n===counts.length) { flush(n); n=0; }
          offset=part.offset;
          count=part.count;
        }
      }
      if (n===0) gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_INT,offset);
      else {
        offsets[n]=offset;
        counts[n++]=count;
        flush(n);
      }
      previous=mesh;
      previousModel=model;
    }
  };
}
