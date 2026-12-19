import * as THREE from 'three';
import type { AgentId, FamilyState, Room } from '../engine/types.js';

/**
 * 3D dollhouse with depth (Three.js / WebGL): isometric rooms with floor
 * planes + two walls, volumetric furniture, shaded characters moving
 * front-to-back, day/night lighting, rain, neighbourhood context.
 * Quality scales down on weak devices (pixel ratio cap).
 */
const ROOM_POS: Record<Room, [number, number]> = {
  kitchen: [-4.2, -2.2], living: [0.4, -2.2], bedroom: [4.6, -2.2],
  kids: [-4.2, 2.4], bathroom: [0.4, 2.4], garden: [4.6, 2.4], outside: [8.5, 2.4],
};
const ROOM_COLOR: Record<Room, number> = {
  kitchen: 0xf2d8a7, living: 0xe8b48c, bedroom: 0xb8c4e0, kids: 0xf6c6d8,
  bathroom: 0xbfe3dd, garden: 0x8fce7a, outside: 0x9db8d2,
};
const SKIN = 0xc68863;
const OUTFIT: Record<AgentId, number> = { viv: 0xd95f76, bob: 0x3f6fb5, mike: 0xf2b134 };

function box(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({ color, roughness: 0.85 }),
  );
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function character(id: AgentId, scale: number): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.32, 0.75, 6, 14),
    new THREE.MeshStandardMaterial({ color: OUTFIT[id], roughness: 0.7 }),
  );
  body.position.y = 0.85; body.castShadow = true;
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.3, 24, 18),
    new THREE.MeshStandardMaterial({ color: SKIN, roughness: 0.6 }),
  );
  head.position.y = 1.72; head.castShadow = true;
  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.315, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
    new THREE.MeshStandardMaterial({ color: 0x2a1c12, roughness: 0.9 }),
  );
  hair.position.y = 1.76;
  const armGeo = new THREE.CapsuleGeometry(0.11, 0.55, 4, 10);
  const armMat = new THREE.MeshStandardMaterial({ color: OUTFIT[id], roughness: 0.7 });
  const armL = new THREE.Group(); const armR = new THREE.Group();
  const meshL = new THREE.Mesh(armGeo, armMat); meshL.position.y = -0.34; meshL.castShadow = true;
  const meshR = new THREE.Mesh(armGeo, armMat); meshR.position.y = -0.34; meshR.castShadow = true;
  armL.add(meshL); armR.add(meshR);
  armL.position.set(-0.42, 1.28, 0); armR.position.set(0.42, 1.28, 0);
  armL.name = 'armL'; armR.name = 'armR';
  g.add(body, head, hair, armL, armR);
  g.scale.setScalar(scale);
  return g;
}

export class Dollhouse {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.OrthographicCamera;
  private sun = new THREE.DirectionalLight(0xffffff, 2.4);
  private chars = new Map<AgentId, THREE.Group>();
  private targets = new Map<AgentId, THREE.Vector3>();
  private anchors = new Map<AgentId, THREE.Vector3>();
  private wanderAt = new Map<AgentId, number>();
  private rooms = new Map<AgentId, Room>();
  private speaking: AgentId | null = null;
  private listeners: AgentId[] = [];
  private rain: THREE.Points | null = null;
  private clock = new THREE.Clock();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.camera = new THREE.OrthographicCamera(-9, 9, 6.2, -6.2, 0.1, 100);
    this.camera.position.set(11, 11, 11);
    this.camera.lookAt(0.6, 0, 0);

    this.scene.add(new THREE.AmbientLight(0xfff2e0, 0.85));
    this.sun.position.set(8, 14, 6);
    this.sun.castShadow = true;
    this.scene.add(this.sun);

    // Neighbourhood ground + street + trees + neighbour houses.
    this.scene.add(box(30, 0.2, 20, 0x77a86b, 0, -0.35, 2));
    this.scene.add(box(30, 0.22, 2.4, 0x55565c, 0, -0.33, 7.6));
    for (const [x, z] of [[-9, 4], [9.5, -3], [-8.5, -4.5], [7, 5.5]] as const) {
      const trunk = box(0.25, 1.4, 0.25, 0x6b4a2f, x, 0.45, z);
      const canopy = new THREE.Mesh(new THREE.SphereGeometry(1.05, 18, 14),
        new THREE.MeshStandardMaterial({ color: 0x4e8f4a, roughness: 0.9 }));
      canopy.position.set(x, 1.9, z); canopy.castShadow = true;
      this.scene.add(trunk, canopy);
    }
    for (const x of [-10.5, 11]) {
      this.scene.add(box(3.4, 2.6, 3, 0xd9c9ae, x, 1.05, -1));
      const roof = box(3.8, 0.3, 3.4, 0x9c4a3c, x, 2.5, -1);
      roof.rotation.z = x < 0 ? 0.18 : -0.18;
      this.scene.add(roof);
    }

