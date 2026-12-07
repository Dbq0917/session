
var assert = require('assert')
var session = require('../')

describe('MemoryStore()', function () {
  describe('.touch()', function () {
    it('should update the cookie without rebuilding the session body', function (done) {
      var store = new session.MemoryStore()
      var large = 'x'.repeat(120 * 1024)
      var saved = {
        cookie: { expires: new Date(Date.now() + 60000) },
        payload: large
      }

      store.set('sid', saved, function () {
        var entry = store.sessions.sid
        var bodySnapshot = entry.json

        store.touch('sid', {
          cookie: { expires: new Date(Date.now() + 120000) }
        }, function () {
          // the retained body snapshot is left untouched by the touch
          assert.strictEqual(store.sessions.sid.json, bodySnapshot)

          store.get('sid', function (err, sess) {
            if (err) return done(err)
            assert.strictEqual(sess.payload, large)
            assert.strictEqual(
              new Date(sess.cookie.expires).getTime(),
              store.sessions.sid.cookie.expires.getTime()
            )
            done()
          })
        })
      })
    })
  })

  describe('.get()', function () {
    it('should return independent copies for concurrent reads', function (done) {
      var store = new session.MemoryStore()

      store.set('sid', {
        cookie: { expires: new Date(Date.now() + 60000) },
        counter: 0,
        nested: { tag: 'initial' }
      }, function () {
        store.get('sid', function (err, first) {
          if (err) return done(err)
          store.get('sid', function (err, second) {
            if (err) return done(err)

            assert.notStrictEqual(first, second)
            assert.notStrictEqual(first.cookie, second.cookie)
            assert.notStrictEqual(first.nested, second.nested)

            first.counter = 1
            first.nested.tag = 'changed'
            assert.strictEqual(second.counter, 0)
            assert.strictEqual(second.nested.tag, 'initial')
            done()
          })
        })
      })
    })
  })
})
