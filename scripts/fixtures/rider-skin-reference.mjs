// Hand-authored from visual references listed in FORZERO-ROUTE-SKIN-DESIGN.md.
// These exercise the prompt's edit recipes, not a sampled external model.
import { riderSkinTemplate } from '../../src/data/rider-skin-prompt.js';

function character(id, label, palette) {
  const result = riderSkinTemplate(), { spec } = result, { parts } = spec.model;
  Object.assign(spec, { id, label });
  Object.assign(spec.palette, palette);
  const part = name => parts.find(p => p.id === name);
  const add = (id, primitive, material, center, size, anchor='head', yaw=0, roll=0) =>
    parts.push({id, primitive, material, center, size, anchor, yaw, roll});
  const taper = (id, material, from, to, radius, radius2, anchor='head') =>
    parts.push({id, primitive:'tube', material, from, to, radius, radius2, anchor});
  return { result, part, add, taper };
}

function commuter() {
  const { result, add } = character('leaf', '雨后 · Leaf', {
    coat:'#92ad3d', ink:'#294265', skin:'#c59172', hair:'#402d29',
  });
  add('crop','bevel-box','hair',[.056,1.686,0],[.212,.14,.23],'head',0,-.19);
  add('nape','bevel-box','hair',[-.018,1.608,0],[.096,.17,.21],'head',0,-.18);
  add('collar','bevel-box','coat',[-.017,1.432,0],[.17,.118,.202],'neck',0,-.18);
  for (const side of ['left','right']) result.spec.model.parts.find(p => p.id === side+'_forearm').material = 'coat';
  result.unresolved = ['Helmet omitted. Cropped hair and unmarked face are design choices.'];
  return result;
}

function trailRider(stage) {
  const { result, add, taper, part } = character('strata', '山脊 · Strata', {
    coat:'#346999', ink:'#202e44', skin:'#ac6946', hair:'#382524', lens:'#4cb4c4', trim:'#f9cc58', seam:'#29406b',
  });
  for (const side of ['left','right']) part(side+'_forearm').material = 'seam';
  result.unresolved = ['Helmet and pack omitted. Hairstyle is illustrative.'];
  if (stage === 'draft') return result;
  add('hair','ellipsoid','hair',[.032,1.655,0],[.123,.122,.13]);
  add('bang','bevel-box','hair',[.136,1.701,-.023],[.108,.056,.182],'head',.17,-.26);
  taper('tie','trim',[-.055,1.665,0],[-.104,1.689,0],.051,.049);
  taper('pony','hair',[-.10,1.689,0],[-.228,1.619,.015],.055,.071);
  taper('locks','hair',[-.228,1.619,.015],[-.316,1.475,.058],.071,.018);
  add('bridge','bevel-box','ink',[.207,1.607,0],[.024,.024,.071]);
  for (const [side,z] of [['left',-1],['right',1]]) {
    add(side+'_frame','bevel-box','ink',[.185,1.614,z*.068],[.044,.079,.119],'head',-z*.49);
    add(side+'_lens','bevel-box','lens',[.202,1.617,z*.077],[.023,.055,.099],'head',-z*.49);
    taper(side+'_stem','ink',[.163,1.628,z*.117],[.042,1.626,z*.121],.012,.009);
    add(side+'_ear','ellipsoid','skin',[.053,1.596,z*.107],[.024,.035,.018]);
  }
  if (stage === 'head') return result;
  add('collar','bevel-box','seam',[-.003,1.438,0],[.147,.095,.198],'neck',0,-.16);
  add('waist','bevel-box','seam',[-.17,1.104,0],[.262,.081,.323],'body',0,-.23);
  add('bib','bevel-box','seam',[-.254,1.281,0],[.058,.204,.248],'back',0,-.35);
  add('back_yoke','box','trim',[-.277,1.302,0],[.013,.029,.235],'back',0,-.35);
  for (const [side,z] of [['left',-1],['right',1]]) {
    taper(side+'_armband','trim',[.066,1.284,z*.17],[.102,1.26,z*.182],.066,.062,side+'Hand');
    taper(side+'_cuff','ink',[.35,1.095,z*.223],[.381,1.074,z*.226],.043,.040,side+'Hand');
    taper(side+'_stripe','lens',[-.175,.975,z*.185],[.03,.781,z*.195],.011,.009,side+'Foot');
    taper(side+'_sock','trim',[-.039,.633,z*.14],[-.069,.590,z*.141],.048,.045,side+'Foot');
  }
  return result;
}

function redPanda() {
  const { result, part, add, taper } = character('ember', '赤尾 · Ember', {
    coat:'#b65326', skin:'#b65326', ink:'#302429', sole:'#302429', milk:'#ffe9c2', rust:'#773328', eye:'#201a21',
  });
  result.spec.headMode = 'integrated';
  Object.assign(part('body'),{ center:[-.115,1.25,0],size:[.193,.306,.212] });
  Object.assign(part('head'),{ center:[.054,1.582,0],size:[.168,.157,.201] });
  for (const [side,z] of [['left',-1],['right',1]]) {
    part(side+'_forearm').material = 'ink';
    part(side+'_sleeve').material = 'ink';
    add(side+'_ear','ellipsoid','milk',[.012,1.703,z*.154],[.052,.092,.069]);
    add(side+'_ear_inner','bevel-box','rust',[.055,1.714,z*.161],[.025,.099,.076],'head',-z*.22,-.1);
    add(side+'_brow','ellipsoid','milk',[.201,1.65,z*.073],[.022,.024,.049],'head',-z*.37);
    add(side+'_eye','bevel-box','eye',[.212,1.599,z*.081],[.028,.041,.032],'head',-z*.37);
    add(side+'_cheek','ellipsoid','milk',[.145,1.545,z*.145],[.048,.036,.075],'head',-z*.75,-.37);
  }
  add('snout','ellipsoid','milk',[.217,1.554,0],[.052,.041,.08]);
  add('nose','bevel-box','eye',[.264,1.569,0],[.028,.027,.042]);
  const path = [[-.253,1.02,0],[-.335,1.007,.02],[-.407,1.028,.044],[-.43,1.094,.067],[-.427,1.174,.096],[-.407,1.232,.171],[-.373,1.267,.245]];
  for (let i=1;i<path.length;i++) taper('ring_'+i,i%2?'rust':'coat',path[i-1],path[i],.065,i===path.length-1?.039:.065,'back');
  return result;
}

export const skinReferences = {
  low:commuter(), draft:trailRider('draft'), head:trailRider('head'), medium:trailRider('body'), high:redPanda(),
};
