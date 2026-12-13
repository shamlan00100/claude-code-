/**
 * The 3D booth: shell from booth data, the vendor's pieces, soft light and contact shadows.
 * Loaded lazily (three.js is large); renders only when something changes (frameloop "demand").
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber'
import { ContactShadows, Environment, Lightformer, OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import { FASCIA_HEIGHT, MODULE_SIZE, WALL_HEIGHT, type DesignConfig, type DesignModule, type Mood, type Shell } from './model'
import { makeMaterial, nameTexture, themeColour, type Finish } from './materials'

export interface SceneProps {
  shell: Shell
  config: DesignConfig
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

const T = 0.06 // wall thickness

const MOODS: Record<Mood, { env: number; ambient: number; key: number; warm: boolean; spots: number; bg: number }> = {
  'warm-gallery': { env: 0.55, ambient: 0.25, key: 1.5, warm: true, spots: 7, bg: 1 },
  'bright-retail': { env: 0.95, ambient: 0.5, key: 1.7, warm: false, spots: 3, bg: 1.06 },
  evening: { env: 0.22, ambient: 0.1, key: 0.6, warm: true, spots: 10, bg: 0.45 },
}

export default function Scene(props: SceneProps) {
  const { shell } = props
  const span = Math.max(shell.width, shell.depth)
  return (
    <Canvas
      frameloop="demand"
      dpr={[1, 1.75]}
      gl={{ preserveDrawingBuffer: true, antialias: true }}
      camera={{ fov: 38, position: [span * 0.35, 2.3, shell.depth / 2 + span * 1.15 + 1.8], near: 0.1, far: 80 }}
      onPointerMissed={() => props.onSelect(null)}
      style={{ touchAction: 'none' }}
    >
      <Booth {...props} />
    </Canvas>
  )
}

function Booth({ shell, config, selectedId, clashIds, logoUrl, businessName, brandColour, label, onSelect, onMove, onCapture }: SceneProps) {
  const mood = MOODS[config.mood]
  const { gl, scene, camera, invalidate, size } = useThree()
  const [drag, setDrag] = useState<{ id: string; dx: number; dz: number } | null>(null)

  // Frame the whole booth and its fascia, whatever the screen's shape (a phone is narrow).
  useEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return
    const v = (camera.fov * Math.PI) / 180
    const h = 2 * Math.atan(Math.tan(v / 2) * (size.width / Math.max(1, size.height)))
    const halfW = Math.max(shell.width, shell.depth) * 0.62 + 0.35
    const dist = Math.max(halfW / Math.tan(h / 2), 1.75 / Math.tan(v / 2)) + shell.depth / 2
    const dir = new THREE.Vector3(0.32, 0.42, 1).normalize()
    camera.position.copy(dir.multiplyScalar(dist)).add(new THREE.Vector3(0, 1.05, 0))
    camera.lookAt(0, 1.05, 0)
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

  // Theme colours are read once per theme switch; a re-render is enough to pick them up.
  const theme = typeof document !== 'undefined' ? document.documentElement.dataset.theme : ''
  const colours = useMemo(() => {
    void theme
    return {
      bg: themeColour('mat-hall').multiplyScalar(mood.bg),
      hall: themeColour('mat-hall'),
      accent: themeColour('accent', 'rgb(18, 168, 106)'),
      warning: themeColour('warning', 'rgb(180, 83, 9)'),
      warm: themeColour('mat-warm-light', 'rgb(255, 226, 189)'),
      cool: themeColour('mat-cool-light', 'rgb(244, 247, 255)'),
      ink: themeColour('mat-black'),
    }
  }, [mood.bg, theme])

  const mats = useMaterials(config, shell, brandColour)
  const light = mood.warm ? colours.warm : colours.cool

  return (
    <>
      <color attach="background" args={[colours.bg]} />
      <ambientLight intensity={mood.ambient} color={light} />
      <directionalLight position={[-3, 5, 6]} intensity={mood.key} color={light} />
      <Environment resolution={64} frames={1}>
        <Lightformer form="rect" intensity={2} position={[0, 6, 4]} scale={[10, 4, 1]} rotation-x={Math.PI / 2} />
        <Lightformer form="rect" intensity={1} position={[-6, 2, 2]} scale={[4, 3, 1]} rotation-y={Math.PI / 2} />
        <Lightformer form="rect" intensity={0.6} position={[6, 2, 2]} scale={[4, 3, 1]} rotation-y={-Math.PI / 2} />
      </Environment>
      <group>
        <Downlights shell={shell} intensity={mood.spots} colour={colours.warm} />
      </group>

      {/* Hall floor around the booth */}
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.002, 0]}>
        <planeGeometry args={[40, 40]} />
        <meshStandardMaterial color={colours.hall} roughness={0.9} />
      </mesh>

      <Shell3D shell={shell} mats={mats} logoUrl={logoUrl} businessName={businessName} label={label} config={config} ink={colours.ink} />

      {config.modules.map((m) => (
        <group
          key={m.id}
          position={[m.x, 0.04, m.z]}
          rotation-y={(-m.rot * Math.PI) / 180}
          onPointerDown={(e: ThreeEvent<PointerEvent>) => {
            e.stopPropagation()
            onSelect(m.id)
            setDrag({ id: m.id, dx: e.point.x - m.x, dz: e.point.z - m.z })
          }}
        >
          <Piece m={m} mats={mats} />
          {(selectedId === m.id || clashIds.has(m.id)) && <Pad m={m} colour={clashIds.has(m.id) ? colours.warning : colours.accent} />}
        </group>
      ))}

      {drag && (
        <mesh
          rotation-x={-Math.PI / 2}
          position={[0, 0.04, 0]}
          onPointerMove={(e: ThreeEvent<PointerEvent>) => {
            e.stopPropagation()
            onMove(drag.id, e.point.x - drag.dx, e.point.z - drag.dz)
          }}
          onPointerUp={() => setDrag(null)}
        >
          <planeGeometry args={[40, 40]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}

      <ContactShadows position={[0, 0.045, 0]} scale={Math.max(shell.width, shell.depth) * 2.2} opacity={0.5} blur={2.4} far={2.6} resolution={512} />
      <OrbitControls
        makeDefault
        enabled={!drag}
        enablePan={false}
        target={[0, 1.05, 0]}
        minDistance={2.2}
        maxDistance={24}
        minPolarAngle={0.25}
        maxPolarAngle={Math.PI / 2 - 0.06}
        onChange={() => invalidate()}
      />
    </>
  )
}

