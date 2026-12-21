import { useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';

function CoreAssembly({ reducedMotion, compact }: { reducedMotion: boolean; compact: boolean }) {
  const groupRef = useRef<THREE.Group>(null);
  const innerRef = useRef<THREE.Mesh>(null);
  const ring1Ref = useRef<THREE.Mesh>(null);
  const ring2Ref = useRef<THREE.Mesh>(null);
  const pointsRef = useRef<THREE.Points>(null);

  const particleCount = compact ? 520 : 1350;

  const { positions, colors } = useMemo(() => {
    const pos = new Float32Array(particleCount * 3);
    const col = new Float32Array(particleCount * 3);
    const cyan = new THREE.Color('#22d3ee');
    const violet = new THREE.Color('#a78bfa');
    const amber = new THREE.Color('#f59e0b');

    for (let i = 0; i < particleCount; i++) {
      const r = 2.6 + Math.random() * 5.8;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.65;
      pos[i * 3 + 2] = r * Math.cos(phi);

      const pick = i % 10;
      const c = pick === 0 ? amber : pick % 3 === 0 ? violet : cyan;
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    return { positions: pos, colors: col };
  }, [particleCount]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const speed = reducedMotion ? 0.12 : 1;
    const t = state.clock.elapsedTime;

    if (groupRef.current) {
      const targetRotY = state.pointer.x * 0.42;
      const targetRotX = -state.pointer.y * 0.28;
      const damp = 1 - Math.exp(-3.5 * dt);
      groupRef.current.rotation.y += (targetRotY - groupRef.current.rotation.y) * damp;
      groupRef.current.rotation.x += (targetRotX - groupRef.current.rotation.x) * damp;
    }

    if (innerRef.current) {
      innerRef.current.rotation.y += dt * 0.28 * speed;
      innerRef.current.rotation.x += dt * 0.14 * speed;
      const scale = 1 + Math.sin(t * 1.4) * 0.03 * speed;
      innerRef.current.scale.setScalar(scale);
    }

    if (ring1Ref.current) {
      ring1Ref.current.rotation.z += dt * 0.22 * speed;
    }
    if (ring2Ref.current) {
      ring2Ref.current.rotation.z -= dt * 0.16 * speed;
    }
    if (pointsRef.current) {
      pointsRef.current.rotation.y += dt * 0.045 * speed;
    }
  });

  return (
    <group ref={groupRef}>
      {/* Wireframe geodesic stellar core */}
      <mesh ref={innerRef}>
        <icosahedronGeometry args={[1.45, 2]} />
        <meshStandardMaterial
          color="#22d3ee"
          emissive="#0891b2"
          emissiveIntensity={0.85}
          wireframe
          transparent
          opacity={0.72}
        />
      </mesh>

      {/* Subtle glowing inner nucleus */}
      <mesh>
        <octahedronGeometry args={[0.72, 0]} />
        <meshStandardMaterial
          color="#f59e0b"
          emissive="#f59e0b"
          emissiveIntensity={1.2}
          roughness={0.2}
          metalness={0.8}
          transparent
          opacity={0.78}
        />
      </mesh>

      {/* Dual tilted orbital rings */}
      <mesh ref={ring1Ref} rotation={[Math.PI / 2.6, 0.3, 0]}>
        <torusGeometry args={[2.35, 0.014, 16, 120]} />
        <meshBasicMaterial color="#38bdf8" transparent opacity={0.52} />
      </mesh>

      <mesh ref={ring2Ref} rotation={[-Math.PI / 3.1, -0.45, 0.4]}>
        <torusGeometry args={[2.95, 0.01, 16, 140]} />
        <meshBasicMaterial color="#a78bfa" transparent opacity={0.38} />
      </mesh>

      {/* Orbital particle field */}
      <points ref={pointsRef}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[colors, 3]} />
        </bufferGeometry>
        <pointsMaterial
          size={0.042}
          vertexColors
          transparent
          opacity={0.82}
          sizeAttenuation
          depthWrite={false}
        />
      </points>
    </group>
  );
}

export default function ObservatoryScene() {
  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const compact = typeof window !== 'undefined' && window.innerWidth < 768;

  return (
    <div className="relative h-full w-full select-none">
      <Canvas
        dpr={[1, 1.75]}
        camera={{ position: [0, 0, 6.4], fov: 46 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      >
        <ambientLight intensity={0.45} />
        <pointLight position={[5, 5, 5]} intensity={1.8} color="#22d3ee" />
        <pointLight position={[-5, -4, 3]} intensity={1.1} color="#a78bfa" />
        <CoreAssembly reducedMotion={reducedMotion} compact={compact} />
      </Canvas>
    </div>
  );
}
