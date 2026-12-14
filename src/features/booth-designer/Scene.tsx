/**
 * The 3D booth, drawn like a real exhibition stand: a shell-scheme kit (aluminium uprights,
 * white panels, fascia band, carpet, track spots) built from the booth's data, the vendor's
 * fit-out on top, and the hall around it with the neighbouring booths from the floor plan.
 * Loaded lazily (three.js is large); renders only when something changes (frameloop "demand").
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber'
import { ContactShadows, Environment, Lightformer, OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import {
  FASCIA_HEIGHT, MODULE_ELEVATION, MODULE_SIZE, WALL_HEIGHT,
  type DesignConfig, type DesignModule, type Mood, type NearbyBooth, type Shell,
} from './model'
import { makeMaterial, nameTexture, themeColour, type Finish } from './materials'

export interface SceneProps {
  shell: Shell
  config: DesignConfig
  /** Booths around this one, in this booth's axes. */
  nearby?: NearbyBooth[]
  selectedId: string | null
  clashIds: Set<string>
  logoUrl: string | null
  businessName: string
  brandColour?: string
  label: string
  onSelect: (id: string | null) => void
  onMove: (id: string, x: number, z: number) => void
  /** Receives a function that returns the current view as a PNG data URL. */
  onCapture?: (capture: () => string) => void
}

const POST = 0.05 // aluminium upright, square
const PANEL = 0.012 // laminate panel thickness
const TOP = WALL_HEIGHT + FASCIA_HEIGHT // top of the fascia frame
const TARGET_Y = 1.2

const MOODS: Record<Mood, { env: number; hemi: number; sun: number; spots: number; warm: number; bg: number; pendant: number }> = {
  'warm-gallery': { env: 0.9, hemi: 0.9, sun: 1.8, spots: 14, warm: 0.7, bg: 1, pendant: 1.2 },
  'bright-retail': { env: 1.15, hemi: 1.1, sun: 2.3, spots: 10, warm: 0.25, bg: 1.04, pendant: 0.8 },
  evening: { env: 0.28, hemi: 0.18, sun: 0.45, spots: 22, warm: 0.9, bg: 0.5, pendant: 2.4 },
}

export default function Scene(props: SceneProps) {
  return (
    <Canvas
      frameloop="demand"
      shadows="soft"
      dpr={[1, 1.75]}
      gl={{ preserveDrawingBuffer: true, antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.2 }}
      camera={{ fov: 40, position: [3, 1.8, 8], near: 0.1, far: 120 }}
      onPointerMissed={() => props.onSelect(null)}
      style={{ touchAction: 'none' }}
    >
      <World {...props} />
    </Canvas>
  )
}

