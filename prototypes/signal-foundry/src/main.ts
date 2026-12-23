import { Audio } from './audio.ts'
import { Game, upgrades } from './game.ts'
import type { Mode } from './model.ts'
import { TRIAL_SEED } from './rooms.ts'
import { Visual } from './visual.ts'

function element<T extends HTMLElement = HTMLElement>(id: string) {
  const el = document.getElementById(id)
  if (!el) throw new Error(`Missing interface element: ${id}`)
  return el as T
}

const viewport = element('viewport')
const overlay = element('overlay')
const overlayActions = element('overlay-actions')
const seedInput = element<HTMLInputElement>('seed-input')
const hull = element<HTMLProgressElement>('hull-bar')
const soundButton = element('sound')
const audio = new Audio()
const modes = { mech: 'Ground mech', orbit: 'Jet · Orbit', continue: 'Jet · Continue' }
const trialButtons = Object.keys(modes) as Mode[]
const freshSeed = () => crypto.getRandomValues(new Uint32Array(2)).map(x => x >>> 0).join('-')
const texts = new Map<string, string>()

function set(id: string, content: string) {
  if (texts.get(id) === content) return
  element(id).textContent = content
  texts.set(id, content)
}

function overlayButton(label: string, copy: string, go: () => void) {
  const button = document.createElement('button')
  button.type = 'button'
  const title = document.createElement('strong')
  title.textContent = label
  const detail = document.createElement('span')
  detail.textContent = copy
  button.append(title, detail)
  button.addEventListener('click', go)
  overlayActions.append(button)
}

