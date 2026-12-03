/*!
 * express-session
 * Copyright(c) 2026 Douglas Christopher Wilson
 * MIT Licensed
 */

'use strict';

/**
 * Module exports.
 * @public
 */

exports.isSessionExpired = isSessionExpired
exports.pruneSessions = pruneSessions

/**
 * Determine whether the given session has expired.
 *
 * A session without a cookie, or without an `expires` value on its cookie,
 * is treated as never expiring.
 *
 * @param {object} session
 * @param {number} [now]
 * @return {boolean}
 * @private
 */

function isSessionExpired(session, now) {
  if (!session || !session.cookie || !session.cookie.expires) {
    return false
  }

  var expires = typeof session.cookie.expires === 'string'
    ? new Date(session.cookie.expires)
    : session.cookie.expires

  return Boolean(expires) && expires <= (now === undefined ? Date.now() : now)
}

/**
 * Prune the given session entries.
 *
 * Expired entries are reported first through `destroy`. When the remaining
 * entries exceed `max`, the entries with the oldest `lastActive` timestamp are
 * reported through `destroy` as well, until the entries fit within `max`.
 * The entry whose key matches `protectedId` is never evicted as a capacity
 * victim, so a session that is currently being written cannot be squeezed out.
 *
 * Each entry is expected to have the shape:
 *
 *   { id: String, session: Object, lastActive: Number }
 *
 * @param {Array} entries
 * @param {object} options
 * @param {number} options.max maximum number of entries to keep
 * @param {string} [options.protectedId] entry id that cannot be evicted
 * @param {number} [options.now] timestamp to evaluate expiry against
 * @param {function} [destroy] invoked with each evicted entry id
 * @return {Array} the ids that were pruned
 * @public
 */

function pruneSessions(entries, options, destroy) {
  var now = options && options.now !== undefined ? options.now : Date.now()
  var max = options.max
  var protectedId = options.protectedId
  var prunedIds = []
  var survivors = []

  for (var i = 0; i < entries.length; i++) {
    var entry = entries[i]

    if (isSessionExpired(entry.session, now)) {
      prunedIds.push(entry.id)
      continue
    }

    survivors.push(entry)
  }

  var overflow = survivors.length - max

  if (overflow > 0) {
    // evict from the least recently active entry first. the protected
    // entry (the one currently being written) is never selected.
    var victimIndexes = survivors
      .map(function mapIndex(entry, index) {
        return { index: index, lastActive: entry.lastActive }
      })
      .sort(function compareLastActive(a, b) {
        return a.lastActive - b.lastActive
      })

    for (var j = 0; j < victimIndexes.length && overflow > 0; j++) {
      var victimIndex = victimIndexes[j].index
      var victim = survivors[victimIndex]

      if (protectedId !== undefined && victim.id === protectedId) {
        continue
      }

      prunedIds.push(victim.id)
      survivors[victimIndex] = null
      overflow--
    }
  }

  if (typeof destroy === 'function') {
    for (var k = 0; k < prunedIds.length; k++) {
      destroy(prunedIds[k])
    }
  }

  return prunedIds
}
