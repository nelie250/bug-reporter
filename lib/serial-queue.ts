/**
 * Runs async tasks one at a time, in the order they were added. A failed
 * task does not stop the ones after it.
 *
 * The background uses it so that a permission event and a popup request
 * never register the same scripts at the same time, which Chrome would
 * reject as a duplicate id.
 */
export function createSerialQueue(): <T>(task: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const result = tail.then(task, task);
    tail = result.catch(() => undefined);
    return result;
  };
}