function World({ shell, config, nearby = [], selectedId, clashIds, logoUrl, businessName, brandColour, label, onSelect, onMove, onCapture }: SceneProps) {
  const mood = MOODS[config.mood]
  const { gl, scene, camera, invalidate, size } = useThree()
  const [drag, setDrag] = useState<{ id: string; dx: number; dz: number } | null>(null)

  // Frame the whole booth and its fascia from eye level, whatever the screen's shape.
  useEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return
    const v = (camera.fov * Math.PI) / 180
    const h = 2 * Math.atan(Math.tan(v / 2) * (size.width / Math.max(1, size.height)))
    // Half the booth's width as seen from the camera's angle (about 24° off the front), plus a small margin.
    const halfW = (shell.width * 0.92 + shell.depth * 0.42) / 2 + 0.25
    const dist = Math.max(halfW / Math.tan(h / 2), 1.65 / Math.tan(v / 2)) + shell.depth * 0.3
    const dir = new THREE.Vector3(0.45, 0.16, 1).normalize()
    camera.position.copy(dir.multiplyScalar(dist)).add(new THREE.Vector3(0, TARGET_Y, 0))
    camera.lookAt(0, TARGET_Y, 0)
    camera.updateProjectionMatrix()
    invalidate()
  }, [camera, size.width, size.height, shell.width, shell.depth, invalidate])

  useEffect(() => {
    onCapture?.(() => {
      gl.render(scene, camera)
      return gl.domElement.toDataURL('image/png')
    })
  }, [gl, scene, camera, onCapture])

  useEffect(() => {
    if (!drag) return
    const end = () => setDrag(null)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    return () => {
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
    }
  }, [drag])

  const colours = useMemo(
    () => ({
      bg: themeColour('mat-hall').lerp(new THREE.Color(1, 1, 1), 0.35).multiplyScalar(mood.bg),
      accent: themeColour('accent', 'rgb(18, 168, 106)'),
      warning: themeColour('warning', 'rgb(180, 83, 9)'),
      warm: themeColour('mat-warm-light', 'rgb(255, 226, 189)'),
      cool: themeColour('mat-cool-light', 'rgb(244, 247, 255)'),
      ink: themeColour('mat-black'),
    }),
    [mood.bg],
  )
  const spotColour = useMemo(() => colours.cool.clone().lerp(colours.warm, mood.warm), [colours, mood.warm])
  const mats = useMaterials(config, shell, brandColour)
  const small = size.width < 640

  return (
    <>
      <color attach="background" args={[colours.bg]} />
      <fog attach="fog" args={[colours.bg, 14, 40]} />
      <hemisphereLight args={[colours.cool, themeColour('mat-hall'), mood.hemi]} />
      <directionalLight
        position={[3, 9, 5]}
        intensity={mood.sun}
        color={colours.cool}
        castShadow
        shadow-mapSize={small ? [1024, 1024] : [2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-camera-left={-7}
        shadow-camera-right={7}
        shadow-camera-top={7}
        shadow-camera-bottom={-7}
        shadow-camera-near={1}
        shadow-camera-far={25}
      />
      <Environment resolution={128} frames={1} environmentIntensity={mood.env}>
        {/* The hall roof: rows of bright panels above, softer walls around. */}
        {[-8, -3, 2, 7].map((z) => (
          <Lightformer key={z} form="rect" intensity={2.2} position={[0, 9, z]} scale={[24, 2, 1]} rotation-x={Math.PI / 2} />
        ))}
        <Lightformer form="rect" intensity={0.8} position={[0, 3, 14]} scale={[30, 5, 1]} />
        <Lightformer form="rect" intensity={0.5} position={[-14, 3, 0]} scale={[30, 5, 1]} rotation-y={Math.PI / 2} />
        <Lightformer form="rect" intensity={0.5} position={[14, 3, 0]} scale={[30, 5, 1]} rotation-y={-Math.PI / 2} />
      </Environment>

      <Hall mats={mats} />
      {/* Booths across the aisle would stand between the camera and this booth: leave them out. */}
      {nearby.filter((n) => n.z - n.d / 2 < shell.depth / 2 + 0.5).map((n) => (
        <NeighbourShell key={n.id} n={n} self={shell} mats={mats} />
      ))}

      <BoothShell shell={shell} config={config} mats={mats} logoUrl={logoUrl} businessName={businessName} label={label} ink={colours.ink} spotColour={spotColour} spotIntensity={mood.spots} />

      {config.modules.map((m) => (
        <group
          key={m.id}
          position={[m.x, 0.012 + (MODULE_ELEVATION[m.kind] ?? 0), m.z]}
          rotation-y={(-m.rot * Math.PI) / 180}
          onPointerDown={(e: ThreeEvent<PointerEvent>) => {
            e.stopPropagation()
            onSelect(m.id)
            setDrag({ id: m.id, dx: e.point.x - m.x, dz: e.point.z - m.z })
          }}
        >
          <Piece m={m} mats={mats} glow={mood.pendant} warm={colours.warm} />
          {(selectedId === m.id || clashIds.has(m.id)) && <Pad m={m} colour={clashIds.has(m.id) ? colours.warning : colours.accent} />}
        </group>
      ))}

      {drag && (
        <mesh
          rotation-x={-Math.PI / 2}
          position={[0, 0.02, 0]}
          onPointerMove={(e: ThreeEvent<PointerEvent>) => {
            e.stopPropagation()
            onMove(drag.id, e.point.x - drag.dx, e.point.z - drag.dz)
          }}
          onPointerUp={() => setDrag(null)}
        >
          <planeGeometry args={[60, 60]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}

      <ContactShadows position={[0, 0.014, 0]} scale={Math.max(shell.width, shell.depth) * 1.6} opacity={0.35} blur={2} far={1.2} resolution={512} frames={1} />
      <OrbitControls
        makeDefault
        enabled={!drag}
        enablePan={false}
        target={[0, TARGET_Y, 0]}
        minDistance={2.2}
        maxDistance={22}
        minPolarAngle={0.3}
        maxPolarAngle={Math.PI / 2 - 0.04}
        onChange={() => invalidate()}
      />
    </>
  )
}

// ───────────────────────── Materials ─────────────────────────

type Mats = ReturnType<typeof useMaterials>

function useMaterials(config: DesignConfig, shell: Shell, brand?: string) {
  const mats = useMemo(() => {
    const m = (f: Finish, repeat?: [number, number]) => makeMaterial(f, { repeat, brand })
    const accent = config.accent
    const clad = config.walls !== 'shell-white'
    return {
      clad,
      floor: m(config.floor, config.floor === 'carpet' ? [shell.width * 1.5, shell.depth * 1.5] : [shell.width / 1.2, shell.depth / 1.2]),
      backWall: m(clad ? config.walls : 'shell-white', [shell.width / 1.2, WALL_HEIGHT / 1.2]),
      sideWall: m(clad ? config.walls : 'shell-white', [shell.depth / 1.2, WALL_HEIGHT / 1.2]),
      panel: m('shell'),
      fascia: m(accent === 'brand' ? 'brand' : 'shell'),
      alu: m('aluminium'),
      hall: m('hall', [30, 30]),
      hallLine: m('shell'),
      ceiling: m('shell'),
      trim: m(accent === 'oak' || accent === 'walnut' ? 'matte-black' : accent),
      body: m(accent === 'brass' || accent === 'brand' ? 'oak' : accent, [1.5, 1]),
      metal: m(accent === 'brass' ? 'brass' : accent === 'matte-black' ? 'matte-black' : 'brass'),
      top: m(accent === 'matte-black' ? 'travertine' : 'oak', [1.5, 0.6]),
      oak: m('oak', [1.2, 0.5]),
      black: m('matte-black'),
      brass: m('brass'),
      chrome: m('chrome'),
      linen: m('linen', [1, 1]),
      plaster: m('plaster'),
      walnut: m('walnut', [1, 1]),
      leather: m('leather', [1, 1]),
      fridge: m('fridge'),
      board: m('board'),
      glass: m('glass'),
      leaf: m('leaf'),
      stone: m('travertine', [0.5, 0.5]),
      brandAccent: m('brand'),
      carpetEdge: m('carpet', [2, 2]),
    }
  }, [config.accent, config.floor, config.walls, shell.width, shell.depth, brand])
  useEffect(
    () => () =>
      Object.values(mats).forEach((x) => {
        if (x instanceof THREE.Material) x.dispose()
      }),
    [mats],
  )
  return mats
}

// ───────────────────────── Primitives ─────────────────────────

type V3 = [number, number, number]

function Box({ size, at, mat, rot, shadow = true }: { size: V3; at: V3; mat: THREE.Material; rot?: V3; shadow?: boolean }) {
  return (
    <mesh position={at} rotation={rot} material={mat} castShadow={shadow} receiveShadow>
      <boxGeometry args={size} />
    </mesh>
  )
}

function Cyl({ r, h, at, mat, r2, seg = 20, rot }: { r: number; h: number; at: V3; mat: THREE.Material; r2?: number; seg?: number; rot?: V3 }) {
  return (
    <mesh position={at} rotation={rot} material={mat} castShadow receiveShadow>
      <cylinderGeometry args={[r, r2 ?? r, h, seg]} />
    </mesh>
  )
}

// ───────────────────────── The hall ─────────────────────────

function Hall({ mats }: { mats: Mats }) {
  const beams = useMemo(() => {
    const out: { at: V3; size: V3; rot?: V3 }[] = []
    const y = 8.5
    for (let x = -24; x <= 24; x += 6) out.push({ at: [x, y, 0], size: [0.12, 0.12, 60] })
    for (let z = -24; z <= 24; z += 6) {
      out.push({ at: [0, y, z], size: [60, 0.12, 0.12] })
      out.push({ at: [0, y - 0.9, z], size: [60, 0.08, 0.08] })
      // Diagonal web of the truss between the two chords.
      for (let x = -24; x < 24; x += 1.5) out.push({ at: [x + 0.75, y - 0.45, z], size: [1.15, 0.05, 0.05], rot: [0, 0, (x / 1.5) % 2 === 0 ? 0.87 : -0.87] })
    }
    return out
  }, [])
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, 0]} material={mats.hall} receiveShadow>
        <planeGeometry args={[80, 80]} />
      </mesh>
      <mesh rotation-x={Math.PI / 2} position={[0, 9, 0]} material={mats.ceiling}>
        <planeGeometry args={[80, 80]} />
      </mesh>
      {beams.map((b, i) => (
        <mesh key={i} position={b.at} rotation={b.rot} material={mats.ceiling}>
          <boxGeometry args={b.size} />
        </mesh>
      ))}
    </group>
  )
}

