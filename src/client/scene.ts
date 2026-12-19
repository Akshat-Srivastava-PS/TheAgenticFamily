import * as THREE from 'three';
import { deriveSceneEffects, type SceneEffects } from '../engine/events.js';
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

function character(id: AgentId, scale: number, outfit?: number): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.32, 0.75, 6, 14),
    new THREE.MeshStandardMaterial({ color: outfit ?? OUTFIT[id], roughness: 0.7 }),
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
  const armMat = new THREE.MeshStandardMaterial({ color: outfit ?? OUTFIT[id], roughness: 0.7 });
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
  private ambient = new THREE.AmbientLight(0xfff2e0, 0.85);
  private fx: SceneEffects | null = null;
  private visitorGroup = new THREE.Group();
  private visitorKey = '';
  private decorGroup = new THREE.Group();
  private propGroup = new THREE.Group();
  private propKey = '';
  private candle = new THREE.PointLight(0xffb45e, 0, 9, 1.6);
  private candleFlames: THREE.Mesh[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.camera = new THREE.OrthographicCamera(-9, 9, 6.2, -6.2, 0.1, 100);
    this.camera.position.set(11, 11, 11);
    this.camera.lookAt(0.6, 0, 0);

    this.scene.add(this.ambient);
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

    // God-mode surroundings: visitor figures, decorations, props, candles.
    this.scene.add(this.visitorGroup, this.decorGroup, this.propGroup);
    this.candle.position.set(0.4, 1.6, -1.2);
    this.scene.add(this.candle);
    for (const [x, z] of [[-0.3, -1.4], [0.4, -1.1], [1.1, -1.4]] as const) {
      const stick = box(0.09, 0.42, 0.09, 0xf5ead2, x, 0.85, z);
      const flame = new THREE.Mesh(
        new THREE.SphereGeometry(0.09, 12, 10),
        new THREE.MeshBasicMaterial({ color: 0xffc46b }),
      );
      flame.position.set(x, 1.14, z);
      flame.visible = false;
      this.candleFlames.push(flame);
      this.scene.add(stick, flame);
    }
    this.buildDecorations();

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
    // God-mode surroundings reshape the scene from active event arcs.
    const fx = deriveSceneEffects(state);
    this.fx = fx;
    if (this.rain) {
      this.rain.visible = fx.raining;
      (this.rain.material as THREE.PointsMaterial).size = fx.storm ? 0.11 : 0.07;
    }
    if (fx.powerCut) {
      // Lights out: dim sun/ambient, candle glow takes over (flicker in loop).
      this.sun.intensity = Math.min(this.sun.intensity, 0.18);
      this.ambient.intensity = 0.22;
      this.scene.background = new THREE.Color(0x14101e);
    } else {
      this.ambient.intensity = 0.85;
    }
    this.candleFlames.forEach((f) => { f.visible = fx.powerCut; });
    if (!fx.powerCut) this.candle.intensity = 0;
    this.decorGroup.visible = fx.decorations;
    const vKey = fx.visitors.map((v) => v.name).join('|');
    if (vKey !== this.visitorKey) {
      this.visitorKey = vKey;
      this.buildVisitors(fx);
    }
    const pKey = fx.props.map((p) => `${p.kind}:${p.label}`).join('|');
    if (pKey !== this.propKey) {
      this.propKey = pKey;
      this.buildProps(fx);
    }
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

  private buildVisitors(fx: SceneEffects): void {
    this.visitorGroup.clear();
    const outfits = [0x7a4a9c, 0x2e8b74, 0xb5541e, 0x546e7a];
    fx.visitors.forEach((visitor, i) => {
      const figure = character('viv', 0.97, outfits[i % outfits.length]);
      const [x, z] = ROOM_POS[visitor.room];
      figure.position.set(x - 1.3 + i * 1.1, 0.1, z + 1.15);
      // Name label sprite above the visitor's head.
      const canvas = document.createElement('canvas');
      canvas.width = 256; canvas.height = 64;
      const g = canvas.getContext('2d')!;
      g.fillStyle = 'rgba(20,14,10,0.78)';
      g.beginPath(); g.roundRect(28, 8, 200, 48, 24); g.fill();
      g.fillStyle = '#ffd9a0';
      g.font = 'bold 30px system-ui, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(visitor.name, 128, 34);
      const label = new THREE.Sprite(new THREE.SpriteMaterial({
        map: new THREE.CanvasTexture(canvas), transparent: true, depthTest: false,
      }));
      label.scale.set(1.7, 0.42, 1);
      label.position.y = 2.45;
      figure.add(label);
      this.visitorGroup.add(figure);
    });
  }

  private buildDecorations(): void {
    const colours = [0xe74c3c, 0xf2b134, 0x2e8b74, 0x3f6fb5, 0xd95f76, 0x9b59b6];
    // Bunting across the living room + balloons in corners.
    for (let i = 0; i < 14; i++) {
      const flag = box(0.34, 0.44, 0.04, colours[i % colours.length],
        -3.4 + i * 0.55, 2.75 - Math.sin((i / 13) * Math.PI) * 0.35, -3.6);
      flag.rotation.z = (i % 2 ? 1 : -1) * 0.18;
      this.decorGroup.add(flag);
      const flag2 = box(0.34, 0.44, 0.04, colours[(i + 3) % colours.length],
        -3.4 + i * 0.55, 2.75 - Math.sin((i / 13) * Math.PI) * 0.35, 0.6);
      this.decorGroup.add(flag2);
    }
    for (const [x, z, c] of [[-1.6, -3.4, 0xe74c3c], [2.2, -3.4, 0xf2b134], [6.2, 3.8, 0x2e8b74], [-6, 3.8, 0xd95f76]] as const) {
      const balloon = new THREE.Mesh(
        new THREE.SphereGeometry(0.34, 18, 14),
        new THREE.MeshStandardMaterial({ color: c, roughness: 0.35 }),
      );
      balloon.scale.y = 1.18;
      balloon.position.set(x, 2.35, z);
      this.decorGroup.add(balloon);
    }
    this.decorGroup.visible = false;
  }

  private buildProps(fx: SceneEffects): void {
    this.propGroup.clear();
    fx.props.forEach((prop, i) => {
      const [x, z] = ROOM_POS[prop.room];
      const g = new THREE.Group();
      if (prop.kind === 'pet') {
        const body = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.2, 0.42, 5, 12),
          new THREE.MeshStandardMaterial({ color: 0xb07a45, roughness: 0.8 }),
        );
        body.rotation.z = Math.PI / 2;
        body.position.y = 0.34;
        const head = new THREE.Mesh(
          new THREE.SphereGeometry(0.21, 18, 14),
          new THREE.MeshStandardMaterial({ color: 0xc08a52, roughness: 0.8 }),
        );
        head.position.set(0.42, 0.52, 0);
        const earL = box(0.09, 0.2, 0.05, 0x8a5a30, 0.36, 0.72, -0.12);
        const earR = box(0.09, 0.2, 0.05, 0x8a5a30, 0.36, 0.72, 0.12);
        const tail = box(0.3, 0.07, 0.07, 0x8a5a30, -0.48, 0.5, 0);
        tail.rotation.z = 0.7;
        const bowl = new THREE.Mesh(
          new THREE.CylinderGeometry(0.2, 0.14, 0.1, 16),
          new THREE.MeshStandardMaterial({ color: 0x3f6fb5, roughness: 0.5 }),
        );
        bowl.position.set(0.75, 0.16, 0.35);
        g.add(body, head, earL, earR, tail, bowl);
      } else {
        // Gift/object: a bright box with a ribbon cross.
        g.add(box(0.72, 0.6, 0.72, 0xd95f76, 0, 0.4, 0));
        g.add(box(0.78, 0.12, 0.2, 0xf2b134, 0, 0.72, 0));
        g.add(box(0.2, 0.12, 0.78, 0xf2b134, 0, 0.72, 0));
      }
      g.position.set(x + 1.35 - i * 1.15, 0.1, z + 1.25);
      this.propGroup.add(g);
    });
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
      const sick = this.fx?.sickAgent === id;
      group.rotation.x = sick
        ? -1.25 // lying down resting
        : listening && !moving
          ? Math.max(0, Math.sin(time * 2.2 + group.position.x)) * 0.09
          : 0;
      group.position.y = sick
        ? 0.55
        : 0.1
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
    if (this.fx?.powerCut) {
      this.candle.intensity = 14 + Math.sin(time * 11) * 2.5 + Math.sin(time * 23) * 1.5;
      this.candleFlames.forEach((f, i) => {
        f.scale.set(1, 1.25 + Math.sin(time * 13 + i * 2) * 0.25, 1);
      });
    }
    // Visitors idle in the living room, gently swaying/nodding.
    this.visitorGroup.children.forEach((v, i) => {
      v.position.y = 0.1 + Math.sin(time * 1.7 + i * 2.1) * 0.03;
      v.rotation.y = Math.sin(time * 0.5 + i) * 0.45;
    });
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
