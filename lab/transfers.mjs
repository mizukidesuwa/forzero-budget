// @ts-check
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {open} from './browser.mjs';

const b=await open();
try {
  // Force a context switch after ANGLE has submitted the split bindings.
  // Diagnostic code only. Never synchronize or consume GL errors in the game.
  await b.call('Page.addScriptToEvaluateOnNewDocument',{source:`
    const other=document.createElement("canvas").getContext("webgl2");
    const proto=WebGL2RenderingContext.prototype, copy=proto.blitFramebuffer;
    window.audit={resolves:0,captures:0,errors:[],irradiance:[],volume:[]};
    const uniform=proto.getUniformLocation,use=proto.useProgram,draw=proto.drawArrays;
    const gather=new WeakSet(),transport=new WeakMap(),current=new WeakMap();
    proto.getUniformLocation=function(p,key){
      const location=uniform.call(this,p,key);
      if(key==='second'&&location)transport.set(p,location);
      if(key==='floorMap'&&location)gather.add(p);
      return location;
    };
    proto.useProgram=function(p){current.set(this,p);return use.call(this,p)};
    proto.drawArrays=function(...args){
      const value=draw.apply(this,args);
      const shader=current.get(this),state=transport.get(shader);
      if(gather.has(shader)||state){
        const [,,w,h]=this.getParameter(this.VIEWPORT);
        const pixels=new Uint8Array(w*h*4);
        this.readPixels(0,0,w,h,this.RGBA,this.UNSIGNED_BYTE,pixels);
        let light=0,occluded=0,open=0;
        for(let i=0;i<pixels.length;i+=4){
          light+=pixels[i]+pixels[i+1]+pixels[i+2];
          if(pixels[i+3]>32)occluded++;
          if(pixels[i+3]<8)open++;
        }
        if(state)audit.volume.push({light,occluded,open,second:!!this.getUniform(shader,state)});
        else audit.irradiance.push({light,occluded,open});
      }
      return value;
    };
    proto.blitFramebuffer=function(...args){
      const src=this.getParameter(this.READ_FRAMEBUFFER_BINDING);
      const dst=this.getParameter(this.DRAW_FRAMEBUFFER_BINDING);
      const before=this.getError();
      other.clear(other.COLOR_BUFFER_BIT);
      other.finish();
      const result=copy.apply(this,args), after=this.getError();
      if(before||after||src===dst) audit.errors.push({args,before,after,alias:src===dst});
      if(args[9]===this.NEAREST) audit.resolves++;
      else if(dst) audit.captures++;
      return result;
    };
  `});
  await b.navigate(pathToFileURL(resolve('dist-v2/six/native/index.html')).href+'?weather=day&map=shunde2');
  for(const [aa,weather] of [['fxaa','rain'],['msaa','rain'],['fxaa','day'],['msaa','day'],['fxaa','rain'],
    ['msaa','rain'],['fxaa','day'],['msaa','rain'],['fxaa','rain']]){
    const result=await b.evaluate(`(async()=>{
      const f=__FORZERO__,gl=f.canvas.getContext('webgl2');
      Object.assign(f.preferences,{aa:'${aa}',weather:'${weather}'});
      f.setActiveWeather('${weather}');
      for(let i=0;i<6;i++) await new Promise(requestAnimationFrame);
      const info=gl.getExtension('WEBGL_debug_renderer_info');
      return {gpu:info&&gl.getParameter(info.UNMASKED_RENDERER_WEBGL),audit,gl:gl.getError(),issues};
    })()`);
    assert.deepEqual(result.audit.errors,[],JSON.stringify(result.audit.errors[0]));
    assert.equal(result.gl,0);
    assert.deepEqual(result.issues,[]);
  }
  const final=await b.evaluate(`({...audit,profile:__SIX_FRAME__})`);
  assert.ok(final.captures>0);
  assert.ok(final.irradiance.length>1);
  assert.ok(final.irradiance.some(/** @param {{light:number,occluded:number,open:number}} r */r=>r.light>0&&r.occluded>0&&r.open>0));
  assert.ok(new Set(final.irradiance.map(/** @param {{light:number}} r */r=>r.light)).size>1,'Stationary lighting did not change');
  assert.equal(final.profile.bounces,2);
  assert.equal(final.volume.length,final.profile.solves*2);
  assert.ok(final.volume.length>=4);
  let reflected=0;
  for(let i=0;i<final.volume.length;i+=2){
    const a=final.volume[i],b=final.volume[i+1];
    assert.ok(!a.second&&b.second);
    assert.ok(a.open&&a.occluded&&a.light>0&&b.light>=a.light);
    reflected+=b.light-a.light;
  }
  assert.ok(reflected>0,'No second bounce energy');
  assert.ok(final.profile.hlod.saved>0 && final.profile.hlod.cells>0);
  assert.ok(final.profile.passes.includes('capture'));
  assert.ok(final.profile.post.includes('tone'));
  assert.ok(!final.profile.post.includes('occlusion'));
  if(process.env.FORZERO_BROWSER_GPU==='software')assert.equal(final.resolves,0);
  if(process.env.FORZERO_BROWSER_GPU==='hardware') assert.ok(final.resolves>0,'No hardware MSAA resolve');
  console.log(JSON.stringify(final));
} finally { await b.close(); }
