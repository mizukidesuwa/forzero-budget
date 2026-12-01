// 八角楼阁式塔（顺峰山旧寨塔 / 青云塔共用）。
// 纯函数 emitter：所有绘制目标通过参数注入，不读全局状态。
export const pagodaPalettes = {
  taiping: { wall: '#9b8f7a', trim: '#6b5a4a', eave: '#4a4238', spire: '#3a332b' },
  qingyun: { wall: '#e8e2d2', trim: '#c8462f', eave: '#5a5f52', spire: '#7a3b2c' },
};

export function emitPagodaBase(spec, { masonry, concrete = '#8b8574', plinth = '#9b9483' } = {}) {
  const { x, z, base } = spec;
  for (const dz of [-3.2, 3.2]) for (const dx of [-3.2, 3.2]) {
    masonry.box([x + dx, base - .05, z + dz], [1.7, 1.5, 1.7], concrete);
  }
  masonry.tube([x, base - .8, z], [x, base + .72, z], 4.6, 4.6, plinth, 8);
}

export function emitPagoda(spec, { masonry, palette, directions = 8 } = {}) {
  const { x, z, base, floors = 7 } = spec;
  const { wall, trim, eave, spire } = palette;
  const TAU = Math.PI * 2;
  let y = base;
  for (let i = 0; i < floors; i++) {
    const r = 3.3 - .27 * i, h = 2.9 - .16 * i;
    masonry.tube([x, y, z], [x, y + h, z], r, r * .93, wall, directions);
    for (let k = 0; k < directions; k++) {
      const a = k * TAU / directions;
      masonry.box([x + Math.cos(a) * r * .96, y + h * .5, z + Math.sin(a) * r * .96],
        [.16, h, r * .16], trim);
    }
    for (let k = 0; k < directions; k++) {
      const a = k * TAU / directions + TAU / (directions * 2);
      masonry.box([x + Math.cos(a) * r * .98, y + h * .56, z + Math.sin(a) * r * .98],
        [.14, h * .42, r * .5], '#241c14');
    }
    masonry.tube([x, y + h, z], [x, y + h + .5, z], r * 1.24, r * 1.0, eave, directions);
    y += h + .44;
  }
  masonry.tube([x, y, z], [x, y + 2.8, z], .5, .06, spire, directions);
}
