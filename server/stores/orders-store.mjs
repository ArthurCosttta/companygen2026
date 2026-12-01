import path from 'node:path';

/**
 * Single-writer serialized store for `orders.json` per workspace directory.
 * Prevents concurrent overwrites across Kanban (`workspace.mjs`), Sofia IA
 * (`whatsapp/core/handle-whatsapp-ai-routes.mjs`), and Global Copilot (`ai-global-agent.mjs`).
 */
const orderLocks = new Map();

export function resolveOrdersPath(directory) {
  return path.join(path.resolve(String(directory || '')), 'orders.json');
}

export async function withOrdersLock(directory, fn) {
  const key = path.resolve(String(directory || ''));
  const prev = orderLocks.get(key) || Promise.resolve();
  const next = prev.then(() => fn(), () => fn());
  orderLocks.set(
    key,
    next.catch(() => {}),
  );
  return next;
}

export async function readOrders(directory, readJsonFile) {
  const ordersPath = resolveOrdersPath(directory);
  const raw = await readJsonFile(ordersPath, []);
  return Array.isArray(raw) ? raw : [];
}

export async function writeOrders(directory, atomicWriteJson, nextOrders) {
  const ordersPath = resolveOrdersPath(directory);
  const list = Array.isArray(nextOrders) ? nextOrders : [];
  await atomicWriteJson(ordersPath, list);
  return list;
}

export async function mutateOrders(directory, { readJsonFile, atomicWriteJson }, mutator) {
  return withOrdersLock(directory, async () => {
    const current = await readOrders(directory, readJsonFile);
    const result = await mutator([...current]);
    if (result && typeof result === 'object' && !Array.isArray(result) && 'orders' in result) {
      if (result.dirty !== false) {
        await writeOrders(directory, atomicWriteJson, result.orders);
      }
      return result;
    }
    const nextList = Array.isArray(result) ? result : current;
    await writeOrders(directory, atomicWriteJson, nextList);
    return { orders: nextList };
  });
}
