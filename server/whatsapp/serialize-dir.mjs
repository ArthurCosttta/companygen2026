const directoryQueues = new Map();
export function serializeForDir(directory, job) {
  const prev = directoryQueues.get(directory) || Promise.resolve();
  const next = prev.catch(() => {}).then(job);
  directoryQueues.set(directory, next);
  return next.finally(() => {
    if (directoryQueues.get(directory) === next) {
      directoryQueues.delete(directory);
    }
  });
}
