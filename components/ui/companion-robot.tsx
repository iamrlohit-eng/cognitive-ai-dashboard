'use client'

/**
 * CompanionRobot: a white 3D home robot on two wheels, rendered with React Three Fiber in a transparent 4:5 canvas.
 * It sways, blinks, waves and follows the pointer with its head; its visor lifts (on hover, click/tap, Enter/Space,
 * scroll, or the `open` prop) to reveal an inner screen where a logo and your title draw themselves.
 */

import { Component, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ComponentPropsWithoutRef, KeyboardEvent, MouseEvent, ReactNode, RefObject } from 'react'

import { Canvas, useFrame, useThree } from '@react-three/fiber'
import type { ThreeEvent } from '@react-three/fiber'
import { ContactShadows, Environment, Lightformer, RoundedBox } from '@react-three/drei'
import {
  CanvasTexture,
  CatmullRomCurve3,
  ExtrudeGeometry,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Shape,
  SRGBColorSpace,
  TubeGeometry,
  Vector3
} from 'three'
import type { Group, Mesh, PointLight } from 'three'

export type CompanionRobotOpenOn = 'hover' | 'scroll' | 'none'

export interface CompanionRobotFont {
  fontFamily?: string
  fontWeight?: number
}

export interface CompanionRobotProps extends Omit<ComponentPropsWithoutRef<'div'>, 'color' | 'children'> {
  shellColor?: string
  metalColor?: string
  rubberColor?: string
  glassColor?: string
  ledColor?: string
  screenColor?: string
  screenTitle?: string
  screenTagline?: string
  titleFont?: CompanionRobotFont
  taglineFont?: CompanionRobotFont
  openOn?: CompanionRobotOpenOn
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  size?: number
  turn?: number
  followPointer?: boolean
  headFollow?: number
  waveEvery?: number
  blinkEvery?: number
  pulseSeconds?: number
  breathing?: number
  ledGlow?: number
  openSpeed?: number
  waveSpeed?: number
  reducedMotion?: boolean
  label?: string
}

interface LiveState {
  pointerX: number
  pointerY: number
  hovered: boolean
  pinned: boolean
  scroll: number
  settings: {
    openOn: CompanionRobotOpenOn
    turn: number
    headFollow: number
    waveEvery: number
    blinkEvery: number
    pulseSeconds: number
    breathing: number
    ledGlow: number
    openSpeed: number
    waveSpeed: number
    animate: boolean
  }
}

interface ArmParts {
  shoulder: Group | null
  elbow: Group | null
  fingers: (Group | null)[]
}

interface ScreenSettings {
  title: string
  tagline: string
  color: string
  background: string
  titleFace: string
  taglineFace: string
}

interface ResolvedColors {
  shell: string
  metal: string
  rubber: string
  glass: string
  led: string
  screen: string
}

interface ThemeValues {
  colors: ResolvedColors
  titleFamily: string
  taglineFamily: string
}

const DEFAULT_COLORS: ResolvedColors = {
  shell: '#f4f4f1',
  metal: '#2b2c30',
  rubber: '#151516',
  glass: '#060608',
  led: '#ff8a1f',
  screen: '#050506'
}

const FALLBACK_SANS = 'system-ui, sans-serif'
const FALLBACK_MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace'

const DEG = Math.PI / 180
const MAX_PIXEL_RATIO = 1.5

const FOV = 30
const CAM_Z = 10.5
const CAM_Y = -0.35

const VIEW = { w: 3, h: 3.8 }
const OPEN_DROP = 0.5
const TURN_EASE = 5
const TURN_END = 0.62

const HEAD = { w: 1.8, h: 0.9, d: 0.45 }
const NECK_TOP = 1.62
const BODY_Y = 0.95
const WHEEL = { r: 0.42, x: 0.62 }
const ROBOT_HEIGHT = NECK_TOP + HEAD.h

const WAVE = { length: 2.6, ramp: 0.45, lift: 1.7, swing: 0.4, speed: 8 }
const REACH = { length: 2.2, ramp: 0.5, forward: 0.55, bend: 0.5 }

const GLASS_BEND = 0.025
const GLASS_FRONT = 0.086

const MARK = {
  size: 36,
  radius: 9,
  eye: { w: 5, h: 13, r: 2.5, xs: [11, 20], y: 9 },
  bar: { w: 2.6, h: 2, xs: [13, 16.7, 20.4], y: 26 }
}

const SCREEN_LOOP = 6.5

const SCREEN_TIMELINE = {
  outline: [0, 0.9],
  fill: [0.6, 1.1],
  eyes: [1, 1.5],
  bar: [1.4, 1.8],
  word: [1.8, 3],
  tag: [2.9, 3.3],
  blink: [4.2, 4.45],
  out: [6, 6.5]
} as const

const SCREEN_FINAL_FRAME = 3.9
const ROOT_CLASS = 'companion-robot'

const ROBOT_CSS = `
[data-slot="companion-robot"] .${ROOT_CLASS}__stage {
  position: absolute;
  inset: 0;
  animation: companion-robot-enter 0.6s ease-out both;
}
[data-slot="companion-robot"][data-reduced-motion="true"] .${ROOT_CLASS}__stage {
  animation: none;
}
[data-slot="companion-robot"]:focus-visible {
  outline: 2px solid var(--color-ring, currentColor);
  outline-offset: 4px;
}
@keyframes companion-robot-enter {
  from { opacity: 0; }
  to { opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  [data-slot="companion-robot"] .${ROOT_CLASS}__stage { animation: none; }
}
`

const cx = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(' ')

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const clamp01 = (t: number) => Math.min(1, Math.max(0, t))
const smooth = (t: number) => t * t * (3 - 2 * t)
const easeOut = (t: number) => 1 - Math.pow(1 - clamp01(t), 3)
const span = (t: number, a: number, b: number) => easeOut((t - a) / (b - a))