/** Panels and uprights along one wall run, from (x0,z0) to (x1,z1), inset so neighbours never touch. */
function WallRun({ a, b, mat, mats, posts = true, clad }: { a: [number, number]; b: [number, number]; mat: THREE.Material; mats: Mats; posts?: boolean; clad?: THREE.Material }) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1])
  const angle = -Math.atan2(b[1] - a[1], b[0] - a[0])
  const mid: V3 = [(a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2]
  const n = Math.max(1, Math.round(len))
  return (
    <group position={mid} rotation-y={angle}>
      <Box size={[len, WALL_HEIGHT - 0.02, PANEL]} at={[0, WALL_HEIGHT / 2, 0]} mat={mat} />
      {clad && <Box size={[len - POST, WALL_HEIGHT - 0.04, 0.02]} at={[0, WALL_HEIGHT / 2, 0.018]} mat={clad} />}
      {posts &&
        Array.from({ length: n + 1 }, (_, i) => (
          <Box key={i} size={[POST * 0.7, WALL_HEIGHT, POST * 0.7]} at={[-len / 2 + (i * len) / n, WALL_HEIGHT / 2, 0]} mat={mats.alu} />
        ))}
      <Box size={[len, 0.03, POST * 0.7]} at={[0, WALL_HEIGHT - 0.015, 0]} mat={mats.alu} />
      <Box size={[len, 0.025, POST * 0.7]} at={[0, 0.0125, 0]} mat={mats.alu} />
    </group>
  )
}

