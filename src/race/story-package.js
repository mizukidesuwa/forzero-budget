// @ts-check
import { schoolTask } from '../data/whut-day.js';
import { careerActions, storyPackageRules as rules } from '../data/career-actions.js';
import { tuning190 } from '../ride/tuning-rules.js';

/** @typedef {keyof typeof careerActions} StoryAction */
/** @typedef {{mapId: string, mapRevision: string, task?: string, routeCode?: string, landmarkId?: string, budget?: number}} StoryParameters */
/** @typedef {{status: import('./gameplay-session.js').GameplayStatus, next: string, fact?: string, atMost?: number, equals?: string}} StoryBranch */
/** @typedef {{id: string, scope: 'chapter' | 'attempt'}} StoryReward */
/** @typedef {{id: string, type: 'dialogue', speaker?: string, text: string, next: string}} DialogueNode */
/** @typedef {{id: string, type: 'choice', options: {optionId: string, text: string, next: string}[]}} ChoiceNode */
/** @typedef {{id: string, type: 'activity', action: StoryAction, parameters: StoryParameters, next?: string, branches?: StoryBranch[], fallback?: string}} ActivityNode */
/** @typedef {{id: string, type: 'end', nextChapter?: string, rewards?: StoryReward[]}} EndNode */
/** @typedef {DialogueNode | ChoiceNode | ActivityNode | EndNode} StoryNode */
/** @typedef {{id: string, entry: string, nodes: StoryNode[]}} StoryChapter */
/** @typedef {{format?: 'forzero-story', schemaVersion: 1, id: string, version: string, chapters: StoryChapter[]}} StoryPackage */
/** @typedef {{ map: (mapId: string, mapRevision: string) => boolean, route: (parameters: StoryParameters) => boolean, landmark: (parameters: StoryParameters) => boolean }} StoryContent */

const idPattern = /^[a-z0-9][a-z0-9.-]*$/;
const revisionPattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
/** @param {unknown} value @returns {value is string} */
const validId = value => typeof value === 'string' && value.length <= rules.idLength && idPattern.test(value);
/** @param {unknown} value @returns {value is string} */
const validRevision = value => typeof value === 'string' && value.length <= rules.idLength && revisionPattern.test(value);
/** @param {unknown} value @returns {value is string} */
const nonempty = value => typeof value === 'string' && value.length <= rules.textLength && Boolean(value.trim());

/** @param {string} text @returns {unknown} */
export function parseStoryFile(text) {
  if (text.length > rules.maxBytes || new TextEncoder().encode(text).length > rules.maxBytes) throw new Error('剧情包文件过大。');
  try { return JSON.parse(text); }
  catch { throw new Error('剧情包 JSON 格式无效。'); }
}

