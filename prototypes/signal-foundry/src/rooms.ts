import type { Box, Room, Spawn, V } from './model.ts'

export const MECH_RADIUS = .82
export const JET_SPEED = 10
export const TURN_RATE = 1.85
export const TURN_RADIUS = JET_SPEED / TURN_RATE
export const TRIAL_SEED = 'FOUNDRY-07'
export const dist = (a: V, b: V) => Math.hypot(a.x - b.x, a.z - b.z)
export const angleTo = (a: V, b: V) => Math.atan2(b.z - a.z, b.x - a.x)
export const offset = (p: V, angle: number, length: number): V => ({ x: p.x + Math.cos(angle) * length, z: p.z + Math.sin(angle) * length })
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

export function random(key: string) {
  let state = 2166136261
  for (const c of key) state = Math.imul(state ^ c.codePointAt(0)!, 16777619)
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let n = Math.imul(state ^ (state >>> 15), state | 1)
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61)
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296
  }
}

export function clearPoint(room: Room, p: V, margin: number) {
  return Math.abs(p.x) < room.w / 2 - margin && Math.abs(p.z) < room.d / 2 - margin &&
    !room.boxes.some(b => Math.abs(p.x - b.x) <= b.w / 2 + margin && Math.abs(p.z - b.z) <= b.d / 2 + margin)
}

export function boxHit(a: V, b: V, box: Box, pad = 0) {
  let near = 0
  let far = 1
  for (const [start, delta, center, half] of [[a.x, b.x - a.x, box.x, box.w / 2 + pad], [a.z, b.z - a.z, box.z, box.d / 2 + pad]]) {
    if (Math.abs(delta) < 1e-9) {
      if (Math.abs(start - center) > half) return Infinity
      continue
    }
    const s = (center - half - start) / delta
    const t = (center + half - start) / delta
    near = Math.max(near, Math.min(s, t))
    far = Math.min(far, Math.max(s, t))
    if (near > far) return Infinity
  }
  return near
}

export function coverHit(room: Room, a: V, b: V, pad = 0, overflown?: Box) {
  let best = Infinity
  for (const box of room.boxes) {
    if (box !== overflown) best = Math.min(best, boxHit(a, b, box, pad))
  }
  return best
}

export const sight = (room: Room, a: V, b: V) => coverHit(room, a, b) === Infinity

export class Navigation {
  private readonly cells: (V | null)[] = []
  private readonly cols: number
  private readonly rows: number

  constructor(private readonly room: Room, private readonly radius = MECH_RADIUS) {
    this.cols = Math.ceil(room.w / 1.35)
    this.rows = Math.ceil(room.d / 1.35)
    for (let row = 0; row < this.rows; row++) {
      for (let col = 0; col < this.cols; col++) {
        const p = { x: room.w * ((col + .5) / this.cols - .5), z: room.d * ((row + .5) / this.rows - .5) }
        this.cells.push(clearPoint(room, p, radius + .06) ? p : null)
      }
    }
  }

  route(from: V, to: V): V[] | null {
    const open = (a: V, b: V) => coverHit(this.room, a, b, this.radius) === Infinity
    if (!clearPoint(this.room, from, this.radius) || !clearPoint(this.room, to, this.radius)) return null
    if (open(from, to)) return [to]
    const closest = (v: V) => {
      let best = Infinity
      let index = -1
      this.cells.forEach((cell, i) => {
        if (cell == null) return
        const d = dist(cell, v)
        if (d < best && open(v, cell)) { best = d; index = i }
      })
      return index
    }
    const start = closest(from)
    const goal = closest(to)
    if (start < 0 || goal < 0) return null
    const queue = [start]
    const previous = new Int32Array(this.cells.length).fill(-1)
    previous[start] = start
    for (let i = 0; i < queue.length && previous[goal] < 0; i++) {
      const n = queue[i]
      const row = Math.floor(n / this.cols)
      const col = n % this.cols
      const neighbors = [col > 0 ? n - 1 : -1, col < this.cols - 1 ? n + 1 : -1, row > 0 ? n - this.cols : -1, row < this.rows - 1 ? n + this.cols : -1]
      for (const other of neighbors) {
        const cell = this.cells[other]
        if (cell && previous[other] < 0 && open(this.cells[n]!, cell)) {
          previous[other] = n
          queue.push(other)
        }
      }
    }
    if (previous[goal] < 0) return null
    const points = [to]
    for (let n = goal; n !== start; n = previous[n]) points.push(this.cells[n]!)
    points.push(this.cells[start]!)
    points.reverse()
    const smoothed: V[] = []
    let cursor = from
    for (let i = 0; i < points.length;) {
      let next = points.length - 1
      while (next > i && !open(cursor, points[next])) next--
      cursor = points[next]
      smoothed.push(cursor)
      i = next + 1
    }
    return smoothed
  }
}

