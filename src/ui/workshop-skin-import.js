// @ts-check
import { riderSkinRules } from '../data/rider-skins.js';
import { extractSkinJsonText, reservedSkinId, validateSkinProposal, validateSkinSpec } from '../ride/rider-skin.js';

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
  if (text.length>riderSkinRules.maxSpecBytes || new TextEncoder().encode(text).length>riderSkinRules.maxSpecBytes) {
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
  const result = wrapped ? validateSkinProposal(input) : validateSkinSpec(input);
  const spec = 'proposal' in result ? result.proposal?.spec : result.spec;
  const diagnostics = [...result.diagnostics];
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
