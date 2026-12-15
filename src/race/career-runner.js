// @ts-check
import { personalProfileId } from '../core/gameplay-profiles.js';
import {answer,enterMail,expire,readThread} from './story-mail.js';
import { createGameplayId } from './gameplay-session.js';

/** @typedef {import('./story-package.js').StoryPackage} StoryPackage */
/** @typedef {import('./story-package.js').ActivityNode} ActivityNode */
/** @typedef {import('./gameplay-session.js').GameplayAttempt} GameplayAttempt */
/** @typedef {import('./gameplay-session.js').GameplayLaunchResult} GameplayLaunchResult */
/** @typedef {import('./gameplay-session.js').GameplayResult} GameplayResult */
/** @typedef {import('./gameplay-session.js').GameplayStatus} GameplayStatus */
/** @typedef {import('./gameplay-session.js').GameplayFields} GameplayFields */
/** @typedef {import('./career-store.js').CareerProgress} CareerProgress */
/** @typedef {import('./career-store.js').CareerRun} CareerRun */
/** @typedef {import('./career-store.js').CareerActivityResult} CareerActivityResult */
/** @typedef {import('./career-store.js').CareerOutcome} CareerOutcome */
/** @typedef {{runId: string, taskId: string, profileId: string}} StoryTaskContext */
/** @typedef {(node: ActivityNode, context: StoryTaskContext, bind: (attempt: GameplayAttempt) => void) => GameplayLaunchResult} StartActivity */

/**
 * @param {{ story: StoryPackage, store: ReturnType<typeof import('./career-store.js').createCareerStore>,
 *  startActivity: StartActivity, runId?: string, newId?: () => string,
 *  activeAttempt?: (attemptId: string) => boolean,
 *  migration?: Readonly<{ fromVersion: string, nodes: Readonly<Record<string, string>> }> }} options
 */
