/*!
 * express-session
 * Copyright(c) 2010 Sencha Inc.
 * Copyright(c) 2011 TJ Holowaychuk
 * Copyright(c) 2015 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict';

/**
 * Module dependencies.
 * @private
 */

var Store = require('./store')
var sweep = require('./sweep')
var util = require('util')

/**
 * Shim setImmediate for node.js < 0.10
 * @private
 */

/* istanbul ignore next */
var defer = typeof setImmediate === 'function'
  ? setImmediate
  : function(fn){ process.nextTick(fn.bind.apply(fn, arguments)) }

/**
 * Module exports.
 */

module.exports = MemoryStore

/**
 * A session store in memory.
 *
 * @param {object} [options]
 * @param {number} [options.pruneInterval=60000] minimum gap between sweeps
 * @param {number} [options.maxSessions=Infinity] maximum number of sessions
 * @public
 */

function MemoryStore(options) {
  Store.call(this)
  this.entries = Object.create(null)

  // minimum gap between full-table sweeps, in milliseconds
  this.pruneInterval = options && options.pruneInterval !== undefined
    ? options.pruneInterval
    : 60 * 1000

  // hard ceiling on the number of stored sessions; Infinity disables it
  this.maxSessions = options && options.maxSessions !== undefined
    ? options.maxSessions
    : Infinity

  // timestamp of the most recent full-table sweep
  this.lastPrune = 0
}

/**
 * Inherit from Store.
 */

util.inherits(MemoryStore, Store)

/**
 * Collect all stored entries for a full-table sweep.
 *
 * @return {Array}
 * @private
 */

MemoryStore.prototype._collectEntries = function _collectEntries() {
  var sessionIds = Object.keys(this.entries)
  var entries = []

  for (var i = 0; i < sessionIds.length; i++) {
    var entry = this.entries[sessionIds[i]]

    entries.push({
      id: sessionIds[i],
      session: entry.session,
      lastActive: entry.lastActive
    })
  }

  return entries
}

/**
 * Run a full-table sweep when the pruning time window has elapsed. Expired
 * sessions are removed first; if the store is still over capacity, the
 * sessions idle for the longest time are evicted next. The entry identified
 * by `protectedId` can never be capacity-evicted.
 *
 * @param {string} [protectedId]
 * @private
 */

MemoryStore.prototype._prune = function _prune(protectedId) {
  var now = Date.now()

  if (now - this.lastPrune < this.pruneInterval) {
    return
  }

  this.lastPrune = now

  var entries = this._collectEntries()
  var self = this
  var prunedIds = sweep.pruneSessions(entries, {
    max: this.maxSessions,
    now: now,
    protectedId: protectedId
  }, function destroy(sessionId) {
    delete self.entries[sessionId]
  })

  if (prunedIds.length) {
    this.emit('prune', prunedIds)
  }
}

/**
 * Remove expired sessions first and, when over capacity, evict the sessions
 * that have been inactive the longest. The entry identified by
 * `protectedId` is never evicted, so the session currently being written
 * cannot be squeezed out.
 *
 * @param {string} [protectedId]
 * @private
 */

MemoryStore.prototype._enforceCapacity = function _enforceCapacity(protectedId) {
  var entries = this._collectEntries()
  var self = this

  var prunedIds = sweep.pruneSessions(entries, {
    max: this.maxSessions,
    protectedId: protectedId
  }, function destroy(sessionId) {
    delete self.entries[sessionId]
  })

  if (prunedIds.length) {
    this.emit('prune', prunedIds)
  }
}

/**
 * Get all active sessions.
 *
 * @param {function} callback
 * @public
 */

MemoryStore.prototype.all = function all(callback) {
  this._prune()

  var sessionIds = Object.keys(this.entries)
  var sessions = Object.create(null)

  for (var i = 0; i < sessionIds.length; i++) {
    var sessionId = sessionIds[i]
    var entry = this.entries[sessionId]

    if (!entry || sweep.isSessionExpired(entry.session)) {
      // destroy expired session
      delete this.entries[sessionId]
      continue
    }

    var session = JSON.parse(JSON.stringify(entry.session))

    if (session) {
      sessions[sessionId] = session;
    }
  }

  callback && defer(callback, null, sessions)
}

/**
 * Clear all sessions.
 *
 * @param {function} callback
 * @public
 */

MemoryStore.prototype.clear = function clear(callback) {
  this.entries = Object.create(null)
  this.lastPrune = 0
  callback && defer(callback)
}

/**
 * Destroy the session associated with the given session ID.
 *
 * @param {string} sessionId
 * @public
 */

MemoryStore.prototype.destroy = function destroy(sessionId, callback) {
  delete this.entries[sessionId]
  callback && defer(callback)
}

/**
 * Fetch session by the given session ID.
 *
 * @param {string} sessionId
 * @param {function} callback
 * @public
 */

MemoryStore.prototype.get = function get(sessionId, callback) {
  this._prune(sessionId)
  defer(callback, null, getSession.call(this, sessionId))
}

/**
 * Commit the given session associated with the given sessionId to the store.
 *
 * @param {string} sessionId
 * @param {object} session
 * @param {function} callback
 * @public
 */

MemoryStore.prototype.set = function set(sessionId, session, callback) {
  this._prune(sessionId)

  this.entries[sessionId] = {
    session: JSON.parse(JSON.stringify(session || null)),
    lastActive: Date.now()
  }

  // when at the ceiling, drop expired entries first, then the idlest ones,
  // while keeping the entry just written out of the eviction candidate set
  this._enforceCapacity(sessionId)

  callback && defer(callback)
}

/**
 * Get number of active sessions.
 *
 * @param {function} callback
 * @public
 */

MemoryStore.prototype.length = function length(callback) {
  this.all(function (err, sessions) {
    if (err) return callback(err)
    callback(null, Object.keys(sessions).length)
  })
}

/**
 * Touch the given session object associated with the given session ID.
 *
 * @param {string} sessionId
 * @param {object} session
 * @param {function} callback
 * @public
 */

MemoryStore.prototype.touch = function touch(sessionId, session, callback) {
  this._prune(sessionId)

  var currentEntry = this.entries[sessionId]

  if (currentEntry) {
    // update expiration and mark the session as active again so a freshly
    // renewed session is neither swept nor treated as an eviction victim
    currentEntry.session.cookie = JSON.parse(JSON.stringify(session.cookie))
    currentEntry.lastActive = Date.now()
  }

  callback && defer(callback)
}

/**
 * Get session from the store.
 * @private
 */

function getSession(sessionId) {
  var entry = this.entries[sessionId]

  if (!entry) {
    return
  }

  if (sweep.isSessionExpired(entry.session)) {
    // destroy expired session
    delete this.entries[sessionId]
    return
  }

  return JSON.parse(JSON.stringify(entry.session))
}
