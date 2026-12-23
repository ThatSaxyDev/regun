import type { Box, BoltView, EnemyView, Frame, Mode, Room, Spawn, Unit, V } from './model.ts'
import {
  angleTo, clamp, coverHit, dist, generateRoom, JET_SPEED, MECH_RADIUS,
  Navigation, offset, sight, wrap, TRIAL_SEED,
} from './rooms.ts'
import { flightCommand, flightPreview, startFlight, stepFlight, type Flight } from './flight.ts'

export type Progress = 'combat' | 'upgrade' | 'exit' | 'lost' | 'won'
export type Upgrade = 'sensor' | 'drive' | 'weapon'
export type Cue = 'move' | 'blocked' | 'fire' | 'enemy' | 'hit' | 'kill' | 'alert' | 'reward' | 'exit'
export const upgrades = {
  sensor: { title: 'Wideband array', copy: '+4 sensor range and a wider sweep' },
  drive: { title: 'Servo bypass', copy: 'Faster acceleration, braking and turning' },
  weapon: { title: 'Hot feed', copy: 'Faster weapon cycling' },
} satisfies Record<Upgrade, { title: string; copy: string }>

const stats = {
  scout: { hp: 2, radius: .72, speed: 3.2, sight: 13, range: 12, warn: .76, cooldown: 2.05, damage: 8 },
  warden: { hp: 4, radius: .94, speed: 2.1, sight: 16, range: 15, warn: 1.05, cooldown: 2.35, damage: 12 },
  boss: { hp: 16, radius: 1.55, speed: 1.8, sight: 21, range: 18, warn: 1.15, cooldown: 2.1, damage: 14 },
}
type State = 'patrol' | 'investigate' | 'pursue' | 'search'
type Enemy = {
  unit: Unit; spawn: Spawn; state: State; patrolIndex: number; seen: V | null; lastSight: boolean
  searchTime: number; charge: number; cooldown: number; aim: V | null
  route: V[]; rethink: number
}
type Bolt = BoltView & { speed: number; angle: number; damage: number; life: number; overflown?: Box }
const END_RADIUS = 2.25
const CENTER_HEADING = -Math.PI / 2

function unit(id: number, point: V, angle: number, kind: Unit['kind'], hp: number): Unit {
  return { id, point, angle, kind, hp, maxHp: hp, bank: 0, speed: 0, hit: 0, flash: 0 }
}

function segmentCircle(a: V, b: V, c: V, r: number) {
  const dx = b.x - a.x
  const dz = b.z - a.z
  const x = a.x - c.x
  const z = a.z - c.z
  const aa = dx * dx + dz * dz
  const bb = x * dx + z * dz
  const cc = x * x + z * z - r * r
  if (cc <= 0) return 0
  const discriminant = bb * bb - aa * cc
  if (aa < 1e-9 || discriminant < 0) return Infinity
  const t = (-bb - Math.sqrt(discriminant)) / aa
  return t >= 0 && t <= 1 ? t : Infinity
}

export class Game {
  room!: Room
  index = 0
  time = 0
  progress: Progress = 'combat'
  player!: Unit
  installed: Upgrade[] = []
  notice = ''
  private nav!: Navigation
  private enemyNav!: Record<Spawn['role'], Navigation>
  private enemies: Enemy[] = []
  private bolts: Bolt[] = []
  private route: V[] = []
  private flight!: Flight
  private command: Frame['command'] = null
  private lastRequested: V | null = null
  private fire = 0
  private hint: V | null = null
  private hintClock = 2
  private hintDuration = 0
  private detected = false
  private lastShot: V | null = null
  private noise = 0
  private preview: V[] = []
  private previewTime = 0
  private observed = new Set<number>()
  private holdoff = 0
  private exitArmed = false
  private sensorCache: Frame['sensor'] | null = null

  constructor(readonly seed: string, readonly mode: Mode, readonly trial: boolean, private readonly cue: (cue: Cue) => void = () => {}) {
    this.loadRoom(100)
  }

  get remaining() { return this.enemies.filter(e => e.unit.hp > 0).length }
  get roomTotal() { return this.trial ? 1 : 3 }
  get choices(): Upgrade[] { return ['sensor', this.index === 0 ? 'drive' : 'weapon'] }
  get tracks() { return this.installed.filter(x => x === 'drive').length }

