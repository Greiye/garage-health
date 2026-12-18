import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// Detailed, original part models built from code (no external meshes, so no
// license questions). Each builder returns a Group about 0.2-0.4 units across,
// centered at the origin. `accent` is the health-colored material; the rest use
// shared metal / rubber / plastic materials.

const M = {
  alu: () => new THREE.MeshStandardMaterial({ color: 0xb8bec6, metalness: 0.75, roughness: 0.38 }),
  steel: () => new THREE.MeshStandardMaterial({ color: 0x8a9099, metalness: 0.85, roughness: 0.3 }),
  dark: () => new THREE.MeshStandardMaterial({ color: 0x30353b, metalness: 0.5, roughness: 0.55 }),
  cast: () => new THREE.MeshStandardMaterial({ color: 0x5c6168, metalness: 0.6, roughness: 0.75 }),
  rubber: () => new THREE.MeshStandardMaterial({ color: 0x1b1d20, metalness: 0, roughness: 0.92 }),
  plastic: () => new THREE.MeshStandardMaterial({ color: 0x24272b, metalness: 0.05, roughness: 0.6 }),
  ceramic: () => new THREE.MeshStandardMaterial({ color: 0xf2f0ea, metalness: 0, roughness: 0.35 }),
  copper: () => new THREE.MeshStandardMaterial({ color: 0xc77b3c, metalness: 0.9, roughness: 0.3 }),
  gasket: () => new THREE.MeshStandardMaterial({ color: 0x9c3b22, metalness: 0, roughness: 0.8 }),
  red: () => new THREE.MeshStandardMaterial({ color: 0xb3261e, metalness: 0.3, roughness: 0.5 }),
};

const cyl = (rt, rb, h, s = 32) => new THREE.CylinderGeometry(rt, rb, h, s);
const RX = [Math.PI / 2, 0, 0], RZ = [0, 0, Math.PI / 2];

function kit(accent) {
  const g = new THREE.Group();
  const mats = Object.fromEntries(Object.entries(M).map(([k, f]) => [k, f()]));
  mats.accent = accent;
  const add = (geo, mat, pos = [0, 0, 0], rot) => {
    const m = new THREE.Mesh(geo, typeof mat === 'string' ? mats[mat] : mat);
    m.position.set(...pos);
    if (rot) m.rotation.set(...rot);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    return m;
  };
  return { g, add, mats };
}

// Lathe from [radius, y] pairs (bottom to top).
const lathe = (pts, seg = 48) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
const helix = (r, h, turns, wire) => {
  const pts = [];
  for (let i = 0; i <= turns * 24; i++) { const t = (i / (turns * 24)) * turns * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(t) * r, (i / (turns * 24)) * h - h / 2, Math.sin(t) * r)); }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), turns * 24, wire, 8, false);
};
// Ring of n copies of a geometry around the Y axis.
function ring(add, n, r, geo, mat, y = 0, tilt = 0) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const m = add(geo, mat, [Math.cos(a) * r, y, Math.sin(a) * r]);
    m.rotation.y = -a;
    if (tilt) m.rotation.z = tilt;
  }
}
// Multi-groove pulley along Y.
function pulley(add, r, grooves, y0, mat = 'steel') {
  const w = 0.006;
  for (let i = 0; i < grooves; i++) {
    add(cyl(r, r, w, 40), mat, [0, y0 + i * w * 2, 0]);
    add(cyl(r - 0.004, r - 0.004, w, 40), mat, [0, y0 + i * w * 2 + w, 0]);
  }
  return y0 + grooves * w * 2;
}

