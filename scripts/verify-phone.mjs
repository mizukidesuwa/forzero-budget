import {readFile} from 'node:fs/promises';
import {createCareerStore} from '../src/race/career-store.js';
import {createCareerRunner} from '../src/race/career-runner.js';
import {loadStoryPackage} from '../src/race/story-package.js';
import {scheduleDay,whutStory} from '../src/data/whut-day.js';
import assert from 'node:assert/strict';
import {createPhone} from '../src/ui/phone/shell.js';
import {instruments} from '../src/ui/phone/ride-apps.js';

let live,opened=0,cleaned=0;
const phone=createPhone({dialog:{showModal(){this.open=true;},close(){this.open=false;},classList:{toggle(){}}},
  title:{focus(){}},root:{dataset:{},replaceChildren(){}},valid:()=>true,begin:()=>true,end(){},home:()=>''});
const testApp={id:'test',title:()=>'Test',icon:'M0 0',available:()=>true,
  mount(view){
    assert.deepEqual(Object.keys(view).sort(),['back','close','key','live','open','root']);
    live=view.live;
    opened++;
    return ()=>cleaned++;
  }};
phone.register(testApp);
phone.register(instruments(()=>Object.freeze({speed:2,meters:3}),()=>false));
assert.throws(()=>phone.register(testApp),/Duplicate/);
assert.equal(phone.open({id:'missing'}),false);
assert.ok(phone.open({id:'test'})&&live());
const stale=live;
phone.suspend();
assert.ok(!stale());
phone.resume();
assert.ok(live()&&!stale());
phone.dispose();
assert.equal(opened,2);
assert.equal(cleaned,2);
assert.ok(!live()&&!phone.open({id:'test'}));
const spec=JSON.parse(await readFile(new URL('./fixtures/phone-story.json',import.meta.url)));
const content={apps:['map','messages','schedule'],map:(id,rev)=>id==='szu'&&rev==='2.6.6',
  landmark:p=>p.landmarkId==='huidian-north'};
const story=loadStoryPackage(spec,content);
const store=createCareerStore({id:'rehearsal',storage:null});
const make=runId=>createCareerRunner({story,store,runId,startActivity:()=>({reason:'request-rejected'})});
const runner=make('inbox');
const original=store.read();
for(const [mutate,reason] of [
  [s=>s.requires.push('hidden'),/未登记 App/],
  [s=>s.requires.splice(0,1),/未声明 App/],
  [s=>s.schedule[0].time='24:00',/日程/],
  [s=>s.chapters[0].nodes[0].notifications[0].place.landmarkId='unknown',/afternoon.*地点/],
  [s=>s.chapters[0].nodes[1].parameters.mapRevision='invalid',/ride.*修订/],
  [s=>s.chapters[0].nodes[0].notifications[0].expiresAfter=-1,/afternoon.*时限/],
  [s=>s.chapters[0].nodes[0].notifications[0].options[0].next='unknown',/后继/],
  [s=>s.chapters[0].nodes[1].parameters.storyOnly=true,/玩法参数/],
  [s=>s.chapters[0].nodes[1].status='missing',/日程/],
  [s=>s.chapters[0].nodes[2].presentation='script',/表现方式/],
  [s=>s.chapters[0].nodes[2].conversation='missing',/手机会话/],
  [s=>s.schemaVersion=1,/能力声明/],
]){
  const bad=structuredClone(spec);
  mutate(bad);
  assert.throws(()=>loadStoryPackage(bad,content),reason);
  assert.deepEqual(store.read(),original);
}
assert.throws(()=>loadStoryPackage(whutStory(scheduleDay(0,12)),{...content,map:()=>true,landmark:()=>true}),/校内任务/);
assert.equal(loadStoryPackage({...spec,id:'whut-day'},content).id,'whut-day');
const token=runner.readView().viewId;
assert.ok(runner.readThread(token,'photo'));
assert.ok(!runner.reply(token,'invite','yes'));
const resumed=make('inbox');
const next=resumed.readView().viewId;
assert.ok(resumed.reply(next,'invite','yes'));
const answered=store.read();
assert.ok(!resumed.reply(next,'invite','yes'));
assert.ok(!runner.reply(runner.readView().viewId,'invite','no'));
assert.deepEqual(store.read(),answered);
const attempt=resumed.preview(resumed.readView().viewId);
assert.ok(resumed.simulate(attempt.attemptId,'cancelled',{}));
assert.equal(resumed.readView().nodeId,'retry');
assert.ok(!resumed.simulate(attempt.attemptId,'completed',{landmarkId:'huidian-north'}));
assert.ok(resumed.choose(resumed.readView().viewId,'retry'));
const retry=resumed.preview(resumed.readView().viewId);
assert.ok(resumed.simulate(retry.attemptId,'completed',{landmarkId:'huidian-north'}));
assert.equal(resumed.readView().nodeId,'face');
assert.equal(resumed.readView().mail.letters.filter(m=>m.id==='where').length,1);
const expired=make('old');
assert.ok(expired.elapse(600));
assert.equal(expired.readView().mail.letters[0].status,'expired');
const after=store.read();
assert.ok(!expired.reply(expired.readView().viewId,'invite','yes'));
assert.deepEqual(store.read(),after);
console.log('Schema 2, undeclared capabilities, expired/stale replies, visit cancellation and retry passed.');
console.log('Independent app registration, capability boundary, rejection, suspend and disposal passed.');
