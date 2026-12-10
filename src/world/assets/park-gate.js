// @ts-check
// 顺峰山「中华第一牌坊」：实景宽 88 m / 高 38 m / 主跨 35 m / 16 根龙柱。
// 游戏单位 = 实景 ÷ 2：宽 44 m、高 19 m、主跨 17.5 m。
// base 为牌坊所在地面高度，所有构件 Y 值都以 base 为基准抬升。

/**
 * @typedef {{ box: Function, tube: Function, quad: Function }} MasonrySink
 * @typedef {{ name: string, x: number, z: number, w: number, depth: number, height: number, c: number, s: number }} CampusFixture
 */

/**
 * Emit the Shunfengshan memorial archway with stone columns, lintels and tiled eaves.
 * @param {{ x?: number, z?: number, yaw?: number, base?: number }} spec
 * @param {{ masonry: MasonrySink, campusFixtures: CampusFixture[], lamp?: (position: number[]) => void }} sinks
 */
export function emitParkGate(spec, { masonry, campusFixtures, lamp }) {
  const { x = 0, z = 0, yaw = 0, base = 0 } = spec;
  const stone = '#bda990', trim = '#e4cda3', roof = '#97522f';
  const c = Math.cos(yaw), s = Math.sin(yaw);
  /** @type {(dx: number, dz: number) => [number, number]} */
  const at = (dx, dz) => [x + dx * c + dz * s, z - dx * s + dz * c];
  const COLUMNS = [-22, -14.5, -8.75, 8.75, 14.5, 22];   // 6 排 = 12 柱（前后各一）
  const tallTo = 19;
  for (const gz of COLUMNS) {
    const tall = Math.abs(gz) <= 8.75;
    for (const gx of [-2.4, 2.4]) {
      const [px, pz] = at(gx, gz);
      const h = tall ? tallTo : 14.6;
      masonry.box([px, base + .3, pz], [2.2, .6, 2.2], stone);
      masonry.box([px, base + .82, pz], [1.8, .44, 1.8], trim);
      masonry.tube([px, base + 1.0, pz], [px, base + h, pz], .85, .72, trim, 8);
      campusFixtures.push({ name: '牌坊龙柱', x: px, z: pz, w: 2.2, depth: 2.2, height: base + h, c: 1, s: 0 });
      if (Math.abs(gz) === 8.75 && lamp) {
        const [lx, lz] = at(gx, gz - Math.sign(gz) * .94);
        lamp([lx, base + 2.65, lz]);
      }
    }
    if (!tall) continue;
    const [bx, bz] = at(0, gz);
    masonry.box([bx, base + tallTo - .2, bz], [.5, .5, 3.2], trim);
  }
  // 三道门洞过梁 + 檐
  for (const [gz, w, h] of [[-18.2, 7.3, 15.6], [0, 17.5, 20.2], [18.2, 7.3, 15.6]]) {
    for (const gx of [-2.4, 2.4]) {
      const [px, pz] = at(gx, gz);
      masonry.box([px, base + h - .4, pz], [1.15, 1.7, w], stone);
      masonry.box([px, base + h - 1.3, pz], [1.42, .34, w + .5], trim);
      for (let i = -3; i <= 3; i++) {
        const [qx, qz] = at(gx, gz + i * w / 7);
        masonry.box([qx, base + h + .5, qz], [2.1, .36, .55], trim);
      }
    }
    for (const side of [-1, 1]) {
      for (let i = 0; i < 10; i++) {
        /** @type {(j: number, eave: boolean) => [number, number, number]} */
        const tile = (j, eave) => {
          const t = j / 5 - 1;
          const [px, pz] = at(side * (eave ? 3.6 : .26), gz + t * (w / 2 + (eave ? 1.8 : .55)));
          return [px, base + h + (eave ? .6 : 2.7) + Math.abs(t) ** 4 * .9, pz];
        };
        masonry.quad(tile(i, true), tile(i + 1, true), tile(i + 1, false), tile(i, false),
          i % 2 ? roof : '#a05e39');
      }
    }
    const [cx2, cz2] = at(0, gz);
    masonry.box([cx2, base + h + 3.0, cz2], [.55, .45, w + 2.2], trim);
  }
  // 明间匾额：石框 + 内嵌刻字底板（masonry 顶点色管线无贴图，字面用深色石料示意）
  for (const side of [-1, 1]) {
    const [px, pz] = at(side * 2.6, 0);
    masonry.box([px, base + 17.2, pz], [.16, 1.9, 8.2], stone);
    masonry.box([px - side * .06, base + 17.2, pz], [.06, 1.5, 7.5], '#8f5a3c');
    masonry.box([px - side * .10, base + 17.2, pz], [.03, .74, 6.9], '#6f442e');
  }
}