export function createCareerRunner({ story, store, startActivity, runId, newId = createGameplayId, activeAttempt = () => false, migration }) {
  const id = runId ?? newId();
  const profileId = store.profileId;
  const chapters = new Map(story.chapters.map(chapter => [chapter.id, chapter]));
  const nodes = new Map(story.chapters.flatMap(chapter => chapter.nodes.map(node => [node.id, { chapter, node }])));
  const first = story.chapters[0];
  const offers=new Map(story.chapters.flatMap(c=>c.nodes.flatMap(n=>(n.notifications??[]).map(note=>[note.id,note]))));

  /** @param {Pick<CareerProgress, 'receipts'>} draft @param {CareerRun} run @param {string} nodeId */
  function enter(draft, run, nodeId) {
    const entry = nodes.get(nodeId);
    if (!entry) throw new Error(`${story.id} 找不到节点 ${nodeId}`);
    run.chapterId = entry.chapter.id;
    run.nodeId = nodeId;
    run.viewRevision++;
    const node = entry.node;
    enterMail(run,node);
    if (node.type !== 'end') return;
    if (!run.completedChapters.includes(run.chapterId)) run.completedChapters.push(run.chapterId);
    for (const reward of node.rewards ?? []) {
      if (reward.scope === 'attempt' && !run.lastAttemptId) continue;
      const attemptId = reward.scope === 'attempt' ? run.lastAttemptId : null;
      const receipt = JSON.stringify([story.id, run.chapterId, reward.id, attemptId]);
      if (!Object.hasOwn(draft.receipts, receipt)) draft.receipts[receipt] = {
        packageId: story.id, chapterId: run.chapterId, rewardId: reward.id, attemptId,
      };
    }
    const next = node.nextChapter ? chapters.get(node.nextChapter) : null;
    if (next) enter(draft, run, next.entry);
    else {run.finished = true;expire(run);}
  }

  /** @param {CareerRun} run @param {CareerActivityResult} result */
  function boundOutcome(run, { outcome }) {
    return outcome?.packageId === run.packageId && outcome.packageVersion === run.packageVersion &&
      outcome.fromNodeId === run.nodeId ? outcome : null;
  }

  /** @param {CareerRun} run @param {GameplayResult} result */
  function consumeResult(run, result) {
    run.nextTask = null;
    run.lastAttemptId = result.attemptId;
    const source=run.mail?.letters.find(row=>row.status==='accepted'&&!row.result&&
      offers.get(row.id)?.options?.some(opt=>opt.optionId===row.reply&&opt.next===run.nodeId));
    if(source)source.result=result.status;
    run.variables = { ...run.variables, ...result.facts };
  }

  /** @param {CareerProgress} draft @param {CareerRun} run @param {CareerActivityResult} result @param {CareerOutcome} outcome */
  function commitOutcome(draft, run, result, outcome) {
    consumeResult(run, result);
    run.viewRevision++;
    run.chapterId = outcome.chapterId;
    run.nodeId = outcome.nodeId;
    run.completedChapters = [...new Set([...run.completedChapters, ...outcome.completedChapters])];
    run.finished = outcome.finished;
    const next=nodes.get(run.nodeId);
    if(next)enterMail(run,next.node);
    for (const [id, receipt] of Object.entries(outcome.receipts)) {
      if (!Object.hasOwn(draft.receipts, id)) draft.receipts[id] = receipt;
    }
  }

  /** @param {ActivityNode} node @param {GameplayResult} result */
  function successorFor(node, result) {
    const branch = node.branches?.find(condition => {
      if (condition.status !== result.status) return false;
      if (!condition.fact) return true;
      const fact = result.facts[condition.fact];
      if (condition.atMost !== undefined) return typeof fact === 'number' && fact <= condition.atMost;
      return fact === condition.equals;
    });
    return node.next ?? branch?.next ?? /** @type {string} */ (node.fallback);
  }

  store.transact(draft => {
    const existing = Object.hasOwn(draft.runs, id) ? draft.runs[id] : null;
    if (!existing) {
      draft.runs[id] = {
        id, packageId: story.id, packageVersion: story.version, chapterId: first.id, nodeId: first.entry,
        viewRevision: 0, choices: {}, variables: {}, completedChapters: [], nextTask: null, lastAttemptId: null, finished: false,
      };
      enter(draft, draft.runs[id], first.entry);
      return true;
    }
    if (existing.packageId !== story.id) throw new Error(`需要剧情包 ${existing.packageId} ${existing.packageVersion}`);
    if (existing.packageVersion === story.version) return false;
    const pending = existing.nextTask?.attemptId ? draft.results[existing.nextTask.attemptId] : null;
    const outcome = pending ? boundOutcome(existing, pending) : null;
    if (pending && !outcome) throw new Error(`需要剧情包 ${existing.packageId} ${existing.packageVersion} 恢复已提交的玩法结果`);
    const source = outcome?.nodeId ?? existing.nodeId;
    const mapped = migration?.fromVersion === existing.packageVersion ? migration.nodes[source] : null;
    const destination = mapped ? nodes.get(mapped) : null;
    if (!destination) throw new Error(`需要剧情包 ${existing.packageId} ${existing.packageVersion} 或节点 ${source} 的明确映射`);
    if (pending && outcome) commitOutcome(draft, existing, pending, outcome);
    existing.packageVersion = story.version;
    existing.chapterId = destination.chapter.id;
    existing.nodeId = destination.node.id;
    existing.nextTask = null;
    enterMail(existing,destination.node);
    existing.viewRevision++;
    return true;
  });

  /** @param {CareerRun} run */
  const viewId = run => `${id}:${run.viewRevision}`;

  /** @param {GameplayResult} result */
  function stageResult(result) {
    return store.transact(draft => {
      const run = draft.runs[id];
      const task = run.nextTask;
      const node = nodes.get(run.nodeId)?.node;
      if (!task || task.attemptId !== result.attemptId || result.profileId !== profileId ||
          node?.type !== 'activity' || result.actionId !== node.action ||
          Object.hasOwn(draft.results, result.attemptId)) return false;
      const settled = structuredClone(run);
      /** @type {CareerProgress['receipts']} */
      const receipts = {};
      consumeResult(settled, result);
      enter({ receipts }, settled, successorFor(node, result));
      draft.results[result.attemptId] = {
        ...result, outcome: { packageId: run.packageId, packageVersion: run.packageVersion, fromNodeId: run.nodeId,
          chapterId: settled.chapterId, nodeId: settled.nodeId, completedChapters: settled.completedChapters,
          finished: settled.finished, receipts },
      };
      return true;
    });
  }

  function applyPendingResult() {
    return store.transact(draft => {
      const run = draft.runs[id];
      const attemptId = run.nextTask?.attemptId;
      const result = attemptId && draft.results[attemptId];
      const node = nodes.get(run.nodeId)?.node;
      if (!result || !attemptId || node?.type !== 'activity') return false;
      const outcome = boundOutcome(run, result);
      if (outcome) commitOutcome(draft, run, result, outcome);
      else {
        consumeResult(run, result);
        enter(draft, run, successorFor(node, result));
      }
      return true;
    });
  }

  /** @param {string} token @param {boolean} simulate @returns {GameplayLaunchResult} */
  function beginActivity(token, simulate) {
    if (simulate && profileId === personalProfileId) return { reason: 'preview-requires-rehearsal' };
    const current = store.read().runs[id];
    const node = nodes.get(current.nodeId)?.node;
    if (current.nextTask) return { reason: 'task-pending' };
    if (token !== viewId(current) || node?.type !== 'activity') return { reason: 'view-unavailable' };
    const taskId = newId();
    if (!store.transact(draft => {
      const run = draft.runs[id];
      if (token !== viewId(run) || run.nextTask) return false;
      run.nextTask = { id: taskId, nodeId: node.id, attemptId: null, simulated: simulate };
      run.viewRevision++;
      return true;
    })) return { reason: 'view-unavailable' };
    const bind = (/** @type {GameplayAttempt} */ attempt) => {
      if (attempt.profileId !== profileId || attempt.actionId !== node.action || !store.transact(draft => {
        const task = draft.runs[id].nextTask;
        if (task?.id !== taskId || task.attemptId !== null) return false;
        task.attemptId = attempt.attemptId;
        return true;
      })) throw new Error('玩法尝试不属于当前剧情任务');
    };
    if (simulate) {
      const attempt = { attemptId: newId(), actionId: node.action, profileId, snapshot: {} };
      bind(attempt);
      return attempt;
    }
    const result = startActivity(node, { runId: id, taskId, profileId }, bind);
    if ('reason' in result) restoreInterruptedTask();
    return result;
  }

  function restoreInterruptedTask() {
    return store.transact(draft => {
      const run = draft.runs[id];
      const task = run.nextTask;
      if (!task || (task.attemptId && (Object.hasOwn(draft.results, task.attemptId) || activeAttempt(task.attemptId)))) return false;
      run.nextTask = null;
      run.viewRevision++;
      return true;
    });
  }

  applyPendingResult();
  restoreInterruptedTask();

  return {
    id,
    readView() {
      const run = store.read().runs[id];
      const node = nodes.get(run.nodeId)?.node;
      return structuredClone({ viewId: viewId(run), chapterId: run.chapterId, nodeId: run.nodeId, type: node?.type, node, finished: run.finished,
        task: run.nextTask, mail:run.mail, completedChapters: run.completedChapters, choices:run.choices, variables:run.variables });
    },
    /** @param {string} token @param {string} thread */
    readThread(token,thread){
      return store.transact(draft=>{
        const run=draft.runs[id];
        if(!run.mail||viewId(run)!==token||!readThread(run.mail,thread))return false;
        run.viewRevision++;
        return true;
      });
    },
    /** Only charge simulated ride time while invitations have a deadline.
     * @param {number} seconds */
    elapse(seconds){
      if(!Number.isFinite(seconds)||seconds<=0)return false;
      return store.transact(draft=>{
        const run=draft.runs[id];
        if(!run.mail?.letters.some(m=>m.status==='pending'&&m.expires!==undefined))return false;
        run.mail.elapsed+=seconds;
        expire(run);
        run.viewRevision++;
        return true;
      });
    },
    /** @param {string} token @param {string} mailId @param {string} optionId */
    reply(token,mailId,optionId){
      return store.transact(draft=>{
        const run=draft.runs[id];
        const option=offers.get(mailId)?.options?.find(opt=>opt.optionId===optionId);
        if(viewId(run)!==token||run.nextTask||run.finished||!option||nodes.get(option.next)?.chapter.id!==run.chapterId||
          !answer(run,mailId,optionId,option.decline))return false;
        run.choices['mail:'+mailId]=optionId;
        enter(draft,run,option.next);
        return true;
      });
    },
    /** Persist resumable activity facts only while the matching task owns the session.
     * @param {string} attemptId @param {GameplayFields} facts */
    checkpoint(attemptId,facts) {
      return store.transact(draft=>{
        const run=draft.runs[id];
        if(run.nextTask?.attemptId!==attemptId || !activeAttempt(attemptId)) return false;
        run.variables={...run.variables,...facts};
        run.viewRevision++;
        return true;
      });
    },
    /** @param {string} token */
    advance(token) {
      return store.transact(draft => {
        const run = draft.runs[id];
        const node = nodes.get(run.nodeId)?.node;
        if (token !== viewId(run) || node?.type !== 'dialogue') return false;
        if(node.presentation==='phone')answer(run,'node:'+node.id,'next');
        enter(draft, run, node.next);
        return true;
      });
    },
    /** @param {string} token @param {string} optionId */
    choose(token, optionId) {
      return store.transact(draft => {
        const run = draft.runs[id];
        const node = nodes.get(run.nodeId)?.node;
        if (token !== viewId(run) || node?.type !== 'choice') return false;
        const option = node.options.find(item => item.optionId === optionId);
        if (!option) return false;
        if(node.presentation==='phone')answer(run,'node:'+node.id,option.optionId);
        run.choices[node.id] = option.optionId;
        enter(draft, run, option.next);
        return true;
      });
    },
    /** @param {string} token */
    start: token => beginActivity(token, false),
    /** @param {string} token */
    preview: token => beginActivity(token, true),
    stageResult,
    applyPendingResult,
    /** @param {GameplayResult} result */
    report(result) {
      if (stageResult(result)) return applyPendingResult();
      return false;
    },
    /** @param {GameplayFields} facts @param {{ lastAttemptId?: string }} [options] */
    commitVariables(facts, { lastAttemptId } = {}) {
      return store.transact(draft => {
        const run = draft.runs[id];
        if (!run) return false;
        if (lastAttemptId !== undefined && run.lastAttemptId !== lastAttemptId) return false;
        run.variables = { ...run.variables, ...facts };
        run.viewRevision++;
        return true;
      });
    },
    /** @param {string} nodeId @param {GameplayFields | null} [facts] */
    rewind(nodeId, facts = null) {
      return store.transact(draft => {
        const run = draft.runs[id];
        const entry = nodes.get(nodeId);
        if (!run || !entry || run.packageId !== story.id) return false;
        run.chapterId = entry.chapter.id;
        run.nodeId = nodeId;
        run.nextTask = null;
        if (facts) run.variables = { ...run.variables, ...facts };
        run.viewRevision++;
        return true;
      });
    },
    /** @param {string} attemptId @param {GameplayStatus} status @param {GameplayFields} facts */
    simulate(attemptId, status, facts) {
      const run = store.read().runs[id];
      const node = nodes.get(run.nodeId)?.node;
      if (!run.nextTask?.simulated || node?.type !== 'activity' || run.nextTask.attemptId !== attemptId) return false;
      if (!stageResult({ attemptId, status, facts, actionId: node.action, profileId, snapshot: {} })) return false;
      return applyPendingResult();
    },
  };
}
