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
  g.add(body, head, hair);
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
      this.targets.get(id)!.set(x + (i - 1) * 0.9, 0.1, z + 0.4);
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

  private loop = (): void => {
    requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const time = this.clock.elapsedTime;
    for (const [id, group] of this.chars) {
      const target = this.targets.get(id)!;
      const before = group.position.clone();
      group.position.lerp(target, Math.min(1, dt * 1.6));
      const moving = before.distanceTo(group.position) > 0.002;
      group.position.y = 0.1 + (moving ? Math.abs(Math.sin(time * 9)) * 0.09 : Math.sin(time * 1.8) * 0.02);
      if (moving) group.rotation.y = Math.atan2(target.x - before.x, target.z - before.z);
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