/** @param {unknown} input @param {StoryContent} content @returns {StoryPackage} */
export function loadStoryPackage(input, content) {
  const story = /** @type {StoryPackage} */ (structuredClone(input));
  /** @param {string} message @param {StoryChapter} [chapter] @param {StoryNode} [node] @returns {never} */
  function invalid(message, chapter, node) {
    const path = [story?.id ?? '?', chapter?.id, node?.id].filter(Boolean).join('/');
    throw new Error(`${path} · ${message}`);
  }
  if (!story || (story.format !== undefined && story.format !== rules.format) || story.schemaVersion !== 1 ||
      !validId(story.id) || !validRevision(story.version) || !Array.isArray(story.chapters) ||
      !story.chapters.length || story.chapters.length > rules.chapters) {
    invalid('剧情包格式或版本无效');
  }
  const chapters = new Map();
  const allNodes = new Set();
  for (const [index, chapter] of story.chapters.entries()) {
    if (!validId(chapter?.id) || chapters.has(chapter.id) || !Array.isArray(chapter.nodes) ||
        allNodes.size + chapter.nodes.length > rules.nodes) invalid('章节无效、重复或节点过多', chapter);
    chapters.set(chapter.id, index);
    for (const node of chapter.nodes) {
      if (!validId(node?.id) || allNodes.has(node.id)) invalid('节点无效或重复', chapter, node);
      allNodes.add(node.id);
    }
  }
  for (const chapter of story.chapters) {
    const chapterNodes = new Set(chapter.nodes.map(node => node.id));
    if (!chapterNodes.has(chapter.entry)) invalid(`入口 ${chapter.entry} 不存在`, chapter);
    for (const node of chapter.nodes) {
      const successor = (/** @type {string | undefined} */ next) => {
        if (!next || !chapterNodes.has(next)) invalid(`后继 ${next ?? '?'} 不存在`, chapter, node);
      };
      switch (node.type) {
        case 'dialogue':
          if (!nonempty(node.text) || (node.speaker !== undefined && !nonempty(node.speaker))) invalid('对话内容无效', chapter, node);
          successor(node.next);
          break;
        case 'choice': {
          if (!Array.isArray(node.options) || !node.options.length || node.options.length > rules.choices) invalid('选项数量无效', chapter, node);
          const options = new Set();
          for (const option of node.options) {
            if (!validId(option?.optionId) || options.has(option.optionId) || !nonempty(option.text)) invalid('无效或重复的选项', chapter, node);
            options.add(option.optionId);
            successor(option.next);
          }
          break;
        }
        case 'activity': {
          if (!Object.hasOwn(careerActions, node.action)) invalid(`未登记玩法 ${node.action}`, chapter, node);
          const parameters = node.parameters;
          if (!validId(parameters?.mapId) || !validRevision(parameters.mapRevision) || !content.map(parameters.mapId, parameters.mapRevision)) {
            invalid(`缺少地图 ${parameters?.mapId ?? '?'} 修订 ${parameters?.mapRevision ?? '?'}`, chapter, node);
          }
          if (node.action==='campus-ride' && (story.id!=='whut-day' || parameters.mapId!=='whut' ||
            parameters.mapRevision!=='whut-1'||!schoolTask(parameters.task))) invalid('校内任务无效',chapter,node);
          if (node.action === 'time-trial' && (!nonempty(parameters.routeCode) || !content.route(parameters))) invalid(`路线 ${parameters.routeCode ?? '?'} 不可用`, chapter, node);
          if (node.action === 'courier' && (!validId(parameters.landmarkId) || !content.landmark(parameters))) invalid(`地标 ${parameters.landmarkId ?? '?'} 不可用`, chapter, node);
          if (parameters.budget !== undefined && (node.action !== 'time-trial' || typeof parameters.budget !== 'number' ||
              tuning190.budgetLimit(parameters.budget) !== parameters.budget)) invalid('配车预算只能在计时任务中设为 400 或 700', chapter, node);
          if (node.next !== undefined) {
            if (node.branches !== undefined || node.fallback !== undefined) invalid('固定后继与结果分支重复', chapter, node);
            successor(node.next);
          } else {
            if (!Array.isArray(node.branches) || !node.branches.length || node.branches.length > rules.branches) invalid('结果分支数量无效', chapter, node);
            successor(node.fallback);
            const facts = new Set(careerActions[node.action].facts);
            for (const branch of node.branches) {
              if (!branch || !['completed', 'failed', 'cancelled'].includes(branch.status)) invalid('结果状态无效', chapter, node);
              const hasLimit = branch.atMost !== undefined, hasValue = branch.equals !== undefined;
              if (branch.fact === undefined ? hasLimit || hasValue :
                !facts.has(branch.fact) || hasLimit === hasValue ||
                (hasLimit && (branch.fact !== 'timeMs' || !Number.isFinite(branch.atMost) || Number(branch.atMost) < 0)) ||
                (hasValue && (branch.fact === 'timeMs' || !nonempty(branch.equals)))) invalid('结果条件无效', chapter, node);
              successor(branch.next);
            }
          }
          break;
        }
        case 'end': {
          if (node.nextChapter !== undefined && !chapters.has(node.nextChapter)) invalid(`后继章节 ${node.nextChapter} 不存在`, chapter, node);
          if (node.nextChapter !== undefined && chapters.get(node.nextChapter) <= chapters.get(chapter.id)) invalid('后继章节必须位于本章之后', chapter, node);
          const rewards = new Set();
          if (node.rewards !== undefined && !Array.isArray(node.rewards)) invalid('奖励无效', chapter, node);
          for (const reward of node.rewards ?? []) {
            if (!validId(reward?.id) || rewards.has(reward.id) || (reward.scope !== 'chapter' && reward.scope !== 'attempt')) invalid('无效或重复的奖励', chapter, node);
            rewards.add(reward.id);
          }
          break;
        }
        default:
          invalid('未知节点类型', chapter, node);
      }
    }
  }
  return story;
}