function boot() {
  let visual: Visual
  try {
    visual = new Visual(viewport)
  } catch {
    overlay.hidden = false
    set('overlay-title', '3D arena unavailable')
    set('overlay-copy', 'Enable hardware acceleration or open a browser with WebGL 2.')
    overlayButton('Retry', 'Reload the arena', () => location.reload())
    return
  }
  const params = new URLSearchParams(location.search)
  let game = new Game(cleanSeed(params.get('seed') ?? '') || freshSeed(), 'mech', false, cue => audio.play(cue))
  let lastRoom = game.room
  let lastProgress = ''
  let pointer: number | null = null
  let pending: PointerEvent | null = null
  let previous = performance.now()
  let accumulator = 0
  const step = 1 / 60

  function cleanSeed(value: string) { return value.trim().slice(0, 40) }

  function release() {
    const id = pointer
    pointer = null
    pending = null
    if (id !== null && viewport.hasPointerCapture(id)) viewport.releasePointerCapture(id)
  }

  function start(seed: string, mode: Mode = 'mech', trial = false) {
    release()
    game = new Game(seed, mode, trial, cue => audio.play(cue))
    lastRoom = game.room
    lastProgress = ''
    visual.setRoom(game.room)
    sync()
  }

  function sync(frame = game.frame()) {
    set('room-number', `${String(game.index + 1).padStart(2, '0')} / ${String(game.roomTotal).padStart(2, '0')}`)
    set('room-name', game.room.label)
    set('hostiles', String(game.remaining).padStart(2, '0'))
    set('hull-value', `${Math.ceil(game.player.hp)}%`)
    hull.value = game.player.hp
    set('mode', modes[game.mode])
    set('signal', frame.detected ? 'Detected' : frame.hint ? 'Contact nearby' : 'Clear')
    element('signal').dataset.danger = String(frame.detected)
    set('flight', frame.flightLabel || '—')
    set('seed', game.seed)
    set('upgrade-list', game.installed.map(x => upgrades[x].title).join(' · ') || '—')
    set('hint', game.notice || (game.mode === 'mech' ? 'Tap to move. Drag to redirect.' : 'Tap a waypoint. Drag to redirect.'))
    set('objective', ({
      combat: game.index === 2 ? 'Break the furnace guardian and its escort.' : 'Sweep the room for hostile machines.',
      upgrade: 'Install an upgrade.',
      exit: game.mode === 'mech' ? 'Tap the marked exit to leave.' : 'Tap the exit to line up an extraction pass.',
      won: game.trial ? 'Field trial complete.' : 'Run complete.',
      lost: 'Chassis disabled.',
    })[game.progress])
    for (const mode of trialButtons) element(`trial-${mode}`).setAttribute('aria-pressed', String(game.trial && game.mode === mode))
    if (lastProgress === game.progress) return
    lastProgress = game.progress
    overlayActions.replaceChildren()
    overlay.hidden = true
    if (game.progress === 'upgrade') {
      release()
      set('overlay-title', 'Room secure')
      set('overlay-copy', 'Install one upgrade and restore up to 24% hull.')
      for (const choice of game.choices) {
        const upgrade = upgrades[choice]
        overlayButton(upgrade.title, upgrade.copy, () => { game.choose(choice); sync(); viewport.focus({ preventScroll: true }) })
      }
    } else if (game.progress === 'lost' || game.progress === 'won') {
      release()
      const won = game.progress === 'won'
      set('overlay-title', won ? (game.trial ? 'Trial complete' : 'Foundry secured') : 'Chassis disabled')
      set('overlay-copy', won ? `Extracted with ${Math.ceil(game.player.hp)}% hull.` : `Lost in ${game.room.label}.`)
      overlayButton(game.trial ? 'Replay trial' : 'Replay seed', game.seed, () => start(game.seed, game.mode, game.trial))
      overlayButton('New run', 'Generate a fresh deployment', () => start(freshSeed()))
    }
    if (overlayActions.childElementCount) {
      overlay.hidden = false
      overlayActions.querySelector('button')?.focus({ preventScroll: true })
    }
  }

  viewport.tabIndex = 0
  viewport.addEventListener('pointerdown', event => {
    if (pointer !== null || event.button !== 0 || !overlay.hidden) return
    event.preventDefault()
    pointer = event.pointerId
    viewport.setPointerCapture(pointer)
    game.aim(visual.point(event.clientX, event.clientY))
  })
  viewport.addEventListener('pointermove', event => {
    if (event.pointerId === pointer) pending = event
  })
  viewport.addEventListener('pointerup', event => {
    if (event.pointerId !== pointer) return
    if (pending) game.aim(visual.point(pending.clientX, pending.clientY), true)
    release()
  })
  viewport.addEventListener('pointercancel', event => { if (event.pointerId === pointer) release() })
  viewport.addEventListener('lostpointercapture', event => { if (event.pointerId === pointer) release() })
  viewport.addEventListener('contextmenu', event => event.preventDefault())
  addEventListener('blur', release)
  document.addEventListener('visibilitychange', () => {
    release()
    accumulator = 0
    previous = performance.now()
  })

  element('seed-form').addEventListener('submit', event => {
    event.preventDefault()
    const seed = cleanSeed(seedInput.value)
    if (seed) start(seed)
  })
  element('restart').addEventListener('click', () => start(game.seed, game.mode, game.trial))
  element('new-run').addEventListener('click', () => start(freshSeed()))
  for (const mode of trialButtons) element(`trial-${mode}`).addEventListener('click', () => start(TRIAL_SEED, mode, true))
  soundButton.addEventListener('click', async () => {
    await audio.toggle()
    soundButton.textContent = audio.enabled ? 'Sound on' : 'Sound off'
    soundButton.setAttribute('aria-pressed', String(audio.enabled))
  })
  soundButton.setAttribute('aria-pressed', 'false')

  if (import.meta.env.DEV && params.get('probe') === '1') {
    Object.assign(window, { signalProbe: { get game() { return game }, visual } })
  }

  function loop(now: number) {
    requestAnimationFrame(loop)
    if (document.hidden) return
    accumulator += Math.min(.15, (now - previous) / 1000)
    previous = now
    if (pending) {
      game.aim(visual.point(pending.clientX, pending.clientY), true)
      pending = null
    }
    while (accumulator >= step) {
      game.step(step)
      accumulator -= step
    }
    if (lastRoom !== game.room) {
      release()
      lastRoom = game.room
      visual.setRoom(game.room)
    }
    const frame = game.frame()
    visual.render(frame)
    sync(frame)
  }

  visual.setRoom(game.room)
  sync()
  requestAnimationFrame(loop)
}

boot()