    // Rooms: floor plane + back & side walls + simple volumetric furniture.
    (Object.keys(ROOM_POS) as Room[]).filter((r) => r !== 'outside').forEach((room) => {
      const [x, z] = ROOM_POS[room];
      const g = new THREE.Group();
      g.add(box(4.1, 0.18, 4.1, ROOM_COLOR[room], 0, 0, 0));
      g.add(box(4.1, 2.7, 0.16, 0xf3e6d3, 0, 1.35, -2.02));
      g.add(box(0.16, 2.7, 4.1, 0xe9d9c2, -2.02, 1.35, 0));
      if (room === 'kitchen') g.add(box(2.6, 1, 0.8, 0xffffff, -0.4, 0.55, -1.5), box(0.9, 1.9, 0.8, 0xc9d4dc, 1.4, 1, -1.5));
      if (room === 'living') g.add(box(2.4, 0.8, 1, 0x7a4a6b, 0, 0.45, -1.2), box(1.8, 1.1, 0.1, 0x1c1c22, 0, 1.5, -1.9));
      if (room === 'bedroom') g.add(box(2.2, 0.7, 3, 0x8fa3cc, -0.6, 0.4, 0));
      if (room === 'kids') g.add(box(1.4, 0.6, 2.4, 0xf2a7c3, -1, 0.35, 0), box(0.5, 0.5, 0.5, 0xf2b134, 1, 0.3, 1));
      if (room === 'bathroom') g.add(box(1.8, 0.8, 0.9, 0xffffff, -0.8, 0.45, -1.2));
      if (room === 'garden') g.add(box(1.6, 0.15, 1.6, 0xd9b380, 0, 0.1, 0));
      g.position.set(x, 0, z);
      this.scene.add(g);
    });
    // Dabba-nagar: the moving boxes, shrinking as days pass (scaled in update).
    this.scene.add(box(0.9, 0.9, 0.9, 0xc9a06b, -1.6, 0.5, -0.6));
    this.scene.add(box(0.7, 0.7, 0.7, 0xb98f57, -0.7, 0.4, -0.4));

    (['viv', 'bob', 'mike'] as AgentId[]).forEach((id) => {
      const c = character(id, id === 'mike' ? 0.58 : 1);
      this.chars.set(id, c);
      this.targets.set(id, new THREE.Vector3());
      this.anchors.set(id, new THREE.Vector3());
      this.wanderAt.set(id, Math.random() * 4);
      this.scene.add(c);
    });

    // Rain particles (toggled by weather).
    const rainGeo = new THREE.BufferGeometry();
    const pts = new Float32Array(900 * 3);
    for (let i = 0; i < 900; i++) {
      pts[i * 3] = (Math.random() - 0.5) * 24;
      pts[i * 3 + 1] = Math.random() * 10;
      pts[i * 3 + 2] = (Math.random() - 0.5) * 16;
    }
    rainGeo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    this.rain = new THREE.Points(rainGeo, new THREE.PointsMaterial({ color: 0x9fc4e8, size: 0.07 }));
    this.rain.visible = false;
    this.scene.add(this.rain);

