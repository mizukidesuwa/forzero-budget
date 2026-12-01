// @ts-check

/**
 * @template T
 * @param {{ start: () => Promise<T>, stop: (keepalive: boolean) => Promise<unknown> }} operations
 */
export function createDesktopHostLeases({ start, stop }) {
  let generation = 0;
  /** @type {number | null} */
  let owner = null;
  let queue = Promise.resolve();

  /** @template U @param {() => U | Promise<U>} operation */
  function enqueue(operation) {
    const result = queue.then(operation);
    queue = result.then(() => {}, () => {});
    return result;
  }

  return {
    acquire() {
      const lease = ++generation;
      owner = lease;
      return { lease, started: enqueue(start) };
    },
    /** @param {number} lease */
    release(lease, keepalive = false) {
      return enqueue(() => {
        if (owner !== lease) return;
        owner = null;
        return stop(keepalive);
      });
    },
  };
}
