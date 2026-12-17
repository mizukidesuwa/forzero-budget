import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRiderView } from '../src/render/rider-view.js';
import { createRiderPoseMesh } from '../src/render/pose-stream.js';
import { Shape } from '../src/core/shape.js';
import { riderSkinPrompt, riderSkinRefinePrompt } from '../src/data/rider-skin-prompt.js';
import everydayRider from '../src/data/everyday-rider.cjs';
import { bicycleBars, bicycleBodyTransform, CRANK, CRANK_RADIUS } from '../src/ride/models.js';
import { trailKit, trailRiderArt, trailRiderLimbs } from '../src/data/rider-skin-trail.js';
import { createTrailTubes, emitTrailHead } from '../src/ride/everyday-rider-mesh.js';
import sharedRules from '../src/data/shared-rules.cjs';
import { emitAnimatedSkinLimbs } from '../src/ride/skin-animation.js';
import * as game from '../src/test-exports.js';
import { pathToFileURL } from 'node:url';
import { verifySkinStudio } from './lib/rider-skin-studio.mjs';
import { verifySkinAuthoring } from './lib/rider-skin-authoring.mjs';

function verifyGripMeshes(standard, bare, arms, models) {
  class Mesh {
    constructor(shape) {
      assert.ok(shape.indices.length>0, 'no empty uploads for missing hands');
      this.shape=shape;
    }
    dispose() { assert.ok(!this.disposed); this.disposed=true; }
  }
  const render=createRiderView({Mesh});
  const camera={eye:[0,0,0],back:[-1,0,0],up:[0,1,0],right:[0,0,1],tangent:[1,.56]};
  const rig={grip:[0,0,.23]};
  const show=(skin,vehicle='bike',steering=0) => render(camera,
    {vehicle,brake:0,throttle:0,lean:0}, {steering,vibration:0,compression:0,brakePitch:0},rig,skin,false);
  const check=(spec,limbs=spec)=>{
    const items=show(spec);
    assert.equal(items.length,8);
    for (const [name,index] of [['left',3],['right',6]]) {
      const parts=game.analyzeSkinLimbs(limbs).armParts[name];
      const hand=parts.find(p=>p.center && /hand|gripper|glove/.test(p.id));
      const forearm=parts.find(p=>p.from && /forearm|lower/.test(p.id));
      assert.deepEqual(items[index-1][0].shape.vertices.slice(6,9),game.rgb(forearm.color), 'skin forearm');
      const shape=items[index][0].shape;
      assert.deepEqual(shape.vertices.slice(6,9),game.rgb(hand.color),'skin hand');
      assert.equal(shape.indices.length/3,sharedRules.SKIN_CONSTANTS.modelTriangleCosts[hand.primitive]);
      assert.equal(Math.sign(items[index][1][14]),name==='left'?-1:1);
    }
    const again=show(spec,'bike',.6);
    assert.ok(again.every(([mesh],i)=>mesh===items[i][0]),'steering reuses uploaded meshes');
    return items;
  };
  const original=check(standard,trailRiderLimbs);
  for(const proposal of Object.values(models)) check(game.validateSkinProposal(proposal).proposal.spec);
  assert.ok(original.every(([mesh])=>mesh.disposed),'changing skin releases all near-view buffers');
  assert.equal(show(bare).length,4,'only the frame, bars and two levers');
  assert.equal(show(arms).length,6,'a single tube per arm does not gain extra fingers');
  const oneArm={...arms,model:{...arms.model,parts:arms.model.parts.filter(p=>p.id!=='right_arm')}};
  assert.equal(show(oneArm).length,5,'asymmetric model retains the declared side');
  const chair=show(bare,'chair',1);
  assert.equal(chair.length,3,'joystick remains visible without a hand');
  const clothed=show(standard,'chair',1);
  assert.equal(clothed.length,7);
  const ball=game.transform(clothed[4][1],[0,.062,0]);
  for(let i=0;i<3;i++) assert.ok(Math.abs(ball[i]-clothed[6][1][12+i])<1e-6,'hand follows tilted joystick');
}