const envelope = (t: number, ramp: number, length: number) => smooth(clamp01(Math.min(t / ramp, (length - t) / ramp)))
const glassFrontAt = (x: number) => GLASS_FRONT - x * x * GLASS_BEND
const onGlass = (x: number) => glassFrontAt(x) + 0.003

const subscribeReducedMotion = (onChange: () => void) => {
  const list = window.matchMedia('(prefers-reduced-motion: reduce)')
  list.addEventListener('change', onChange)
  return () => list.removeEventListener('change', onChange)
}

const getReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

const subscribeVisibility = (onChange: () => void) => {
  document.addEventListener('visibilitychange', onChange)
  return () => document.removeEventListener('visibilitychange', onChange)
}

const getFalse = () => false
const getTrue = () => true
const getTabVisible = () => !document.hidden

let probeCanvas: HTMLCanvasElement | null = null

const resolveColor = (el: HTMLElement, value: string, fallback: string): string => {
  if (/^#[0-9a-f]{6}$/i.test(value)) return value

  const probe = document.createElement('span')
  probe.style.display = 'none'
  probe.style.color = value
  el.appendChild(probe)

  const computed = probe.style.color ? getComputedStyle(probe).color : ''
  probe.remove()

  if (!computed) return fallback

  probeCanvas ??= document.createElement('canvas')
  probeCanvas.width = 1
  probeCanvas.height = 1

  const ctx = probeCanvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return fallback
  ctx.clearRect(0, 0, 1, 1)
  ctx.fillStyle = computed
  ctx.fillRect(0, 0, 1, 1)

  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
  return `#${[r, g, b].map(n => n.toString(16).padStart(2, '0')).join('')}`
}

class SceneBoundary extends Component<{ children: ReactNode; fallback?: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError = () => ({ failed: true })
  render = () => (this.state.failed ? (this.props.fallback ?? null) : this.props.children)
}

const roundedRect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.arcTo(x + w, y, x + w, y + r, r)
  ctx.lineTo(x + w, y + h - r)
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r)
  ctx.lineTo(x + r, y + h)
  ctx.arcTo(x, y + h, x, y + h - r, r)
  ctx.lineTo(x, y + r)
  ctx.arcTo(x, y, x + r, y, r)
  ctx.closePath()
}

const createLogoScreen = () => {
  const W = 1024
  const H = 436
  const canvas = document.createElement('canvas')

  canvas.width = W
  canvas.height = H

  const ctx = canvas.getContext('2d')
  const texture = new CanvasTexture(canvas)

  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4

  const WORD_MAX = 470

  let settings: ScreenSettings = {
    title: '',
    tagline: '',
    color: '#ffffff',
    background: '#050506',
    titleFace: `800 {size}px ${FALLBACK_SANS}`,
    taglineFace: `500 28px ${FALLBACK_MONO}`
  }

  let glow = ['rgba(255,255,255,0.2)', 'rgba(255,255,255,0)']
  let word = { size: 120, width: 0 }

  const setWordFont = (size: number) => {
    if (!ctx) return
    ctx.font = settings.titleFace.replace('{size}', String(size))
    ctx.fontStretch = 'expanded'
  }

  const measure = () => {
    if (!ctx) return
    setWordFont(120)

    const w = ctx.measureText(settings.title).width || 1
    const size = Math.min(120, (120 * WORD_MAX) / w)

    setWordFont(size)
    word = { size, width: settings.title ? ctx.measureText(settings.title).width : 0 }
  }

  const readGlow = () => {
    const hex = /^#[0-9a-f]{6}$/i.test(settings.color) ? settings.color : '#ffffff'
    const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(',')
    glow = [`rgba(${rgb},0.2)`, `rgba(${rgb},0)`]
  }

  const configure = (next: ScreenSettings, onReady: () => void) => {
    settings = next
    readGlow()
    measure()

    const fonts = typeof document !== 'undefined' ? document.fonts : undefined
    if (!fonts) return
    Promise.all([fonts.load(settings.titleFace.replace('{size}', '120')), fonts.load(settings.taglineFace)])
      .then(() => {
        measure()
        onReady()
      })
      .catch(() => {})
  }

  const drawMark = (
    left: number,
    top: number,
    size: number,
    outline: number,
    fill: number,
    eyes: number,
    bar: number,
    blink: number
  ) => {
    if (!ctx) return

    const k = size / MARK.size
    const r = MARK.radius * k
    const perimeter = 4 * size - 8 * r + 2 * Math.PI * r

    roundedRect(ctx, left, top, size, size, r)
    ctx.fillStyle = `rgba(255,255,255,${0.04 * fill})`
    ctx.fill()
    ctx.lineWidth = 2.5 * k
    ctx.strokeStyle = settings.color
    ctx.setLineDash([perimeter * outline, perimeter])
    ctx.stroke()
    ctx.setLineDash([])

    ctx.fillStyle = settings.color

    const eyeH = MARK.eye.h * k * eyes * blink

    for (const x of MARK.eye.xs) {
      if (eyeH < 0.5) continue
      roundedRect(
        ctx,
        left + x * k,
        top + (MARK.eye.y + MARK.eye.h / 2) * k - eyeH / 2,
        MARK.eye.w * k,
        eyeH,
        Math.min(MARK.eye.r * k, eyeH / 2)
      )
      ctx.fill()
    }

    const base = ctx.globalAlpha

    MARK.bar.xs.forEach((x, i) => {
      ctx.globalAlpha = base * Math.min(1, Math.max(0, bar * 3 - i))
      ctx.fillRect(left + x * k, top + MARK.bar.y * k, MARK.bar.w * k, MARK.bar.h * k)
    })
    ctx.globalAlpha = base
  }

  const draw = (time: number) => {
    if (!ctx) return

    const t = time % SCREEN_LOOP
    const fade = 1 - span(t, SCREEN_TIMELINE.out[0], SCREEN_TIMELINE.out[1])

    ctx.globalAlpha = 1
    ctx.fillStyle = settings.background
    ctx.fillRect(0, 0, W, H)

    const gradient = ctx.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, 420)
    gradient.addColorStop(0, glow[0])
    gradient.addColorStop(1, glow[1])
    ctx.globalAlpha = fade
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, W, H)

    const markSize = 220
    const gap = word.width ? 56 : 0
    const markLeft = (W - (markSize + gap + word.width)) / 2

    const blinkT = (t - SCREEN_TIMELINE.blink[0]) / (SCREEN_TIMELINE.blink[1] - SCREEN_TIMELINE.blink[0])
    const blink = blinkT > 0 && blinkT < 1 ? Math.max(0.08, Math.abs(blinkT - 0.5) * 2) : 1

    drawMark(
      markLeft,
      H / 2 - markSize / 2,
      markSize,
      span(t, SCREEN_TIMELINE.outline[0], SCREEN_TIMELINE.outline[1]),
      span(t, SCREEN_TIMELINE.fill[0], SCREEN_TIMELINE.fill[1]),
      span(t, SCREEN_TIMELINE.eyes[0], SCREEN_TIMELINE.eyes[1]),
      span(t, SCREEN_TIMELINE.bar[0], SCREEN_TIMELINE.bar[1]),
      blink
    )

    if (word.width) {
      const left = markLeft + markSize + gap
      const baseline = H / 2 + word.size * 0.18
      const reveal = span(t, SCREEN_TIMELINE.word[0], SCREEN_TIMELINE.word[1])
      const edge = left + word.width * reveal

      ctx.save()
      ctx.beginPath()
      ctx.rect(left - 4, 0, edge - left + 4, H)
      ctx.clip()
      setWordFont(word.size)
      ctx.textBaseline = 'alphabetic'
      ctx.fillStyle = settings.color
      ctx.fillText(settings.title, left, baseline)
      ctx.restore()

      if (reveal > 0 && reveal < 1) {
        ctx.fillStyle = '#fff4e6'
        ctx.fillRect(edge - 2, baseline - word.size * 0.8, 4, word.size * 0.9)
      }

      if (settings.tagline) {
        ctx.globalAlpha = fade * span(t, SCREEN_TIMELINE.tag[0], SCREEN_TIMELINE.tag[1])
        ctx.font = settings.taglineFace
        ctx.fontStretch = 'normal'
        ctx.textBaseline = 'top'
        ctx.letterSpacing = '14px'
        ctx.fillStyle = settings.color
        ctx.fillText(settings.tagline, left + 4, baseline + 26)
        ctx.letterSpacing = '0px'
      }
    }

    ctx.globalAlpha = 0.07
    ctx.fillStyle = '#000'
    for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 2)
    ctx.globalAlpha = 1

    texture.needsUpdate = true
  }

  return { texture, configure, draw, dispose: () => texture.dispose() }
}