const BUILD = {
  alternator(accent) {
    const { g, add } = kit(accent);
    // Case: front and rear aluminum halves with vent slots between.
    add(lathe([[0, -0.07], [0.072, -0.07], [0.078, -0.06], [0.078, -0.01], [0.07, 0]]), 'alu');
    add(lathe([[0.07, 0.012], [0.078, 0.02], [0.078, 0.06], [0.06, 0.075], [0, 0.078]]), 'alu');
    add(cyl(0.066, 0.066, 0.016, 40), 'dark', [0, 0.006, 0]); // stator band
    ring(add, 14, 0.074, new THREE.BoxGeometry(0.004, 0.05, 0.012), 'dark', -0.035);
    ring(add, 14, 0.074, new THREE.BoxGeometry(0.004, 0.045, 0.012), 'dark', 0.04);
    // Fan and pulley on the shaft (front = +y).
    add(cyl(0.008, 0.008, 0.06, 16), 'steel', [0, 0.1, 0]);
    add(cyl(0.05, 0.05, 0.004, 40), 'dark', [0, 0.084, 0]);
    ring(add, 10, 0.034, new THREE.BoxGeometry(0.03, 0.012, 0.003), 'dark', 0.09, 0.35);
    pulley(add, 0.03, 6, 0.1, 'accent');
    add(cyl(0.012, 0.012, 0.008, 6), 'steel', [0, 0.178, 0]); // nut
    // Mounting ears and B+ terminal.
    for (const [x, z] of [[0.085, 0], [-0.085, 0.02]]) {
      add(new THREE.BoxGeometry(0.03, 0.03, 0.02), 'alu', [x, -0.02, z]);
      add(cyl(0.012, 0.012, 0.035, 20), 'alu', [x + Math.sign(x) * 0.012, -0.02, z], RX);
    }
    add(cyl(0.006, 0.006, 0.03, 12), 'copper', [0.03, -0.085, 0.02]);
    add(cyl(0.01, 0.01, 0.006, 6), 'steel', [0.03, -0.075, 0.02]);
    add(new RoundedBoxGeometry(0.03, 0.02, 0.025, 2, 0.004), 'plastic', [-0.035, -0.08, -0.02]); // regulator plug
    g.rotation.set(0, 0, -Math.PI / 2);
    return g;
  },

  water_pump(accent) {
    const { g, add } = kit(accent);
    add(new RoundedBoxGeometry(0.2, 0.17, 0.012, 3, 0.02), 'cast', [0, 0, 0]); // mounting plate
    add(new RoundedBoxGeometry(0.2, 0.17, 0.003, 3, 0.02), 'gasket', [0, 0, -0.008]);
    add(lathe([[0.075, 0], [0.075, 0.03], [0.05, 0.05], [0.022, 0.06], [0.022, 0.1]]), 'cast', [0, 0, 0.006], RX);
    add(cyl(0.022, 0.024, 0.02, 24), 'cast', [0, 0, 0.1], RX); // bearing snout
    add(cyl(0.035, 0.035, 0.008, 32), 'steel', [0, 0, 0.115], RX); // hub
    ring(add, 4, 0.024, cyl(0.004, 0.004, 0.015, 8), 'steel', 0, 0);
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.4; add(cyl(0.004, 0.004, 0.016, 8), 'steel', [Math.cos(a) * 0.024, Math.sin(a) * 0.024, 0.124], RX); }
    add(cyl(0.017, 0.017, 0.05, 24), 'accent', [0.07, -0.04, 0.03], [0, 0, Math.PI / 2 + 0.4]); // inlet neck
    add(cyl(0.004, 0.004, 0.006, 10), 'dark', [0, -0.03, 0.095], RX); // weep hole
    for (const [x, y] of [[-0.085, 0.07], [0.085, 0.07], [-0.085, -0.07], [0.085, -0.07], [0, 0.078]]) add(cyl(0.008, 0.008, 0.012, 6), 'steel', [x, y, 0.012], RX);
    return g;
  },

  valve_cover(accent) {
    const { g, add } = kit(accent);
    add(new RoundedBoxGeometry(0.42, 0.06, 0.13, 4, 0.025), 'accent', [0, 0.03, 0]);
    for (let i = 0; i < 6; i++) add(new THREE.BoxGeometry(0.004, 0.012, 0.1), 'alu', [-0.17 + i * 0.068, 0.064, 0]); // ribs
    add(new RoundedBoxGeometry(0.44, 0.012, 0.15, 2, 0.01), 'alu', [0, -0.002, 0]); // flange
    add(new RoundedBoxGeometry(0.445, 0.004, 0.155, 2, 0.01), 'gasket', [0, -0.01, 0]); // gasket
    add(cyl(0.026, 0.026, 0.02, 32), 'plastic', [0.13, 0.07, 0.02]); // oil fill cap
    add(cyl(0.03, 0.03, 0.006, 32), 'plastic', [0.13, 0.08, 0.02]);
    add(cyl(0.012, 0.012, 0.03, 16), 'rubber', [-0.14, 0.07, -0.03]); // PCV grommet
    for (let i = 0; i < 6; i++) add(cyl(0.006, 0.006, 0.02, 6), 'steel', [-0.19 + (i % 3) * 0.19, 0.008, i < 3 ? 0.065 : -0.065]);
    return g;
  },

  intake(accent) {
    const { g, add } = kit(accent);
    add(new THREE.CapsuleGeometry(0.055, 0.28, 8, 24), 'alu', [0, 0.12, 0], RZ); // plenum
    add(cyl(0.045, 0.045, 0.03, 32), 'alu', [0.2, 0.12, 0], RZ); // throttle flange
    add(cyl(0.032, 0.032, 0.032, 32), 'dark', [0.222, 0.12, 0], RZ);
    for (const s of [1, -1]) for (let i = 0; i < 3; i++) {
      const x = -0.12 + i * 0.12;
      const c = new THREE.CatmullRomCurve3([new THREE.Vector3(x, 0.1, 0), new THREE.Vector3(x + 0.01, 0.08, s * 0.06), new THREE.Vector3(x, 0.02, s * 0.1), new THREE.Vector3(x, -0.02, s * 0.11)]);
      add(new THREE.TubeGeometry(c, 20, 0.018, 12, false), 'alu');
      add(new RoundedBoxGeometry(0.05, 0.006, 0.045, 2, 0.006), 'accent', [x, -0.024, s * 0.11]); // port gasket
    }
    add(new THREE.BoxGeometry(0.3, 0.008, 0.02), 'accent', [0, -0.024, 0]); // valley seal
    for (const s of [1, -1]) add(cyl(0.008, 0.008, 0.26, 16), 'steel', [0, 0.05, s * 0.075], RZ); // fuel rails
    add(cyl(0.012, 0.012, 0.025, 16), 'dark', [0.08, 0.18, 0]); // EGR spacer stub
    return g;
  },

  caliper(accent) {
    const { g, add } = kit(accent);
    // Vented rotor with hat.
    add(cyl(0.14, 0.14, 0.008, 64), 'steel', [0, 0.012, 0]);
    add(cyl(0.14, 0.14, 0.008, 64), 'steel', [0, -0.012, 0]);
    ring(add, 36, 0.1, new THREE.BoxGeometry(0.075, 0.016, 0.004), 'dark', 0);
    add(cyl(0.075, 0.075, 0.05, 48), 'cast', [0, 0.03, 0]);
    ring(add, 5, 0.05, cyl(0.006, 0.006, 0.03, 10), 'steel', 0.065);
    // Caliper wrapped over the rotor edge.
    const cal = new THREE.Group();
    const c2 = (geo, mat, pos) => { const m = new THREE.Mesh(geo, mat); m.position.set(...pos); cal.add(m); return m; };
    c2(new RoundedBoxGeometry(0.1, 0.03, 0.07, 3, 0.012), accent, [0, 0.03, 0]);
    c2(new RoundedBoxGeometry(0.1, 0.03, 0.07, 3, 0.012), accent, [0, -0.03, 0]);
    c2(new RoundedBoxGeometry(0.1, 0.09, 0.02, 3, 0.008), accent, [0, 0, 0.04]);
    c2(cyl(0.022, 0.022, 0.02, 24), M.steel(), [0, 0.05, 0]); // piston bore cap
    c2(cyl(0.004, 0.004, 0.02, 8), M.steel(), [0.035, 0.05, 0.02]); // bleeder
    c2(new THREE.BoxGeometry(0.09, 0.006, 0.05), M.dark(), [0, 0.018, 0]); // pads
    c2(new THREE.BoxGeometry(0.09, 0.006, 0.05), M.dark(), [0, -0.018, 0]);
    const hose = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.04, 0.05, 0.03), new THREE.Vector3(-0.08, 0.09, 0.06), new THREE.Vector3(-0.12, 0.1, 0.12)]);
    cal.add(new THREE.Mesh(new THREE.TubeGeometry(hose, 20, 0.006, 8, false), M.rubber()));
    cal.position.set(0.11, 0, 0);
    cal.rotation.y = 0.5;
    g.add(cal);
    g.rotation.x = Math.PI / 2 - 0.3;
    return g;
  },

  starter(accent) {
    const { g, add } = kit(accent);
    add(cyl(0.045, 0.045, 0.13, 40), 'accent', [0, 0, 0], RZ);
    add(cyl(0.047, 0.047, 0.01, 40), 'dark', [0.06, 0, 0], RZ);
    add(lathe([[0, 0], [0.045, 0], [0.04, 0.02], [0, 0.025]]), 'dark', [-0.065, 0, 0], [0, 0, Math.PI / 2]);
    add(cyl(0.028, 0.028, 0.09, 32), 'steel', [0.02, 0.065, 0], RZ); // solenoid
    add(cyl(0.006, 0.006, 0.02, 10), 'copper', [-0.03, 0.09, 0.01]);
    add(cyl(0.006, 0.006, 0.02, 10), 'copper', [-0.03, 0.09, -0.012]);
    add(new RoundedBoxGeometry(0.05, 0.08, 0.09, 2, 0.01), 'alu', [0.09, 0.02, 0]); // nose housing
    add(cyl(0.008, 0.008, 0.07, 12), 'steel', [0.14, 0, 0], RZ);
    add(cyl(0.017, 0.017, 0.02, 11), 'steel', [0.16, 0, 0], RZ); // pinion
    for (let i = 0; i < 11; i++) { const a = (i / 11) * Math.PI * 2; add(new THREE.BoxGeometry(0.02, 0.006, 0.006), 'steel', [0.16, Math.cos(a) * 0.019, Math.sin(a) * 0.019]).rotation.x = a; }
    for (const z of [0.04, -0.04]) add(cyl(0.012, 0.012, 0.02, 16), 'alu', [0.1, -0.03, z], RZ); // bolt ears
    return g;
  },

  battery(accent) {
    const { g, add } = kit(accent);
    add(new RoundedBoxGeometry(0.26, 0.18, 0.17, 3, 0.01), 'plastic', [0, 0, 0]);
    add(new RoundedBoxGeometry(0.262, 0.025, 0.172, 3, 0.008), 'accent', [0, 0.1, 0]); // lid
    for (let i = 0; i < 6; i++) add(cyl(0.012, 0.012, 0.006, 20), 'plastic', [-0.1 + i * 0.04, 0.115, 0.03]); // cell caps
    add(lathe([[0.011, 0], [0.009, 0.025], [0, 0.026]]), 'steel', [0.1, 0.112, -0.05]); // posts
    add(lathe([[0.01, 0], [0.008, 0.025], [0, 0.026]]), 'steel', [-0.1, 0.112, -0.05]);
    add(cyl(0.014, 0.014, 0.003, 20), 'red', [0.1, 0.113, -0.05]);
    for (let i = 0; i < 5; i++) add(new THREE.BoxGeometry(0.262, 0.004, 0.004), 'dark', [0, -0.07 + i * 0.03, 0.086]); // ribs
    add(new THREE.BoxGeometry(0.03, 0.01, 0.2), 'steel', [0, 0.115, 0.04]); // hold-down
    return g;
  },

  spark_plug(accent) {
    const { g, add } = kit(accent);
    add(lathe([[0.004, 0.2], [0.004, 0.18], [0.008, 0.175], [0.008, 0.16], [0.0045, 0.155]]), 'steel'); // terminal
    const ins = [];
    for (let i = 0; i < 6; i++) { const y = 0.155 - i * 0.012; ins.push([0.011, y], [0.013, y - 0.006]); }
    ins.push([0.013, 0.08], [0.012, 0.075]);
    add(lathe(ins), 'ceramic');
    add(cyl(0.017, 0.017, 0.025, 6), 'steel', [0, 0.06, 0]); // hex
    add(cyl(0.016, 0.016, 0.004, 32), 'copper', [0, 0.046, 0]); // gasket
    for (let i = 0; i < 9; i++) add(cyl(0.0105, 0.0095, 0.0035, 24), 'alu', [0, 0.04 - i * 0.004, 0]); // threads
    add(cyl(0.005, 0.005, 0.006, 16), 'ceramic', [0, 0.003, 0]);
    add(cyl(0.0015, 0.0015, 0.006, 8), 'accent', [0, -0.003, 0]); // center electrode
    add(new THREE.BoxGeometry(0.003, 0.012, 0.004), 'steel', [0.008, 0.0, 0]);
    add(new THREE.BoxGeometry(0.01, 0.003, 0.004), 'steel', [0.004, -0.007, 0]); // ground strap
    g.scale.setScalar(1.6);
    return g;
  },

  coil_pack(accent) {
    const { g, add } = kit(accent);
    add(new RoundedBoxGeometry(0.2, 0.06, 0.1, 3, 0.01), 'plastic', [0, 0, 0]);
    for (let i = 0; i < 6; i++) {
      const x = -0.075 + (i % 3) * 0.075, z = i < 3 ? 0.025 : -0.025;
      add(cyl(0.014, 0.016, 0.04, 20), 'accent', [x, 0.05, z]);
      add(cyl(0.006, 0.006, 0.012, 12), 'steel', [x, 0.075, z]);
    }
    add(new RoundedBoxGeometry(0.04, 0.03, 0.03, 2, 0.006), 'plastic', [0.12, -0.005, 0]); // connector
    for (const x of [-0.11, 0.11]) add(cyl(0.008, 0.008, 0.065, 12), 'steel', [x * 0.9, -0.01, 0.06]);
    return g;
  },

  oil_filter(accent) {
    const { g, add } = kit(accent);
    add(lathe([[0.038, 0], [0.039, 0.005], [0.039, 0.1], [0.036, 0.11], [0.025, 0.118], [0, 0.12]]), 'accent');
    for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; add(new THREE.BoxGeometry(0.004, 0.008, 0.008), 'dark', [Math.cos(a) * 0.026, 0.12, Math.sin(a) * 0.026]).rotation.y = -a; }
    add(cyl(0.036, 0.036, 0.006, 40), 'steel', [0, -0.002, 0]); // base plate
    add(new THREE.TorusGeometry(0.031, 0.003, 8, 40), 'rubber', [0, -0.006, 0], RX); // gasket
    add(cyl(0.01, 0.01, 0.008, 24), 'dark', [0, -0.006, 0]); // threaded center
    ring(add, 8, 0.02, cyl(0.003, 0.003, 0.002, 10), 'dark', -0.006);
    return g;
  },

  thermostat(accent) {
    const { g, add } = kit(accent);
    add(cyl(0.03, 0.03, 0.003, 40), 'steel', [0, 0, 0]); // flange
    add(new THREE.TorusGeometry(0.03, 0.002, 8, 40), 'rubber', [0, 0, 0], RX);
    add(lathe([[0.018, 0], [0.02, 0.012], [0.006, 0.02], [0, 0.02]]), 'copper', [0, 0.002, 0]); // valve
    add(new THREE.BoxGeometry(0.004, 0.035, 0.05), 'steel', [0, 0.02, 0]); // bridge
    add(helix(0.012, 0.025, 4, 0.0015), 'steel', [0, -0.014, 0]);
    add(cyl(0.007, 0.007, 0.022, 20), 'accent', [0, -0.03, 0]); // wax pellet
    add(new THREE.BoxGeometry(0.004, 0.003, 0.03), 'steel', [0, -0.026, 0]);
    g.scale.setScalar(2.4);
    return g;
  },

  harmonic_balancer(accent) {
    const { g, add } = kit(accent);
    add(cyl(0.035, 0.035, 0.05, 40), 'cast', [0, 0, 0], RX); // hub
    add(cyl(0.012, 0.012, 0.052, 24), 'dark', [0, 0, 0], RX);
    add(cyl(0.075, 0.075, 0.03, 48), 'accent', [0, 0, -0.005], RX); // rubber ring
    add(cyl(0.09, 0.09, 0.03, 64), 'cast', [0, 0, -0.005], RX); // inertia ring
    for (let i = 0; i < 6; i++) { add(cyl(0.091, 0.091, 0.004, 64), 'steel', [0, 0, 0.012 + i * 0.006], RX); add(cyl(0.087, 0.087, 0.003, 64), 'dark', [0, 0, 0.015 + i * 0.006], RX); }
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; add(new THREE.BoxGeometry(0.002, 0.008, 0.032), i === 0 ? 'red' : 'ceramic', [Math.cos(a) * 0.091, Math.sin(a) * 0.091, -0.005]).rotation.z = a; } // timing marks
    return g;
  },

  strut(accent) {
    const { g, add } = kit(accent);
    add(cyl(0.025, 0.025, 0.3, 32), 'dark', [0, -0.08, 0]); // body
    add(cyl(0.009, 0.009, 0.16, 20), 'steel', [0, 0.15, 0]); // rod
    add(new THREE.BoxGeometry(0.06, 0.05, 0.012), 'dark', [0, -0.22, 0.025]); // knuckle bracket
    for (const y of [-0.235, -0.205]) add(cyl(0.007, 0.007, 0.08, 12), 'steel', [0, y, 0.04], RX);
    add(cyl(0.06, 0.06, 0.008, 40), 'dark', [0, 0.02, 0]); // lower seat
    add(helix(0.05, 0.19, 5, 0.008), 'accent', [0, 0.12, 0]);
    add(cyl(0.065, 0.065, 0.01, 40), 'dark', [0, 0.22, 0]); // upper seat
    add(cyl(0.05, 0.055, 0.03, 40), 'rubber', [0, 0.24, 0]); // mount
    ring(add, 3, 0.045, cyl(0.004, 0.004, 0.03, 8), 'steel', 0.265);
    return g;
  },

  o2_sensor(accent) {
    const { g, add } = kit(accent);
    add(cyl(0.011, 0.011, 0.02, 24), 'steel', [0, 0.012, 0]); // shield top
    add(lathe([[0.008, -0.03], [0.009, -0.002], [0.011, 0]]), 'steel');
    for (let i = 0; i < 6; i++) add(new THREE.BoxGeometry(0.003, 0.012, 0.004), 'dark', [Math.cos(i) * 0.009, -0.018, Math.sin(i) * 0.009]); // louvers
    for (let i = 0; i < 5; i++) add(cyl(0.0095, 0.0085, 0.003, 24), 'alu', [0, 0.024 + i * 0.003, 0]);
    add(cyl(0.0125, 0.0125, 0.014, 6), 'accent', [0, 0.046, 0]); // hex
    add(cyl(0.007, 0.007, 0.03, 16), 'steel', [0, 0.07, 0]);
    add(cyl(0.006, 0.006, 0.012, 16), 'rubber', [0, 0.09, 0]);
    const w = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.095, 0), new THREE.Vector3(0.01, 0.14, 0), new THREE.Vector3(0.06, 0.16, 0.02), new THREE.Vector3(0.1, 0.15, 0.03)]);
    add(new THREE.TubeGeometry(w, 30, 0.003, 8, false), 'rubber');
    add(new RoundedBoxGeometry(0.02, 0.012, 0.015, 2, 0.003), 'plastic', [0.105, 0.15, 0.03]);
    g.scale.setScalar(2);
    return g;
  },
};