    const resize = () => {
      const parent = canvas.parentElement!;
      const w = parent.clientWidth, h = parent.clientHeight;
      this.renderer.setSize(w, h, false);
      const aspect = w / h, view = 6.4;
      this.camera.left = -view * aspect; this.camera.right = view * aspect;
      this.camera.top = view; this.camera.bottom = -view;
      this.camera.updateProjectionMatrix();
    };
    new ResizeObserver(resize).observe(canvas.parentElement!);
    resize();
    this.loop();
  }

  update(state: FamilyState): void {
    (Object.keys(state.agents) as AgentId[]).forEach((id, i) => {
      const [x, z] = ROOM_POS[state.agents[id].room];
      const anchor = this.anchors.get(id)!;
      const roomChanged = this.rooms.get(id) !== state.agents[id].room;
      anchor.set(x + (i - 1) * 0.9, 0.1, z + 0.4);
      if (roomChanged) {
        this.rooms.set(id, state.agents[id].room);
        this.targets.get(id)!.copy(anchor);
        this.wanderAt.set(id, this.clock.elapsedTime + 2 + Math.random() * 4);
        // First placement: start at home anchor instead of gliding from origin.
        if (this.chars.get(id)!.position.lengthSq() === 0) this.chars.get(id)!.position.copy(anchor);
      }
      if (id === 'mike') {
        const age = state.agents.mike.ageYears;
        this.chars.get(id)!.scale.setScalar(Math.min(1, 0.58 + (age - 2) * 0.045));
      }
    });
    // Day/night lighting from simulated hour.
    const t = state.hour / 24;
    const daylight = Math.max(0.12, Math.sin(Math.PI * Math.max(0, Math.min(1, (state.hour - 6) / 12))));
    this.sun.intensity = 0.25 + daylight * 2.2;
    this.sun.color.setHSL(0.09 + daylight * 0.04, 0.65, 0.55 + daylight * 0.15);
    this.scene.background = new THREE.Color().setHSL(0.62, 0.45, 0.08 + daylight * 0.5);
    if (this.rain) this.rain.visible = /rain/.test(state.weather);
    void t;
  }

  /**
   * Mark who is speaking; everyone else LISTENS: they stop wandering,
   * turn to face the speaker, and nod attentively until their turn.
   * Null clears (idle wandering resumes).
   */
  setSpeaking(id: AgentId | null, listeners: AgentId[] = []): void {
    this.speaking = id;
    this.listeners = listeners.filter((l) => l !== id);
    if (id) {
      // Speaker steps toward the nearest listener / room centre.
      const anchor = this.anchors.get(id)!;
      const listener = this.listeners[0];
      const dest = listener
        ? this.chars.get(listener)!.position.clone().lerp(anchor, 0.45)
        : anchor.clone();
      dest.y = 0.1;
      this.targets.get(id)!.copy(dest);
      this.wanderAt.set(id, this.clock.elapsedTime + 6);
    }
  }

  /** Head position in stage-normalised coordinates (0..1) for DOM bubbles. */
  screenPosition(id: AgentId): { x: number; y: number } {
    const group = this.chars.get(id)!;
    const v = group.position.clone();
    v.y += 2.25 * group.scale.x;
    v.project(this.camera);
    return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 };
  }

  private loop = (): void => {
    requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const time = this.clock.elapsedTime;
    for (const [id, group] of this.chars) {
      const target = this.targets.get(id)!;
      const anchor = this.anchors.get(id)!;
      // Idle life: wander to a new spot in the room every few seconds.
      if (!this.speaking && time >= (this.wanderAt.get(id) ?? 0)) {
        const spread = this.rooms.get(id) === 'outside' ? 2.2 : 1.35;
        target.set(
          anchor.x + (Math.random() * 2 - 1) * spread,
          0.1,
          anchor.z + (Math.random() * 2 - 1) * spread * 0.8,
        );
        this.wanderAt.set(id, time + 4 + Math.random() * 6);
      }
      const dx = target.x - group.position.x;
      const dz = target.z - group.position.z;
      const dist = Math.hypot(dx, dz);
      const speed = id === 'mike' ? 1.15 : 0.85; // Mike scampers
      const moving = dist > 0.06;
      if (moving) {
        const step = Math.min(dist, speed * dt);
        group.position.x += (dx / dist) * step;
        group.position.z += (dz / dist) * step;
        const want = Math.atan2(dx, dz);
        let diff = want - group.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        group.rotation.y += diff * Math.min(1, dt * 8);
      } else if (this.speaking && id !== this.speaking) {
        // Listening: face the speaker.
        const sp = this.chars.get(this.speaking)!.position;
        const want = Math.atan2(sp.x - group.position.x, sp.z - group.position.z);
        let diff = want - group.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        group.rotation.y += diff * Math.min(1, dt * 6);
      } else if (id === this.speaking && this.listeners.length) {
        const lp = this.chars.get(this.listeners[0])!.position;
        group.rotation.y = Math.atan2(lp.x - group.position.x, lp.z - group.position.z);
      } else {
        group.rotation.y += Math.sin(time * 0.7 + group.position.x) * dt * 0.25;
      }
      const talking = id === this.speaking;
      const listening = !!this.speaking && !talking;
      // Attentive nod while listening; upright otherwise.
      group.rotation.x = listening && !moving
        ? Math.max(0, Math.sin(time * 2.2 + group.position.x)) * 0.09
        : 0;
      group.position.y = 0.1
        + (moving ? Math.abs(Math.sin(time * 10)) * 0.09 : Math.sin(time * 1.9 + group.position.x * 2) * 0.025)
        + (talking ? Math.abs(Math.sin(time * 6)) * 0.05 : 0);
      const armL = group.getObjectByName('armL');
      const armR = group.getObjectByName('armR');
      if (armL && armR) {
        if (talking) {
          armL.rotation.z = 2.4 + Math.sin(time * 7) * 0.45;
          armR.rotation.z = -2.4 - Math.cos(time * 7) * 0.45;
        } else if (listening && !moving) {
          // Still, attentive pose — hands quiet while someone else speaks.
          armL.rotation.z = 0.28;
          armR.rotation.z = -0.28;
        } else if (moving) {
          armL.rotation.z = Math.sin(time * 10) * 0.55;
          armR.rotation.z = -Math.sin(time * 10) * 0.55;
        } else {
          armL.rotation.z = 0.12 + Math.sin(time * 1.9) * 0.08;
          armR.rotation.z = -0.12 - Math.sin(time * 1.9) * 0.08;
        }
      }
    }
    if (this.rain?.visible) {
      const pos = this.rain.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) - dt * 7;
        if (y < 0) y = 10;
        pos.setY(i, y);
      }
      pos.needsUpdate = true;
    }
    this.renderer.render(this.scene, this.camera);
  };
}