const torsoGeometry = () => {
  const s = new Shape()
  const bottom = 0.43
  const top = 0.36
  const h = 0.43
  const r = 0.14

  s.moveTo(-bottom + r, -h)
  s.lineTo(bottom - r, -h)
  s.quadraticCurveTo(bottom, -h, bottom - 0.01, -h + r)
  s.lineTo(top + 0.01, h - r)
  s.quadraticCurveTo(top, h, top - r, h)
  s.lineTo(-top + r, h)
  s.quadraticCurveTo(-top, h, -top - 0.01, h - r)
  s.lineTo(-bottom + 0.01, -h + r)
  s.quadraticCurveTo(-bottom, -h, -bottom + r, -h)

  const g = new ExtrudeGeometry(s, {
    depth: 0.5,
    bevelEnabled: true,
    bevelThickness: 0.1,
    bevelSize: 0.08,
    bevelSegments: 8,
    curveSegments: 16
  })

  g.center()
  return g
}

const glassGeometry = () => {
  const w = 0.73
  const h = 0.33
  const r = 0.13
  const s = new Shape()

  s.moveTo(-w + r, -h)
  s.lineTo(w - r, -h)
  s.quadraticCurveTo(w, -h, w, -h + r)
  s.lineTo(w, h - r)
  s.quadraticCurveTo(w, h, w - r, h)
  s.lineTo(-w + r, h)
  s.quadraticCurveTo(-w, h, -w, h - r)
  s.lineTo(-w, -h + r)
  s.quadraticCurveTo(-w, -h, -w + r, -h)

  const g = new ExtrudeGeometry(new Shape(s.getSpacedPoints(180)), {
    depth: 0.012,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 3,
    curveSegments: 16
  })

  g.center()

  const pos = g.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    pos.setZ(i, pos.getZ(i) - x * x * GLASS_BEND)
  }

  g.computeBoundingBox()
  g.translate(0, 0, -(g.boundingBox?.max.z ?? 0))
  g.computeVertexNormals()

  return g
}

const cable = (points: [number, number, number][]) =>
  new TubeGeometry(new CatmullRomCurve3(points.map(p => new Vector3(...p))), 24, 0.012, 8, false)

const makeMaterials = () => {
  const led = new MeshStandardMaterial({ color: '#000000', emissiveIntensity: 1, toneMapped: false })

  return {
    shell: new MeshPhysicalMaterial({ roughness: 0.25, metalness: 0.05, clearcoat: 0.6, clearcoatRoughness: 0.2 }),
    matte: new MeshPhysicalMaterial({ roughness: 0.42, metalness: 0.05, sheen: 0.3 }),
    metal: new MeshStandardMaterial({ roughness: 0.32, metalness: 0.9 }),
    rubber: new MeshStandardMaterial({ roughness: 0.9, metalness: 0 }),
    glass: new MeshPhysicalMaterial({
      roughness: 0.08,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      envMapIntensity: 0.35
    }),
    seam: new MeshStandardMaterial({ color: '#1b1b1d', roughness: 0.6 }),
    lensGlint: new MeshBasicMaterial({ color: '#ffffff' }),
    led,
    eye: led.clone()
  }
}