  private loadRoom(hp: number) {
    this.room = generateRoom(this.trial ? TRIAL_SEED : this.seed, this.index, this.trial)
    this.nav = new Navigation(this.room)
    this.enemyNav = { scout: new Navigation(this.room, stats.scout.radius), warden: new Navigation(this.room, stats.warden.radius), boss: new Navigation(this.room, stats.boss.radius) }
    this.player = unit(0, this.room.entry, CENTER_HEADING, this.mode === 'mech' ? 'mech' : 'jet', 100)
    this.player.hp = hp
    this.flight = startFlight(this.player.point, this.player.angle)
    this.enemies = this.room.spawns.map((spawn, i) => ({
      unit: unit(i + 1, spawn.point, angleTo(spawn.point, spawn.patrol[1] ?? this.room.entry), spawn.role, stats[spawn.role].hp),
      spawn, state: 'patrol', patrolIndex: spawn.patrol.length > 1 ? 1 : 0, seen: null, lastSight: false,
      searchTime: 0, charge: 0, cooldown: .75 + i * .16, aim: null, route: [], rethink: 0,
    }))
    this.progress = 'combat'
    this.command = null
    this.lastRequested = null
    this.route = []
    this.bolts = []
    this.fire = 0
    this.detected = false
    this.hint = null
    this.hintClock = 2
    this.hintDuration = 0
    this.previewTime = 0
    this.preview = []
    this.observed.clear()
    this.holdoff = 0
    this.exitArmed = false
    this.sensorCache = null
    this.noise = 0
    this.lastShot = null
    this.notice = ''
  }

  aim(requested: V, continuous = false) {
    if (this.progress !== 'combat' && this.progress !== 'exit') return
    if (!Number.isFinite(requested.x) || !Number.isFinite(requested.z)) return
    if (continuous && this.lastRequested && dist(requested, this.lastRequested) < .55) return
    this.lastRequested = requested
    this.holdoff = 1.5
    this.exitArmed = this.progress === 'exit' && dist(requested, this.room.exit) <= END_RADIUS
    if (this.mode === 'mech') {
      const route = this.nav.route(this.player.point, requested)
      this.command = { point: requested, valid: !!route }
      if (!route) {
        this.route = []
        this.notice = 'Command blocked · choose clear floor'
        if (!continuous) this.cue('blocked')
        return
      }
      this.route = route
      this.notice = ''
    } else {
      const point = flightCommand(this.room, this.exitArmed ? { x: this.room.exit.x, z: this.room.exit.z + 4.55 } : requested)
      this.command = { point, valid: true }
      this.flight.target = point
      // A deliberate command may leave a turnaround as soon as the solver
      // certifies a safe continuation.
      this.flight.phase = 'waypoint'
      this.previewTime = 0
      this.notice = !this.exitArmed && dist(point, requested) > .2 ? 'Waypoint moved inside flight boundary' : ''
    }
    if (!continuous) this.cue('move')
  }

