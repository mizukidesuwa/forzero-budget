import tuning190 from './tuning-190.cjs';

// Use the finished build's paved limit, including gearing and motor restrictions.
export const glueGrassRatio = .88;
const glueNote = '全地形高抓地，湿地和积水影响小。草地极速为铺装的 88%。';

export const tyreChoices = {
  stock: {
    name: '均衡胎', note: '公路与短草地都容易掌控。',
    road: 1, grass: 1, grip: 1, loose: 1, drag: 1, grassDrag: 1.82, grassSlowdown: 4.25,
  },
  race: {
    name: '竞速胎', note: '长直道更快，急弯和草地更容易滑。',
    road: 1.029, grass: .91, grip: .88, loose: .88, drag: .93, grassDrag: 2.02, grassSlowdown: 4.85,
  },
  traction: {
    name: '越野胎', note: '碎石极速接近铺装、雨天与积水抓地更稳，轻度压草恢复更快，柏油极速仅降 1%。',
    road: .99, gravelRatio: .94, grass: 1.22, grip: 1.16, loose: 1.16, drag: 1.03,
    grassDrag: 1.38, grassSlowdown: 2.40, wetMitigate: .55, puddleMitigate: .55,
    landingStability: .12, offroadRecoveryScale: 1.25,
  },
  usedSlick: {
    name: '二手光头胎', note: '铺装极速高 1.5%、滚阻低 4%，湿地和碎石抓地差。',
    road: 1.015, grass: .76, grip: .89, loose: .64, drag: .96, grassDrag: 2.35, grassSlowdown: 5.6, rainGrip: .58,
  },
  glue: {
    name: '超级胶水胎', note: glueNote,
    road: 1, grip: 2.8, loose: 4.9, drag: .97, grassDrag: 1.22, grassSlowdown: 3.75,
  },
};

export const gearChoices = {
  stock: { name: '标准齿比', note: '起步与巡航均衡。', force: 1, highForce: 1, top: 1 },
  short: { name: '短链 · 低齿比', note: '低速、坡起和出弯更有力，铺装路极速低 3%。', force: 1.29, highForce: 1.05, top: .97 },
  long: { name: '长齿比', note: '铺装路极速高 8%，低速重新起步更慢。', force: .79, highForce: .98, top: 1.08 },
};

export const brakeChoices = {
  stock: { name: '均衡刹车', note: '制动力和带刹转向均衡。', power: 1, turnLoss: .145 },
  control: { name: '渐进刹车', note: '带刹入弯和湿地制动更从容，直线停车距离更长。', power: .88, turnLoss: .073, wetBrakeMitigate: .55 },
  power: { name: '强力刹车', note: '直线减速更快，重刹时更需要先摆正车身。', power: 1.13, turnLoss: .228 },
};

export const frameChoices = {
  stock: { name: '综合车架', note: '直线、弯道与爬坡均衡。', top: 1, sprintTop: 1, force: 1, grip: 1, steer: 1, drag: 1 },
  aero: { name: '气动车架', note: '高速风阻低、冲刺极速高 3.5%，急弯转向与极限抓地略降。', top: 1.01, sprintTop: 1.035, force: .97, grip: .95, steer: .88, drag: .91 },
  agile: { name: '轻量爬坡架', note: '爬坡与低速推力高 7%、转向更敏捷，铺装极速低 2.5%。', top: .975, sprintTop: .98, force: 1.07, grip: 1.03, steer: 1.15, drag: 1.04 },
  usedFrame: { name: '二手改装轻框', note: '低速推力高 9%，侧风下抓地下降。', top: .99, sprintTop: 1, force: 1.09, grip: .96, steer: 1.06, drag: 1.05 },
  gravity: { name: '反重力碳纤架', note: '上坡几乎忽略重力，低速推力大幅提高。', top: 1.15, sprintTop: 1.21, force: 1.36, grip: 1, steer: 1.06, drag: .84 },
};

