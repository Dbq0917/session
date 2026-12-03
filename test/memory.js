'use strict'

var assert = require('assert')
var session = require('../')

var MemoryStore = session.MemoryStore
var Store = session.Store
var sweep = require('../session/sweep')

describe('sweep.pruneSessions()', function () {
  it('should skip the protected id when it is an eviction candidate', function () {
    var now = Date.now()
    var makeEntry = function makeEntry(id, lastActive) {
      return {
        id: id,
        session: { cookie: { expires: new Date(now + 60000) } },
        lastActive: lastActive
      }
    }

    // the idlest entry is protected, so eviction moves to the next one
    var pruned = sweep.pruneSessions(
      [makeEntry('protected', now - 30), makeEntry('middle', now - 20), makeEntry('young', now - 10)],
      { max: 2, protectedId: 'protected', now: now }
    )

    assert.deepStrictEqual(pruned, ['middle'])
  })
})

describe('Store#pruneSessions()', function () {
  it('should prune expired entries before idle ones and protect the given id', function () {
    var store = new Store()
    var now = Date.now()
    var destroyed = []

    var entries = [
      { id: 'dead', session: { cookie: { expires: new Date(now - 1) } }, lastActive: now - 100 },
      { id: 'idle', session: { cookie: { expires: new Date(now + 60000) } }, lastActive: now - 90 },
      { id: 'busy', session: { cookie: { expires: new Date(now + 60000) } }, lastActive: now - 10 },
      { id: 'fresh', session: { cookie: { expires: new Date(now + 60000) } }, lastActive: now }
    ]

    var pruned = store.pruneSessions(entries, {
      max: 2,
      protectedId: 'fresh',
      now: now
    }, function destroy(id) {
      destroyed.push(id)
    })

    // expired first, then the idlest live entry; the protected id survives
    assert.deepStrictEqual(pruned, ['dead', 'idle'])
    assert.deepStrictEqual(destroyed, ['dead', 'idle'])
  })

  it('should fall back to the store maxSessions default', function () {
    var store = new Store()
    var now = Date.now()

    store.maxSessions = 1

    var entries = [
      { id: 'a', session: { cookie: { expires: new Date(now + 60000) } }, lastActive: now - 10 },
      { id: 'b', session: { cookie: { expires: new Date(now + 60000) } }, lastActive: now }
    ]

    assert.deepStrictEqual(
      store.pruneSessions(entries, { now: now }),
      ['a']
    )
  })
})

