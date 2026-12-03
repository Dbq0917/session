/*!
 * Connect - session - Store
 * Copyright(c) 2010 Sencha Inc.
 * Copyright(c) 2011 TJ Holowaychuk
 * MIT Licensed
 */

'use strict';

/**
 * Module dependencies.
 * @private
 */

var Cookie = require('./cookie')
var EventEmitter = require('events').EventEmitter
var Session = require('./session')
var sweep = require('./sweep')
var util = require('util')

/**
 * Module exports.
 * @public
 */

module.exports = Store

/**
 * Abstract base class for session stores.
 * @public
 */

function Store () {
  EventEmitter.call(this)
}

/**
 * Inherit from EventEmitter.
 */

util.inherits(Store, EventEmitter)

/**
 * Default interval, in milliseconds, between full-table sweeps.
 * @public
 */

Store.prototype.pruneInterval = 60 * 1000

/**
 * Default maximum number of sessions kept by the store. A value of
 * `Infinity` disables capacity-based eviction.
 * @public
 */

Store.prototype.maxSessions = Infinity

/**
 * Prune expired sessions and, when more than `max` sessions remain, evict
 * the sessions that have been inactive for the longest time.
 *
 * `entries` is an array of `{ id, session, lastActive }` objects. Entries
 * matching `protectedId` are never capacity-evicted. The ids that were
 * pruned are removed through `destroy` and also returned.
 *
 * @param {Array} entries
 * @param {object} [options]
 * @param {number} [options.max]
 * @param {string} [options.protectedId]
 * @param {number} [options.now]
 * @param {function} [destroy]
 * @return {Array}
 * @public
 */

Store.prototype.pruneSessions = function pruneSessions(entries, options, destroy) {
  var settings = options || {}

  if (settings.max === undefined) {
    settings.max = this.maxSessions
  }

  return sweep.pruneSessions(entries, settings, destroy)
}

/**
 * Re-generate the given requests's session.
 *
 * @param {IncomingRequest} req
 * @return {Function} fn
 * @api public
 */

Store.prototype.regenerate = function(req, fn){
  var self = this;
  this.destroy(req.sessionID, function(err){
    self.generate(req);
    fn(err);
  });
};

/**
 * Load a `Session` instance via the given `sid`
 * and invoke the callback `fn(err, sess)`.
 *
 * @param {String} sid
 * @param {Function} fn
 * @api public
 */

Store.prototype.load = function(sid, fn){
  var self = this;
  this.get(sid, function(err, sess){
    if (err) return fn(err);
    if (!sess) return fn();
    var req = { sessionID: sid, sessionStore: self };
    fn(null, self.createSession(req, sess))
  });
};

/**
 * Create session from JSON `sess` data.
 *
 * @param {IncomingRequest} req
 * @param {Object} sess
 * @return {Session}
 * @api private
 */

Store.prototype.createSession = function(req, sess){
  var expires = sess.cookie.expires
  var originalMaxAge = sess.cookie.originalMaxAge

  sess.cookie = new Cookie(sess.cookie);

  if (typeof expires === 'string') {
    // convert expires to a Date object
    sess.cookie.expires = new Date(expires)
  }

  // keep originalMaxAge intact
  sess.cookie.originalMaxAge = originalMaxAge

  req.session = new Session(req, sess);
  return req.session;
};