export const sprintChoices = {
  stock: { name: '均衡输出', note: '标准冲刺推力与耐力消耗。', force: 1, top: 1, drain: 1, recover: 1 },
  burst: { name: '爆发冲刺', note: '冲刺推力高 14%、极速高 3%，耐力消耗快 35% 且恢复更慢。', force: 1.14, top: 1.03, drain: 1.35, recover: .85 },
  endurance: { name: '耐力巡航', note: '冲刺耗能降 28%、回复快 22%，瞬间爆发与冲刺极速略低。', force: .90, top: .975, drain: .72, recover: 1.22 },
  rocket: { name: '火箭助推', note: '短时冲刺推力高 65%、极速高 24%，耐力消耗加倍。', force: 1.65, top: 1.24, drain: 2, recover: 1 },
  capacitor: { name: '无限电容', note: '技能储备持续回复，长时间冲刺。', force: 1.12, top: 1.08, drain: .18, recover: 3 },
};

const ebikeHandlingSpeeds = { roadSpeed: 42 / 48, grassSpeed: 26 / 28 };
const ebikeCruiseSpeeds = { ...ebikeHandlingSpeeds, roadSpeed: 45 / 48 };

export const extraPoweredParts = {
  usedSlick: { name: '二手光头胎', note: '铺装极速上限最多提高 1.5%、滚阻降低 6%，碎石、湿地和草地容易滑。', roadSpeed: 1.015, rolling: .94, grassSpeed: .78, grassGrip: .64, gravelGrip: .73, rainGrip: .58 },
  usedFrame: { name: '二手改装轻框', note: '低速推力高 10%，侧风下抓地下降。', force: 1.10, steerScale: 1.05 },
  glue: { name: '超级胶水胎', note: glueNote, roadGrip: 2.8, grassGrip: 3.4, gravelGrip: 1.8 },
  rocket: { name: '暴力解限控制器', note: '按下技能键短时提高推力与极速，随后冷却。' },
  gravity: { name: '反重力车架', note: '上坡几乎忽略重力。', force: 1.27 },
  capacitor: { name: '无限电容', note: '技能储备持续回复，高负载时保持输出。' },
};