type Materials = ReturnType<typeof makeMaterials>

const Arm = ({ side, mat, partsRef }: { side: 1 | -1; mat: Materials; partsRef: RefObject<ArmParts> }) => (
  <group position={[side * 0.5, 1.3, 0.02]}>
    <mesh rotation-z={Math.PI / 2} material={mat.metal}>
      <cylinderGeometry args={[0.1, 0.1, 0.09, 32]} />
    </mesh>
    <mesh position={[side * 0.05, 0, 0]} rotation-z={Math.PI / 2} material={mat.shell}>
      <cylinderGeometry args={[0.075, 0.075, 0.02, 32]} />
    </mesh>

    <group
      ref={el => {
        partsRef.current.shoulder = el
      }}
    >
      <group position={[side * 0.02, 0, 0]}>
        <RoundedBox
          args={[0.13, 0.3, 0.15]}
          radius={0.05}
          smoothness={4}
          position={[0, -0.19, 0]}
          material={mat.shell}
        />

        <group
          ref={el => {
            partsRef.current.elbow = el
          }}
          position={[0, -0.36, 0]}
          rotation-x={-0.95}
        >
          <mesh rotation-z={Math.PI / 2} material={mat.metal}>
            <cylinderGeometry args={[0.062, 0.062, 0.15, 24]} />
          </mesh>

          <RoundedBox
            args={[0.12, 0.26, 0.14]}
            radius={0.045}
            smoothness={4}
            position={[0, -0.16, 0]}
            material={mat.shell}
          />
          <mesh position={[0, -0.31, 0]} material={mat.metal}>
            <cylinderGeometry args={[0.045, 0.05, 0.05, 20]} />
          </mesh>

          <group position={[0, -0.34, 0]}>
            {[0, 1, 2].map(k => (
              <group key={k} rotation-y={(k * Math.PI * 2) / 3}>
                <group
                  ref={el => {
                    partsRef.current.fingers[k] = el
                  }}
                  position={[0, 0, 0.022]}
                  rotation-x={0.35}
                >
                  <mesh position={[0, -0.045, 0.012]} material={mat.metal}>
                    <boxGeometry args={[0.026, 0.09, 0.028]} />
                  </mesh>
                </group>
              </group>
            ))}
          </group>
        </group>
      </group>
    </group>
  </group>
)

const Wheel = ({ side, mat, spin }: { side: 1 | -1; mat: Materials; spin: (g: Group | null) => void }) => (
  <group position={[side * WHEEL.x, WHEEL.r, 0]}>
    <group ref={spin}>
      <mesh rotation-y={Math.PI / 2} material={mat.rubber}>
        <torusGeometry args={[0.33, 0.09, 20, 64]} />
      </mesh>
      <mesh rotation-z={Math.PI / 2} material={mat.rubber}>
        <cylinderGeometry args={[0.3, 0.3, 0.16, 48]} />
      </mesh>
      <mesh position={[side * 0.08, 0, 0]} rotation-z={Math.PI / 2} material={mat.shell}>
        <cylinderGeometry args={[0.27, 0.27, 0.05, 48]} />
      </mesh>
      {[0, 1, 2].map(k => (
        <mesh key={k} position={[side * 0.108, 0, 0]} rotation-x={(k * Math.PI) / 3} material={mat.metal}>
          <boxGeometry args={[0.006, 0.36, 0.03]} />
        </mesh>
      ))}
    </group>
    <mesh position={[side * 0.1, 0, 0]} rotation-y={Math.PI / 2} material={mat.led}>
      <torusGeometry args={[0.3, 0.012, 10, 64]} />
    </mesh>
    <mesh position={[side * 0.115, 0, 0]} rotation-z={Math.PI / 2} material={mat.metal}>
      <cylinderGeometry args={[0.07, 0.07, 0.03, 24]} />
    </mesh>
  </group>
)

const Sensor = ({ side, mat }: { side: 1 | -1; mat: Materials }) => (
  <group position={[side * (HEAD.w / 2), 0, -0.055]}>
    <mesh position={[side * 0.035, 0, 0]} rotation-z={Math.PI / 2} material={mat.shell}>
      <cylinderGeometry args={[0.19, 0.19, 0.07, 48]} />
    </mesh>
    <mesh position={[side * 0.07, 0, 0]} rotation-y={Math.PI / 2} material={mat.metal}>
      <torusGeometry args={[0.19, 0.03, 16, 64]} />
    </mesh>
    <mesh position={[side * 0.072, 0, 0]} rotation-y={Math.PI / 2} material={mat.led}>
      <torusGeometry args={[0.13, 0.01, 10, 48]} />
    </mesh>
    <mesh position={[side * 0.075, 0, 0]} rotation-z={Math.PI / 2} material={mat.glass}>
      <cylinderGeometry args={[0.065, 0.065, 0.02, 32]} />
    </mesh>
    <mesh position={[side * 0.088, 0.018, 0.018]} material={mat.lensGlint}>
      <sphereGeometry args={[0.012, 10, 10]} />
    </mesh>
  </group>
)

interface RobotProps {
  liveRef: RefObject<LiveState>
  colors: ResolvedColors
  screenSettings: ScreenSettings
}

