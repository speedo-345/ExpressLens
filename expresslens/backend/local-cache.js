/**
 * ExpressLens — Local Disk Cache (backend/local-cache.js)
 *
 * Persists AI-generated JSON payloads to a physical file on disk.
 * This means payloads SURVIVE server restarts — unlike a plain in-memory Map.
 *
 * File location: <middleware-root>/.expresslens-cache.json
 */

import { readFile, writeFile, unlink } from 'fs/promises';
import { existsSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CACHE_FILE = path.join(__dirname, '..', '.expresslens-cache.json');
const MAX_CACHE_SIZE = 200;

// ── In-process mirror (avoids hitting disk on every read call) ────────────────
let _memoryMirror = null;
let _writeTimeout = null;
let _isWriting = false;

/**
 * _readCache
 */
async function _readCache() {
  try {
    if (!existsSync(CACHE_FILE)) return {};
    const raw = await readFile(CACHE_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

/**
 * _writeCache
 * Serializes the cache object and writes it to disk.
 */
async function _writeCache() {
  if (_isWriting) return;
  _isWriting = true;
  try {
    await writeFile(CACHE_FILE, JSON.stringify(_memoryMirror, null, 2), 'utf-8');
    console.log(`[ExpressLens/Cache] 💾 Persisted cache to disk (${Object.keys(_memoryMirror).length} entries)`);
  } catch (err) {
    console.error('[ExpressLens/Cache] Failed to write cache:', err);
  } finally {
    _isWriting = false;
  }
}

/**
 * _scheduleDiskWrite
 * Debounces disk writes to prevent I/O bottlenecks.
 */
function _scheduleDiskWrite() {
  if (_writeTimeout) clearTimeout(_writeTimeout);
  _writeTimeout = setTimeout(() => {
    _writeCache();
  }, 2000); // 2 second debounce
}

/**
 * _enforceLRU
 * Ensures the memory mirror does not exceed MAX_CACHE_SIZE.
 */
function _enforceLRU() {
  const keys = Object.keys(_memoryMirror);
  if (keys.length <= MAX_CACHE_SIZE) return;

  // Sort by cachedAt (oldest first)
  keys.sort((a, b) => {
    const timeA = new Date(_memoryMirror[a].cachedAt).getTime();
    const timeB = new Date(_memoryMirror[b].cachedAt).getTime();
    return timeA - timeB;
  });

  // Delete oldest entries until we are back to capacity
  const numToDelete = keys.length - MAX_CACHE_SIZE;
  for (let i = 0; i < numToDelete; i++) {
    delete _memoryMirror[keys[i]];
  }
}

async function _getMemoryMirror() {
  if (_memoryMirror === null) {
    _memoryMirror = await _readCache();
  }
  return _memoryMirror;
}

/**
 * getCached
 * Returns the cached payload, but ONLY if the codeHash matches.
 * If codeHash mismatches or entry doesn't exist, returns null.
 */
export async function getCached(routeId, currentCodeHash) {
  const cache = await _getMemoryMirror();
  const entry = cache[routeId];
  if (!entry) return null;

  // If a hash is provided, validate it against the cached hash
  if (currentCodeHash && entry.codeHash !== currentCodeHash) {
    console.log(`[ExpressLens/Cache] ⚠️  Code hash mismatch for ${routeId}. Cache invalidated.`);
    // Optionally delete it here, but it will be overwritten soon anyway
    delete cache[routeId];
    _scheduleDiskWrite();
    return null;
  }

  return entry;
}

/**
 * setCached
 * Stores a payload for a routeId in both the in-memory mirror and schedules a disk write.
 */
export async function setCached(routeId, payload, codeHash) {
  const cache = await _getMemoryMirror();
  
  cache[routeId] = {
    payload,
    codeHash: codeHash || null,
    cachedAt: new Date().toISOString(),
  };
  
  _enforceLRU();
  _scheduleDiskWrite();
}

/**
 * clearDiskCache
 */
export async function clearDiskCache() {
  _memoryMirror = {};
  if (_writeTimeout) clearTimeout(_writeTimeout);
  try {
    if (existsSync(CACHE_FILE)) {
      await unlink(CACHE_FILE);
    }
  } catch { /* ignore */ }
  console.log('[ExpressLens/Cache] 🗑️  Disk cache cleared.');
}

/**
 * getDiskCacheStats
 */
export async function getDiskCacheStats() {
  const cache = await _getMemoryMirror();
  const keys = Object.keys(cache);

  let sizeBytes = 0;
  try {
    if (existsSync(CACHE_FILE)) {
      const { stat } = await import('fs/promises');
      const s = await stat(CACHE_FILE);
      sizeBytes = s.size ?? 0;
    }
  } catch { /* ignore */ }

  return {
    size: keys.length,
    maxSize: MAX_CACHE_SIZE,
    keys,
    cacheFile: CACHE_FILE,
    sizeBytes,
    entries: keys.map((k) => ({
      routeId: k,
      cachedAt: cache[k]?.cachedAt ?? null,
      codeHash: cache[k]?.codeHash ?? null,
    })),
  };
}