export const vehicleTuningChoices = {
  trail: [
    { key: 'tyres', label: '轮胎', options: {
      stock: { name: '全地形均衡胎', note: '铺装与草地均衡发挥。' },
      road: { name: '公路半热熔', note: '铺装抓地 +10%、滚阻更低，碎石和草地更容易滑。', roadGrip: 1.10, rolling: .92, grassSpeed: .85, grassGrip: .84, gravelGrip: .87 },
      mud: { name: '泥地钉胎', note: '碎石极速达铺装 94%、碎石/湿地/积水抓地大幅增强，轻度压草恢复更快，铺装极速仅低 1%。', roadSpeed: .99, rolling: 1.03, gravelRatio: .94, grassSpeed: 1.12, grassGrip: 1.16, gravelGrip: 1.16, wetMitigate: .55, puddleMitigate: .55, landingStability: .12, offroadRecoveryScale: 1.25 },
    } },
    { key: 'gears', label: '传动配比', options: {
      stock: { name: '均衡齿比', note: '低速爬坡与高速巡航均衡。' },
      climb: { name: '攀爬大牙盘', note: '爬坡与出弯推力 +22%，铺装极速低 4%。', force: 1.22, highForce: .96, roadSpeed: .96 },
      speed: { name: '高速小牙盘', note: '极速增至 83 km/h、高速加速更足，低速起步推力低 10%。', roadSpeed: 83 / 76, force: .90, highForce: 1.18 },
    } },
    { key: 'suspension', label: '悬挂与制动', options: {
      stock: { name: '标准悬挂', note: '铺装制动与越野缓冲均衡。' },
      stiff: { name: '竞技硬避震', note: '铺装制动 +12%、转向更利落，碎石和草地抓地下降。', brakePower: 1.12, steerScale: 1.10, grassSlowdown: 1.25, grassGrip: .90, gravelGrip: .94 },
      soft: { name: '长行程越野避震', note: '入草减速减 28%、落地稳态缓冲更强，碎石/草地/湿地更稳，转向响应降 8%。', grassSlowdown: .72, grassGrip: 1.10, gravelGrip: 1.06, wetMitigate: .35, steerScale: .92, brakeTurnLoss: .85, landingStability: .22 },
    } },
    { key: 'brakes', label: '制动分配', options: {
      stock: { name: '原厂制动分配', note: '直线制动与带刹入弯均衡。' },
      frontDisc: { name: '前轮强刹', note: '直线制动力提高 7%，带刹转向损失增加。', brakePower: 1.07, brakeTurnLoss: 1.28 },
      linked: { name: '联动制动', note: '湿地带刹入弯更稳，直线制动力降低 6%。', brakePower: .94, brakeTurnLoss: .72, wetBrakeMitigate: .25 },
    } },
    { key: 'traction', label: '高转增压', options: {
      stock: { name: '均衡增压', note: '标准降档增压扭矩与储备恢复速度。' },
      quickEngage: { name: '快响应增压', note: '降档增压中段扭矩 +7%、回充 +15%，单次消耗更快。', skillTuning: { midForce: 1.07, drain: 1.18, recovery: 1.15, slipScale: 1.08 } },
      longDrive: { name: '长效高转', note: '降档增压持续更久、高转压弯尾部更稳，瞬时扭矩略降 4%。', skillTuning: { midForce: .96, drain: .84, recovery: .95, slipScale: .82 } },
    } },
  ],
  ebike: [
    { key: 'tyres', label: '轮胎', options: {
      stock: { name: '通勤标准胎', note: '城市铺装与湿地均衡。' },
      slick: { name: '低阻公路胎', note: '铺装滚阻降 15%，碎石抓地和草地极速下降。', rolling: .85, brakeTurnLoss: .88, grassSpeed: .86, grassGrip: .88, gravelGrip: .90 },
      grip: { name: '宽齿防滑胎', note: '碎石极速达铺装 94%、碎石/湿地/积水抓地大幅增强，轻度压草恢复更快，滚阻仅增 3%。', roadSpeed: .99, rolling: 1.03, gravelRatio: .94, grassSpeed: 1.12, grassGrip: 1.18, roadGrip: 1.05, gravelGrip: 1.16, wetMitigate: .55, puddleMitigate: .55, landingStability: .12, offroadRecoveryScale: 1.25 },
    } },
    { key: 'motor', label: '电控输出', options: {
      stock: { name: '原厂配件', note: '铺装限速 25 km/h，碎石和草地输出低于标准电控。', roadSpeed: 25 / 48, grassSpeed: .72 },
      standard: { name: '标准输出', note: '铺装基础限速 45 km/h，低速推力降 5%。', ...ebikeCruiseSpeeds, force: .95 },
      torque: { name: '强扭爬坡', note: '铺装基础限速 42 km/h，低速爬坡推力高 18%，弯道更易接近抓地极限。', ...ebikeHandlingSpeeds, grassSpeed: 1, force: 1.18, roadGrip: .94, brakeTurnLoss: 1.14 },
      smooth: { name: '平顺控弯', note: '铺装基础限速 42 km/h，过弯与带刹更稳，低速推力降 10%。', ...ebikeHandlingSpeeds, force: .90, roadGrip: 1.08, brakeTurnLoss: .65, steerScale: 1.08 },
      rocket: { ...extraPoweredParts.rocket, ...ebikeCruiseSpeeds },
      capacitor: { ...extraPoweredParts.capacitor, ...ebikeCruiseSpeeds },
    } },
    { key: 'brakes', label: '刹车系统', options: {
      stock: { name: '标准鼓刹', note: '制动力与转向余量均衡。' },
      disc: { name: '前碟强刹', note: '直线制动 +18%，重刹时带刹转向损失增大。', brakePower: 1.18, brakeTurnLoss: 1.25 },
      combo: { name: '联动渐进刹', note: '带刹转向损失减 45%、湿地更稳，直线制动略降 10%。', brakePower: .90, brakeTurnLoss: .55, wetBrakeMitigate: .50 },
    } },
    { key: 'geometry', label: '车架几何', options: {
      stock: { name: '原厂车架几何', note: '标准转向响应与高速抓地。' },
      shortWheelbase: { name: '短轴架', note: '低速转向响应提高 12%，高速铺装抓地最多降低 5%。', steerScale: 1.12, highSteerScale: .95, highRoadGripScale: .95 },
      stableWheelbase: { name: '稳态架', note: '带刹损失更小，高速铺装抓地最多提高 6%，低速转向响应降低 10%。', steerScale: .90, highSteerScale: .97, highRoadGripScale: 1.06, brakeTurnLoss: .82 },
    } },
    { key: 'thermal', label: '超频与回收', options: {
      stock: { name: '原厂温控', note: '标准超频耗电、过热冷却与动能回收。' },
      quickCooling: { name: '快冷调校', note: '过热冷却时间缩短 25%，超频耗电速度提高 18%。', skillTuning: { drain: 1.18, overheatTime: .75 } },
      regenTuning: { name: '回收调校', note: '滑行与刹车时的回充速度提高 30%，超频时的推力与速度倍率降低 4%。', skillTuning: { regenRecovery: 1.30, forceAndLimit: .96 } },
    } },
  ],
  chair: [
    { key: 'wheels', label: '驱动轮', options: {
      stock: { name: '实心标准轮', note: '36 km/h 极速上限，转向与通行均衡。' },
      indoor: { name: '室内轻阻轮', note: '转向响应 +16%、铺装滚阻降 12%，碎石抓地和草地极速下降。', steerScale: 1.16, rolling: .88, grassSpeed: .82, grassGrip: .84, gravelGrip: .87 },
      outdoor: { name: '户外越野轮', note: '碎石极速达铺装 94%、碎石/湿地/积水抓地大幅增强，轻度压草恢复更快，转向响应降 6%。', roadSpeed: .99, rolling: 1.03, gravelRatio: .94, grassSpeed: 1.22, grassGrip: 1.20, gravelGrip: 1.16, wetMitigate: .55, puddleMitigate: .55, steerScale: .94, landingStability: .12, offroadRecoveryScale: 1.25 },
    } },
    { key: 'motor', label: '电机调校', options: {
      stock: { name: '标准输出', note: '平路与爬坡均衡。' },
      climb: { name: '爬坡大扭矩', note: '杜鹃山爬坡推力 +25%，平路极速略低 3%。', force: 1.25, roadSpeed: .97 },
      cruise: { name: '平路巡航', note: '平路更快贴近 36 km/h，爬坡掉速更明显。', force: .90, highForce: 1.18 },
    } },
    { key: 'caster', label: '前轮阻尼', options: {
      stock: { name: '标准阻尼', note: '急弯灵活度与直线稳定均衡。' },
      agile: { name: '灵巧竞速', note: '急弯转向响应 +20%，极限弯道略易侧滑。', steerScale: 1.20, roadGrip: .93 },
      steady: { name: '稳态直线', note: '高速与湿地抓地 +12%，急弯转向偏慢。', steerScale: .86, roadGrip: 1.12, wetMitigate: .40 },
    } },
    { key: 'brakes', label: '制动响应', options: {
      stock: { name: '原厂电刹', note: '标准电制动力与带刹转向余量。' },
      power: { name: '强力电刹', note: '直线制动力提高 11%，带刹转向损失增加。', brakePower: 1.11, brakeTurnLoss: 1.30 },
      progressive: { name: '渐进电刹', note: '湿地带刹更易控，直线制动力降低 7%。', brakePower: .93, brakeTurnLoss: .65, wetBrakeMitigate: .35 },
    } },
    { key: 'motorSplit', label: '双电机分配', options: {
      stock: { name: '原厂电机分配', note: '标准低速爆发与回充速度。' },
      hillPulse: { name: '坡起脉冲', note: '低速爆发推力提高 10%，回充速度降低 20%。', skillTuning: { lowSpeedForce: 1.10, recovery: .80 } },
      sustained: { name: '连续输出', note: '连续弯坡间回充速度提高 28%，低速爆发推力降低 10%。', skillTuning: { lowSpeedForce: .90, recovery: 1.28 } },
    } },
  ],
};

