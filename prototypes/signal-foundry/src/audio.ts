import type { Cue } from './game.ts'

const tones: Record<Cue, [OscillatorType, number, number, number, number]> = {
  move: ['triangle', 560, 740, .055, .12],
  blocked: ['square', 124, 79, .12, .07],
  fire: ['sawtooth', 122, 46, .09, .09],
  enemy: ['triangle', 210, 75, .16, .14],
  hit: ['triangle', 84, 43, .095, .16],
  kill: ['sawtooth', 76, 23, .28, .1],
  alert: ['triangle', 330, 205, .17, .11],
  reward: ['sine', 392, 780, .27, .12],
  exit: ['triangle', 347, 690, .32, .1],
}

export class Audio {
  enabled = false
  private context?: AudioContext
  private output?: GainNode
  private last = new Map<Cue, number>()

  async toggle() {
    if (this.enabled) {
      this.enabled = false
      if (this.output && this.context) this.output.gain.setTargetAtTime(0, this.context.currentTime, .015)
      return
    }
    try {
      if (!this.context) {
        this.context = new AudioContext()
        this.output = this.context.createGain()
        this.output.connect(this.context.destination)
      }
      await this.context.resume()
      this.output!.gain.setTargetAtTime(.28, this.context.currentTime, .015)
      this.enabled = this.context.state === 'running'
      if (this.enabled) this.play('move')
    } catch {
      this.enabled = false
    }
  }

  play(cue: Cue) {
    const context = this.context
    const output = this.output
    if (!this.enabled || !context || !output || document.hidden) return
    const now = context.currentTime
    if (now - (this.last.get(cue) ?? -1) < .08) return
    this.last.set(cue, now)
    const [type, from, to, duration, gain] = tones[cue]
    const voice = context.createOscillator()
    const volume = context.createGain()
    voice.type = type
    voice.frequency.setValueAtTime(from, now)
    voice.frequency.exponentialRampToValueAtTime(to, now + duration)
    volume.gain.setValueAtTime(.0001, now)
    volume.gain.exponentialRampToValueAtTime(gain, now + .009)
    volume.gain.exponentialRampToValueAtTime(.0001, now + duration)
    voice.connect(volume).connect(output)
    voice.start(now)
    voice.stop(now + duration)
    voice.onended = () => { voice.disconnect(); volume.disconnect() }
  }
}