type Mats = ReturnType<typeof useMaterials>

function useMaterials(config: DesignConfig, shell: Shell, brand?: string) {
  const mats = useMemo(() => {
    const m = (f: Finish, repeat?: [number, number]) => makeMaterial(f, { repeat, brand })
    const accent = config.accent
    return {
      floor: m(config.floor, [shell.width, shell.depth]),
      backWall: m(config.walls, [shell.width, WALL_HEIGHT]),
      sideWall: m(config.walls, [shell.depth, WALL_HEIGHT]),
      fascia: m('plaster'),
      trim: m(accent === 'oak' || accent === 'walnut' ? 'matte-black' : accent),
      body: m(accent === 'brass' ? 'walnut' : accent, [1.5, 1]),
      frame: m(accent === 'brass' ? 'brass' : accent === 'brand' ? 'oak' : accent, [1, 2]),
      top: m('travertine', [1.5, 0.6]),
      oak: m('oak', [1.2, 0.5]),
      black: m('matte-black'),
      brass: m('brass'),
      linen: m('linen', [1, 1]),
      plaster: m('plaster'),
      walnut: m('walnut', [1, 1]),
      glass: m('glass'),
      leaf: m('leaf'),
      stone: m('travertine', [0.5, 0.5]),
      brandAccent: m('brand'),
    }
  }, [config.accent, config.floor, config.walls, shell.width, shell.depth, brand])
  useEffect(() => () => Object.values(mats).forEach((x) => x.dispose()), [mats])
  return mats
}