for (const [vehicle, slots] of Object.entries(vehicleTuningChoices)) {
  for (const { key, options } of slots) {
    for (const id of Object.keys(tuning190.prices[vehicle][key])) {
      if (extraPoweredParts[id] && !Object.hasOwn(options, id)) options[id] = extraPoweredParts[id];
    }
  }
}

export const loadoutRules = Object.freeze({
  slotCount: 4,
  maxNameLength: 16,
  storageKey: 'szu-litchi-loadouts-1',
  defaults: Object.freeze({
    bike: Object.freeze([
      Object.freeze({ name: '深南气动公路', parts: { tyres: 'race', gears: 'long', brakes: 'stock', frame: 'aero', sprint: 'burst' }, paint: 'bay', look: { category: 'road', rim: 'deep', accessory: 'computer' } }),
      Object.freeze({ name: '杜鹃轻量爬坡', parts: { tyres: 'stock', gears: 'short', brakes: 'power', frame: 'agile', sprint: 'burst' }, paint: 'red', look: { category: 'climb', rim: 'spokes', accessory: 'bottle' } }),
      Object.freeze({ name: '全地形越野瓜车', parts: { tyres: 'traction', gears: 'short', brakes: 'control', frame: 'stock', sprint: 'endurance' }, paint: 'white', look: { category: 'gravel', rim: 'spokes', sidewall: 'tan', accessory: 'bottle', trim: 'brown' } }),
      Object.freeze({ name: '经典荔园校园', parts: { tyres: 'stock', gears: 'stock', brakes: 'stock', frame: 'stock', sprint: 'stock' }, paint: 'shared', look: { category: 'campus', rim: 'spokes', sidewall: 'tan', accessory: 'basket', trim: 'brown' } }),
    ]),
    ebike: Object.freeze([
      Object.freeze({ name: '铺装高速巡航', parts: { tyres: 'slick', motor: 'standard', brakes: 'stock', geometry: 'stableWheelbase', thermal: 'regenTuning' } }),
      Object.freeze({ name: '爬坡强扭调校', parts: { tyres: 'stock', motor: 'torque', brakes: 'disc', geometry: 'shortWheelbase', thermal: 'quickCooling' } }),
      Object.freeze({ name: '雨天碎石防滑', parts: { tyres: 'grip', motor: 'smooth', brakes: 'combo', geometry: 'stableWheelbase', thermal: 'regenTuning' } }),
      Object.freeze({ name: '原厂通勤标准', parts: { tyres: 'stock', motor: 'stock', brakes: 'stock', geometry: 'stock', thermal: 'stock' } }),
    ]),
    trail: Object.freeze([
      Object.freeze({ name: '公路压弯竞技', parts: { tyres: 'road', gears: 'speed', suspension: 'stiff', brakes: 'frontDisc', traction: 'quickEngage' } }),
      Object.freeze({ name: '山地攀爬扭矩', parts: { tyres: 'stock', gears: 'climb', suspension: 'stock', brakes: 'stock', traction: 'longDrive' } }),
      Object.freeze({ name: '碎石泥地越野', parts: { tyres: 'mud', gears: 'climb', suspension: 'soft', brakes: 'linked', traction: 'longDrive' } }),
      Object.freeze({ name: '原厂均衡林道', parts: { tyres: 'stock', gears: 'stock', suspension: 'stock', brakes: 'stock', traction: 'stock' } }),
    ]),
    chair: Object.freeze([
      Object.freeze({ name: '室内灵巧竞速', parts: { wheels: 'indoor', motor: 'cruise', caster: 'agile', brakes: 'power', motorSplit: 'sustained' } }),
      Object.freeze({ name: '陡坡脉冲爬升', parts: { wheels: 'stock', motor: 'climb', caster: 'stock', brakes: 'stock', motorSplit: 'hillPulse' } }),
      Object.freeze({ name: '雨湿户外越野', parts: { wheels: 'outdoor', motor: 'stock', caster: 'steady', brakes: 'progressive', motorSplit: 'sustained' } }),
      Object.freeze({ name: '原厂均衡轮椅', parts: { wheels: 'stock', motor: 'stock', caster: 'stock', brakes: 'stock', motorSplit: 'stock' } }),
    ]),
  }),
});