const Robot = ({ liveRef, colors, screenSettings }: RobotProps) => {
  const [mat] = useState(makeMaterials)
  const [screen] = useState(createLogoScreen)
  const [torso] = useState(torsoGeometry)
  const [glass] = useState(glassGeometry)

  const [cables] = useState(() => [
    cable([
      [-0.09, 0, -0.12],
      [-0.2, 0.06, -0.2],
      [-0.13, 0.15, -0.14]
    ]),
    cable([
      [0.09, 0, -0.12],
      [0.2, 0.06, -0.2],
      [0.13, 0.15, -0.14]
    ])
  ])

  const rig = useRef<Group>(null)
  const root = useRef<Group>(null)
  const body = useRef<Group>(null)
  const head = useRef<Group>(null)
  const faceplate = useRef<Group>(null)
  const eyes = useRef<Group>(null)
  const leds = useRef<Mesh>(null)
  const eyeMesh = useRef<Mesh>(null)
  const screenLight = useRef<PointLight>(null)
  const leftArm = useRef<ArmParts>({ shoulder: null, elbow: null, fingers: [] })
  const rightArm = useRef<ArmParts>({ shoulder: null, elbow: null, fingers: [] })
  const wheels = useRef<(Group | null)[]>([])
  const screenClock = useRef(-1)
  const screenDrawn = useRef(false)
  const idle = useRef(0)
  const gaze = useRef({ x: 0, y: 0 })
  const open = useRef(0)
  const yaw = useRef<number | null>(null)

  const invalidate = useThree(state => state.invalidate)

  useEffect(() => {
    mat.shell.color.set(colors.shell)
    mat.matte.color.set(colors.shell)
    mat.metal.color.set(colors.metal)
    mat.rubber.color.set(colors.rubber)
    mat.glass.color.set(colors.glass)
    mat.led.emissive.set(colors.led)
    mat.eye.emissive.set(colors.led)
    invalidate()
  }, [mat, colors, invalidate])

  useEffect(() => {
    const redraw = () => {
      screenDrawn.current = false
      invalidate()
    }

    screen.configure(screenSettings, redraw)
    redraw()
  }, [screen, screenSettings, invalidate])

  useEffect(
    () => () => {
      screen.dispose()
      torso.dispose()
      glass.dispose()
      cables.forEach(g => g.dispose())
      Object.values(mat).forEach(material => material.dispose())
    },
    [screen, torso, glass, cables, mat]
  )

  useFrame((state, rawDelta) => {
    const live = liveRef.current
    const s = live.settings
    const delta = Math.min(rawDelta, 1 / 20)
    const animate = s.animate
    const restYaw = s.turn * DEG

    if (animate) idle.current += delta

    const t = idle.current
    const pulse = animate ? 0.5 + 0.5 * Math.sin((t / Math.max(0.1, s.pulseSeconds)) * Math.PI * 2) : 1

    let openTarget = live.pinned ? 1 : 0
    let spin = 0

    if (s.openOn === 'hover') {
      openTarget = live.hovered || live.pinned ? 1 : 0
    } else if (s.openOn === 'scroll') {
      spin = smooth(clamp01(live.scroll / TURN_END))
      openTarget = smooth(clamp01((live.scroll - TURN_END) / (1 - TURN_END)))
    }

    open.current =
      !animate || s.openOn === 'scroll'
        ? openTarget
        : open.current + (openTarget - open.current) * (1 - Math.exp(-delta / Math.max(0.05, s.openSpeed)))

    const c = open.current
    const targetYaw = restYaw * (1 - c) + spin * Math.PI * 2

    yaw.current =
      yaw.current === null || !animate ? targetYaw : lerp(yaw.current, targetYaw, 1 - Math.exp(-delta * TURN_EASE))

    if (root.current) root.current.rotation.y = yaw.current

    const visH = 2 * CAM_Z * Math.tan((FOV / 2) * DEG)
    const visW = (visH * state.size.width) / state.size.height
    const scale = Math.min(visW / VIEW.w, visH / VIEW.h)

    if (rig.current) {
      rig.current.scale.setScalar(scale)
      rig.current.position.y = (-ROBOT_HEIGHT / 2 - c * OPEN_DROP) * scale
    }

    gaze.current.x = lerp(gaze.current.x, animate ? live.pointerX : 0, 0.06)
    gaze.current.y = lerp(gaze.current.y, animate ? live.pointerY : 0, 0.06)

    const follow = s.headFollow * DEG

    if (head.current) {
      head.current.rotation.y = gaze.current.x * follow + Math.sin(t * 0.45) * 0.06
      head.current.rotation.x = -gaze.current.y * follow * 0.4 + Math.sin(t * 0.7) * 0.015
    }

    if (body.current) body.current.scale.y = 1 + Math.sin(t * 1.6) * (s.breathing / 100)

    if (faceplate.current) {
      faceplate.current.rotation.x = -c * 0.35
      faceplate.current.position.y = 0.4 + c * 0.78
      faceplate.current.position.z = 0.115 + c * 0.16
    }

    const closed = 1 - clamp01(c * 3)
    const since = s.waveEvery > 0 && animate ? (t - 1.2) % s.waveEvery : -1
    const wave = (since >= 0 && since < WAVE.length ? envelope(since, WAVE.ramp, WAVE.length) : 0) * closed
    const reachAt = s.waveEvery > 0 && animate ? (t - 1.2 - s.waveEvery / 2) % s.waveEvery : -1
    const reach = (reachAt >= 0 && reachAt < REACH.length ? envelope(reachAt, REACH.ramp, REACH.length) : 0) * closed

    const pose = (arm: ArmParts, side: 1 | -1, w: number, r: number, balance: number) => {
      const sway = animate
        ? side > 0
          ? Math.sin(t * 0.9) * 0.09
          : Math.sin(t * 0.73 + 1.9) * 0.11 + Math.sin(t * 1.7) * 0.025
        : 0

      if (arm.shoulder) {
        arm.shoulder.rotation.x = sway - c * 0.55 - r * REACH.forward - balance * 0.2
        arm.shoulder.rotation.z = side * (0.08 + w * WAVE.lift + balance * 0.18)
      }

      if (arm.elbow) {
        arm.elbow.rotation.x = lerp(-0.95 - c * 0.35 - r * REACH.bend, -0.25, w)
        arm.elbow.rotation.z = side * w * Math.sin(t * WAVE.speed * (s.waveSpeed / 100)) * WAVE.swing
      }

      const grip =
        lerp(0.35, 0.85, Math.max(w, r, c * 0.6)) + (animate ? Math.sin(t * (side > 0 ? 1.3 : 1.05) + side) * 0.06 : 0)

      for (const f of arm.fingers) if (f) f.rotation.x = grip
    }

    pose(leftArm.current, -1, 0, reach, wave)
    pose(rightArm.current, 1, wave, 0, 0)

    if (c < 0.1) {
      screenClock.current = -1
      screenDrawn.current = false
    } else if (c > 0.35 && screenClock.current < 0) {
      screenClock.current = 0
    }

    if (screenClock.current >= 0) {
      if (animate) {
        screenClock.current += delta
        screen.draw(screenClock.current)
      } else if (!screenDrawn.current) {
        screen.draw(SCREEN_FINAL_FRAME)
        screenDrawn.current = true
      }
    }

    for (const w of wheels.current) if (w) w.rotation.x = (yaw.current - restYaw) * 1.5

    if (eyes.current) {
      const b = animate && s.blinkEvery > 0 ? t % s.blinkEvery : 1
      eyes.current.scale.y = b < 0.16 ? Math.max(0.12, Math.abs(b - 0.08) / 0.08) : 1
    }

    const glow = Math.max(0, s.ledGlow) / 100

    if (leds.current) (leds.current.material as MeshStandardMaterial).emissiveIntensity = (0.55 + pulse * 0.45) * glow
    if (eyeMesh.current)
      (eyeMesh.current.material as MeshStandardMaterial).emissiveIntensity = (0.85 + pulse * 0.15) * glow
    if (screenLight.current) screenLight.current.intensity = c * (2.5 + pulse) * glow
  })

  const handleOver = (event: ThreeEvent<PointerEvent>) => {
    if (event.pointerType === 'touch') return
    liveRef.current.hovered = true
    invalidate()
  }

  const handleOut = () => {
    liveRef.current.hovered = false
    invalidate()
  }

  return (
    <group ref={rig}>
      <group ref={root} onPointerOver={handleOver} onPointerOut={handleOut}>
        <group>
          {([-1, 1] as const).map((side, i) => (
            <Wheel
              key={side}
              side={side}
              mat={mat}
              spin={g => {
                wheels.current[i] = g
              }}
            />
          ))}
          <mesh position={[0, WHEEL.r, 0]} rotation-z={Math.PI / 2} material={mat.metal}>
            <cylinderGeometry args={[0.06, 0.06, WHEEL.x * 2, 16]} />
          </mesh>
        </group>

        <group ref={body} position={[0, BODY_Y, 0]}>
          <mesh geometry={torso} material={mat.matte} />
          <mesh position={[0, -0.1, 0.351]} material={mat.seam}>
            <boxGeometry args={[0.82, 0.006, 0.004]} />
          </mesh>
          <mesh position={[0, -0.1, -0.351]} material={mat.seam}>
            <boxGeometry args={[0.82, 0.006, 0.004]} />
          </mesh>
          {([-1, 1] as const).map(side => (
            <mesh key={side} position={[side * 0.486, -0.1, 0]} material={mat.seam}>
              <boxGeometry args={[0.004, 0.006, 0.56]} />
            </mesh>
          ))}
          <mesh ref={leds} position={[0, 0.22, 0.352]} material={mat.led}>
            <boxGeometry args={[0.24, 0.03, 0.012]} />
          </mesh>
          <pointLight position={[0, 0.22, 0.5]} color={colors.led} intensity={0.6} distance={1.2} decay={2} />
        </group>

        <Arm side={-1} mat={mat} partsRef={leftArm} />
        <Arm side={1} mat={mat} partsRef={rightArm} />

        <group position={[0, BODY_Y + 0.51, 0]}>
          <mesh position={[0, 0.02, 0]} material={mat.metal}>
            <cylinderGeometry args={[0.16, 0.17, 0.05, 40]} />
          </mesh>
          <mesh position={[0, 0.1, 0]} material={mat.metal}>
            <cylinderGeometry args={[0.1, 0.1, 0.14, 32]} />
          </mesh>
          <mesh position={[0, 0.1, 0]} rotation-x={Math.PI / 2} material={mat.seam}>
            <torusGeometry args={[0.104, 0.008, 8, 40]} />
          </mesh>
          {cables.map((g, i) => (
            <mesh key={i} geometry={g} material={mat.rubber} />
          ))}
        </group>

        <group ref={head} position={[0, NECK_TOP, 0]}>
          <group position={[0, HEAD.h / 2, 0]}>
            <RoundedBox
              args={[HEAD.w, HEAD.h, 0.34]}
              radius={0.16}
              smoothness={6}
              position={[0, 0, -0.055]}
              material={mat.shell}
            />

            <mesh position={[0, 0, 0.114]} material={mat.metal}>
              <boxGeometry args={[1.56, 0.7, 0.01]} />
            </mesh>
            <mesh position={[0, 0, 0.12]}>
              <planeGeometry args={[1.5, 0.64]} />
              <meshBasicMaterial map={screen.texture} toneMapped={false} />
            </mesh>
            <pointLight
              ref={screenLight}
              position={[0, 0, 0.45]}
              color={colors.led}
              distance={1.8}
              decay={2}
              intensity={0}
            />

            <Sensor side={-1} mat={mat} />
            <Sensor side={1} mat={mat} />

            <group ref={faceplate} position={[0, 0.4, 0.115]}>
              <group position={[0, -0.4, 0.07]}>
                <RoundedBox args={[1.7, 0.8, 0.14]} radius={0.06} smoothness={4} material={mat.shell} />
                <mesh geometry={glass} position={[0, 0, GLASS_FRONT]} material={mat.glass} />
                <group ref={eyes}>
                  {[-0.2, 0.2].map(x => (
                    <mesh
                      key={x}
                      ref={x > 0 ? eyeMesh : undefined}
                      position={[x, 0.04, onGlass(x)]}
                      scale={[1, 1, 0.15]}
                      material={mat.eye}
                    >
                      <capsuleGeometry args={[0.038, 0.15, 6, 16]} />
                    </mesh>
                  ))}
                  {[-0.06, 0, 0.06].map(x => (
                    <mesh key={x} position={[x, -0.19, onGlass(x)]} material={x === 0 ? mat.eye : mat.led}>
                      <boxGeometry args={[0.04, 0.012, 0.004]} />
                    </mesh>
                  ))}
                </group>
              </group>
            </group>
          </group>
        </group>
      </group>

      <ContactShadows position={[0, 0.002, 0]} opacity={0.35} scale={3.4} blur={2.4} far={1} resolution={256} />
    </group>
  )
}

