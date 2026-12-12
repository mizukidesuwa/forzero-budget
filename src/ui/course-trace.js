// @ts-check
// Project the selected direction once per course. Omit the run-out past the finish.
/**
 * @typedef {{p:number[]}} Position
 * @param {Element} trace SVG from #courseTrace
 * @param {{path:{rows:(Position & {distance:number})[]}, gates:Position[], length:number}} event
 */
export function drawTrace(trace, event) {
  /** @type {number[][]} */
  const points = [];
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  /** @param {number[]} position */
  function add([x, , z]) {
    x0 = Math.min(x0, x); z0 = Math.min(z0, z);
    x1 = Math.max(x1, x); z1 = Math.max(z1, z);
    points.push([x, z]);
  }
  const rows = event.path.rows;
  const step = Math.max(1, Math.ceil(rows.length / 360));
  add(event.gates[0].p);
  for (let i = step; i < rows.length && rows[i].distance < event.length; i += step) add(rows[i].p);
  add(event.gates[event.gates.length - 1].p);
  const scale = Math.min(126 / Math.max(1, x1 - x0), 70 / Math.max(1, z1 - z0));
  const xy = points.map(([x, z]) => [
    (70 + (x - (x0 + x1) / 2) * scale).toFixed(1),
    (42 + (z - (z0 + z1) / 2) * scale).toFixed(1),
  ]);
  const [line, start, finish] = trace.children;
  line.setAttribute('d', 'M' + xy.join('L'));
  start.setAttribute('transform', 'translate(' + xy[0] + ')');
  finish.setAttribute('transform', 'translate(' + xy.at(-1) + ')');
}