export function verifyRiderSkins() {
  verifySkinAuthoring();
  verifySkinStudio();
  const event = game.coursesByCampus.szu[0];
  const baseSkin = {
    schemaVersion: 1,
    id: 'qa_camel_skin',
    label: 'QA CamelCase Skin',
    class: 'model',
    rig: 'shared-rider-v1',
    palette: { bodyMain: '#112233', eyeWhite: '#ffffff' },
    proportions: { ...game.defaultRiderSkin.proportions },
    headMode: 'integrated',
    limbMode: 'full',
    animationProfile: 'seated-soft',
    accessories: [],
    allowedVehicles: ['bike', 'ebike', 'chair', 'trail'],
    bounds: { width: 0.90, height: 1.60, depth: 0.80 },
    triangleBudget: sharedRules.SKIN_CONSTANTS.maxTriangleBudget,
    model: {
      version: 1,
      parts: [
        { id: 'body', primitive: 'ellipsoid', material: 'bodyMain', center: [-0.15, 1.15, 0], size: [0.20, 0.28, 0.20] },
        { id: 'head', primitive: 'ellipsoid', material: 'bodyMain', center: [0.05, 1.55, 0], size: [0.15, 0.16, 0.15] },
        { id: 'left_eye', primitive: 'tube', material: 'eyeWhite', from: [0.14, 1.58, 0.06], to: [0.18, 1.58, 0.06], radius: 0.02, radius2: 0.04 },
        { id: 'foot_anchor', primitive: 'box', material: 'bodyMain', center: [-0.20, 0.55, 0], size: [0.10, 0.06, 0.10] },
      ],
    },
    unlock: null,
  };
  const camelResult = game.validateSkinSpec(baseSkin);
  assert.equal(camelResult.valid, true, JSON.stringify(camelResult.errors));
  {
    const previous = game.worldState.storage;
    const data = new Map();
    game.setStorage({
      getItem: key => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
      removeItem: key => data.delete(key),
    });
    try {
      const original = game.registerSkinSpec(baseSkin);
      const extra = game.registerSkinSpec({ ...baseSkin, id: 'qa_extra_skin', label: 'x'.repeat(sharedRules.SKIN_CONSTANTS.maxLabelLength) });
      assert.equal(extra.spec.label.length, sharedRules.SKIN_CONSTANTS.maxLabelLength, 'Existing import and LAN label limits must be preserved');
      assert.equal(game.riderSkinRules.maxLabelLength, 32);
      const { id } = original.spec;
      const library = () => data.get(game.CUSTOM_SKIN_KEY);
      const before = library();
      for (const label of [null, 42, '', ' \t ', 'x'.repeat(game.riderSkinRules.maxLabelLength + 1)]) {
        assert.equal(game.renameSkinSpec(id, label), null);
      }
      assert.equal(game.renameSkinSpec('default', 'Default rename'), null);
      assert.equal(game.renameSkinSpec('unknown-skin', 'Unknown rename'), null);
      assert.equal(library(), before, 'Invalid renames must preserve storage');
      const label = 'x'.repeat(game.riderSkinRules.maxLabelLength);
      const renamed = game.renameSkinSpec(id, `  ${label}  `);
      assert.ok(Object.isFrozen(renamed) && Object.isFrozen(renamed.spec));
      assert.deepEqual(renamed.spec, { ...original.spec, label });
      assert.notEqual(renamed.hash, original.hash);
      assert.equal(renamed.hash, game.skinSpecHash(renamed.spec));
      assert.equal(game.riderSkinChoices()[id], label);
      assert.deepEqual(JSON.parse(library()), [renamed.spec, extra.spec]);
      assert.equal(game.refreshRiderSkinRegistry()[id].label, label);

      assert.equal(game.removeSkinSpec('default'), false);
      assert.equal(game.removeSkinSpec('unknown-skin'), false);
      assert.equal(game.removeSkinSpec(extra.spec.id), true);
      assert.deepEqual(JSON.parse(library()), [renamed.spec]);
      assert.equal(game.removeSkinSpec(id), true);
      assert.equal(data.has(game.CUSTOM_SKIN_KEY), false, 'The last removal should clear the library key');
      assert.deepEqual(Object.keys(game.refreshRiderSkinRegistry()), ['default']);
      const deleted = game.mergeDeletedSkinIds(data.get(game.DELETED_SKIN_KEY));
      const profile = { skinId: id, skinSpec: original.spec };
      assert.equal(game.restoredRiderSkinLibrary(before, null, profile, true, deleted), null);
      assert.equal(game.restoredRiderSkinLibrary(null, null, profile, true, deleted), null);
      data.set(game.DRIVER_KEY, JSON.stringify(profile));
      assert.equal(game.readDriverProfile().skinId, 'default', 'A stale embedded model must stay unequipped on startup');
      assert.ok(game.registerSkinSpec(baseSkin), 'A deliberate model import can reinstall a deleted skin');
      assert.equal(game.mergeDeletedSkinIds(data.get(game.DELETED_SKIN_KEY)).has(id), false);
    } finally {
      game.setStorage(previous);
      game.refreshRiderSkinRegistry();
    }
  }
  {
    const retired = { ...baseSkin, id: 'forzero-club-rider' };
    const profile = { skinId: retired.id, skinSpec: retired };
    assert.equal(game.skinForProfile(profile).id, 'default');
    assert.equal(game.bicycleAppearance(profile, game.stockBike).skinId, 'default');
    assert.equal(game.registerSkinSpec(retired), null);
    const restored = game.restoredRiderSkinLibrary(JSON.stringify([retired, baseSkin]), null, profile, true);
    assert.deepEqual(JSON.parse(restored).map(skin => skin.id), [baseSkin.id]);
  }
  {
    const { maxTriangleBudget, maxModelParts, maxPaletteEntries, modelTriangleCosts } = sharedRules.SKIN_CONSTANTS;
    const absoluteLimit = new RegExp(`\\*\\*${maxTriangleBudget}\\*\\*`);
    for (const language of ['zh', 'en']) {
      const [low, medium, high] = ['low', 'medium', 'high'].map(freedom => riderSkinPrompt(language, freedom));
      assert.equal(new Set([low, medium, high]).size, 3);
      for (const prompt of [low, medium, high]) assert.match(prompt, absoluteLimit);
      const quota = /ellipsoid ≤ (\d+).*tube ≤ (\d+)[,、] *box ≤ (\d+)[,、] *bevel-box ≤ (\d+)/;
      for (const prompt of [low, medium]) {
        const [, ellipsoids, tubes, boxes, bevels] = prompt.match(quota).map(Number);
        const cost = ellipsoids * modelTriangleCosts.ellipsoid + tubes * modelTriangleCosts.tube +
          boxes * modelTriangleCosts.box + bevels * modelTriangleCosts['bevel-box'];
        assert.ok(cost <= maxTriangleBudget);
        assert.ok(ellipsoids + tubes + boxes + bevels <= maxModelParts);
        assert.ok(prompt.includes(String(cost)), 'localized prompt describes the actual cost of its suggested quota');
      }
      assert.doesNotMatch(high, quota);
      for (const mode of ['refine-face', 'complete-body']) {
        const emptyDraft = riderSkinRefinePrompt(language, mode, '');
        const withDraft = riderSkinRefinePrompt(language, mode, '{"spec":{"id":"qa-draft"}}');
        assert.match(emptyDraft, new RegExp(String(maxModelParts)));
        assert.match(emptyDraft, new RegExp(String(maxTriangleBudget)));
        assert.ok(withDraft.includes('"id":"qa-draft"'));
        assert.notEqual(emptyDraft, withDraft);
      }
    }
    const expandedPalette = Object.fromEntries(
      Array.from({ length: maxPaletteEntries }, (_, i) => [`c${i}`, `#${((0x112233 + i * 0x090705) & 0xffffff).toString(16).padStart(6, '0')}`]),
    );
    const expandedParts = [
      ...baseSkin.model.parts.map((part, i) => ({ ...part, material: `c${i % 2}` })),
      ...Array.from({ length: maxModelParts - baseSkin.model.parts.length }, (_, i) => ({
        id: `detail_${i}`,
        primitive: 'box',
        material: `c${i % maxPaletteEntries}`,
        anchor: i % 2 === 0 ? 'head' : 'body',
        center: [0.16, 1.58, ((i % 5) - 2) * 0.02],
        size: [0.015, 0.015, 0.015],
      })),
    ];
    const expandedSpec = {
      ...baseSkin,
      id: 'expanded-72-16',
      palette: expandedPalette,
      triangleBudget: maxTriangleBudget,
      model: { version: 1, parts: expandedParts },
    };
    const expandedResult = game.validateSkinSpec(expandedSpec);
    assert.equal(expandedResult.valid, true, JSON.stringify(expandedResult.errors));
    assert.equal(game.makeRiderSkinBody(expandedResult.spec).vertices.length > 0, true);
    assert.equal(game.validateSkinSpec({
      ...expandedSpec,
      model: { version: 1, parts: [...expandedParts, { id: 'extra_part', primitive: 'box', material: 'c0', center: [0, 1.2, 0], size: [0.02, 0.02, 0.02] }] },
    }).valid, false);
    assert.equal(game.validateSkinSpec({
      ...expandedSpec,
      palette: { ...expandedPalette, extraColor: '#123456' },
    }).valid, false);
    const details = [
      { id: 'left_ear', primitive: 'ellipsoid', material: 'bodyMain', center: [0.03, 1.69, 0.13], size: [0.04, 0.08, 0.04] },
      { id: 'right_ear', primitive: 'ellipsoid', material: 'bodyMain', center: [0.03, 1.69, -0.13], size: [0.04, 0.08, 0.04] },
      { id: 'back_lobe', primitive: 'ellipsoid', material: 'bodyMain', center: [-0.30, 1.13, 0], size: [0.08, 0.12, 0.14] },
    ];
    for (const [freedom, parts] of [
      ['low', []],
      ['medium', details.slice(0, 2)],
      ['high', details],
      ['legacy', details],
    ]) {
      const spec = { ...baseSkin, id: `prompt-${freedom}`, model: { ...baseSkin.model, parts: [...baseSkin.model.parts, ...parts] } };
      const imported = game.validateSkinProposal({ spec, confidence: 1, unresolved: [], previewNotes: [] });
      assert.equal(imported.valid, true, JSON.stringify(imported.errors));
      if (freedom === 'legacy') assert.equal(imported.proposal.spec.model.parts.filter(part => part.primitive === 'ellipsoid').length, 5);
    }
    assert.equal(game.validateSkinSpec({ ...baseSkin, triangleBudget: maxTriangleBudget + 1 }).valid, false);
  }
  for (const { valid, ...head } of [
    { primitive: 'ellipsoid', size: [0.20, 0.20, 0.20], yaw: 0, roll: 0.05, valid: true },
    { primitive: 'box', size: [0.44, 0.42, 0.40], yaw: 0.20, roll: 0.05, valid: true },
    { primitive: 'box', size: [0.44, 0.42, 0.40], yaw: 0.20, roll: Math.PI / 4, valid: false },
    { primitive: 'bevel-box', size: [0.40, 0.40, 0.38], yaw: 0.20, roll: 0.05, valid: true },
  ]) {
    const result = game.validateSkinSpec({
      ...baseSkin,
      model: {
        ...baseSkin.model,
        parts: baseSkin.model.parts.map(part => part.id === 'head' ? { ...part, ...head } : part),
      },
    });
    assert.equal(result.valid, valid, JSON.stringify(result.errors));
    if (!valid) assert.deepEqual(result.errors, ['model.parts.head: 头部尺寸过大或过小']);
    if (head.primitive === 'bevel-box') {
      const triangles = result.spec.model.parts.reduce((sum, part) => sum + sharedRules.SKIN_CONSTANTS.modelTriangleCosts[part.primitive], 0);
      const mesh = game.makeRiderSkinBody(result.spec);
      assert.equal(mesh.indices.length / 3, triangles, 'The budget must count actual bevel-box faces');
      assert.ok(mesh.vertices.every(Number.isFinite));
      assert.equal(game.validateSkinSpec({ ...result.spec, triangleBudget: triangles - 1 }).valid, false);
    }
  }
  const taperedExceeded = {
    ...baseSkin,
    bounds: { width: 0.80, height: 1.42, depth: 0.60 },
    model: {
      version: 1,
      parts: [
        ...baseSkin.model.parts,
        { id: 'tail_flare', primitive: 'tube', material: 'bodyMain', from: [-0.30, 0.95, 0], to: [-0.38, 0.95, 0], radius: 0.03, radius2: 0.35 },
      ],
    },
  };
  const taperedResult = game.validateSkinSpec(taperedExceeded);
  assert.equal(taperedResult.valid, false);
  assert.ok(taperedResult.errors.some(msg => msg.includes('model.envelope.depth')));
  const invalidProposal = game.validateSkinProposal({
    confidence: 2,
    spec: { ...baseSkin, triangleBudget: 100 },
  });
  assert.equal(invalidProposal.valid, false);
  assert.ok(invalidProposal.errors.some(msg => msg.includes('confidence')));
  assert.ok(invalidProposal.errors.some(msg => msg.includes('model.parts')));

  const fencedJson = '```json\n' + JSON.stringify({ confidence: 0.9, spec: baseSkin, unresolved: [], previewNotes: [] }, null, 2) + '\n```';
  assert.equal(game.validateSkinProposal(JSON.parse(game.extractSkinJsonText(fencedJson))).valid, true);
  const markdownEscaped = fencedJson.split('\n').map(line => line.replace(/^ +/, s => '&#x20;'.repeat(s.length)) + '\\').join('\n');
  assert.equal(game.validateSkinProposal(JSON.parse(game.extractSkinJsonText(markdownEscaped))).valid, true);
  const noisyWrapped = '\uFEFF说明文字\n' + markdownEscaped + '\n结尾说明';
  assert.equal(game.validateSkinProposal(JSON.parse(game.extractSkinJsonText(noisyWrapped))).valid, true);

  const customSkinBody = game.makeRiderSkinBody(camelResult.spec);
  assert.ok(customSkinBody.vertices.length > 0);
  const limblessSpec = game.normalizeSkinSpec({
    schemaVersion: 1,
    id: 'orb-blob-test',
    label: '无肢圆球测试',
    class: 'model',
    rig: 'shared-rider-v1',
    palette: { body: '#66bb88', eye: '#18241d' },
    proportions: camelResult.spec.proportions,
    headMode: 'integrated',
    limbMode: 'hidden',
    animationProfile: 'seated-soft',
    accessories: [],
    allowedVehicles: ['bike', 'ebike', 'chair', 'trail'],
    bounds: { width: 1.04, height: 1.80, depth: 0.96 },
    triangleBudget: 2400,
    model: {
      version: 1,
      parts: [
        { id: 'body', primitive: 'ellipsoid', material: 'body', center: [-0.10, 1.06, 0], size: [0.24, 0.34, 0.24] },
        { id: 'head', primitive: 'ellipsoid', material: 'body', center: [0.02, 1.62, 0], size: [0.18, 0.20, 0.18] },
        { id: 'tail', primitive: 'tube', material: 'eye', anchor: 'back', from: [-0.26, 1.02, 0], to: [-0.36, 1.18, 0], radius: 0.04, radius2: 0.02 },
      ],
    },
    unlock: null,
  });
  assert.ok(limblessSpec, 'Limbless custom sphere spec must validate cleanly');
  const limblessLimbs = game.analyzeSkinLimbs(limblessSpec);
  assert.equal(limblessLimbs.hasArms, false);
  assert.equal(limblessLimbs.hasLegs, false);
  assert.equal(game.makeRiderSkinBody(limblessSpec, { excludeLimbs: 'all' }).vertices.length,
    game.makeRiderSkinBody(limblessSpec).vertices.length);

  const animatedSkinSpec = game.normalizeSkinSpec({
    schemaVersion: 1,
    id: 'humanoid-rider-test',
    label: '人形四肢测试',
    class: 'model',
    rig: 'shared-rider-v1',
    palette: { body: '#5a8f6c', skin: '#e0b394', shoe: '#2c3330' },
    proportions: camelResult.spec.proportions,
    headMode: 'separate',
    limbMode: 'full',
    animationProfile: 'seated-soft',
    accessories: [],
    allowedVehicles: ['bike', 'ebike', 'chair', 'trail'],
    bounds: { width: 1.04, height: 1.80, depth: 0.96 },
    triangleBudget: 2400,
    model: {
      version: 1,
      parts: [
        { id: 'body', primitive: 'ellipsoid', material: 'body', center: [-0.10, 1.18, 0], size: [0.17, 0.24, 0.19] },
        { id: 'head', primitive: 'ellipsoid', material: 'skin', center: [0.05, 1.56, 0], size: [0.13, 0.14, 0.13] },
        { id: 'left_ear', primitive: 'box', material: 'body', anchor: 'body', center: [0.04, 1.72, -0.10], size: [0.04, 0.08, 0.04] },
        { id: 'tail', primitive: 'tube', material: 'body', anchor: 'body', from: [-0.24, 1.02, 0], to: [-0.35, 1.15, 0], radius: 0.03, radius2: 0.02 },
        { id: 'left_arm', primitive: 'tube', material: 'body', anchor: 'body', from: [-0.02, 1.32, -0.15], to: [0.38, 1.06, -0.23], radius: 0.04, radius2: 0.03 },
        { id: 'right_arm', primitive: 'tube', material: 'skin', anchor: 'rightHand', from: [-0.02, 1.32, 0.15], to: [0.38, 1.06, 0.23], radius: 0.04, radius2: 0.03 },
        { id: 'left_leg', primitive: 'tube', material: 'body', anchor: 'leftFoot', from: [-0.18, 0.98, -0.12], to: [-0.06, 0.60, -0.14], radius: 0.05, radius2: 0.035 },
        { id: 'right_leg', primitive: 'tube', material: 'body', anchor: 'body', from: [-0.18, 0.98, 0.12], to: [-0.06, 0.60, 0.14], radius: 0.05, radius2: 0.035 },
        { id: 'left_shoe', primitive: 'box', material: 'shoe', anchor: 'leftFoot', center: [-0.03, 0.56, -0.14], size: [0.12, 0.06, 0.08] },
        { id: 'right_shoe', primitive: 'box', material: 'shoe', anchor: 'rightFoot', center: [-0.03, 0.56, 0.14], size: [0.12, 0.06, 0.08] },
      ],
    },
    unlock: null,
  });
  assert.ok(animatedSkinSpec, 'Humanoid animated limb skin spec must validate cleanly');
  assert.equal(game.skinPartLimbRole({ id: 'left_ear', anchor: 'body' }), null);
  assert.equal(game.skinPartLimbRole({ id: 'tail', anchor: 'body' }), null);
  assert.equal(game.skinPartLimbRole({ id: 'left_arm', anchor: 'body' }), 'leftHand');
  assert.equal(game.skinPartLimbRole({ id: 'right_leg', anchor: 'body' }), 'rightFoot');
  const animatedAnalysis = game.analyzeSkinLimbs(animatedSkinSpec);
  assert.equal(animatedAnalysis.hasArms, true);
  assert.equal(animatedAnalysis.hasLegs, true);
  assert.ok(game.makeRiderSkinBody(animatedSkinSpec, { excludeLimbs: 'all' }).vertices.length < game.makeRiderSkinBody(animatedSkinSpec).vertices.length);
  const poseA = game.movingParts(0, game.IDENTITY, game.grips, { pedalPhase: 0, tuck: 0, stand: 0, skin: animatedSkinSpec });
  const poseB = game.movingParts(0, game.IDENTITY, game.grips, { pedalPhase: Math.PI * 0.5, tuck: 0, stand: 0, skin: animatedSkinSpec });
  const steerPivot = [0.483, 0.756, 0];
  const steerLeft = game.multiply(game.placement(steerPivot, 0, 0.25, 0), game.placement(game.scale(steerPivot, -1)));
  const poseSteered = game.movingParts(0, steerLeft, game.grips, { pedalPhase: 0, tuck: 0, stand: 0, skin: animatedSkinSpec });
  assert.ok(poseA.shape.vertices.length > 0 && poseA.shape.vertices.every(Number.isFinite));
  assert.notDeepEqual(poseA.shape.vertices, poseB.shape.vertices, 'Custom bike legs/cranks must animate with pedalPhase');
  assert.notDeepEqual(poseA.shape.vertices, poseSteered.shape.vertices, 'Custom bike arms must respond to steering');
  const commuter = game.normalizeSkinSpec(everydayRider);
  assert.ok(commuter, 'The default commuter must pass the same high-freedom import contract');
  const imported = game.registerSkinSpec(JSON.parse(JSON.stringify(commuter)));
  assert.ok(imported);
  const cache = game.riderSkinBodyCache({ Mesh: class { constructor(shape) { this.shape = shape; } } });
  const builtIn = cache.prepare(game.defaultRiderSkin);
  const selected = cache.prepare(imported.spec);
  assert.strictEqual(selected, builtIn, 'Default and imported commuter must use identical cached geometry');
  const actualMesh = builtIn.mesh.shape;
  assert.ok(actualMesh.vertices.every(Number.isFinite));
  assert.ok(actualMesh.indices.length / 3 <= trailRiderArt.meshTriangleLimit, 'Built-in presentation mesh exceeds its triangle budget');
  assert.ok(trailRiderArt.meshTriangleLimit <= game.riderSkinRules.maxTriangleBudget, 'The built-in presentation must fit the shared rider ceiling');
  assert.deepEqual(game.makeRiderSkinBody(game.defaultRiderSkin).vertices, actualMesh.vertices,
    'The compact saved default must render the trail kit through the direct model entry too');
  const face = new Shape();
  emitTrailHead(face);
  const head = trailRiderArt.headCenter, local = game.placement(head, 0, 0, trailRiderArt.headPitch);
  const skinColor = game.rgb(trailKit.skin), ventColor = game.rgb(trailKit.vent);
  const skinPoints = [], shellPoints = [], vents = [], straps = new Set();
  const liner = game.rgb(trailKit.liner);
  const allowed = new Set(['skin','shell','crown','liner','vent'].map(k => game.rgb(trailKit[k]).join(',')));
  for (let i = 0; i < face.vertices.length; i += 11) {
    const [x,y,z,nx,ny,nz,r,g,b] = face.vertices.slice(i, i + 9);
    const color = [r,g,b];
    assert.ok(Math.abs(Math.hypot(nx,ny,nz) - 1) < .00001, 'Facets need unit lighting normals');
    assert.ok(allowed.has(color.join(',')), 'The head is bare skin, the strapped shell and its two vents');
    const skin = color.every((c,j) => c === skinColor[j]);
    (skin ? skinPoints : shellPoints).push([x,y,z]);
    const forward = (x-head[0])*local[0] + (y-head[1])*local[1];
    const up = (x-head[0])*local[4] + (y-head[1])*local[5];
    if (up < -.07 && color.every((c,j) => c === liner[j])) {
      const side = Math.sign(z);
      assert.ok(side*nz > .7, 'The temple strap must face the light on its side of the head');
      straps.add(side);
    }
    if (forward > .105 && up > -.085 && up < .033 && Math.abs(z) < .075) {
      assert.ok(skin, 'The forward facial plane must be continuous bare skin');
    }
    if (color.every((c,j) => c === ventColor[j])) vents.push(z);
  }
  const span = (points, axis) => Math.max(...points.map(p => p[axis])) - Math.min(...points.map(p => p[axis]));
  // Test triangle interiors. A clipped cheek shares its corner coordinates with the front facet.
  const frontNormals = new Set();
  let frontTriangles = 0;
  for (let i=0; i<face.indices.length; i+=3) {
    const tri = face.indices.slice(i,i+3).map(j => face.vertices.slice(j*11,j*11+9));
    const [x,y,z] = [0,1,2].map(axis => (tri[0][axis]+tri[1][axis]+tri[2][axis])/3);
    const forward = (x-head[0])*local[0] + (y-head[1])*local[1];
    const up = (x-head[0])*local[4] + (y-head[1])*local[5];
    if (forward < .105 || Math.abs(z) >= .04 || up <= -.075 || up >= .015) continue;
    frontTriangles++;
    for (const vertex of tri) {
      assert.deepEqual(vertex.slice(6,9),skinColor,'The middle of the face is bare skin');
      frontNormals.add(vertex.slice(3,6).join(','));
    }
  }
  assert.ok(frontTriangles >= 2);
  assert.equal(frontNormals.size,1,'One flat plane spans the face between brow and chin');
  assert.ok(span(skinPoints,2) > .20 && span(skinPoints,2) < .26, 'Jaw width must suit the athletic shoulders');
  assert.ok(span(shellPoints,2) > span(skinPoints,2) + .05, 'Shell must clear the temples on both sides');
  assert.ok(Math.max(...shellPoints.map(p => p[0])) > Math.max(...skinPoints.map(p => p[0])) + .075,
    'The brim must project in front of the brow');
  assert.ok(vents.some(z => z < -.035) && vents.some(z => z > .035), 'Both open vent channels need dark recessed floors');
  assert.deepEqual([...straps].sort(),[-1,1],'Both temple straps must meet the jaw');
  const clothed = new Set();
  for (let i = 0; i < actualMesh.vertices.length; i += 11) clothed.add(actualMesh.vertices.slice(i+6, i+9).join(','));
  for (const material of ['yoke','jersey','shorts','glove','sock','shoe']) {
    assert.ok(clothed.has(game.rgb(trailKit[material]).join(',')), material + ' must be on the complete standard rider');
  }
  const standardLimbs = game.analyzeSkinLimbs(trailRiderLimbs);
  for (const chain of [standardLimbs.armParts.right, standardLimbs.legParts.right]) {
    const tubes = createTrailTubes(), limb = new Shape();
    for (const part of chain.filter(part => part.primitive === 'tube')) {
      tubes.append(limb,part.from,part.to,part.radius,part.radius2,part.color,part);
    }
    tubes.draw(limb);
    const edges = new Map();
    for (let i=0; i<limb.indices.length; i+=3) {
      const tri=limb.indices.slice(i,i+3).map(j => limb.vertices.slice(j*11, j*11+3));
      const twiceArea=Math.hypot(...game.cross(game.subtract(tri[1],tri[0]),game.subtract(tri[2],tri[0])));
      assert.ok(twiceArea > 1e-8, 'Cuffs and elbows must not collapse into slivers');
      const points=tri.map(p => p.map(v => v.toFixed(7)).join(','));
      for (let k=0; k<3; k++) {
        const key=[points[k],points[(k+1)%3]].sort().join('|');
        edges.set(key,(edges.get(key) ?? 0)+1);
      }
    }
    assert.ok(edges.size > 30 && [...edges.values()].every(count => count === 2),
      'Every geometric edge of the articulated arm or leg must have two adjoining faces');
  }
  const handPart = trailRiderLimbs.model.parts.find(part => part.id === 'right_hand');
  const basePose = { tuck:0, stand:0, bob:0, brakePitch:0 };
  const hip = [-.222, .99, 0];
  const seated = game.transform(bicycleBodyTransform(basePose), hip);
  const standing = game.transform(bicycleBodyTransform({ ...basePose, stand:1 }), hip);
  const braking = game.transform(bicycleBodyTransform({ ...basePose, brakePitch:.04 }), hip);
  assert.ok(standing[1] - seated[1] > .15 && braking[0] < seated[0] - .07);
  for (const grip of Object.values(bicycleBars)) {
    const hands = [];
    class HandProbe extends Shape {
      beveledBox(p, size, color, bevel, yaw, roll) {
        if (size[0] === handPart.size[0] && color === trailKit[handPart.material]) hands.push(p);
        super.beveledBox(p, size, color, bevel, yaw, roll);
      }
    }
    const steer = game.placement([0,0,0],0,-.18);
    game.movingParts(2,steer,grip,{skin:commuter,tuck:.72,stand:.18,brakePitch:.02},new HandProbe());
    assert.equal(hands.length,2);
    for (const [index, hand] of hands.entries()) {
      const expected = game.transform(steer,[grip[0],grip[1]+.016,(index ? 1 : -1)*grip[2]]);
      assert.ok(hand.every((v,i) => Math.abs(v-expected[i]) < .00001), 'Both hands must meet the selected bar');
    }
  }
  game.removeSkinSpec(commuter.id);
  const neutralShoe = trailRiderLimbs.model.parts.find(part => part.id === 'right_shoe');
  const otherModel = game.normalizeSkinSpec({ ...commuter, id: 'other-pedalling-rider' });
  const reusedId = game.normalizeSkinSpec({ ...otherModel, id: commuter.id, label: 'Different rider' });
  assert.deepEqual(game.makeRiderSkinBody(reusedId).vertices, game.makeRiderSkinBody(otherModel).vertices,
    'A saved custom rider that shares the public ID must keep its own artwork');
  assert.notDeepEqual(game.makeRiderSkinBody(reusedId).vertices, actualMesh.vertices);
  for (const phase of Array.from({ length: 16 }, (_, i) => i * Math.PI / 8)) {
    const contacts = [];
    class ShoeProbe extends Shape {
      beveledBox(center, size, color, bevel, yaw, roll) {
        if (color === trailKit[neutralShoe.material] && size[0] === neutralShoe.size[0]) {
          const shoe = game.placement(center, 0, yaw, roll);
          contacts.push(game.transform(shoe, [size[0] * .18, -size[1] / 2, 0]));
        }
        super.beveledBox(center, size, color, bevel, yaw, roll);
      }
    }
    const opts = { pedalPhase: phase, tuck: .3, stand: .5, brakePitch: -.06 };
    game.movingParts(0, game.IDENTITY, game.grips, { ...opts, skin: commuter }, new ShoeProbe());
    assert.equal(contacts.length, 2);
    for (const contact of contacts) {
      const side = Math.sign(contact[2]), angle = phase + (side < 0 ? Math.PI : 0);
      const expected = [CRANK[0] + CRANK_RADIUS * Math.cos(angle), CRANK[1] + CRANK_RADIUS * Math.sin(angle) + .014, side * .146];
      for (let axis = 0; axis < 3; axis++) assert.ok(Math.abs(contact[axis] - expected[axis]) < .00001,
        'Commuter sole must meet the pedal face throughout the crank cycle');
    }
    if (phase === 0) {
      const generic = game.movingParts(0, game.IDENTITY, game.grips, { ...opts, skin: otherModel }).shape;
      const collision = game.movingParts(0, game.IDENTITY, game.grips, { ...opts, skin: reusedId }).shape;
      assert.deepEqual(generic.vertices, collision.vertices, 'A custom skin with a reused ID keeps its authored movement');
    }
  }
  const gpu = { Mesh: class {
    update(shape) { this.shape = shape; this.full = (this.full ?? 0) + 1; }
    updatePositions(data) { this.stream = data; this.writes = (this.writes ?? 0) + 1; }
  } };
  const animated = createRiderPoseMesh(gpu), rig = { grip: game.grips };
  for (const skin of [null, animatedSkinSpec, limblessSpec, commuter]) {
    const opts = { pedalPhase: .42, tuck: .1, stand: .2, brakePitch: -.05 };
    animated.bicycle(rig, skin, 0, game.IDENTITY, 0, opts);
    const original = animated.mesh.shape;
    const pose = { ...opts, pedalPhase: .81 };
    animated.bicycle(rig, skin, .15, steerLeft, .8, pose);
    const full = game.movingParts(.8,steerLeft,rig.grip,{...pose,skin}).shape;
    assert.deepEqual(original.indices,full.indices);
    for (let i=0;i<full.vertices.length/11;i++) {
      for (let c=0;c<6;c++) assert.ok(Math.abs(animated.mesh.stream[i*6+c]-full.vertices[i*11+c])<.00001);
      for (let c=6;c<11;c++) assert.equal(original.vertices[i*11+c],full.vertices[i*11+c]);
    }
    const writes=animated.mesh.writes;
    animated.bicycle(rig, skin, .15, steerLeft, .8, pose);
    assert.equal(animated.mesh.writes,writes,'Identical opponent pose must reuse the vertex stream');
  }
  const quarryModels = JSON.parse(readFileSync(new URL('./fixtures/rider-skin-quarry-models.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(quarryModels), ['low', 'medium', 'high']);
  verifyGripMeshes(commuter,limblessSpec,animatedSkinSpec,quarryModels);
  for (const [tier, proposal] of Object.entries(quarryModels)) {
    const result = game.validateSkinProposal(proposal);
    assert.ok(result.valid, tier + ': ' + JSON.stringify(result.errors));
    const { spec } = result.proposal;
    const head = spec.model.parts.find(part => part.id === 'head');
    assert.equal(head.primitive, 'bevel-box', tier);
    const { modelTriangleCosts } = sharedRules.SKIN_CONSTANTS;
    const total = spec.model.parts.reduce((sum, part) => sum + modelTriangleCosts[part.primitive], 0);
    const fullMesh = game.makeRiderSkinBody(spec);
    assert.equal(fullMesh.indices.length / 3, total, tier);
    const { armParts, legParts } = game.analyzeSkinLimbs(spec);
    assert.ok([armParts.left, armParts.right, legParts.left, legParts.right].every(parts => parts.length > 1), tier);
    const limbs = (spin, steerTransform) => {
      const shape = new Shape();
      emitAnimatedSkinLimbs(shape, spec, { spin, steerTransform, grip: game.grips, bodyPose: null });
      return shape;
    };
    const neutral = limbs(0, game.IDENTITY);
    const staticMesh = game.makeRiderSkinBody(spec, { excludeLimbs: 'all' });
    assert.equal((staticMesh.indices.length + neutral.indices.length) / 3, total, tier);
    assert.ok(neutral.vertices.every(Number.isFinite), tier);
    assert.notDeepEqual(neutral.vertices, limbs(Math.PI / 2, game.IDENTITY).vertices, tier + ' must pedal');
    assert.notDeepEqual(neutral.vertices, limbs(0, steerLeft).vertices, tier + ' must steer');
  }
  const limblessBikePose = game.movingParts(0, game.IDENTITY, game.grips, { pedalPhase: 0, tuck: 0, stand: 0, skin: limblessSpec });
  assert.ok(limblessBikePose.shape.vertices.length > 0, 'Limbless skin on bike must still render bicycle cranks/pedals');
  const fakeEbike = { kind: 'ebike', pivot: [0.46, 0.61, 0], grip: [0.398, 1.038, 0.25], steering: true, skinTransform: game.vehicleSkinTransform('ebike') };
  const poweredArm0 = game.movingPoweredSkinArms(animatedSkinSpec, fakeEbike, 0);
  const poweredArmTurn = game.movingPoweredSkinArms(animatedSkinSpec, fakeEbike, 0.8);
  assert.ok(poweredArm0.vertices.length > 0 && poweredArm0.vertices.every(Number.isFinite));
  assert.notDeepEqual(poweredArm0.vertices, poweredArmTurn.vertices, 'Custom arms on ebike must steer with handlebars');
  assert.equal(game.movingPoweredSkinArms(limblessSpec, fakeEbike, 0.8).vertices.length, 0);
  for (const [kind, make] of [['ebike', game.makeEbike], ['trail', game.makeTrailBike]]) {
    const powered = { ...make(), kind, skinTransform: game.vehicleSkinTransform(kind) };
    const hands = [];
    class PoweredHandProbe extends Shape {
      beveledBox(p, size, color, bevel, yaw, roll) {
        if (color === trailKit.glove) hands.push(game.transform(powered.skinTransform,p));
        super.beveledBox(p,size,color,bevel,yaw,roll);
      }
    }
    game.movingPoweredSkinArms(game.defaultRiderSkin, powered, .64, new PoweredHandProbe());
    assert.equal(hands.length,2,kind);
    const turn = game.multiply(game.placement(powered.pivot,0,-.25*.64),game.placement(game.scale(powered.pivot,-1)));
    for (const [i,p] of hands.entries()) {
      const target = game.transform(turn,[powered.grip[0],powered.grip[1],(i?1:-1)*powered.grip[2]]);
      assert.ok(p.slice(0,3).every((v,j) => Math.abs(v-target[j]) < .00001),kind+' gloves stay on steered bars');
    }
  }
  for (const kind of ['ebike', 'chair', 'trail']) {
    const mountTransform = game.vehicleSkinTransform(kind);
    assert.equal(mountTransform.length, 16);
    const rig = { kind, skinTransform: mountTransform, frame: 'f', body: 'defaultBody', wheels: 'w', mounts: [], steering: null, pivot: [0, 0, 0] };
    const defaultPose = game.poweredPose(rig, game.IDENTITY, { steering: 0, travel: 0 });
    assert.equal(defaultPose[1][0], 'defaultBody');
    const customPose = game.poweredPose(rig, game.IDENTITY, { steering: 0, travel: 0 }, 'customSkinMesh');
    assert.equal(customPose[1][0], 'customSkinMesh');
    const ghost = game.makeGhostFile(event, {
      vehicle: kind, time: 60_000, splits: Array(event.gates.length).fill(60_000),
      samples: [[0, 0, 0, 0, 0, 0, 0, 0], [60_000, 1, 0, 1, 0, 5, 1, 0]], corners: [],
    }, { name: 'SkinQA', paint: 'classic', skinId: camelResult.spec.id, skinSpec: camelResult.spec });
    assert.equal(ghost.rider.skinId, camelResult.spec.id);
    assert.equal(ghost.rider.skinSpec.id, camelResult.spec.id);
  }
  console.log('Rider skin validation, library management, prompt tiers, mesh budgets, animated joints and ghost round trip passed.');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  verifyRiderSkins();
  const option = name => process.argv.find(arg=>arg.startsWith('--'+name+'='))?.slice(name.length+3);
  const samples = process.argv.filter(arg=>arg.startsWith('--sample=')).map(arg=>arg.slice('--sample='.length));
  if (samples.length) assert.ok(option('previews'), '--sample requires --previews=<output directory>');
  if (option('previews')) {
    const {captureSkinPreviews} = await import('./lib/rider-skin-previews.mjs');
    await captureSkinPreviews(option('desktop') ?? 'dist-v2/desktop', option('previews'),option('mobile'),samples);
  }
}