const Redraw = () => {
  const invalidate = useThree(state => state.invalidate)

  useEffect(() => {
    invalidate()
  })

  return null
}

interface SceneProps extends RobotProps {
  running: boolean
}

const Scene = ({ running, ...robot }: SceneProps) => (
  <Canvas
    frameloop={running ? 'always' : 'demand'}
    dpr={[1, MAX_PIXEL_RATIO]}
    resize={{ offsetSize: true }}
    gl={{ alpha: true, antialias: true, powerPreference: 'high-performance' }}
    camera={{ position: [0, CAM_Y, CAM_Z], fov: FOV, near: 0.1, far: 40 }}
    onCreated={({ camera }) => camera.lookAt(0, 0.2, 0)}
  >
    <Redraw />
    <ambientLight intensity={0.25} />
    <directionalLight position={[3, 5, 6]} intensity={1.1} />
    <directionalLight position={[-2, 3, -6]} intensity={1.6} />

    <Suspense fallback={null}>
      <Environment key={robot.colors.led} resolution={256} frames={1}>
        <Lightformer form='rect' intensity={2.4} position={[0, 6, 3]} scale={[12, 4, 1]} rotation-x={Math.PI / 2} />
        <Lightformer form='rect' intensity={1.6} position={[-6, 1, 2]} scale={[4, 10, 1]} rotation-y={Math.PI / 2} />
        <Lightformer form='rect' intensity={1.2} position={[6, 1, 2]} scale={[4, 10, 1]} rotation-y={-Math.PI / 2} />
        <Lightformer form='rect' intensity={2} position={[0, 2, -6]} scale={[10, 3, 1]} />
        <Lightformer form='ring' color={robot.colors.led} intensity={0.5} position={[3, -1, 4]} scale={1.2} />
      </Environment>
    </Suspense>

    <Robot {...robot} />
  </Canvas>
)

