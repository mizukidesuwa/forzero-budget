// @ts-check
import sharedRules from '../data/shared-rules.cjs';
import { riderSkinRules } from '../data/rider-skins.js';
import { extractSkinJsonText, reservedSkinId, validateSkinProposal, validateSkinSpec } from '../ride/rider-skin.js';

/** @type {Readonly<Record<string,string>>} */
const studioIssues=Object.freeze({
  "limb size": "手脚零件跨度超过 0.68 米或上沿过高，请检查挂点与尺寸。",
  "outside rider space": "零件超出骑手范围，请检查坐标、半径与摆动幅度。",
  "invalid limb binding": "仅手脚挂点支持 upper、lower、end 关节绑定。",
  "over 1800 animated triangles": "可动部分超过 1,800 面，请减少路径分段或装饰动画。",
  "over 6000 triangles": "总计超过 6,000 面，请减少细分或重复零件。",
  "declared budget exceeded": "超过自设面数预算，请减少细分或调整预算。",
  "visible torso required (body: box, ellipsoid, bevel-box or loft)": "座位上方需要有足够厚度的躯干，可用盒、椭球或连续截面。",
  "coincident path or collinear face": "请移除重合路径点或面积为零的三角形。",
  "invalid part id": "零件 ID 请用小写字母开头，限 48 个字符。",
  "unknown material": "材质须引用调色板中存在的色键。",
  "duplicate part id": "存在重复的零件 ID，请检查镜像命名。",
  "invalid surface color": "表面颜色须引用调色板中存在的色键。",
  "glass area exceeded": "半透明部件过大，请缩小或改用不透明材质。",
  "unknown part or color": "请确认基础款中有这个零件，且调色板中有这个颜色。",
  "tube length": "管的起点与终点需要分开。",
  "unknown primitive": "无法识别这个图元，请查阅 QSS 2 支持的形状。",
  "excessive joint travel": "装饰摆动范围过大，请减小摆幅或拉近轴心。",
  "unknown joint": "找不到引用的关节。",
  "pixel budget exceeded": "内嵌图案总计超过 2,048 格。",
  "expanded model exceeds 128 KiB": "展开后的模型超过 128 KiB，请简化几何或图案。",
  "rider span": "请检查整体高度、宽度与前后跨度。"
});
/** @typedef {import('../ride/rider-skin.js').SkinSpec} SkinSpec */
/** @typedef {{path:string, reason:string, start?:number, end?:number}} Diagnostic */

/** @param {string} text @param {Error} error */
function syntaxLocation(text, error) {
  const offset = /\bposition (\d+)/i.exec(error.message);
  if (offset) return Math.min(text.length, Number(offset[1]));
  const coordinates = /\bline (\d+) column (\d+)/i.exec(error.message);
  if (!coordinates) return text.length;
  const lines = text.split('\n').slice(0, Number(coordinates[1])-1);
  return Math.min(text.length, lines.reduce((sum,line) => sum+line.length+1,0)+Number(coordinates[2])-1);
}

/**
 * Read token ranges only after JSON.parse has checked the document structure.
 * @param {string} text
 */
function locateJsonValues(text) {
  const tokens = [...text.matchAll(/"(?:[^"\\]|\\[\s\S])*"|\[|\]|\{|\}|:|,|[^\s\[\]{}:,]+/g)];
  /** @type {Map<string, {start:number, end:number}>} */
  const ranges = new Map();
  /** @type {{path:string,index:number,kind:string,key:string|null,range:{start:number,end:number}}[]} */
  const stack = [];
  for (const token of tokens) {
    const value = token[0], index = token.index ?? 0, parent = stack.at(-1);
    if (value===']' || value==='}') {
      const frame = stack.pop();
      if (frame) frame.range.end = index+1;
      continue;
    }
    if (value===',' || value===':') continue;
    if (parent?.kind==='{' && parent.key===null) {
      parent.key = JSON.parse(value);
      continue;
    }
    const path = !parent ? '' : parent.kind==='[' ? parent.path+'['+parent.index+']' :
      (parent.path ? parent.path+'.' : '')+parent.key;
    if (parent?.kind==='{') parent.key=null;
    if (parent?.kind==='[') parent.index++;
    const range = {start:index,end:index+value.length};
    ranges.set(path,range);
    if (value==='{' || value==='[') stack.push({path,index:0,kind:value,key:null,range});
  }
  return ranges;
}

/** @param {string} text @param {Diagnostic[]} diagnostics */
function locateDiagnostics(text, diagnostics) {
  const ranges = locateJsonValues(text);
  return diagnostics.map(issue => {
    let path = issue.path;
    if (!ranges.has(path) && ranges.has(path.replace(/\.size(?=\[)/,'.radii'))) path = path.replace(/\.size(?=\[)/,'.radii');
    while (path && !ranges.has(path)) path = path.slice(0,Math.max(0,path.lastIndexOf('.'),path.lastIndexOf('[')));
    return { ...issue, ...ranges.get(path) };
  });
}

/** @param {string} text @returns {{text:string, spec:Readonly<SkinSpec>|null, diagnostics:Diagnostic[]}} */
export function inspectSkinImport(text) {
  const bytes=new TextEncoder().encode(text).length;
  if (bytes>sharedRules.skinV2.limits.maxBytes) {
    return { text,spec:null,diagnostics:[{ path:'',reason:'模型文件超出大小限制。' }] };
  }
  const cleaned = extractSkinJsonText(text);
  // Preserve original offsets for ordinary JSON, including indentation and leading blank lines.
  let source = text, input;
  try { input = JSON.parse(source); }
  catch {
    source = cleaned;
    try { input = JSON.parse(source); }
    catch (error) {
      const start = syntaxLocation(source, /** @type {Error} */ (error));
      return {text:source,spec:null,diagnostics:[{path:'JSON',reason:'模型文件必须是合法 JSON。',start,end:Math.min(start+1,source.length)}]};
    }
  }
  const wrapped = Boolean(input && typeof input==='object' && Object.hasOwn(input,'spec'));
  if (bytes>riderSkinRules.maxSpecBytes && (wrapped?input.spec:input)?.schemaVersion!==2)
    return {text,spec:null,diagnostics:[{path:'',reason:'模型文件超出大小限制。'}]};
  const result = wrapped ? validateSkinProposal(input) : validateSkinSpec(input);
  const spec = 'proposal' in result ? result.proposal?.spec : result.spec;
  const diagnostics = result.diagnostics.map(issue=>Object.hasOwn(studioIssues,issue.reason)?
    {...issue,reason:studioIssues[issue.reason]}:issue);
  if (spec && (spec.class!=='model' || !spec.model?.parts.length)) diagnostics.push({
    path:wrapped?'spec.class':'class',reason:'模型文件必须是 class=model，并包含完整 model.parts。',
  });
  if (spec && reservedSkinId(spec.id)) diagnostics.push({
    path:wrapped?'spec.id':'id', reason:'此皮肤 ID 已保留，请更换 ID。',
  });
  return {
    text:source,spec:diagnostics.length ? null : spec ?? null,
    diagnostics:diagnostics.length ? locateDiagnostics(source,diagnostics) : [],
  };
}
