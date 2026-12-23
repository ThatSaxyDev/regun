export type V = { x: number; z: number }
export type Box = V & { w: number; d: number; kind: 'bulkhead' | 'cargo' | 'reactor' | 'rail' }
export type Role = 'scout' | 'warden' | 'boss'
export type Mode = 'mech' | 'orbit' | 'continue'
export type Spawn = { point: V; patrol: V[]; role: Role }
export type Room = { w: number; d: number; boxes: Box[]; entry: V; exit: V; label: string; spawns: Spawn[]; fallback: boolean }
export type Unit = { id: number; point: V; angle: number; speed: number; bank: number; hp: number; maxHp: number; kind: 'mech' | 'jet' | Role; hit: number; flash: number }
export type EnemyView = Unit & { visible: boolean; windup: number; aim: V | null }
export type BoltView = { point: V; previous: V; hostile: boolean; visible: boolean }
export type Frame = {
  room: Room; time: number; player: Unit; enemies: EnemyView[]; bolts: BoltView[]
  sensor: { range: number; halfAngle: number; polygon: V[] }; localRadius: number
  command: { point: V; valid: boolean } | null; path: V[]; exitOpen: boolean
  hint: V | null; detected: boolean; flightLabel: string
}
