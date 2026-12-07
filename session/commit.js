
'use strict';

/**
 * Module dependencies.
 * @private
 */

var debug = require('debug')('express-session');

/**
 * Node.js 0.8+ async implementation.
 * @private
 */

/* istanbul ignore next */
var defer = typeof setImmediate === 'function'
  ? setImmediate
  : function(fn){ process.nextTick(fn.bind.apply(fn, arguments)) }

/**
 * Module exports.
 * @private
 */

module.exports = createCommit

/**
 * Create a commit instance holding the three response-ending
 * branches for a single request: destroy, save and touch.
 *
 * Errors are not thrown; they are forwarded to the middleware
 * `next` callback exactly like the inline branches did.
 *
 * @param {Object} context
 * @param {Object} context.req request object
 * @param {Object} context.store session store
 * @param {Function} context.next middleware next function
 * @param {Function} context.writeend finalize the response
 * @return {Object}
 * @private
 */

function createCommit(context) {
  var next = context.next
  var req = context.req
  var store = context.store
  var writeend = context.writeend

  return {
    destroy: function destroySession() {
      // destroy session
      debug('destroying');
      store.destroy(req.sessionID, function ondestroy(err) {
        if (err) {
          defer(next, err);
        }

        debug('destroyed');
        writeend();
      });
    },

    save: function saveSession() {
      req.session.save(function onsave(err) {
        if (err) {
          defer(next, err);
        }

        writeend();
      });
    },

    touch: function touchSession() {
      // store implements touch method
      debug('touching');
      store.touch(req.sessionID, req.session, function ontouch(err) {
        if (err) {
          defer(next, err);
        }

        debug('touched');
        writeend();
      });
    }
  };
}
