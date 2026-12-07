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
 * @public
 */

function MemoryStore() {
  Store.call(this)
  this.sessions = Object.create(null)
}

/**
 * Inherit from Store.
 */

util.inherits(MemoryStore, Store)

/**
 * Get all active sessions.
 *
 * @param {function} callback
 * @public
 */

MemoryStore.prototype.all = function all(callback) {
  var sessionIds = Object.keys(this.sessions)
  var sessions = Object.create(null)

  for (var i = 0; i < sessionIds.length; i++) {
    var sessionId = sessionIds[i]
    var session = getSession.call(this, sessionId)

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
  this.sessions = Object.create(null)
  callback && defer(callback)
}

/**
 * Destroy the session associated with the given session ID.
 *
 * @param {string} sessionId
 * @public
 */

MemoryStore.prototype.destroy = function destroy(sessionId, callback) {
  delete this.sessions[sessionId]
  callback && defer(callback)
}

/**
 * Fetch session by the given session ID. Each call parses the retained
 * snapshot into a brand-new object, so concurrent requests sharing one
 * session id never hold the same mutable reference.
 *
 * @param {string} sessionId
 * @param {function} callback
 * @public
 */

MemoryStore.prototype.get = function get(sessionId, callback) {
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
  this.sessions[sessionId] = createEntry(session)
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
 * Touch the given session object associated with the given session ID. The
 * retained cookie is replaced in place while the session body snapshot stays
 * untouched, so moving the expiration never re-serializes the whole body.
 *
 * @param {string} sessionId
 * @param {object} session
 * @param {function} callback
 * @public
 */

MemoryStore.prototype.touch = function touch(sessionId, session, callback) {
  var entry = this.sessions[sessionId]

  if (entry) {
    entry.cookie = session.cookie
  }

  callback && defer(callback)
}

/**
 * Parse the retained snapshot for a session, removing it when expired. The
 * cookie is tracked separately so a touch does not have to rebuild the body.
 * @private
 */

function getSession(sessionId) {
  var entry = this.sessions[sessionId]

  if (!entry) {
    return
  }

  var cookie = entry.cookie

  if (cookie) {
    if (cookie.expires) {
      var expires = cookie.expires instanceof Date
        ? cookie.expires
        : new Date(cookie.expires)

      // destroy expired session
      if (expires <= Date.now()) {
        delete this.sessions[sessionId]
        return
      }
    }
  }

  // fresh object on every read, giving concurrent requests independent copies
  var sess = JSON.parse(entry.json)

  if (cookie) {
    sess.cookie = cloneCookie(cookie)
  }

  return sess
}

/**
 * Copy the tracked cookie so callers cannot mutate the retained instance.
 * @private
 */

function cloneCookie(cookie) {
  var copy = {}

  for (var key in cookie) {
    copy[key] = cookie[key]
  }

  return copy
}

/**
 * Build the retained entry for a session. The serialized body is the source
 * snapshot for isolated reads; the cookie is kept apart for O(1) touches.
 * @private
 */
function createEntry(session) {
  var json = JSON.stringify(session)

  return {
    json: json,
    cookie: session.cookie
  }
}
