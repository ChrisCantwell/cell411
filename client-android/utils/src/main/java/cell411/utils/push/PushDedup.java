package cell411.utils.push;

import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.locks.ReentrantLock;

/**
 * Tiny thread-safe registry that lets several notification producers
 * (Firebase data pushes and LiveQuery listeners) agree on who has already
 * announced a given logical object.
 *
 * <p>A handler calls {@link #shouldNotify(String)} with a stable identity
 * key before showing a notification. The first caller for a key within the
 * TTL wins the claim and returns {@code true}; any other handler with the
 * same key within the TTL gets {@code false} and must stay silent.
 *
 * <p>Pure JVM on purpose: usable from any module and from deterministic
 * unit tests. Claims are lost on process restart, which only means the
 * first producer after a restart may notify again; that is acceptable.
 */
public class PushDedup
{
  public static final long DEFAULT_TTL_MS = 5 * 60 * 1000L;
  public static final int DEFAULT_MAX_ENTRIES = 256;

  private final long mTtlMs;
  private final int mMaxEntries;
  private final Map<String, Long> mClaims = new HashMap<>();
  private final ReentrantLock mLock = new ReentrantLock();

  public PushDedup()
  {
    this(DEFAULT_TTL_MS, DEFAULT_MAX_ENTRIES);
  }

  public PushDedup(long ttlMs, int maxEntries)
  {
    mTtlMs = Math.max(0, ttlMs);
    mMaxEntries = Math.max(1, maxEntries);
  }

  /**
   * Atomically test-and-claim {@code key}.
   *
   * @return {@code true} exactly once per key within the TTL window.
   */
  public boolean shouldNotify(String key)
  {
    if (key == null || key.isEmpty()) {
      return true;
    }
    return shouldNotifyAt(key, System.currentTimeMillis());
  }

  boolean shouldNotifyAt(String key, long now)
  {
    if (key == null || key.isEmpty()) {
      return true;
    }
    mLock.lock();
    try {
      Long claimed = mClaims.get(key);
      if (claimed != null && (now - claimed) < mTtlMs) {
        return false;
      }
      if (mClaims.size() >= mMaxEntries && claimed == null) {
        evictOldest(now);
      }
      mClaims.put(key, now);
      return true;
    } finally {
      mLock.unlock();
    }
  }

  private void evictOldest(long now)
  {
    String oldestKey = null;
    long oldest = Long.MAX_VALUE;
    for (Map.Entry<String, Long> entry : mClaims.entrySet()) {
      if (entry.getValue() < oldest) {
        oldest = entry.getValue();
        oldestKey = entry.getKey();
      }
    }
    if (oldestKey != null && (now - oldest) >= mTtlMs) {
      mClaims.remove(oldestKey);
    }
  }

  /** Test hook: discard all claims. */
  public void reset()
  {
    mLock.lock();
    try {
      mClaims.clear();
    } finally {
      mLock.unlock();
    }
  }

  private static final class Holder
  {
    static final PushDedup INSTANCE = new PushDedup();
  }

  /** Shared instance used by both push and LiveQuery notification paths. */
  public static PushDedup get()
  {
    return Holder.INSTANCE;
  }
}
