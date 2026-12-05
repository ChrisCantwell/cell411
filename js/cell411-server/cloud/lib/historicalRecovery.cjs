"use strict";
const { randomBytes, createHash } = require("node:crypto");
const DUPLICATE_EMAIL = "We already have this email. If you remember your password, sign in and confirm this email to restore your account. If you don’t, create a new account with a new password and confirm this email. A new account permanently replaces the old one and does not restore its history.";
const digest = value => createHash("sha256").update(value).digest("hex");
const emailKey = value => String(value || "").trim().toLowerCase();

// Deliberately NOT installed in cloud.cjs. Production adapters require separate approval.
// store.transaction must serialize conflicts and roll back on throw. Its state is a
// restricted vault/ledger, never a Parse class. deliver is a transactional OUTBOX
// insertion, not SMTP. Neither callbacks nor transaction may emit notifications.
function createRecovery({ store, compare, dummyHash, now = Date.now, ttlMs = 15 * 60 * 1000 }) {
  if (!store || typeof compare !== "function" || !dummyHash || ttlMs <= 0) throw new Error("invalid recovery dependencies");
  return {
    async begin({ email, password, principal }) {
      if (!principal) throw new Error("rate-limit principal required");
      const normalized = emailKey(email);
      if (!normalized || normalized.length > 254 || typeof password !== "string" || Buffer.byteLength(password, "utf8") > 72)
        throw new Error("invalid request");
      // Durable adapters account attempts before opening the proof transaction.
      // This avoids nested pool acquisition and preserves denied-attempt limits.
      if (store.limit) await store.limit(principal, digest(normalized), now());
      return store.transaction(async s => {
        // Adapter must enforce distributed, bounded-retention IP AND email limits.
        await s.limit(principal, digest(normalized), now());
        const identities = s.identities.filter(x => emailKey(x.email) === normalized);
        const identity = identities.length === 1 ? identities[0] : undefined;
        const valid = await compare(password, identity?.hash || dummyHash);
        // Always compare, including unknown, missing-hash and ambiguous identities.
        // Current accounts are authoritative: never auto-link an email collision.
        const eligible = valid && identity?.hash && !identity.retired && !s.claims[identity.id] &&
          !s.accounts.some(a => emailKey(a.email) === normalized);
        if (eligible) {
          const token = randomBytes(32).toString("base64url");
          s.tokens[digest(token)] = { historicalId: identity.id, email: normalized, expires: now() + ttlMs };
          await s.deliver({ email: normalized, token, expires: now() + ttlMs, purpose: "historical-claim" });
        }
        return { accepted: true }; // No historical existence or password oracle.
      });
    },
    async confirm({ token, accountId }) {
      if (typeof token !== "string" || token.length !== 43) throw new Error("invalid claim");
      return store.transaction(async s => {
        const key = digest(token), proof = s.tokens[key];
        if (!proof || proof.expires <= now()) throw new Error("invalid claim");
        // Account must be freshly created through existing signup/verification.
        // Email-only signup/reset has no way to manufacture this password-bound proof.
        const account = s.accounts.find(a => a.id === accountId);
        if (!account || !account.emailVerified || emailKey(account.email) !== proof.email ||
            !Number.isFinite(account.createdAt) || account.createdAt < proof.expires - ttlMs ||
            s.accounts.filter(a => emailKey(a.email) === proof.email).length !== 1 || s.claims[proof.historicalId] ||
            Object.values(s.claims).some(c => c.accountId === accountId))
          throw new Error("invalid claim");
        s.claims[proof.historicalId] = { accountId, confirmedAt: now() };
        // Remove all sibling tokens, not just the winning token.
        for (const [k, p] of Object.entries(s.tokens))
          if (p.historicalId === proof.historicalId) delete s.tokens[k];
        // Destroy captured bearer custody after use, including sibling proofs.
        if (Array.isArray(s.outbox)) s.outbox = s.outbox.filter(m =>
          m.purpose !== "historical-claim" || emailKey(m.email) !== proof.email);
        // Projection only: adapter must use insert-only rows and provenance, with
        // collision checks and side effects disabled. Never copy identity fields.
        return { accountId, historicalId: proof.historicalId };
      });
    },
    // A verified new account, with no outstanding password proof, retires the
    // matching historical identity. The user-facing history is gone. The undo
    // copy stays in the restricted vault and is never projected.
    async retireVerified({ accountId }) {
      if (!accountId) throw new Error("invalid retirement");
      return store.transaction(async s => {
        const account = s.accounts.find(a => a.id === accountId);
        if (!account || !account.emailVerified) throw new Error("invalid retirement");
        const normalized = emailKey(account.email);
        const identities = s.identities.filter(x => emailKey(x.email) === normalized && !s.claims[x.id] && !x.retired);
        if (identities.length !== 1) return { retired: false };
        const identity = identities[0];
        const pending = Object.values(s.tokens).some(p => p.historicalId === identity.id && p.expires > now());
        if (pending) return { retired: false, pendingProof: true };
        s.retired = s.retired || {};
        s.retired[identity.id] = { accountId, retiredAt: now(), undo: { id: identity.id, email: identity.email, hash: identity.hash } };
        identity.hash = null;
        identity.retired = true;
        return { retired: true };
      });
    }
  };
}

// Pure projection: no dormant user, edge, group, count, notification or public
// discovery exists before all required claims. Public publication is a separate
// current-owner action; historical coordinates/media never enter this projection.
function project(s) {
  const claim = id => s.claims[id]?.accountId;
  const groups = s.groups.filter(g => claim(g.owner)).map(g => ({
    historicalId: g.id, owner: claim(g.owner), name: g.name,
    kind: g.kind, type: Number.isInteger(g.type) ? g.type : null, discoverable: false
  }));
  const owners = new Map(s.groups.filter(g => claim(g.owner)).map(g => [g.id, g]));
  return {
    groups,
    friends: s.friends.filter(([a,b]) => claim(a) && claim(b)).map(([a,b]) => [claim(a), claim(b)]),
    memberships: s.memberships.filter(([g,m]) => owners.has(g) && claim(m))
      .map(([g,m]) => [g, claim(m)])
  };
}

// Roll back only additive, unchanged rows still owned by this batch; a changed
// row or dependency is retained for review, never reverted over later activity.
function rollbackCandidates(rows, batchId) {
  return rows.filter(r => r.batchId === batchId && r.version === r.insertVersion && !r.hasSubsequentDependencies);
}
module.exports = { createRecovery, project, rollbackCandidates, DUPLICATE_EMAIL };