/** The fascia band above an open side, framed in aluminium. */
function FasciaRun({ a, b, mat, mats }: { a: [number, number]; b: [number, number]; mat: THREE.Material; mats: Mats }) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1])
  const angle = -Math.atan2(b[1] - a[1], b[0] - a[0])
  const mid: V3 = [(a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2]
  return (
    <group position={mid} rotation-y={angle}>
      <Box size={[len, FASCIA_HEIGHT, PANEL * 2]} at={[0, WALL_HEIGHT + FASCIA_HEIGHT / 2, 0]} mat={mat} />
      <Box size={[len, 0.035, POST]} at={[0, WALL_HEIGHT, 0]} mat={mats.alu} />
      <Box size={[len, 0.035, POST]} at={[0, TOP, 0]} mat={mats.alu} />
    </group>
  )
}

function NeighbourShell({ n, self, mats }: { n: NearbyBooth; self: Shell; mats: Mats }) {
  const e = 0.03
  const x0 = n.x - n.w / 2 + e, x1 = n.x + n.w / 2 - e, z0 = n.z - n.d / 2 + e, z1 = n.z + n.d / 2 - e
  // A side shared with this booth is drawn by this booth.
  const touches = (side: NearbyBooth['open']) => {
    const sx = self.width / 2, sz = self.depth / 2
    const overlapX = Math.min(x1, sx) - Math.max(x0, -sx) > 0.05
    const overlapZ = Math.min(z1, sz) - Math.max(z0, -sz) > 0.05
    if (side === '+x') return overlapZ && Math.abs(x1 + e - -sx) < 0.1
    if (side === '-x') return overlapZ && Math.abs(x0 - e - sx) < 0.1
    if (side === '+z') return overlapX && Math.abs(z1 + e - -sz) < 0.1
    return overlapX && Math.abs(z0 - e - sz) < 0.1
  }
  const sides: { side: NearbyBooth['open']; a: [number, number]; b: [number, number] }[] = [
    { side: '-z', a: [x0, z0], b: [x1, z0] },
    { side: '+z', a: [x1, z1], b: [x0, z1] },
    { side: '-x', a: [x0, z1], b: [x0, z0] },
    { side: '+x', a: [x1, z0], b: [x1, z1] },
  ]
  return (
    <group>
      <Box size={[n.w - 2 * e, 0.01, n.d - 2 * e]} at={[n.x, 0.005, n.z]} mat={mats.carpetEdge} shadow={false} />
      {sides.map((s) =>
        s.side === n.open ? (
          <FasciaRun key={s.side} a={s.a} b={s.b} mat={mats.panel} mats={mats} />
        ) : touches(s.side) ? null : (
          <WallRun key={s.side} a={s.a} b={s.b} mat={mats.panel} mats={mats} />
        ),
      )}
      {/* Corner uprights to the top of the fascia */}
      {[[x0, z0], [x1, z0], [x0, z1], [x1, z1]].map(([x, z], i) => (
        <Box key={i} size={[POST, TOP, POST]} at={[x!, TOP / 2, z!]} mat={mats.alu} />
      ))}
    </group>
  )
}

// ───────────────────────── This booth ─────────────────────────

function BoothShell({ shell, config, mats, logoUrl, businessName, label, ink, spotColour, spotIntensity }: {
  shell: Shell; config: DesignConfig; mats: Mats; logoUrl: string | null; businessName: string; label: string; ink: THREE.Color
  spotColour: THREE.Color; spotIntensity: number
}) {
  const { width: w, depth: d, walls } = shell
  const e = 0.03
  const x0 = -w / 2 + e, x1 = w / 2 - e, z0 = -d / 2 + e, z1 = d / 2 - e
  const fy = WALL_HEIGHT + FASCIA_HEIGHT / 2
  const clad = mats.clad
  // The track of spotlights spans the booth, set back from the front like the venue's standard kit.
  const trackZ = z1 - Math.min(0.9, d * 0.35)
  const heads = w > 3.5 ? 4 : 3
  const xs = Array.from({ length: heads }, (_, i) => -w / 2 + ((i + 0.5) * w) / heads)
  return (
    <group>
      <Box size={[w - 2 * e, 0.012, d - 2 * e]} at={[0, 0.006, 0]} mat={mats.floor} shadow={false} />

      {walls.back && <WallRun a={[x0, z0]} b={[x1, z0]} mat={mats.panel} mats={mats} posts={!clad} clad={clad ? mats.backWall : undefined} />}
      {walls.left && <WallRun a={[x0, z1]} b={[x0, z0]} mat={mats.panel} mats={mats} posts={!clad} clad={clad ? mats.sideWall : undefined} />}
      {walls.right && <WallRun a={[x1, z0]} b={[x1, z1]} mat={mats.panel} mats={mats} posts={!clad} clad={clad ? mats.sideWall : undefined} />}

      {/* Fascia along the front and any open side; plain top rails over walled sides */}
      <FasciaRun a={[x0, z1]} b={[x1, z1]} mat={mats.fascia} mats={mats} />
      {!walls.left && <FasciaRun a={[x0, z0]} b={[x0, z1]} mat={mats.fascia} mats={mats} />}
      {!walls.right && <FasciaRun a={[x1, z1]} b={[x1, z0]} mat={mats.fascia} mats={mats} />}
      {!walls.back && <FasciaRun a={[x1, z0]} b={[x0, z0]} mat={mats.fascia} mats={mats} />}
      {walls.back && <FasciaRun a={[x1, z0]} b={[x0, z0]} mat={mats.panel} mats={mats} />}

      {/* Corner uprights run to the top of the fascia */}
      {[[x0, z0], [x1, z0], [x0, z1], [x1, z1]].map(([x, z], i) => (
        <Box key={i} size={[POST, TOP, POST]} at={[x!, TOP / 2, z!]} mat={mats.alu} />
      ))}

      {/* Power socket, low on the first wall */}
      {(walls.left || walls.back) && (
        <Box
          size={[0.09, 0.09, 0.02]}
          at={walls.left ? [x0 + 0.02, 0.35, z0 + d * 0.45] : [x0 + 0.6, 0.35, z0 + 0.02]}
          rot={walls.left ? [0, Math.PI / 2, 0] : undefined}
          mat={mats.panel}
        />
      )}

      {/* Track and spot heads */}
      <Box size={[w - 2 * e, 0.035, 0.035]} at={[0, WALL_HEIGHT - 0.02, trackZ]} mat={mats.alu} />
      {xs.map((x) => (
        <TrackSpot key={x} x={x} z={trackZ} d={d} colour={spotColour} intensity={spotIntensity} mats={mats} />
      ))}

      {config.logo.fascia && (
        <Sign url={logoUrl} name={businessName} ink={ink} maxW={w * 0.7} maxH={FASCIA_HEIGHT * 0.72} at={[0, fy, z1 + PANEL + 0.002]} />
      )}
      {config.logo.backWall && walls.back && (
        <Sign url={logoUrl} name={businessName} ink={ink} maxW={Math.min(1.4, w * 0.45)} maxH={0.55} at={[0, 1.95, z0 + (clad ? 0.032 : 0.012)]} />
      )}
      {/* Booth number on the fascia's end, like a venue plate */}
      <Sign url={null} name={label} ink={ink} maxW={0.26} maxH={0.1} at={[w / 2 - 0.2, fy, z1 + PANEL + 0.002]} />
    </group>
  )
}

