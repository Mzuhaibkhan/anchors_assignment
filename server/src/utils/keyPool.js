const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 60_000;
const DEFAULT_INVALID_KEY_COOLDOWN_MS = 300_000;

export function parseApiKeys(...rawValues) {
  const seen = new Set();
  const keys = [];
  for (const raw of rawValues) {
    if (!raw || typeof raw !== 'string') continue;
    for (const part of raw.split(',')) {
      const trimmed = part.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        keys.push(trimmed);
      }
    }
  }
  return keys;
}

export class KeyPool {
  constructor(getRawValuesFn) {
    this.getRawValuesFn = getRawValuesFn;
    this.cursor = 0;
    this.cooldownUntil = new Map();
  }

  getKeys() {
    const raw = this.getRawValuesFn();
    return Array.isArray(raw) ? parseApiKeys(...raw) : parseApiKeys(raw);
  }

  hasKeys() {
    return this.getKeys().length > 0;
  }

  markFailure(key, status) {
    const durationMs =
      status === 401 || status === 403
        ? DEFAULT_INVALID_KEY_COOLDOWN_MS
        : DEFAULT_RATE_LIMIT_COOLDOWN_MS;
    this.cooldownUntil.set(key, Date.now() + durationMs);
  }

  markSuccess(key) {
    this.cooldownUntil.delete(key);
  }

  getOrderedCandidates(nowMs = Date.now()) {
    const keys = this.getKeys();
    if (keys.length === 0) return [];

    const start = this.cursor % keys.length;
    this.cursor = (this.cursor + 1) % keys.length;

    const rotated = [];
    for (let i = 0; i < keys.length; i++) {
      rotated.push(keys[(start + i) % keys.length]);
    }

    const healthy = rotated.filter((k) => {
      const until = this.cooldownUntil.get(k);
      return !until || nowMs >= until;
    });

    if (healthy.length > 0) {
      return healthy;
    }

    // If every key is in cooldown, try the one whose cooldown expires soonest.
    return [...rotated].sort(
      (a, b) =>
        (this.cooldownUntil.get(a) ?? 0) - (this.cooldownUntil.get(b) ?? 0),
    );
  }

  async runWithRotation(fn) {
    const candidates = this.getOrderedCandidates();
    if (candidates.length === 0) {
      throw new Error('No API keys configured');
    }

    let lastError;
    for (const key of candidates) {
      try {
        const res = await fn(key);
        this.markSuccess(key);
        return res;
      } catch (err) {
        lastError = err;
        const status = err?.upstreamStatus;
        if (status === 401 || status === 403 || status === 429) {
          this.markFailure(key, status);
          continue;
        }
        throw err;
      }
    }
    throw lastError;
  }

  reset() {
    this.cursor = 0;
    this.cooldownUntil.clear();
  }
}