function Box({ size, at, mat }: { size: [number, number, number]; at: [number, number, number]; mat: THREE.Material }) {
  return (
    <mesh position={at} material={mat}>
      <boxGeometry args={size} />
    </mesh>
  )
}

function Cyl({ r, h, at, mat, r2, seg = 20 }: { r: number; h: number; at: [number, number, number]; mat: THREE.Material; r2?: number; seg?: number }) {
  return (
    <mesh position={at} material={mat}>
      <cylinderGeometry args={[r, r2 ?? r, h, seg]} />
    </mesh>
  )
}

function Shell3D({ shell, mats, logoUrl, businessName, label, config, ink }: { shell: Shell; mats: Mats; logoUrl: string | null; businessName: string; label: string; config: DesignConfig; ink: THREE.Color }) {
  const { width: w, depth: d, walls } = shell
  const fy = WALL_HEIGHT - FASCIA_HEIGHT / 2
  return (
    <group>
      <Box size={[w, 0.04, d]} at={[0, 0.02, 0]} mat={mats.floor} />
      {walls.back && <Box size={[w + (walls.left ? T : 0) + (walls.right ? T : 0), WALL_HEIGHT, T]} at={[((walls.right ? T : 0) - (walls.left ? T : 0)) / 2, WALL_HEIGHT / 2, -d / 2 - T / 2]} mat={mats.backWall} />}
      {walls.left && <Box size={[T, WALL_HEIGHT, d]} at={[-w / 2 - T / 2, WALL_HEIGHT / 2, 0]} mat={mats.sideWall} />}
      {walls.right && <Box size={[T, WALL_HEIGHT, d]} at={[w / 2 + T / 2, WALL_HEIGHT / 2, 0]} mat={mats.sideWall} />}
      {/* Open booths still get slim corner posts at the back to carry the fascia frame. */}
      {!walls.back && !walls.left && <Box size={[0.05, WALL_HEIGHT, 0.05]} at={[-w / 2 + 0.025, WALL_HEIGHT / 2, -d / 2 + 0.025]} mat={mats.trim} />}
      {!walls.back && !walls.right && <Box size={[0.05, WALL_HEIGHT, 0.05]} at={[w / 2 - 0.025, WALL_HEIGHT / 2, -d / 2 + 0.025]} mat={mats.trim} />}
      {/* Front posts and fascia */}
      <Box size={[0.05, WALL_HEIGHT - FASCIA_HEIGHT, 0.05]} at={[-w / 2 + 0.025, (WALL_HEIGHT - FASCIA_HEIGHT) / 2, d / 2 - 0.025]} mat={mats.trim} />
      <Box size={[0.05, WALL_HEIGHT - FASCIA_HEIGHT, 0.05]} at={[w / 2 - 0.025, (WALL_HEIGHT - FASCIA_HEIGHT) / 2, d / 2 - 0.025]} mat={mats.trim} />
      <Box size={[w, FASCIA_HEIGHT, 0.06]} at={[0, fy, d / 2 - 0.03]} mat={mats.fascia} />
      <Box size={[w, 0.025, 0.07]} at={[0, WALL_HEIGHT - FASCIA_HEIGHT - 0.0125, d / 2 - 0.03]} mat={mats.trim} />
      {config.logo.fascia && (
        <Sign url={logoUrl} name={businessName} ink={ink} maxW={w * 0.8} maxH={FASCIA_HEIGHT * 0.66} at={[0, fy, d / 2 + 0.002]} />
      )}
      {config.logo.backWall && walls.back && (
        <Sign url={logoUrl} name={businessName} ink={ink} maxW={Math.min(1.4, w * 0.5)} maxH={0.55} at={[0, 1.65, -d / 2 + 0.004]} />
      )}
      {/* Booth number on the fascia's end, small, like a venue plate */}
      <Sign url={null} name={label} ink={ink} maxW={0.3} maxH={0.12} at={[w / 2 - 0.22, fy - 0.12, d / 2 + 0.002]} />
    </group>
  )
}