type Module = [number, number, number, number, Box['kind']]
const layouts: { label: string; modules: Module[] }[] = [
  { label: 'Transfer Yard', modules: [[-.17,-.14,4,13,'bulkhead'],[.17,.12,5,12,'cargo'],[-.34,.21,5,4,'cargo'],[.34,-.22,6,4,'rail']] },
  { label: 'Breaker Gallery', modules: [[-.23,0,5,12,'bulkhead'],[.24,0,5,12,'bulkhead'],[0,-.16,5,5,'reactor'],[.08,.27,9,2,'rail']] },
  { label: 'Smelter Loop', modules: [[0,0,10,7,'reactor'],[-.29,-.18,4,7,'cargo'],[.29,.18,4,7,'cargo'],[.11,-.31,9,2,'rail'],[-.11,.30,9,2,'rail']] },
  { label: 'Switchback Depot', modules: [[-.22,-.14,10,3,'bulkhead'],[.20,.09,10,3,'bulkhead'],[0,-.08,5,4,'cargo'],[-.30,.22,5,5,'cargo'],[.30,-.23,5,5,'reactor']] },
]
const furnace: Module[] = [[-.26,-.08,5,8,'reactor'],[.26,-.08,5,8,'reactor'],[-.25,.20,7,2,'rail'],[.25,.20,7,2,'rail']]
const fallbackModules: Module[] = [[-.25,0,5,9,'cargo'],[.25,0,5,9,'cargo']]

function layoutIndex(seed: string, index: number, attempt: number) {
  const first = Math.floor(random(seed + '/layout')() * layouts.length)
  const step = random(seed + '/direction')() < .5 ? 1 : layouts.length - 1
  return (first + step * index + attempt) % layouts.length
}

export function validateRoom(room: Room) {
  if (Math.min(room.w, room.d) < 6 * TURN_RADIUS + 2) return false
  if (!clearPoint(room, room.entry, 2) || !clearPoint(room, room.exit, 2)) return false
  const nav = new Navigation(room, MECH_RADIUS)
  if (!nav.route(room.entry, room.exit)) return false
  // The jet banks above cover. Reserve an approach with an unobstructed
  // firing lane and enough surrounding airspace for a full turn.
  const lane = [-.31, -.18, 0, .18, .31].some(x => {
    const start = { x: x * room.w, z: -TURN_RADIUS }
    const end = { x: start.x, z: TURN_RADIUS }
    return coverHit(room, start, end, 1) === Infinity
  })
  if (!lane) return false
  return room.spawns.every((s, i) => {
    const radius = s.role === 'boss' ? 1.55 : 1.22
    return clearPoint(room, s.point, radius) && dist(s.point, room.entry) > 10 &&
      room.spawns.slice(0, i).every(other => dist(other.point, s.point) > 3.4) &&
      !!nav.route(room.entry, s.point) &&
      s.patrol.every((p, n) => clearPoint(room, p, radius) && !!nav.route(n ? s.patrol[n - 1] : s.point, p))
  })
}

function makeCandidate(seed: string, index: number, attempt: number, fallback: boolean, trial: boolean): Room | null {
  const rng = random(seed + '/' + index + '/' + attempt)
  const boss = !trial && index === 2
  const chosen = layouts[layoutIndex(seed, index, attempt)]
  const w = fallback ? 58 : 52 + Math.floor(rng() * 10)
  const d = fallback ? 42 : 37 + Math.floor(rng() * 7)
  const mirror = rng() < .5 ? -1 : 1
  const label = fallback ? 'Reserve Bay' : boss ? 'Furnace Core' : chosen.label
  const boxes = (fallback ? fallbackModules : boss ? furnace : chosen.modules).map(([x,z,mw,md,kind]) =>
    ({ x: mirror * (x * w + (fallback ? 0 : rng() * 1.5 - .75)), z: z * d, w: mw, d: md, kind }))
  const entry = { x: (fallback ? 0 : Math.round(rng() * 6 - 3)), z: d / 2 - (TURN_RADIUS + 2) }
  const exit = { x: (fallback ? 0 : Math.round(rng() * 10 - 5)), z: -d / 2 + 3.4 }
  const spawns: Spawn[] = []
  const room: Room = { w, d, boxes, label, entry, exit, spawns, fallback }
  const roles = boss ? ['boss', 'scout', 'scout'] as const :
    trial ? ['scout', 'warden', 'scout'] as const :
    index === 0 ? ['scout', 'scout', 'warden'] as const : ['warden', 'scout', 'warden', 'scout', 'scout'] as const
  for (const [i, role] of roles.entries()) {
    const margin = role === 'boss' ? 1.6 : 1.3
    for (let n = 0; n < 110; n++) {
      const p = fallback ? { x: [-8, 7, -21, 21, 0][i], z: [-11, -4, -2, -9, 0][i] } : {
        x: (rng() - .5) * (w - 9),
        z: -d / 2 + 5 + rng() * (i === 0 ? d * .64 : d * .72),
      }
      if (dist(p, entry) < 10.5 || dist(p, exit) < 2.8 || !clearPoint(room, p, margin) || spawns.some(s => dist(s.point, p) < 3.8)) continue
      const patrol = [p]
      for (let j = 0; j < 15 && patrol.length < 3; j++) {
        const target = offset(p, rng() * Math.PI * 2, 3.2 + rng() * 4.5)
        if (dist(target, entry) > 8 && clearPoint(room, target, margin) && coverHit(room, patrol.at(-1)!, target, margin) === Infinity) patrol.push(target)
      }
      spawns.push({ point: p, patrol, role })
      break
    }
    if (spawns.length <= i) return null
  }
  return room
}

export function generateRoom(seed: string, index: number, trial = false): Room {
  for (let attempt = 0; attempt < 12; attempt++) {
    const room = makeCandidate(seed, index, attempt, false, trial)
    if (room && validateRoom(room)) return room
  }
  const room = makeCandidate('reserve', index, 0, true, trial)
  if (!room || !validateRoom(room)) throw new Error('Invalid reserve arena')
  return room
}