// Part key → model. Returns null when the part has no detailed model yet.
export function modelKeyFor(key) {
  if (key === 'alternator') return 'alternator';
  if (key === 'water_pump') return 'water_pump';
  if (key === 'valve_cover_gaskets') return 'valve_cover';
  if (key === 'intake_gasket') return 'intake';
  if (/^(caliper_|pads_|rotors_)/.test(key)) return 'caliper';
  if (key === 'starter') return 'starter';
  if (key === 'battery') return 'battery';
  if (key === 'plugs') return 'spark_plug';
  if (key === 'coils') return 'coil_pack';
  if (key === 'oil') return 'oil_filter';
  if (key === 'thermostat') return 'thermostat';
  if (key === 'harmonic_balancer') return 'harmonic_balancer';
  if (/^(strut_|shock_F)/.test(key)) return 'strut';
  if (/^o2_(up|down)_/.test(key)) return 'o2_sensor';
  return null;
}

export const MODEL_LABEL = {
  alternator: 'Alternator', water_pump: 'Water pump', valve_cover: 'Valve cover & gasket', intake: 'Intake manifold & port gaskets',
  caliper: 'Caliper, pads & vented rotor', starter: 'Starter & solenoid', battery: 'Battery', spark_plug: 'Spark plug', coil_pack: 'EDIS coil pack (6 towers)',
  oil_filter: 'Oil filter', thermostat: 'Thermostat', harmonic_balancer: 'Harmonic balancer', strut: 'Strut & coil spring', o2_sensor: 'O2 sensor',
};

export function buildPartModel(name, accent) {
  const f = BUILD[name];
  return f ? f(accent) : null;
}
export const PART_MODELS = Object.keys(BUILD);