export function CompanionRobot({
  shellColor = DEFAULT_COLORS.shell,
  metalColor = DEFAULT_COLORS.metal,
  rubberColor = DEFAULT_COLORS.rubber,
  glassColor = DEFAULT_COLORS.glass,
  ledColor = DEFAULT_COLORS.led,
  screenColor = DEFAULT_COLORS.screen,
  screenTitle = '',
  screenTagline = '',
  titleFont,
  taglineFont,
  openOn = 'hover',
  open,
  defaultOpen = false,
  onOpenChange,
  size = 480,
  turn = -20,
  followPointer = true,
  headFollow: headFollowAngle = 20,
  waveEvery = 9,
  blinkEvery = 5.2,
  pulseSeconds = 2.4,
  breathing = 0.6,
  ledGlow = 100,
  openSpeed = 0.35,
  waveSpeed = 100,
  reducedMotion,
  label = 'Companion robot',
  className,
  style,
  onClick,
  onKeyDown,
  ...props
}: CompanionRobotProps) {
  const headFollow = followPointer ? headFollowAngle : 0
  const interactive = openOn === 'hover'

  const [onScreen, setOnScreen] = useState(false)
  const [seen, setSeen] = useState(false)
  const [theme, setTheme] = useState<ThemeValues | null>(null)
  const [pinnedState, setPinnedState] = useState(defaultOpen)

  const pinned = open ?? pinnedState

  const rootRef = useRef<HTMLDivElement>(null)

  const liveRef = useRef<LiveState>({
    pointerX: 0,
    pointerY: 0,
    hovered: false,
    pinned,
    scroll: 0,
    settings: {
      openOn,
      turn,
      headFollow,
      waveEvery,
      blinkEvery,
      pulseSeconds,
      breathing,
      ledGlow,
      openSpeed,
      waveSpeed,
      animate: true
    }
  })

  const systemReduce = useSyncExternalStore(subscribeReducedMotion, getReducedMotion, getFalse)
  const tabVisible = useSyncExternalStore(subscribeVisibility, getTabVisible, getTrue)
  const reduce = reducedMotion ?? systemReduce
  const running = onScreen && tabVisible && !reduce

  useEffect(() => {
    const root = rootRef.current
    if (!root) return

    const read = () => {
      const computed = getComputedStyle(root)
      const mono = computed.getPropertyValue('--font-mono').trim()

      const next: ThemeValues = {
        colors: {
          shell: resolveColor(root, shellColor, DEFAULT_COLORS.shell),
          metal: resolveColor(root, metalColor, DEFAULT_COLORS.metal),
          rubber: resolveColor(root, rubberColor, DEFAULT_COLORS.rubber),
          glass: resolveColor(root, glassColor, DEFAULT_COLORS.glass),
          led: resolveColor(root, ledColor, DEFAULT_COLORS.led),
          screen: resolveColor(root, screenColor, DEFAULT_COLORS.screen)
        },
        titleFamily: computed.fontFamily || FALLBACK_SANS,
        taglineFamily: mono || FALLBACK_MONO
      }

      setTheme(prev => (prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
    }

    read()

    const observer = new MutationObserver(read)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] })

    return () => observer.disconnect()
  }, [shellColor, metalColor, rubberColor, glassColor, ledColor, screenColor])

  const titleFamily = titleFont?.fontFamily
  const titleWeight = titleFont?.fontWeight ?? 800
  const taglineFamily = taglineFont?.fontFamily
  const taglineWeight = taglineFont?.fontWeight ?? 500

  const screenSettings = useMemo<ScreenSettings | null>(() => {
    if (!theme) return null

    return {
      title: screenTitle,
      tagline: screenTagline,
      color: theme.colors.led,
      background: theme.colors.screen,
      titleFace: `${titleWeight} {size}px ${titleFamily || theme.titleFamily}, ${FALLBACK_SANS}`,
      taglineFace: `${taglineWeight} 28px ${taglineFamily || theme.taglineFamily}, ${FALLBACK_MONO}`
    }
  }, [theme, screenTitle, screenTagline, titleFamily, titleWeight, taglineFamily, taglineWeight])

  useEffect(() => {
    liveRef.current.settings = {
      openOn,
      turn,
      headFollow,
      waveEvery,
      blinkEvery,
      pulseSeconds,
      breathing,
      ledGlow,
      openSpeed,
      waveSpeed,
      animate: !reduce
    }
  }, [openOn, turn, headFollow, waveEvery, blinkEvery, pulseSeconds, breathing, ledGlow, openSpeed, waveSpeed, reduce])

  useEffect(() => {
    liveRef.current.pinned = openOn === 'scroll' ? false : pinned
  }, [pinned, openOn])

  const setPinned = useCallback(
    (next: boolean) => {
      if (open === undefined) setPinnedState(next)
      onOpenChange?.(next)
    },
    [open, onOpenChange]
  )

  useEffect(() => {
    const root = rootRef.current
    if (!root) return

    const observer = new IntersectionObserver(([entry]) => {
      setOnScreen(entry.isIntersecting)
      if (entry.isIntersecting) setSeen(true)
    })

    observer.observe(root)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const root = rootRef.current
    if (!root || reduce || headFollow === 0 || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return

    const handleMove = (event: PointerEvent) => {
      const rect = root.getBoundingClientRect()
      const live = liveRef.current

      live.pointerX = Math.max(-1, Math.min(1, (event.clientX - rect.left - rect.width / 2) / (window.innerWidth / 2)))
      live.pointerY = -Math.max(
        -1,
        Math.min(1, (event.clientY - rect.top - rect.height / 2) / (window.innerHeight / 2))
      )
    }

    const handleRest = () => {
      liveRef.current.pointerX = 0
      liveRef.current.pointerY = 0
    }

    const page = document.documentElement
    window.addEventListener('pointermove', handleMove, { passive: true })
    page.addEventListener('pointerleave', handleRest)
    window.addEventListener('blur', handleRest)

    return () => {
      window.removeEventListener('pointermove', handleMove)
      page.removeEventListener('pointerleave', handleRest)
      window.removeEventListener('blur', handleRest)
      handleRest()
    }
  }, [headFollow, reduce])

  useEffect(() => {
    const root = rootRef.current
    if (!root || openOn !== 'scroll') return

    const measure = () => {
      const rect = root.getBoundingClientRect()
      const vh = window.innerHeight
      const start = vh * 0.9
      const end = (vh - rect.height) / 2

      liveRef.current.scroll = clamp01((start - rect.top) / Math.max(1, start - end))
    }

    measure()
    window.addEventListener('scroll', measure, { passive: true })
    window.addEventListener('resize', measure)

    return () => {
      window.removeEventListener('scroll', measure)
      window.removeEventListener('resize', measure)
    }
  }, [openOn])

  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    onClick?.(event)
    if (event.defaultPrevented || !interactive) return
    setPinned(!pinned)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event)
    if (event.defaultPrevented || !interactive) return

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      setPinned(!pinned)
    } else if (event.key === 'Escape' && pinned) {
      event.preventDefault()
      setPinned(false)
    }
  }

  const screenText = [screenTitle, screenTagline].filter(Boolean).join(' ')

  return (
    <div
      role={interactive ? 'button' : 'img'}
      tabIndex={interactive ? 0 : undefined}
      aria-pressed={interactive ? pinned : undefined}
      aria-label={pinned && screenText ? `${label}, screen shows ${screenText}` : label}
      {...props}
      ref={rootRef}
      data-slot='companion-robot'
      data-state={pinned ? 'open' : 'closed'}
      data-reduced-motion={reduce ? 'true' : 'false'}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      className={cx(
        ROOT_CLASS,
        'relative mx-auto aspect-[4/5] w-full rounded-3xl',
        interactive && 'cursor-pointer touch-manipulation select-none',
        className
      )}
      style={{ maxWidth: size, ...style }}
    >
      <style>{ROBOT_CSS}</style>
      {seen && theme && screenSettings && (
        <div className={`${ROOT_CLASS}__stage`} aria-hidden='true'>
          <SceneBoundary
            fallback={
              <div className='w-full h-full flex items-center justify-center rounded-2xl bg-black/80 border border-white/15 text-xs font-bold text-white'>
                AI
              </div>
            }
          >
            <Scene running={running} liveRef={liveRef} colors={theme.colors} screenSettings={screenSettings} />
          </SceneBoundary>
        </div>
      )}
    </div>
  )
}

export default CompanionRobot