/** The vendor's uploaded logo (never generated), or their name, on a flat plane. */
function Sign({ url, name, ink, maxW, maxH, at }: { url: string | null; name: string; ink: THREE.Color; maxW: number; maxH: number; at: [number, number, number] }) {
  const { invalidate } = useThree()
  const [loaded, setLoaded] = useState<{ url: string; texture: THREE.Texture; aspect: number } | null>(null)
  useEffect(() => {
    if (!url) return
    let live = true
    new THREE.TextureLoader().load(
      url,
      (t) => {
        t.colorSpace = THREE.SRGBColorSpace
        t.anisotropy = 4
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
      <meshStandardMaterial map={sign.texture} transparent roughness={0.6} polygonOffset polygonOffsetFactor={-1} />
    </mesh>
  )
}

function Downlights({ shell, intensity, colour }: { shell: Shell; intensity: number; colour: THREE.Color }) {
  const n = shell.width > 3.5 ? 3 : 2
  const xs = Array.from({ length: n }, (_, i) => -shell.width / 2 + ((i + 0.5) * shell.width) / n)
  return (
    <>
      {xs.map((x) => (
        <SpotAt key={x} x={x} shell={shell} intensity={intensity} colour={colour} />
      ))}
    </>
  )
}

function SpotAt({ x, shell, intensity, colour }: { x: number; shell: Shell; intensity: number; colour: THREE.Color }) {
  const target = useMemo(() => {
    const o = new THREE.Object3D()
    o.position.set(x, 0, -shell.depth / 4)
    return o
  }, [x, shell.depth])
  return (
    <>
      <primitive object={target} />
      <spotLight position={[x, WALL_HEIGHT - 0.1, shell.depth / 2 - 0.2]} target={target} angle={0.75} penumbra={0.8} intensity={intensity} distance={6} decay={1.6} color={colour} />
    </>
  )
}

function Pad({ m, colour }: { m: DesignModule; colour: THREE.Color }) {
  const s = MODULE_SIZE[m.kind]
  return (
    <mesh position={[0, 0.006, 0]}>
      <boxGeometry args={[s.w + 0.08, 0.008, s.d + 0.08]} />
      <meshBasicMaterial color={colour} transparent opacity={0.55} depthWrite={false} />
    </mesh>
  )
}

/** One piece of furniture, drawn in its own axes: width along x, depth along z, customer side at +z. */
function Piece({ m, mats }: { m: DesignModule; mats: Mats }) {
  const { w, d, h } = MODULE_SIZE[m.kind]
  const parts: ReactNode[] = []
  const counterRun = (cw: number, cd: number, cx: number, cz: number, key: string) => {
    parts.push(
      <Box key={`${key}p`} size={[cw - 0.04, 0.08, cd - 0.08]} at={[cx, 0.04, cz - 0.02]} mat={mats.black} />,
      <Box key={`${key}b`} size={[cw, h - 0.14, cd - 0.04]} at={[cx, 0.08 + (h - 0.14) / 2, cz]} mat={mats.body} />,
      <Box key={`${key}t`} size={[cw + 0.02, 0.06, cd]} at={[cx, h - 0.03, cz]} mat={mats.top} />,
    )
  }
  switch (m.kind) {
    case 'counter':
      counterRun(w, d, 0, 0, 'c')
      break
    case 'counter-l':
      counterRun(w, 0.6, 0, d / 2 - 0.3, 'a')
      counterRun(0.6, d - 0.6, -w / 2 + 0.3, -0.3, 'b')
      break
    case 'island':
      counterRun(w - 0.05, d - 0.05, 0, 0, 'i')
      break
    case 'shelving': {
      parts.push(
        <Box key="l" size={[0.03, h, d]} at={[-w / 2 + 0.015, h / 2, 0]} mat={mats.frame} />,
        <Box key="r" size={[0.03, h, d]} at={[w / 2 - 0.015, h / 2, 0]} mat={mats.frame} />,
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
      const metal = mats.frame
      parts.push(
        <Cyl key="pl" r={0.015} h={h} at={[-w / 2 + 0.03, h / 2, 0]} mat={metal} />,
        <Cyl key="pr" r={0.015} h={h} at={[w / 2 - 0.03, h / 2, 0]} mat={metal} />,
        <mesh key="rail" position={[0, h - 0.05, 0]} rotation-z={Math.PI / 2} material={metal}>
          <cylinderGeometry args={[0.014, 0.014, w - 0.04, 12]} />
        </mesh>,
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
        <mesh key="torso" position={[0, 1.27, 0]} material={mats.linen}>
          <capsuleGeometry args={[0.16, 0.42, 6, 16]} />
        </mesh>,
        <Cyl key="neck" r={0.045} h={0.12} at={[0, 1.6, 0]} mat={mats.plaster} />,
        <mesh key="head" position={[0, 1.71, 0]} material={mats.plaster}>
          <sphereGeometry args={[0.095, 20, 16]} />
        </mesh>,
      )
      break
    case 'display-case':
      parts.push(
        <Box key="p" size={[w, 0.75, d]} at={[0, 0.375, 0]} mat={mats.body} />,
        <Box key="t" size={[w + 0.01, 0.02, d + 0.01]} at={[0, 0.76, 0]} mat={mats.trim} />,
        <Box key="g" size={[w - 0.02, 0.24, d - 0.02]} at={[0, 0.89, 0]} mat={mats.glass} />,
        <Box key="i1" size={[0.12, 0.05, 0.12]} at={[-w / 4, 0.795, 0]} mat={mats.brass} />,
        <Box key="i2" size={[0.12, 0.08, 0.12]} at={[0, 0.81, 0]} mat={mats.stone} />,
        <Box key="i3" size={[0.12, 0.05, 0.12]} at={[w / 4, 0.795, 0]} mat={mats.brass} />,
      )
      break
    case 'table':
      parts.push(<Box key="t" size={[w, 0.04, d]} at={[0, h - 0.02, 0]} mat={mats.oak} />)
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const)
        parts.push(<Box key={`l${sx}${sz}`} size={[0.04, h - 0.04, 0.04]} at={[sx * (w / 2 - 0.06), (h - 0.04) / 2, sz * (d / 2 - 0.06)]} mat={mats.black} />)
      break
    case 'stool':
      parts.push(
        <Cyl key="s" r={0.19} h={0.05} at={[0, h - 0.025, 0]} mat={mats.oak} />,
        <Cyl key="p" r={0.022} h={h - 0.05} at={[0, (h - 0.05) / 2, 0]} mat={mats.black} />,
        <Cyl key="b" r={0.17} h={0.02} at={[0, 0.01, 0]} mat={mats.black} />,
      )
      break
    case 'plant':
      parts.push(<Cyl key="pot" r={0.2} r2={0.16} h={0.45} at={[0, 0.225, 0]} mat={mats.stone} />)
      ;[
        [0, 0.8, 0, 0.24],
        [0.1, 1.05, 0.05, 0.2],
        [-0.1, 1.15, -0.04, 0.18],
        [0.02, 1.3, 0, 0.14],
      ].forEach(([x, y, z, r], i) =>
        parts.push(
          <mesh key={`f${i}`} position={[x!, y!, z!]} material={mats.leaf}>
            <icosahedronGeometry args={[r!, 1]} />
          </mesh>,
        ),
      )
      parts.push(<Cyl key="stem" r={0.015} h={0.5} at={[0, 0.65, 0]} mat={mats.walnut} />)
      break
  }
  return <group>{parts}</group>
}
