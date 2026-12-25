/**
 * ExpressLens — Local Disk Cache (backend/local-cache.js)
 *
 * Persists AI-generated JSON payloads to a physical file on disk.
 * This means payloads SURVIVE server restarts — unlike a plain in-memory Map.
 *
 * File location: <middleware-root>/.expresslens-cache.json
 */

import { readFile, writeFile, rename, stat, unlink } from 'fs/promises';
import { randomUUID } from 'crypto';
import { fileURLToPath } from 'url';
import path from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CACHE_FILE = path.join(__dirname, '..', '.expresslens-cache.json');
const MAX_CACHE_SIZE = 200;

// Map insertion order tracks recency from oldest to newest.
let cachePromise;
let diskQueue = Promise.resolve();

async function readCache() {
  try {
    const data = JSON.parse(await readFile(CACHE_FILE, 'utf8'));
    const entries = Object.entries(data).filter(([, value]) =>
      value && typeof value === 'object' && Object.hasOwn(value, 'payload')
    );
    return new Map(entries.slice(-MAX_CACHE_SIZE));
  } catch {
    return new Map();
  }
}

function getCache() {
  cachePromise ??= readCache();
  return cachePromise;
}

function queueDisk(operation) {
  const pending = diskQueue.then(operation);
  diskQueue = pending.catch(() => {});
  return pending;
}

async function persist(cache) {
  const json = JSON.stringify(Object.fromEntries(cache), null, 2);
  await queueDisk(async () => {
    const temporary = `${CACHE_FILE}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, json, { encoding: 'utf8', mode: 0o600 });
      await rename(temporary, CACHE_FILE);
    } catch (error) {
      await unlink(temporary).catch(() => {});
      console.warn('[ExpressLens/Cache] Could not persist cache:', error.code);
    }
  });
}

export async function getCached(routeId, currentCodeHash, { touch = true } = {}) {
  const cache = await getCache();
  const entry = cache.get(routeId);
  if (!entry) return null;

  if (currentCodeHash && entry.codeHash !== currentCodeHash) {
    if (touch) {
      cache.delete(routeId);
      await persist(cache);
    }
    return null;
  }
  if (touch) {
    cache.delete(routeId);
    cache.set(routeId, entry);
    await persist(cache);
  }
  return entry;
}

export async function setCached(routeId, payload, codeHash) {
  const cache = await getCache();
  cache.delete(routeId);
  cache.set(routeId, { payload, codeHash: codeHash || null, cachedAt: new Date().toISOString() });
  if (cache.size > MAX_CACHE_SIZE) cache.delete(cache.keys().next().value);
  await persist(cache);
}

export async function clearDiskCache() {
  const cache = await getCache();
  cache.clear();
  await queueDisk(async () => {
    try {
      await unlink(CACHE_FILE);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  });
}

export async function getDiskCacheStats() {
  const cache = await getCache();
  const disk = await stat(CACHE_FILE).catch(() => null);
  return {
    size: cache.size,
    maxSize: MAX_CACHE_SIZE,
    keys: [...cache.keys()],
    cacheFile: CACHE_FILE,
    sizeBytes: disk?.size ?? 0,
    entries: [...cache].map(([routeId, { cachedAt, codeHash }]) => ({ routeId, cachedAt, codeHash })),
  };
}
