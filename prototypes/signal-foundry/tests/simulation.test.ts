import assert from 'node:assert/strict'
import { test } from 'node:test'
import { flightCommand, flightPreview, startFlight, stepFlight } from '../src/flight.ts'
import { Game } from '../src/game.ts'
import { clearPoint, coverHit, dist, generateRoom, JET_SPEED, MECH_RADIUS, Navigation, random, sight, TRIAL_SEED, TURN_RATE, validateRoom, wrap } from '../src/rooms.ts'

test('generated runs reproduce layouts, patrols and encounters across a seed sweep', () => {
  const labels = new Set<string>()
  let detours = 0
  for (let seed = 0; seed < 100; seed++) {
    const key = 'route-check-' + seed
    for (let i = 0; i < 3; i++) {
      const room = generateRoom(key, i)
      assert.deepEqual(room, generateRoom(key, i))
      assert.ok(validateRoom(room))
      assert.ok(room.spawns.length >= 3)
      if (i < 2) {
        labels.add(room.label)
        if (!sight(room, room.entry, room.exit)) detours++
      } else assert.equal(room.spawns[0].role, 'boss')
    }
  }
  assert.ok(labels.size >= 4)
  assert.ok(detours >= 25)
})

test('Field Trial starts from the same layout and patrols in all chassis modes', () => {
  const trials = (['mech', 'orbit', 'continue'] as const).map(mode => new Game(TRIAL_SEED, mode, true))
  for (const trial of trials) {
    assert.deepEqual(trial.room, trials[0].room)
    assert.deepEqual(trial.frame().enemies.map(e => e.point), trials[0].frame().enemies.map(e => e.point))
  }
})

test('ground navigation routes around cover and stops at the selected floor', () => {
  let game = new Game('detour-0', 'mech', false)
  for (let i = 1; sight(game.room, game.room.entry, game.room.exit); i++) game = new Game('detour-' + i, 'mech', false)
  const { room } = game
  const route = new Navigation(room).route(room.entry, room.exit)!
  assert.ok(route.length > 1)
  assert.ok(route.every((p, i) => coverHit(room, i ? route[i - 1] : room.entry, p, MECH_RADIUS) === Infinity))
  game.aim(room.boxes[0])
  assert.equal(game.frame().command?.valid, false)
  game.aim(room.exit)
  for (let i = 0; i < 600; i++) {
    game.step(1 / 60)
    assert.ok(clearPoint(room, game.player.point, MECH_RADIUS))
  }
  assert.ok(dist(game.player.point, room.exit) < .15)
  assert.equal(game.player.speed, 0)
})

test('jet modes obey speed, angular rate and perimeter with rapid and behind commands', () => {
  for (const mode of ['orbit', 'continue'] as const) {
    for (let i = 0; i < 25; i++) {
      const room = generateRoom('jet-check-' + i, 0, true)
      const f = startFlight(room.entry, -Math.PI / 2)
      const next = random('commands-' + i)
      for (let n = 0; n < 3200; n++) {
        if (n % (i + 35) === 0 && n < 2000) {
          f.target = flightCommand(room, { x: (next() - .5) * room.w * 1.6, z: (next() - .5) * room.d * 1.6 })
          f.phase = 'waypoint'
        }
        const before = { ...f }
        stepFlight(room, mode, f, 1 / 60)
        assert.ok(Math.abs(wrap(f.angle - before.angle)) <= TURN_RATE / 60 + 1e-8)
        assert.ok(Math.abs(dist(f.point, before.point) - JET_SPEED / 60) < .00002)
        assert.ok(Math.abs(f.point.x) < room.w / 2 - 1.25)
        assert.ok(Math.abs(f.point.z) < room.d / 2 - 1.25)
      }
    }
  }
})

test('preview uses the live steering and both arrivals diverge from the same command', () => {
  const room = generateRoom(TRIAL_SEED, 0, true)
  for (const mode of ['orbit', 'continue'] as const) {
    const f = startFlight(room.entry, -Math.PI / 2)
    f.target = { x: room.entry.x, z: 3 }
    f.phase = 'waypoint'
    const expected = flightPreview(room, mode, f)
    const states = new Set<string>()
    for (let i = 1; i <= 192; i++) {
      stepFlight(room, mode, f, 1 / 60)
      states.add(f.phase)
      if (i % 6 === 0) assert.deepEqual(f.point, expected[i / 6])
    }
    assert.ok(states.has(mode))
    if (mode === 'continue') assert.ok(states.has('turnaround'))
  }
})
