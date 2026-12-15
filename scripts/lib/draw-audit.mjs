/* global WebGL2RenderingContext */
// Inject before the first context is created. One multi-draw is one API call,
// but its individual ranges and triangles must still be counted in full.
export function auditMultiDraw(record, disable=false) {
  const proto=WebGL2RenderingContext.prototype;
  const original=proto.getExtension;
  const wrapped=new WeakSet();
  proto.getExtension=function(name) {
    if (name!=='WEBGL_multi_draw') return original.call(this,name);
    if (disable) return null;
    const ext=original.call(this,name);
    if (ext && !wrapped.has(ext)) {
      wrapped.add(ext);
      const gl=this, draw=ext.multiDrawElementsWEBGL;
      ext.multiDrawElementsWEBGL=function(mode,counts,first,type,offsets,base,ranges) {
        let indices=0;
        for(let i=0;i<ranges;i++) indices+=counts[first+i];
        record(gl,ranges,indices/3);
        return draw.call(this,mode,counts,first,type,offsets,base,ranges);
      };
      const instanced=ext.multiDrawElementsInstancedWEBGL;
      if (instanced) ext.multiDrawElementsInstancedWEBGL=function(mode,counts,first,type,offsets,base,copies,start,ranges) {
        let indices=0, instances=0;
        for(let i=0;i<ranges;i++) {
          indices+=counts[first+i]*copies[start+i];
          instances+=copies[start+i];
        }
        record(gl,instances,indices/3);
        return instanced.call(this,mode,counts,first,type,offsets,base,copies,start,ranges);
      };
    }
    return ext;
  };
}