  choose(upgrade: Upgrade) {
    if (this.progress !== 'upgrade' || !this.choices.includes(upgrade)) return
    this.installed.push(upgrade)
    this.sensorCache = null
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + 24)
    this.progress = 'exit'
    this.cue('reward')
  }

  private viewProfile() {
    const count = this.installed.filter(x => x === 'sensor').length
    return this.mode === 'mech' ? { range: 16 + 4 * count, halfAngle: 1.03 + .14 * count, local: 18 + 4 * count } :
      { range: 19 + 4 * count, halfAngle: .61 + .13 * count, local: 20 + 4 * count }
  }

  private overflown(point: V) {
    if (this.mode === 'mech') return undefined
    return this.room.boxes.find(b => Math.abs(point.x - b.x) <= b.w / 2 && Math.abs(point.z - b.z) <= b.d / 2)
  }

  private playerSight(point: V) {
    const p = this.player.point
    const overflown = this.overflown(p)
    // The jet can look over the cover beneath it while ground targets inside
    // that same module still use the ordinary collision and sight rules.
    return coverHit(this.room, p, point, 0, overflown) === Infinity
  }

  private sees(point: V, profile = this.viewProfile()) {
    const d = dist(this.player.point, point)
    return d <= profile.range && (d < .01 || Math.abs(wrap(angleTo(this.player.point, point) - this.player.angle)) <= profile.halfAngle) &&
      this.playerSight(point)
  }

  private advancePlayer(dt: number) {
    const p = this.player
    if (this.mode !== 'mech') {
      stepFlight(this.room, this.mode, this.flight, dt)
      Object.assign(p, { point: this.flight.point, angle: this.flight.angle, speed: JET_SPEED, bank: this.flight.bank })
      this.previewTime -= dt
      if (this.previewTime <= 0) {
        this.preview = flightPreview(this.room, this.mode, this.flight)
        this.previewTime = .075
      }
      return
    }
    let target = this.route[0]
    while (target && dist(p.point, target) < .12) {
      this.route.shift()
      p.point = target
      target = this.route[0]
    }
    const acceleration = 18 + 10 * this.tracks
    if (!target) {
      p.speed = Math.max(0, p.speed - dt * acceleration * 1.6)
      return
    }
    const d = dist(p.point, target)
    const targetAngle = angleTo(p.point, target)
    const delta = wrap(targetAngle - p.angle)
    const turn = (3.4 + 1.25 * this.tracks) * dt
    p.angle = wrap(p.angle + clamp(delta, -turn, turn))
    const maxSpeed = 8.6 + 1.3 * this.tracks
    const desired = Math.abs(delta) > .57 ? 0 : Math.min(maxSpeed, Math.sqrt(2 * acceleration * d))
    p.speed += clamp(desired - p.speed, -2 * acceleration * dt, acceleration * dt)
    if (Math.abs(delta) > .82) return
    const step = offset(p.point, p.angle, Math.min(d, p.speed * dt))
    if (coverHit(this.room, p.point, step, MECH_RADIUS) === Infinity &&
      Math.abs(step.x) < this.room.w / 2 - MECH_RADIUS && Math.abs(step.z) < this.room.d / 2 - MECH_RADIUS) p.point = step
    else p.speed = 0
  }

  private fireBolt(source: Unit, angle: number, damage: number, hostile: boolean) {
    if (this.bolts.length >= 95) return
    const point = source.point
    this.bolts.push({
      point, previous: point, hostile, visible: true, angle, damage, life: 1.22,
      overflown: source.kind === 'jet' ? this.overflown(point) : undefined,
      speed: hostile ? (source.kind === 'boss' ? 15 : 14) : (source.kind === 'jet' ? 31 : 28),
    })
    source.flash = .11
  }

  private playerAttack(dt: number) {
    this.fire -= dt
    if (this.fire > 0) return
    const p = this.player
    const target = this.enemies
      .filter(e => e.unit.hp > 0 && dist(p.point, e.unit.point) <= (this.mode === 'mech' ? 14.8 : 18) && this.sees(e.unit.point) &&
        (this.mode === 'mech' || Math.abs(wrap(angleTo(p.point, e.unit.point) - p.angle)) < .18))
      .sort((a, b) => dist(p.point, a.unit.point) - dist(p.point, b.unit.point))[0]
    if (!target) return
    this.fire = (this.mode === 'mech' ? .45 : .21) * (.7 ** this.installed.filter(x => x === 'weapon').length)
    const shotSpeed = this.mode === 'mech' ? 28 : 31
    const flightTime = dist(p.point, target.unit.point) / shotSpeed
    const lead = offset(target.unit.point, target.unit.angle, target.unit.speed * flightTime * .77)
    const aimed = angleTo(p.point, this.playerSight(lead) ? lead : target.unit.point)
    const heading = this.mode === 'mech' ? aimed : p.angle + clamp(wrap(aimed - p.angle), -.15, .15)
    this.fireBolt(p, heading, this.mode === 'mech' ? 1.35 : 1.2, false)
    this.lastShot = p.point
    this.noise = .46
    this.cue('fire')
  }

  private enemyStep(e: Enemy, dt: number) {
    const u = e.unit
    const p = this.player
    const s = stats[e.spawn.role]
    const distance = dist(p.point, u.point)
    const playerAngle = angleTo(u.point, p.point)
    const awareness = e.state === 'pursue' ? 1.65 : .9
    const sees = distance < s.sight && (distance < 3.5 || Math.abs(wrap(playerAngle - u.angle)) < awareness) &&
      sight(this.room, u.point, p.point)
    if (sees) {
      this.detected = true
      if (e.state !== 'pursue') e.rethink = 0
      e.state = 'pursue'
      e.seen = p.point
      e.searchTime = 4.5
    } else if (e.lastSight) {
      e.state = 'search'
      e.rethink = 0
    } else if ((e.state === 'patrol' || e.state === 'investigate') && this.noise > 0 && this.lastShot && dist(u.point, this.lastShot) < 16) {
      if (e.state === 'patrol') e.rethink = 0
      e.state = 'investigate'
      e.seen = this.lastShot
      e.searchTime = 3.5
    }
    e.lastSight = sees
    if (e.state === 'search' || e.state === 'investigate') {
      e.searchTime -= dt
      if (e.searchTime < 0) {
        e.state = 'patrol'
        e.rethink = 0
      }
    }
    e.cooldown -= dt
    if (e.charge > 0) {
      u.speed = 0
      e.charge -= dt
      if (e.charge <= 0 && e.aim) {
        const a = angleTo(u.point, e.aim)
        const spread = e.spawn.role === 'boss' ? (u.hp <= u.maxHp / 2 ? [-.42, -.21, 0, .21, .42] : [-.26, 0, .26]) : [0]
        for (const delta of spread) this.fireBolt(u, a + delta, s.damage, true)
        if (this.sees(u.point) || distance < 10) this.cue('enemy')
        e.cooldown = s.cooldown
        e.aim = null
      }
      return
    }
    if (sees && distance < s.range && e.cooldown <= 0) {
      e.aim = p.point
      e.charge = s.warn
      u.angle = playerAngle
      return
    }
    let target = e.state === 'patrol' ? e.spawn.patrol[e.patrolIndex] : e.seen
    if (!target) return
    if (dist(u.point, target) < .9) {
      if (e.state === 'patrol') {
        e.patrolIndex = (e.patrolIndex + 1) % e.spawn.patrol.length
        target = e.spawn.patrol[e.patrolIndex]
        e.rethink = 0
      } else {
        u.speed = 0
        u.angle = wrap(u.angle + dt * 1.45)
        return
      }
    }
    if (sees && distance < (e.spawn.role === 'scout' ? 5.4 : 8)) {
      u.speed = 0
      u.angle = playerAngle
      return
    }
    e.rethink -= dt
    if (e.rethink <= 0) {
      e.route = this.enemyNav[e.spawn.role].route(u.point, target) ?? []
      e.rethink = .55 + u.id * .019
    }
    while (e.route.length && dist(u.point, e.route[0]) < .38) e.route.shift()
    const next = e.route[0]
    if (!next) { u.speed = 0; return }
    const direction = angleTo(u.point, next)
    u.angle = wrap(u.angle + clamp(wrap(direction - u.angle), -3.5 * dt, 3.5 * dt))
    u.speed = s.speed * (e.state === 'patrol' ? .72 : 1)
    const step = offset(u.point, direction, Math.min(u.speed * dt, dist(u.point, next)))
    if (coverHit(this.room, u.point, step, s.radius) === Infinity) u.point = step
  }

  private projectileStep(dt: number) {
    const player = this.player
    this.bolts = this.bolts.filter(b => {
      const next = offset(b.point, b.angle, b.speed * dt)
      const solid = coverHit(this.room, b.point, next, 0, b.overflown)
      let first = solid
      let victim: Unit | undefined
      if (b.hostile) {
        const contact = segmentCircle(b.point, next, player.point, this.mode === 'mech' ? MECH_RADIUS : .94)
        if (contact < first) { first = contact; victim = player }
      } else {
        for (const e of this.enemies) {
          if (e.unit.hp <= 0) continue
          const contact = segmentCircle(b.point, next, e.unit.point, stats[e.spawn.role].radius)
          if (contact < first) { first = contact; victim = e.unit }
        }
      }
      if (victim) {
        victim.hp = Math.max(0, victim.hp - b.damage)
        victim.hit = .32
        this.cue(victim.hp <= 0 ? 'kill' : 'hit')
      }
      if (first !== Infinity || Math.abs(next.x) > this.room.w / 2 || Math.abs(next.z) > this.room.d / 2) return false
      b.previous = b.point
      b.point = next
      if (b.overflown && this.overflown(next) !== b.overflown) b.overflown = undefined
      b.life -= dt
      return b.life > 0
    })
  }

  step(dt: number) {
    if (this.progress !== 'combat' && this.progress !== 'exit') return
    this.time += dt
    this.advancePlayer(dt)
    this.holdoff -= dt
    if (this.holdoff < 0) this.notice = ''
    this.player.hit = Math.max(0, this.player.hit - dt)
    this.player.flash = Math.max(0, this.player.flash - dt)
    this.sensorCache = null
    if (this.progress === 'exit') {
      const exitTarget = this.mode === 'mech' ? this.room.exit : flightCommand(this.room, { x: this.room.exit.x, z: this.room.exit.z + 4.55 })
      if (this.exitArmed && dist(this.player.point, exitTarget) < END_RADIUS) {
        this.cue('exit')
        if (this.index + 1 >= this.roomTotal) this.progress = 'won'
        else { this.index++; this.loadRoom(this.player.hp) }
      }
      return
    }
    this.noise -= dt
    const wasDetected = this.detected
    this.detected = false
    for (const e of this.enemies) {
      e.unit.hit = Math.max(0, e.unit.hit - dt)
      e.unit.flash = Math.max(0, e.unit.flash - dt)
      if (e.unit.hp > 0) this.enemyStep(e, dt)
    }
    if (this.detected && !wasDetected) this.cue('alert')
    this.playerAttack(dt)
    this.projectileStep(dt)
    this.hintClock -= dt
    this.hintDuration -= dt
    if (this.hintDuration < 0) this.hint = null
    if (this.hintClock < 0) {
      this.hintClock = 3.7
      const hidden = this.enemies.filter(e => e.unit.hp > 0 && !this.sees(e.unit.point))
        .sort((a, b) => dist(a.unit.point, this.player.point) - dist(b.unit.point, this.player.point))[0]
      if (hidden && dist(hidden.unit.point, this.player.point) < this.viewProfile().range + 9) {
        const direction = angleTo(this.player.point, hidden.unit.point)
        this.hint = offset(this.player.point, Math.round(direction / (Math.PI / 4)) * (Math.PI / 4), 8)
        this.hintDuration = 1.1
      }
    }
    if (this.player.hp <= 0) this.progress = 'lost'
    else if (!this.remaining) {
      this.bolts = []
      this.route = []
      this.detected = false
      this.hint = null
      this.command = null
      this.progress = this.index + 1 === this.roomTotal ? 'exit' : 'upgrade'
      this.cue('reward')
    }
  }

  private sensor(): Frame['sensor'] {
    if (this.sensorCache) return this.sensorCache
    const { range, halfAngle } = this.viewProfile()
    const p = this.player.point
    const overflown = this.overflown(p)
    const angles = Array.from({ length: 65 }, (_, i) => -halfAngle + 2 * halfAngle * i / 64)
    for (const b of this.room.boxes) {
      if (b === overflown) continue
      for (const x of [b.x - b.w / 2, b.x + b.w / 2]) {
        for (const z of [b.z - b.d / 2, b.z + b.d / 2]) {
          const a = wrap(angleTo(p, { x, z }) - this.player.angle)
          for (const delta of [-.0002, 0, .0002]) if (Math.abs(a + delta) < halfAngle) angles.push(a + delta)
        }
      }
    }
    angles.sort((a, b) => a - b)
    const polygon = [p, ...angles.map(a => {
      const angle = a + this.player.angle
      const end = offset(p, angle, range)
      const limit = Math.min(1, coverHit(this.room, p, end, 0, overflown))
      const dx = end.x - p.x
      const dz = end.z - p.z
      const clipX = dx === 0 ? Infinity : (Math.sign(dx) * this.room.w / 2 - p.x) / dx
      const clipZ = dz === 0 ? Infinity : (Math.sign(dz) * this.room.d / 2 - p.z) / dz
      return offset(p, angle, range * Math.min(limit, clipX, clipZ))
    })]
    return this.sensorCache = { range, halfAngle, polygon }
  }

  frame(): Frame {
    const enemies: EnemyView[] = this.enemies.map(e => {
      const seen = this.sees(e.unit.point)
      if (seen && e.unit.hp > 0) this.observed.add(e.unit.id)
      return {
        ...e.unit, visible: seen && (e.unit.hp > 0 || this.observed.has(e.unit.id)),
        windup: e.charge > 0 ? 1 - e.charge / stats[e.spawn.role].warn : 0, aim: e.aim,
      }
    })
    return {
      room: this.room, time: this.time, player: this.player, enemies,
      bolts: this.bolts.map(b => ({ ...b, visible: !b.hostile || this.sees(b.point) })),
      sensor: this.sensor(), localRadius: this.viewProfile().local, command: this.command,
      path: this.mode === 'mech' ? [this.player.point, ...this.route] : this.preview,
      exitOpen: this.progress === 'exit' || this.progress === 'won',
      hint: this.hint, detected: this.detected,
      flightLabel: this.mode === 'mech' ? '' : ({
        waypoint: 'Intercepting waypoint', orbit: 'Holding orbit', continue: 'Straight flight', turnaround: 'Boundary turnaround',
      })[this.flight.phase],
    }
  }
}
