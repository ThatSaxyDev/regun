import type { Room, V } from './model.ts'
import { angleTo, clamp, dist, JET_SPEED, offset, TURN_RADIUS, TURN_RATE, wrap } from './rooms.ts'

type Turn = -1 | 1
export type Flight = {
  point: V
  angle: number
  phase: 'waypoint' | 'orbit' | 'continue' | 'turnaround'
  target: V | null
  sign: Turn
  left: number
  bank: number
}

const BODY = 1.25
const LOOK = .28

function arc(point: V, angle: number, rate: number, dt: number) {
  const next = angle + rate * dt
  if (Math.abs(rate) < 1e-6) return offset(point, angle, JET_SPEED * dt)
  return {
    x: point.x + JET_SPEED / rate * (Math.sin(next) - Math.sin(angle)),
    z: point.z + JET_SPEED / rate * (Math.cos(angle) - Math.cos(next)),
  }
}

const edge = (room: Room, p: V) => Math.min(room.w / 2 - Math.abs(p.x), room.d / 2 - Math.abs(p.z))

function turnClearance(room: Room, p: V, heading: number, sign: Turn, size: number) {
  const center = offset(p, heading + sign * Math.PI / 2, TURN_RADIUS)
  if (size === 2 * Math.PI) return edge(room, center) - TURN_RADIUS
  // Include arc endpoints and every coordinate extremum on the half turn.
  let best = Math.min(edge(room, p), edge(room, arc(p, heading, sign * TURN_RATE, size / TURN_RATE)))
  for (let axis = 0; axis < 4; axis++) {
    const angle = axis * Math.PI / 2
    const amount = ((sign * (angle - heading)) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI)
    if (amount < size) best = Math.min(best, edge(room, arc(p, heading, sign * TURN_RATE, amount / TURN_RATE)))
  }
  return best
}

function saferTurn(room: Room, p: V, angle: number, size: number, preferred: Turn): Turn {
  const other = preferred === 1 ? -1 : 1
  const clearance = turnClearance(room, p, angle, preferred, size)
  if (size === Math.PI * 2 && clearance >= BODY + .25) return preferred
  return clearance >= turnClearance(room, p, angle, other, size) ? preferred : other
}

export function flightCommand(room: Room, requested: V) {
  const margin = TURN_RADIUS + BODY + .65
  return {
    x: clamp(requested.x, -room.w / 2 + margin, room.w / 2 - margin),
    z: clamp(requested.z, -room.d / 2 + margin, room.d / 2 - margin),
  }
}

export function startFlight(point: V, angle: number): Flight {
  return { point, angle, phase: 'continue', target: null, left: 0, sign: 1, bank: 0 }
}

export function stepFlight(room: Room, mode: 'orbit' | 'continue', f: Flight, dt: number) {
  let rate = 0
  if (f.phase === 'turnaround') {
    rate = f.sign * Math.min(TURN_RATE, f.left / dt)
    f.left = Math.max(0, f.left - Math.abs(rate) * dt)
    if (f.left < 1e-5) f.phase = f.target ? 'waypoint' : 'continue'
  } else if (f.phase === 'orbit') {
    rate = f.sign * TURN_RATE
  } else {
    if (f.target) {
      const delta = wrap(angleTo(f.point, f.target) - f.angle)
      const distance = dist(f.point, f.target)
      const side = delta < 0 ? -1 : 1
      const center = offset(f.point, f.angle + side * Math.PI / 2, TURN_RADIUS)
      const insideTurn = dist(center, f.target) < TURN_RADIUS - .3
      if (distance < 1.05 || (insideTurn && distance < TURN_RADIUS * 1.4)) {
        f.target = null
        const sign = saferTurn(room, f.point, f.angle, 2 * Math.PI, side)
        if (mode === 'orbit' && turnClearance(room, f.point, f.angle, sign, 2 * Math.PI) >= BODY + .25) {
          f.phase = 'orbit'
          f.sign = sign
          rate = sign * TURN_RATE
        } else {
          f.phase = 'continue'
          if (mode === 'orbit') {
            // Tight arrival near the perimeter. Reacquire an interior orbit entry.
            f.target = flightCommand(room, offset(f.point, f.angle, 8))
            f.target = { x: f.target.x * .55, z: f.target.z * .55 }
            f.phase = 'waypoint'
          }
        }
      } else {
        const heading = Math.abs(delta) > Math.PI - .05 ? f.sign * Math.PI : delta
        rate = clamp(heading * 3.5, -TURN_RATE, TURN_RATE)
        if (Math.abs(heading) < Math.PI - .05 && Math.abs(heading) > .03) f.sign = heading < 0 ? -1 : 1
      }
    }

    if ((f.phase as Flight['phase']) !== 'orbit') {
      const projected = arc(f.point, f.angle, rate, LOOK)
      const projectedAngle = wrap(f.angle + rate * LOOK)
      const direction = saferTurn(room, projected, projectedAngle, Math.PI, f.sign)
      if (turnClearance(room, projected, projectedAngle, direction, Math.PI) < BODY + .3) {
        f.sign = saferTurn(room, f.point, f.angle, Math.PI, f.sign)
        f.phase = 'turnaround'
        f.left = Math.PI - TURN_RATE * dt
        rate = f.sign * TURN_RATE
      }
    }
  }
  f.point = arc(f.point, f.angle, rate, dt)
  f.angle = wrap(f.angle + rate * dt)
  f.bank += (rate / TURN_RATE - f.bank) * (1 - Math.exp(-dt * 9))
}

export function flightPreview(room: Room, mode: 'orbit' | 'continue', f: Flight) {
  const sim = { ...f }
  const points = [sim.point]
  for (let i = 0; i < 32; i++) {
    for (let sub = 0; sub < 6; sub++) stepFlight(room, mode, sim, 1 / 60)
    points.push(sim.point)
  }
  return points
}