function TrackSpot({ x, z, d, colour, intensity, mats }: { x: number; z: number; d: number; colour: THREE.Color; intensity: number; mats: Mats }) {
  const target = useMemo(() => {
    const o = new THREE.Object3D()
    o.position.set(x * 0.8, 0.6, -d / 2)
    return o
  }, [x, d])
  const tilt = Math.atan2(WALL_HEIGHT - 0.6, z + d / 2)
  return (
    <group>
      <primitive object={target} />
      <group position={[x, WALL_HEIGHT - 0.06, z]} rotation-x={-(Math.PI / 2 - tilt)}>
        <Cyl r={0.035} h={0.12} at={[0, -0.06, 0]} mat={mats.plaster} seg={16} />
        <mesh position={[0, -0.121, 0]}>
          <circleGeometry args={[0.03, 16]} />
          <meshBasicMaterial color={colour} toneMapped={false} side={THREE.DoubleSide} />
        </mesh>
      </group>
      <spotLight position={[x, WALL_HEIGHT - 0.12, z]} target={target} angle={0.62} penumbra={0.9} intensity={intensity} distance={7} decay={1.4} color={colour} />
    </group>
  )
}

/** The vendor's uploaded logo (never generated), or their name, on a flat plane. */
function Sign({ url, name, ink, maxW, maxH, at }: { url: string | null; name: string; ink: THREE.Color; maxW: number; maxH: number; at: V3 }) {
  const { invalidate } = useThree()
  const [loaded, setLoaded] = useState<{ url: string; texture: THREE.Texture; aspect: number } | null>(null)
  useEffect(() => {
    if (!url) return
    let live = true
    new THREE.TextureLoader().load(
      url,
      (t) => {
        t.colorSpace = THREE.SRGBColorSpace
        t.anisotropy = 8
        const img = t.image as { width: number; height: number }
        if (live) setLoaded({ url, texture: t, aspect: img.width / Math.max(1, img.height) })
        invalidate()
      },
      undefined,
      () => live && setLoaded(null),
    )
    return () => {
      live = false
    }
  }, [url, invalidate])
  const fallback = useMemo(() => (name ? nameTexture(name, ink) : null), [name, ink])
  const sign = url && loaded?.url === url ? loaded : fallback
  if (!sign) return null
  const wide = Math.min(maxW, maxH * sign.aspect)
  return (
    <mesh position={at}>
      <planeGeometry args={[wide, wide / sign.aspect]} />
      <meshStandardMaterial map={sign.texture} transparent roughness={0.5} polygonOffset polygonOffsetFactor={-1} />
    </mesh>
  )
}

function Pad({ m, colour }: { m: DesignModule; colour: THREE.Color }) {
  const s = MODULE_SIZE[m.kind]
  const lift = MODULE_ELEVATION[m.kind] ?? 0
  return (
    <mesh position={[0, 0.006 - lift, 0]}>
      <boxGeometry args={[s.w + 0.08, 0.008, s.d + 0.08]} />
      <meshBasicMaterial color={colour} transparent opacity={0.55} depthWrite={false} />
    </mesh>
  )
}

