import * as THREE from "three/webgpu";

/**
 * The world around the tower. Before this the tower floated in a purple void; now it stands in
 * a brutalist city at dusk: a ring of dark towers with lit windows on the horizon, a cloud deck
 * far below with the ember glow of the fallen floors bleeding through it, stars, a low moon, and
 * ash drifting up the shaft. Everything is procedural (canvas textures, instanced boxes, points)
 * so it costs five draw calls and nothing to download.
 */
const CITY_COUNT = 180;

function windowsTexture(): THREE.CanvasTexture {
  const w = 64;
  const h = 256;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#06070b";
  ctx.fillRect(0, 0, w, h);
  let seed = 97;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  // Small windows on a tight grid (a 100 m tower shows ~60 storeys), most of them dark: at
  // dusk a city is a few lit rooms on a black mass, not a wall of light.
  // Whole storeys and column bands go dark (empty floors, lift cores), so towers stop reading
  // as a uniform dot grid.
  const darkRow = new Set<number>();
  for (let y = 2; y < h - 2; y += 4) if (rnd() < 0.3) darkRow.add(y);
  const darkCol = new Set<number>();
  for (let x = 2; x < w - 2; x += 3) if (rnd() < 0.18) darkCol.add(x);
  for (let y = 2; y < h - 2; y += 4) {
    for (let x = 2; x < w - 2; x += 3) {
      const r = rnd();
      if (darkRow.has(y) || darkCol.has(x)) continue;
      if (r < 0.84) continue; // dark window
      const warm = rnd() < 0.75;
      const a = 0.15 + rnd() * 0.4;
      ctx.fillStyle = warm ? `rgba(255, ${160 + Math.floor(rnd() * 70)}, 80, ${a})` : `rgba(140, 190, 255, ${a})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function cloudTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  let seed = 4242;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  // Three octaves of value noise, wrapped, so the deck tiles without a seam.
  const octave = (n: number) => {
    const lattice = Array.from({ length: n * n }, () => rnd());
    return (u: number, v: number) => {
      const x = u * n, y = v * n;
      const i = Math.floor(x), j = Math.floor(y);
      const fu = x - i, fv = y - j;
      const at = (a: number, b: number) => lattice[((b % n) + n) % n * n + (((a % n) + n) % n)]!;
      const s = (t: number) => t * t * (3 - 2 * t);
      const a = at(i, j) * (1 - s(fu)) + at(i + 1, j) * s(fu);
      const b = at(i, j + 1) * (1 - s(fu)) + at(i + 1, j + 1) * s(fu);
      return a * (1 - s(fv)) + b * s(fv);
    };
  };
  const o1 = octave(4), o2 = octave(8), o3 = octave(16);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const n = o1(u, v) * 0.55 + o2(u, v) * 0.3 + o3(u, v) * 0.15;
      const alpha = Math.max(0, Math.min(1, (n - 0.42) * 3.2));
      const k = (y * size + x) * 4;
      img.data[k] = 180;
      img.data[k + 1] = 150;
      img.data[k + 2] = 160;
      img.data[k + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function glowSprite(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.3, "rgba(255,255,255,0.6)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class World {
  readonly group = new THREE.Group();
  private clouds: THREE.Mesh[] = [];
  private ash: THREE.Points;
  private ashVel: Float32Array;
  private ashPos: THREE.BufferAttribute;

  constructor(lowTier: boolean) {
    // City ring: dark slabs on the horizon with lit windows, taller toward the back so the
    // skyline reads as depth. Instanced, one draw call.
    const windows = windowsTexture();
    const cityMat = new THREE.MeshStandardMaterial({ color: 0x14161f, roughness: 0.95, metalness: 0.05, emissive: 0xffffff, emissiveMap: windows, emissiveIntensity: 0.4, map: windows, fog: true });
    const cityGeo = new THREE.BoxGeometry(1, 1, 1);
    const city = new THREE.InstancedMesh(cityGeo, cityMat, CITY_COUNT);
    city.frustumCulled = false;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let i = 0; i < CITY_COUNT; i++) {
      const a = (i / CITY_COUNT) * Math.PI * 2 + rnd() * 0.05;
      const r = 150 + rnd() * 90;
      const w = 10 + rnd() * 18;
      const h = 30 + rnd() * 110 + (r - 150) * 0.3;
      p.set(Math.cos(a) * r, -70 + h / 2, Math.sin(a) * r);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), a + rnd() * 0.4);
      s.set(w, h, w * (0.6 + rnd() * 0.8));
      m.compose(p, q, s);
      city.setMatrixAt(i, m);
    }
    city.instanceMatrix.needsUpdate = true;
    city.name = "city-ring";
    this.group.add(city);

    // Cloud deck below the tower: three drifting planes with a noise alpha, lit from beneath
    // by the ember glow so the shorn floors seem to burn under the overcast.
    // Each layer clones the map so repeat/offset do not thrash a shared texture, and
    // forceSinglePass keeps DoubleSide transparent from splitting into two draws per plane
    // (was 6 view draws for 3 meshes; see passes-after.json "view Mesh": 7 = sky + 3×2).
    const cloudTex = cloudTexture();
    for (let i = 0; i < 3; i++) {
      const geo = new THREE.PlaneGeometry(900, 900, 1, 1);
      const map = cloudTex.clone();
      map.needsUpdate = true;
      map.repeat.set(3 + i, 3 + i);
      const mat = new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 1, color: 0x8a7a8f, emissive: 0xff7a3a, emissiveIntensity: 0.12 - i * 0.04, side: THREE.DoubleSide, fog: i === 2 });
      mat.forceSinglePass = true;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `cloud-${i}`;
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = -42 - i * 9;
      mesh.renderOrder = -2 + i;
      this.clouds.push(mesh);
      this.group.add(mesh);
    }

    // Stars and a low moon.
    const starCount = lowTier ? 150 : 350;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const u = rnd() * Math.PI * 2;
      const v = Math.acos(1 - rnd() * 0.9); // upper hemisphere, denser toward the zenith
      const r = 230;
      starPos[i * 3] = Math.cos(u) * Math.sin(v) * r;
      starPos[i * 3 + 1] = Math.cos(v) * r;
      starPos[i * 3 + 2] = Math.sin(u) * Math.sin(v) * r;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xdfe6ff, size: 1.2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.45, depthWrite: false }));
    stars.frustumCulled = false;
    stars.name = "stars";
    this.group.add(stars);
    const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite(), color: 0xdfe8ff, fog: false, depthWrite: false, transparent: true, opacity: 0.95 }));
    moon.name = "moon";
    moon.position.set(-120, 60, -190);
    moon.scale.setScalar(18);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite(), color: 0xdfe8ff, fog: false, depthWrite: false, transparent: true, opacity: 0.12 }));
    halo.name = "moon-halo";
    halo.position.copy(moon.position);
    halo.scale.setScalar(90);
    this.group.add(halo, moon);

    // Ash and embers rising through the shaft: points that drift up and loop.
    const ashCount = lowTier ? 300 : 900;
    const ashPos = new Float32Array(ashCount * 3);
    this.ashVel = new Float32Array(ashCount);
    for (let i = 0; i < ashCount; i++) {
      ashPos[i * 3] = (rnd() - 0.5) * 70;
      ashPos[i * 3 + 1] = -40 + rnd() * 80;
      ashPos[i * 3 + 2] = (rnd() - 0.5) * 70;
      this.ashVel[i] = 0.6 + rnd() * 1.4;
    }
    const ashGeo = new THREE.BufferGeometry();
    this.ashPos = new THREE.BufferAttribute(ashPos, 3);
    this.ashPos.setUsage(THREE.DynamicDrawUsage);
    ashGeo.setAttribute("position", this.ashPos);
    this.ash = new THREE.Points(ashGeo, new THREE.PointsMaterial({ map: glowSprite(), color: 0xff8a3a, size: 0.35, sizeAttenuation: true, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.ash.frustumCulled = false;
    this.ash.name = "ash";
    this.group.add(this.ash);
  }

  update(dt: number, t: number): void {
    this.clouds.forEach((c, i) => {
      const map = (c.material as THREE.MeshStandardMaterial).map!;
      map.offset.x = t * 0.004 * (i + 1);
      map.offset.y = t * 0.002;
    });
    const a = this.ashPos.array as Float32Array;
    for (let i = 0; i < this.ashVel.length; i++) {
      const xi = i * 3;
      const yi = xi + 1;
      const y = (a[yi] ?? 0) + this.ashVel[i]! * dt;
      a[yi] = y > 48 ? -40 : y;
      a[xi] = (a[xi] ?? 0) + Math.sin(t * 0.7 + i) * 0.3 * dt;
    }
    this.ashPos.needsUpdate = true;
  }
}
