// @ts-check
import { transform } from '../core/math.js';

/**
 * @typedef {object} Tag
 * @property {HTMLElement} node
 * @property {number} width
 * @property {number} height
 * @property {number} x
 * @property {number} y
 * @property {boolean} visible
 */

/**
 * Begin once per frame, submit visible labels in priority order, then hide unused nodes.
 * ResizeObserver supplies intrinsic dimensions without layout reads in the frame loop.
 * @param {HTMLElement[]} nodes
 */
export function createProjectedLabels(nodes) {
  /** @type {Map<Element,Tag>} */
  const index = new Map();
  /** @type {Tag[]} */
  const visible = [];
  /** @type {Tag[]} */
  const tags = nodes.map(node => {
    const tag = { node, width:88, height:24, x:NaN, y:NaN, visible:false };
    index.set(node, tag);
    return tag;
  });
  const sizes = new ResizeObserver(entries => {
    for (const entry of entries) {
      const tag = index.get(entry.target);
      const size = entry.borderBoxSize?.[0];
      if (tag && size?.inlineSize && size.blockSize) {
        tag.width = size.inlineSize;
        tag.height = size.blockSize;
      }
    }
  });
  for (const node of nodes) sizes.observe(node);

  /** @type {ArrayLike<number>} */
  let vp;
  let width = 0, height = 0, count = 0;

  /**
   * Place a new label just above its nearest overlapping predecessor.
   * The scene has at most eight tags. Keep the original screen anchor if there is room.
   * @param {Tag} tag
   * @param {number} x
   * @param {number} y
   */
  function stack(tag, x, y) {
    const gap = 3;
    // Scan from the lowest baseline upwards. Moving up cannot collide with an earlier row.
    for (let i = 0; i < count; i++) {
      const prior = visible[i];
      if (Math.abs(prior.x - x) >= (tag.width + prior.width) * .5 + gap) continue;
      if (y - tag.height >= prior.y + gap || y <= prior.y - prior.height - gap) continue;
      y = prior.y - prior.height - gap;
    }
    return y;
  }
  return {
    /** @param {ArrayLike<number>} matrix @param {number} w @param {number} h */
    begin(matrix, w, h) {
      vp = matrix;
      width = w;
      height = h;
      count = 0;
    },
    /** @param {HTMLElement} node @param {number[]} position */
    place(node, position) {
      const tag = index.get(node);
      if (!tag) return;
      const clip = transform(vp, position);
      if (clip[3] <= .1) return;
      const left = (.5 + .5 * clip[0] / clip[3]) * width;
      const top = (.5 - .5 * clip[1] / clip[3]) * height;
      if (!(left > 32 && left < width - 32 && top > 42 && top < height - 22)) return;
      const inset = tag.width / 2 + 4;
      const x = Math.round(Math.max(inset, Math.min(width - inset, left)) * 10) / 10;
      const y = Math.round(stack(tag, x, top) * 10) / 10;
      if (y < tag.height + 4) return;
      if (x !== tag.x || y !== tag.y) {
        node.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0) translate(-50%,-100%)';
        tag.x = x;
        tag.y = y;
      }
      tag.visible = true;
      let i = count++;
      while (i > 0 && visible[i - 1].y < y) {
        visible[i] = visible[i - 1];
        i--;
      }
      visible[i] = tag;
    },
    end() {
      for (const tag of tags) {
        if (tag.node.hidden === tag.visible) tag.node.hidden = !tag.visible;
        tag.visible = false;
      }
    },
  };
}