// ───────────────────────── Pieces ─────────────────────────

/** One piece, drawn in its own axes: width along x, depth along z, customer side at +z, floor (or its mount height) at y 0. */
function Piece({ m, mats, glow, warm }: { m: DesignModule; mats: Mats; glow: number; warm: THREE.Color }) {
  const { w, d, h } = MODULE_SIZE[m.kind]
  const parts: ReactNode[] = []

  /** A counter run on a metal frame with a kick band and an overhanging top, like a fitted café counter. */
  const counterRun = (cw: number, cd: number, cx: number, cz: number, ch: number, key: string) => {
    const legH = 0.1
    parts.push(
      <Box key={`${key}b`} size={[cw - 0.02, ch - legH - 0.05, cd - 0.06]} at={[cx, legH + (ch - legH - 0.05) / 2, cz - 0.01]} mat={mats.body} />,
      <Box key={`${key}t`} size={[cw + 0.02, 0.04, cd + 0.02]} at={[cx, ch - 0.02, cz]} mat={mats.top} />,
      <Box key={`${key}k`} size={[cw - 0.02, 0.02, cd - 0.05]} at={[cx, legH, cz - 0.01]} mat={mats.metal} />,
      <Box key={`${key}s`} size={[cw - 0.02, 0.012, 0.008]} at={[cx, ch - 0.07, cz + cd / 2 - 0.03]} mat={mats.metal} />,
    )
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const)
      parts.push(<Box key={`${key}l${sx}${sz}`} size={[0.03, legH, 0.03]} at={[cx + sx * (cw / 2 - 0.04), legH / 2, cz + sz * (cd / 2 - 0.05)]} mat={mats.metal} />)
    // Vertical panel joints on the customer face
    const panels = Math.max(1, Math.round(cw / 0.5))
    for (let i = 1; i < panels; i++)
      parts.push(<Box key={`${key}j${i}`} size={[0.006, ch - legH - 0.08, 0.004]} at={[cx - cw / 2 + (i * cw) / panels, legH + (ch - legH) / 2, cz + cd / 2 - 0.038]} mat={mats.metal} shadow={false} />)
  }

  switch (m.kind) {
    case 'counter':
      counterRun(w, d, 0, 0, h, 'c')
      break
    case 'counter-l':
      counterRun(w, 0.6, 0, d / 2 - 0.3, h, 'a')
      counterRun(0.6, d - 0.6, -w / 2 + 0.3, -0.3, h, 'b')
      // A glass display on the counter, like a pastry case
      parts.push(<Box key="dc" size={[0.55, 0.22, 0.35]} at={[0.25, h + 0.11, d / 2 - 0.3]} mat={mats.glass} shadow={false} />)
      parts.push(<Box key="db" size={[0.5, 0.01, 0.3]} at={[0.25, h + 0.005, d / 2 - 0.3]} mat={mats.plaster} />)
      break
    case 'island':
      counterRun(w - 0.05, d - 0.05, 0, 0, h, 'i')
      break
    case 'back-counter': {
      counterRun(w, d, 0, 0, h, 'bc')
      // A two-door glass fridge set into the counter
      const fw = Math.min(0.8, w * 0.55)
      const fx = w / 2 - fw / 2 - 0.08
      parts.push(
        <Box key="ff" size={[fw, h - 0.18, 0.02]} at={[fx, 0.1 + (h - 0.18) / 2, d / 2 - 0.02]} mat={mats.fridge} />,
        <Box key="fg" size={[fw - 0.06, h - 0.26, 0.01]} at={[fx, 0.1 + (h - 0.18) / 2, d / 2 - 0.005]} mat={mats.glass} shadow={false} />,
        <Box key="fh1" size={[0.015, 0.18, 0.02]} at={[fx - 0.04, 0.55, d / 2 + 0.01]} mat={mats.metal} />,
        <Box key="fh2" size={[0.015, 0.18, 0.02]} at={[fx + 0.04, 0.55, d / 2 + 0.01]} mat={mats.metal} />,
      )
      for (let r = 0; r < 2; r++)
        for (let k = 0; k < 5; k++)
          parts.push(<Cyl key={`bt${r}${k}`} r={0.025} h={0.2} at={[fx - fw / 2 + 0.1 + k * ((fw - 0.2) / 4), 0.24 + r * 0.32, d / 2 - 0.1]} mat={r ? mats.walnut : mats.glass} seg={10} />)
      // An espresso machine on top
      parts.push(
        <Box key="em" size={[0.55, 0.38, 0.45]} at={[-w / 2 + 0.45, h + 0.19, -0.02]} mat={mats.walnut} />,
        <Box key="ems" size={[0.5, 0.03, 0.4]} at={[-w / 2 + 0.45, h + 0.395, -0.02]} mat={mats.chrome} />,
        <Box key="emt" size={[0.45, 0.03, 0.2]} at={[-w / 2 + 0.45, h + 0.05, 0.18]} mat={mats.chrome} />,
        <Cyl key="gr" r={0.07} r2={0.09} h={0.42} at={[-w / 2 + 0.85, h + 0.21, -0.05]} mat={mats.black} seg={16} />,
      )
      break
    }
    case 'wall-shelf':
      parts.push(<Box key="s" size={[w, 0.035, d]} at={[0, 0.0175, 0]} mat={mats.metal} />)
      for (const sx of [-1, 1]) parts.push(<Box key={`b${sx}`} size={[0.02, 0.12, d - 0.02]} at={[sx * (w / 2 - 0.2), -0.06, 0]} mat={mats.metal} />)
      // A pair of dallah-like pots and a few jars
      ;[-w / 2 + 0.2, w / 2 - 0.2].forEach((x, i) =>
        parts.push(
          <group key={`p${i}`} position={[x, 0.035, 0]}>
            <Cyl r={0.05} r2={0.08} h={0.12} at={[0, 0.06, 0]} mat={mats.brass} seg={18} />
            <Cyl r={0.025} r2={0.05} h={0.12} at={[0, 0.18, 0]} mat={mats.brass} seg={18} />
            <mesh position={[0, 0.26, 0]} material={mats.brass} castShadow>
              <coneGeometry args={[0.035, 0.07, 16]} />
            </mesh>
            <Cyl r={0.01} h={0.14} at={[0.08, 0.13, 0]} rot={[0, 0, -0.8]} mat={mats.brass} seg={8} />
          </group>,
        ),
      )
      for (let k = 0; k < 3; k++) parts.push(<Cyl key={`j${k}`} r={0.04} h={0.1 + k * 0.02} at={[-0.15 + k * 0.15, 0.035 + 0.05 + k * 0.01, 0]} mat={k === 1 ? mats.walnut : mats.stone} seg={14} />)
      break
    case 'menu-board':
      parts.push(
        <Box key="f" size={[w, h, d]} at={[0, h / 2, 0]} mat={mats.oak} />,
        <Box key="b" size={[w - 0.08, h - 0.08, 0.01]} at={[0, h / 2, d / 2 + 0.002]} mat={mats.board} shadow={false} />,
      )
      break
    case 'pendants': {
      const n = w >= 1 ? 3 : 2
      // Cords run up to the top rail (the pieces' origin is at their mount height).
      const cordTop = WALL_HEIGHT - (MODULE_ELEVATION.pendants ?? 1.8)
      for (let k = 0; k < n; k++) {
        const x = -w / 2 + ((k + 0.5) * w) / n
        const drop = 0.25 + (k % 2) * 0.12
        parts.push(
          <Cyl key={`c${k}`} r={0.004} h={cordTop - drop - 0.08} at={[x, (cordTop + drop + 0.08) / 2, 0]} mat={mats.black} seg={6} />,
          <Cyl key={`s${k}`} r={0.07} r2={0.1} h={0.16} at={[x, drop, 0]} mat={mats.brass} seg={24} />,
          <mesh key={`g${k}`} position={[x, drop - 0.081, 0]} rotation-x={Math.PI / 2}>
            <circleGeometry args={[0.09, 20]} />
            <meshBasicMaterial color={warm} toneMapped={false} side={THREE.DoubleSide} />
          </mesh>,
        )
      }
      parts.push(<pointLight key="pl" position={[0, -0.1, 0]} intensity={glow} distance={3} decay={1.5} color={warm} />)
      break
    }
    case 'shelving': {
      parts.push(
        <Box key="l" size={[0.03, h, d]} at={[-w / 2 + 0.015, h / 2, 0]} mat={mats.metal} />,
        <Box key="r" size={[0.03, h, d]} at={[w / 2 - 0.015, h / 2, 0]} mat={mats.metal} />,
        <Box key="bk" size={[w, h, 0.02]} at={[0, h / 2, -d / 2 + 0.01]} mat={mats.oak} />,
      )
      const items = [mats.stone, mats.linen, mats.plaster, mats.walnut, mats.brandAccent]
      ;[0.12, 0.6, 1.08, 1.56, 2.04].forEach((y, i) => {
        parts.push(<Box key={`s${i}`} size={[w - 0.06, 0.025, d - 0.03]} at={[0, y, 0]} mat={mats.oak} />)
        if (i < 4)
          for (let k = 0; k < 4; k++) {
            const hh = 0.12 + ((i + k) % 3) * 0.06
            parts.push(<Box key={`i${i}${k}`} size={[0.14, hh, 0.16]} at={[-w / 2 + 0.2 + k * ((w - 0.4) / 3), y + 0.0125 + hh / 2, 0.02]} mat={items[(i * 3 + k) % items.length]!} />)
          }
      })
      break
    }
    case 'rack': {
      const metal = mats.metal
      parts.push(
        <Cyl key="pl" r={0.015} h={h} at={[-w / 2 + 0.03, h / 2, 0]} mat={metal} />,
        <Cyl key="pr" r={0.015} h={h} at={[w / 2 - 0.03, h / 2, 0]} mat={metal} />,
        <Cyl key="rail" r={0.014} h={w - 0.04} at={[0, h - 0.05, 0]} rot={[0, 0, Math.PI / 2]} mat={metal} />,
        <Box key="fl" size={[0.03, 0.03, d]} at={[-w / 2 + 0.03, 0.015, 0]} mat={metal} />,
        <Box key="fr" size={[0.03, 0.03, d]} at={[w / 2 - 0.03, 0.015, 0]} mat={metal} />,
      )
      const cloth = [mats.linen, mats.plaster, mats.walnut, mats.brandAccent, mats.linen, mats.stone]
      for (let k = 0; k < 6; k++) {
        const len = 0.85 + (k % 3) * 0.12
        parts.push(<Box key={`g${k}`} size={[0.05, len, d - 0.12]} at={[-w / 2 + 0.2 + k * ((w - 0.4) / 5), h - 0.1 - len / 2, 0]} mat={cloth[k]!} />)
      }
      break
    }
    case 'mannequin':
      parts.push(
        <Cyl key="base" r={0.18} h={0.03} at={[0, 0.015, 0]} mat={mats.black} />,
        <Cyl key="pole" r={0.015} h={1.0} at={[0, 0.5, 0]} mat={mats.black} />,
        <mesh key="torso" position={[0, 1.27, 0]} material={mats.linen} castShadow>
          <capsuleGeometry args={[0.16, 0.42, 6, 16]} />
        </mesh>,
        <Cyl key="neck" r={0.045} h={0.12} at={[0, 1.6, 0]} mat={mats.plaster} />,
        <mesh key="head" position={[0, 1.71, 0]} material={mats.plaster} castShadow>
          <sphereGeometry args={[0.095, 20, 16]} />
        </mesh>,
      )
      break
    case 'display-case':
      parts.push(
        <Box key="p" size={[w, 0.75, d]} at={[0, 0.375, 0]} mat={mats.body} />,
        <Box key="t" size={[w + 0.01, 0.02, d + 0.01]} at={[0, 0.76, 0]} mat={mats.metal} />,
        <Box key="g" size={[w - 0.02, 0.24, d - 0.02]} at={[0, 0.89, 0]} mat={mats.glass} shadow={false} />,
        <Box key="i1" size={[0.12, 0.05, 0.12]} at={[-w / 4, 0.795, 0]} mat={mats.brass} />,
        <Box key="i2" size={[0.12, 0.08, 0.12]} at={[0, 0.81, 0]} mat={mats.stone} />,
        <Box key="i3" size={[0.12, 0.05, 0.12]} at={[w / 4, 0.795, 0]} mat={mats.brass} />,
      )
      break
    case 'table':
      parts.push(<Box key="t" size={[w, 0.04, d]} at={[0, 0.73, 0]} mat={mats.oak} />)
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const)
        parts.push(<Box key={`l${sx}${sz}`} size={[0.04, 0.71, 0.04]} at={[sx * (w / 2 - 0.06), 0.355, sz * (d / 2 - 0.06)]} mat={mats.black} />)
      break
    case 'stool': {
      // A bar stool: oak legs with metal caps and foot rail, upholstered seat and back.
      const seat = 0.74
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
        parts.push(
          <Box key={`l${sx}${sz}`} size={[0.035, seat, 0.035]} at={[sx * 0.17, seat / 2, sz * 0.17]} mat={mats.oak} />,
          <Box key={`c${sx}${sz}`} size={[0.04, 0.06, 0.04]} at={[sx * 0.17, 0.03, sz * 0.17]} mat={mats.metal} />,
        )
      }
      parts.push(
        <Box key="r1" size={[0.36, 0.018, 0.018]} at={[0, 0.28, 0.17]} mat={mats.metal} />,
        <Box key="r2" size={[0.36, 0.018, 0.018]} at={[0, 0.28, -0.17]} mat={mats.metal} />,
        <Box key="seat" size={[0.42, 0.08, 0.42]} at={[0, seat + 0.04, 0]} mat={mats.leather} />,
        <Box key="back" size={[0.42, 0.26, 0.06]} at={[0, seat + 0.2, -0.19]} rot={[-0.08, 0, 0]} mat={mats.leather} />,
      )
      break
    }
    case 'plant':
      parts.push(<Cyl key="pot" r={0.2} r2={0.16} h={0.45} at={[0, 0.225, 0]} mat={mats.stone} />)
      ;[
        [0, 0.8, 0, 0.24],
        [0.1, 1.05, 0.05, 0.2],
        [-0.1, 1.15, -0.04, 0.18],
        [0.02, 1.3, 0, 0.14],
      ].forEach(([x, y, z, r], i) =>
        parts.push(
          <mesh key={`f${i}`} position={[x!, y!, z!]} material={mats.leaf} castShadow>
            <icosahedronGeometry args={[r!, 1]} />
          </mesh>,
        ),
      )
      parts.push(<Cyl key="stem" r={0.015} h={0.5} at={[0, 0.65, 0]} mat={mats.walnut} />)
      break
  }
  return <group>{parts}</group>
}