describe('MemoryStore()', function () {
  it('should accept prune interval and capacity options', function () {
    var store = new MemoryStore({ pruneInterval: 1000, maxSessions: 10 })

    assert.strictEqual(store.pruneInterval, 1000)
    assert.strictEqual(store.maxSessions, 10)
  })

  it('should default to a one minute window and no capacity ceiling', function () {
    var store = new MemoryStore()

    assert.strictEqual(store.pruneInterval, 60 * 1000)
    assert.strictEqual(store.maxSessions, Infinity)
  })

  it('should report the number of live sessions through length', function (done) {
    var store = new MemoryStore({ pruneInterval: 0 })
    var now = Date.now()

    store.entries.dead = entry(now - 100, now)
    store.entries.alive = entry(now + 60000, now)

    store.length(function (err, count) {
      if (err) return done(err)
      assert.strictEqual(count, 1)
      assert.ok(!store.entries.dead)
      done()
    })
  })

  describe('expiry sweeping', function () {
    it('should only sweep the whole table once per prune window', function (done) {
      var store = new MemoryStore()

      store.pruneInterval = 60 * 1000

      var pruned = []

      store.on('prune', function (ids) {
        pruned = pruned.concat(ids)
      })

      var now = Date.now()

      store.entries.a = entry(now - 10, now - 10) // expired
      store.entries.b = entry(now + 60000, now - 5) // alive, idlest
      store.entries.c = entry(now + 60000, now - 1) // alive

      // first read opens the check window and sweeps the whole table
      store.get('c', function (err, sess) {
        if (err) return done(err)
        assert.ok(sess)
        assert.deepStrictEqual(pruned, ['a'])
        assert.ok(!store.entries.a)
        assert.ok(store.entries.b)
        assert.ok(store.entries.c)

        // a second read inside the same window must not sweep again
        store.entries.a = entry(now - 10, now)
        store.get('b', function (err) {
          if (err) return done(err)
          assert.deepStrictEqual(pruned, ['a'])
          assert.ok(store.entries.a, 'expired entry kept inside prune window')

          // reopening the window sweeps the whole table again
          store.lastPrune = 0
          store.get('b', function (err) {
            if (err) return done(err)
            assert.deepStrictEqual(pruned, ['a', 'a'])
            assert.ok(!store.entries.a)
            done()
          })
        })
      })
    })

    it('should remove expired sessions from every read and write path', function (done) {
      var store = new MemoryStore()

      store.pruneInterval = 0

      var now = Date.now()

      var alive = entry(now + 60000, now)

      // get path
      store.entries.alive = alive
      store.entries.dead = entry(now - 100, now)
      store.get('alive', function (err, sess) {
        if (err) return done(err)
        assert.ok(sess)
        assert.ok(!store.entries.dead)
        assert.strictEqual(Object.keys(store.entries).length, 1)

        // set path
        store.entries.dead = entry(now - 100, now)
        store.set('new', { cookie: { expires: new Date(now + 60000) } }, function (err) {
          if (err) return done(err)
          assert.ok(!store.entries.dead)
          assert.ok(store.entries.new)

          // touch path
          store.entries.dead = entry(now - 100, now)
          store.touch('new', { cookie: { expires: new Date(now + 120000) } }, function (err) {
            if (err) return done(err)
            assert.ok(!store.entries.dead)

            // all path
            store.entries.dead = entry(now - 100, now)
            store.all(function (err, sessions) {
              if (err) return done(err)
              assert.ok(!store.entries.dead)
              assert.deepStrictEqual(Object.keys(sessions).sort(), ['alive', 'new'])
              done()
            })
          })
        })
      })
    })

    it('should not sweep a session renewed before it expires', function (done) {
      var store = new MemoryStore()

      store.pruneInterval = 0

      var now = Date.now()

      store.set('renewed', { cookie: { expires: new Date(now + 60000) } }, function (err) {
        if (err) return done(err)

        // renewing a still-valid session must never mark it as a victim:
        // touch refreshes both the expiration and the last active time
        store.touch('renewed', { cookie: { expires: new Date(now + 120000) } }, function (err) {
          if (err) return done(err)

          store.get('renewed', function (err, sess) {
            if (err) return done(err)
            assert.ok(sess, 'renewed session must not be swept')
            assert.strictEqual(
              new Date(sess.cookie.expires).getTime(),
              new Date(now + 120000).getTime()
            )
            assert.ok(store.entries.renewed.lastActive >= now)
            done()
          })
        })
      })
    })
  })

  describe('capacity eviction', function () {
    it('should evict the idlest sessions once the ceiling is reached', function (done) {
      var store = new MemoryStore()

      store.pruneInterval = 0
      store.maxSessions = 3

      var now = Date.now()
      var expires = new Date(now + 60000)

      store.entries.idle = entry(expires.getTime(), now - 30)
      store.entries.middle = entry(expires.getTime(), now - 20)
      store.entries.active = entry(expires.getTime(), now - 10)

      var pruned = []

      store.on('prune', function (ids) {
        pruned = pruned.concat(ids)
      })

      store.set('fresh', { cookie: { expires: expires } }, function (err) {
        if (err) return done(err)
        assert.strictEqual(Object.keys(store.entries).length, 3)
        assert.ok(!store.entries.idle, 'idlest session is evicted')
        assert.ok(store.entries.middle)
        assert.ok(store.entries.active)
        assert.ok(store.entries.fresh)
        assert.deepStrictEqual(pruned, ['idle'])
        done()
      })
    })

    it('should drop expired entries before evicting live ones', function (done) {
      var store = new MemoryStore()

      // every read/write opens the check window, so the triggering set()
      // sweeps the seeded expired entry before capacity is enforced
      store.pruneInterval = 0
      store.maxSessions = 3

      var now = Date.now()

      store.entries.dead = entry(now - 100, now - 50)
      store.entries.idle = entry(now + 60000, now - 40)
      store.entries.busy = entry(now + 60000, now - 10)

      store.set('fresh', { cookie: { expires: new Date(now + 60000) } }, function (err) {
        if (err) return done(err)
        // the expired entry frees the only slot needed, so none of the
        // live sessions has to be squeezed out
        assert.strictEqual(Object.keys(store.entries).length, 3)
        assert.ok(!store.entries.dead)
        assert.ok(store.entries.idle)
        assert.ok(store.entries.busy)
        assert.ok(store.entries.fresh)
        done()
      })
    })

    it('should never evict the session currently being written', function (done) {
      var store = new MemoryStore()

      store.pruneInterval = 0
      store.maxSessions = 2

      var now = Date.now()
      var expires = new Date(now + 60000)

      // overwriting the oldest entry while already at the ceiling
      store.entries.idle = entry(expires.getTime(), now - 30)
      store.entries.busy = entry(expires.getTime(), now - 10)

      store.set('idle', { cookie: { expires: expires } }, function (err) {
        if (err) return done(err)
        assert.ok(store.entries.idle, 'the entry being written must survive')
        assert.ok(store.entries.busy)
        assert.strictEqual(Object.keys(store.entries).length, 2)

        // a brand new write evicts the other idlest entry, never the new one
        store.set('fresh', { cookie: { expires: expires } }, function (err) {
          if (err) return done(err)
          assert.ok(store.entries.fresh)
          assert.ok(store.entries.idle)
          assert.ok(!store.entries.busy)
          assert.strictEqual(Object.keys(store.entries).length, 2)
          done()
        })
      })
    })

    it('should keep the written entry even when it alone is over the ceiling', function (done) {
      var store = new MemoryStore({ pruneInterval: 60000, maxSessions: 1 })
      var now = Date.now()
      var expires = new Date(now + 60000)

      // fill the only slot with an idler, then close the check window so
      // the triggering write can only resolve capacity via eviction
      store.entries.idler = entry(expires.getTime(), now - 10)
      store.lastPrune = now

      store.set('written', { cookie: { expires: expires } }, function (err) {
        if (err) return done(err)
        assert.ok(store.entries.written, 'the written entry is protected')
        assert.ok(!store.entries.idler)
        assert.strictEqual(Object.keys(store.entries).length, 1)
        done()
      })
    })

    it('should track last active time through get, set and touch', function (done) {
      var store = new MemoryStore()

      store.pruneInterval = 0
      store.maxSessions = 2

      var now = Date.now()
      var expires = new Date(now + 60000)

      store.entries.old = entry(expires.getTime(), now - 100)
      store.entries.young = entry(expires.getTime(), now - 50)

      // touching the old session makes it the most recently active one,
      // so the previously younger session becomes the eviction victim
      store.touch('old', { cookie: { expires: expires } }, function (err) {
        if (err) return done(err)
        store.set('fresh', { cookie: { expires: expires } }, function (err) {
          if (err) return done(err)
          assert.ok(store.entries.old, 'touched session is active again')
          assert.ok(!store.entries.young)
          assert.ok(store.entries.fresh)
          done()
        })
      })
    })
  })
})

function entry(expires, lastActive) {
  return {
    session: { cookie: { expires: new Date(expires) } },
    lastActive: lastActive
  }
}
