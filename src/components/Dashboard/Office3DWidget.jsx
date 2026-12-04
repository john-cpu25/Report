import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { deepDispose } from '../3d/useThreeCanvas';

// Tọa độ chỗ ngồi theo mặt bằng A004 (mét, gốc = góc trên trái, Y hướng về trục B)
const SEATS = (() => {
  const list = [];
  const COLX = [0.98, 2.48, 5.38, 6.88, 8.38, 11.28, 12.78, 14.28, 15.78];
  [
    ['A', 1.43, 0],
    ['B', 2.63, 1],
    ['C', 4.23, 0],
    ['D', 5.43, 1],
  ].forEach(([r, edge, s]) =>
    COLX.forEach((x, i) =>
      list.push({
        id: `${r}-${i + 1}`,
        X: x,
        Y: s ? edge + 0.15 : edge - 0.15,
        rot: s ? Math.PI : 0,
        w: 1.5,
      })
    )
  );
  for (let i = 0; i < 8; i++) {
    list.push({ id: `E-${i + 1}`, X: 0.98 + 1.5 * i, Y: 6.83, rot: 0, w: 1.5 });
  }
  list.push({ id: 'GĐ', X: 21.72, Y: 1.35, rot: 0, w: 1.6, boss: true });
  return list;
})();

const PRINTER = ['A-7'];

// Bảng ánh xạ chỗ ngồi tạm thời (dùng khi bảng users chưa có cột seat)
const DEMO_SEATMAP = [
  ['A-2', 'Son Lam', 'nam'],
  ['B-1', 'Minh Nguyen', 'nam'],
  ['B-2', 'Linh Huynh', 'nu'],
  ['A-3', 'Ky Phan', 'nam'],
  ['A-4', 'Duc Pham', 'nam'],
  ['A-5', 'Nhan Pham', 'nam'],
  ['B-3', 'Trung Nguyen', 'nam'],
  ['B-4', 'Anh Nguyen', 'nam'],
  ['B-5', 'Hoang Pham', 'nam'],
  ['A-6', 'Quang Tran', 'nam'],
  ['A-8', 'Nhan Nguyen', 'nam'],
  ['A-9', 'Kamala Tran', 'nu'],
  ['B-6', 'Tien Tran', 'nam'],
  ['B-7', 'Quan Nguyen', 'nam'],
  ['B-8', 'Khanh Nguyen', 'nam'],
  ['B-9', 'Khang Trinh', 'nam'],
  ['C-8', 'Khiem Nguyen', 'nam'],
  ['C-9', 'Nguyen Ly', 'nam'],
  ['C-3', 'Cuong Pham', 'nam'],
  ['C-4', 'Loc Pham', 'nam'],
  ['C-5', 'Nam Le', 'nam'],
  ['D-3', 'Ngan Tran', 'nu'],
  ['D-5', 'Trung The Nguyen', 'nam'],
  ['GĐ', 'Giám đốc', 'nam'],
];

const CLOSED_STATUSES = new Set(['completed', 'done', 'checked', 'cancelled', 'canceled', 'closed']);
const ACTIVE_STATUSES = new Set(['wip', 'in progress', 'in_progress', 'doing']);
const MAX_ACTIVE_AGE_MS = 14 * 24 * 60 * 60 * 1000;

const isTaskOpen = (t) => {
  if (!t) return false;
  const title = String(t.title || t.task_name || t.name || '').trim().toUpperCase();
  if (title === 'TIMESHEET') return false;

  const rawStatus = String(t.status ?? '').trim().toLowerCase();
  if (CLOSED_STATUSES.has(rawStatus)) return false;

  const s = Number(t.status);
  const hasNumStatus = t.status !== '' && t.status !== null && t.status !== undefined && !isNaN(s);
  if (hasNumStatus && s >= 3) return false; // 3 = Checked, >= 4 = Completed

  const checkedAt = t.checked_at || t.date_checked || t.dateChecked || t._raw?.checked_at;
  const completedAt = t.completed_at || t.date_complete || t.dateComplete || t._raw?.completed_at;
  const startedAt = t.started_at || t.date_started || t.dateStarted || t._raw?.started_at;
  const progress = Number(t.progress ?? t._raw?.progress) || 0;
  const hoursComplete = Number(t.hours_complete ?? t._raw?.hours_complete) || 0;
  if (checkedAt || completedAt || progress >= 100) return false;

  // Bỏ qua các task cũ quá 14 ngày bị quên đóng trên hệ thống
  const refDate = startedAt || t.planned_start || t.date_start || t.created_at;
  if (refDate) {
    const ts = new Date(refDate).getTime();
    if (!isNaN(ts) && Date.now() - ts > MAX_ACTIVE_AGE_MS) return false;
  }

  // Chỉ tính là đang có task làm khi đã bắt đầu (started_at / status=2 / WIP / có tiến độ)
  return Boolean(
    startedAt ||
      progress > 0 ||
      hoursComplete > 0 ||
      ACTIVE_STATUSES.has(rawStatus) ||
      (hasNumStatus && s === 2)
  );
};

const normName = (s) =>
  String(s || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

function buildOfficeEmployees(users = [], tasks = []) {
  // Index open tasks by user_id / assigned_to_id
  const tasksByUserId = new Map();
  for (const t of tasks) {
    const uid = t?.user_id || t?.assigned_to_id;
    if (!uid) continue;
    if (!isTaskOpen(t)) continue;
    if (!tasksByUserId.has(uid)) tasksByUserId.set(uid, []);
    tasksByUserId.get(uid).push(String(t.title || t.task_name || t.name || 'Task'));
  }

  // Index users by seat (if DB has seat/seat_code) and by normalized name
  const userBySeat = new Map();
  const userByName = new Map();
  for (const u of users) {
    if (!u) continue;
    const seat = u.seat || u.seat_code;
    if (seat && SEATS.some((s) => s.id === seat)) {
      userBySeat.set(seat, u);
    }
    const nm = normName(u.name || u.full_name);
    if (nm) userByName.set(nm, u);
  }

  const result = [];
  const usedSeats = new Set();

  // 1. Prioritize users who already have `seat` / `seat_code` in DB
  for (const [seat, u] of userBySeat.entries()) {
    usedSeats.add(seat);
    const boss = seat === 'GĐ' || u.is_director === true;
    const gnd = String(u.gender || '').toLowerCase();
    result.push({
      id: u.id ?? seat,
      name: String(u.name || u.full_name || '(chưa có tên)'),
      role: String(u.role || (boss ? 'Ban giám đốc' : 'Nhân viên')),
      seat,
      boss,
      g: ['female', 'nu', 'nữ', 'f'].includes(gnd) ? 'nu' : 'nam',
      tasks: tasksByUserId.get(u.id) || [],
    });
  }

  // 2. Fallback to DEMO_SEATMAP for seats not yet assigned in DB
  DEMO_SEATMAP.forEach(([seat, fallbackName, g], idx) => {
    if (usedSeats.has(seat)) return;
    const matched = userByName.get(normName(fallbackName));
    const boss = seat === 'GĐ';
    result.push({
      id: matched?.id ?? `seat-${idx + 1}`,
      name: matched?.name || matched?.full_name || fallbackName,
      role: matched?.role || (boss ? 'Ban giám đốc' : 'Nhân viên'),
      seat,
      boss,
      g,
      tasks: matched ? tasksByUserId.get(matched.id) || [] : [],
    });
  });

  return result;
}

const Office3DWidget = ({ users = [], tasks = [], isDark = false }) => {
  const stageRef = useRef(null);
  const peopleRef = useRef([]);
  const wallGRef = useRef(null);
  const flyRef = useRef(null);
  const homeViewFnRef = useRef(null);

  const [loadingMsg, setLoadingMsg] = useState('Đang tải mô hình 3D…');
  const [wallsLow, setWallsLow] = useState(true);
  const [counts, setCounts] = useState({ working: 0, sleeping: 0 });
  const [hoverTag, setHoverTag] = useState(null);

  const employees = useMemo(() => buildOfficeEmployees(users, tasks), [users, tasks]);
  const employeesRef = useRef(employees);

  // Sync task/name updates without rebuilding the 3D scene
  useEffect(() => {
    employeesRef.current = employees;
    const people = peopleRef.current;
    if (!people.length) return;
    const bySeat = new Map(employees.map((e) => [e.seat, e]));
    let working = 0;
    let sleeping = 0;
    for (const p of people) {
      const fresh = bySeat.get(p.d.seat);
      if (fresh) {
        p.d.tasks = fresh.tasks;
        p.d.name = fresh.name;
        p.d.role = fresh.role;
      }
      if (p.d.boss) continue;
      if (p.d.tasks.length > 0) working++;
      else sleeping++;
    }
    setCounts({ working, sleeping });
  }, [employees]);

  // Apply low/high walls whenever wallsLow changes
  useEffect(() => {
    const wallG = wallGRef.current;
    if (!wallG) return;
    for (const m of wallG.children) {
      const { h, y0 } = m.userData || {};
      if (h == null) continue;
      if (y0 > 0) {
        m.position.y = (wallsLow ? 1.1 - h : y0) + h / 2;
        continue;
      }
      const nh = wallsLow ? Math.min(h, 1.1) : h;
      m.scale.y = nh;
      m.position.y = nh / 2;
    }
  }, [wallsLow]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    let disposed = false;
    let rafId = 0;
    let selId = null;
    let hoverId = null;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.position = 'absolute';
    renderer.domElement.style.inset = '0';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    stage.prepend(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0d2c4c');
    scene.fog = new THREE.Fog('#0d2c4c', 40, 80);

    const cam = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
    scene.add(new THREE.HemisphereLight('#e6f1ff', '#3a3026', 0.7));
    const key = new THREE.DirectionalLight('#fff3e2', 0.8);
    key.position.set(6, 16, 9);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -15, right: 15, top: 10, bottom: -10, near: 1, far: 40 });
    key.shadow.bias = -0.0004;
    scene.add(key);

    const rim = new THREE.DirectionalLight('#8fd3ff', 0.35);
    rim.position.set(-8, 6, -10);
    scene.add(rim);

    const CX = 11.6;
    const CY = 5.975;
    const wx = (X) => X - CX;
    const wz = (Y) => Y - CY;
    const M = (c, r = 0.6, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: r, ...o });
    const G = {
      sph: new THREE.SphereGeometry(1, 24, 18),
      box: new THREE.BoxGeometry(1, 1, 1),
      cyl: new THREE.CylinderGeometry(1, 1, 1, 20),
    };
    const add = (p, geo, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, sh = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.scale.set(sx, sy, sz);
      m.castShadow = sh;
      m.receiveShadow = true;
      p.add(m);
      return m;
    };

    const MAT = {
      wall: M('#4a4e57', 0.85),
      wallLight: M('#d9d6cf', 0.9),
      glass: M('#a9d6ff', 0.1, { transparent: true, opacity: 0.2, depthWrite: false, metalness: 0.2 }),
      frame: M('#1d1f24', 0.5),
      wood: M('#94653f', 0.55),
      black: M('#1f2228', 0.5),
      metal: M('#9aa3ad', 0.35, { metalness: 0.5 }),
      white: M('#f2f2ef', 0.5),
      plant: M('#3f9a5c', 0.8),
      pot: M('#d9d4cc', 0.7),
      seat: M('#22262f', 0.7),
    };

    const tex = (w, h, draw, rep) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      draw(c.getContext('2d'), w, h);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      if (rep) {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(rep, rep);
      }
      t.anisotropy = 4;
      return t;
    };

    // Floor & zones
    const carpet = tex(
      256,
      256,
      (x, w, h) => {
        x.fillStyle = '#2b2724';
        x.fillRect(0, 0, w, h);
        for (let i = 0; i < h; i += 4) {
          x.fillStyle = `rgba(${120 + ((Math.random() * 60) | 0)},${105 + ((Math.random() * 50) | 0)},90,${0.05 + Math.random() * 0.1})`;
          x.fillRect(0, i, w, 1 + Math.random() * 2);
        }
      },
      0.5
    );
    const woodF = tex(
      256,
      256,
      (x, w) => {
        for (let i = 0; i < 8; i++) {
          x.fillStyle = ['#a8754a', '#9c6b42', '#b3804f'][i % 3];
          x.fillRect(0, i * 32, w, 31);
          x.fillStyle = 'rgba(0,0,0,.15)';
          x.fillRect((i * 97) % w, i * 32, 2, 32);
        }
      },
      0.6
    );
    const tile = tex(
      256,
      256,
      (x, w, h) => {
        x.fillStyle = '#c9c6c0';
        x.fillRect(0, 0, w, h);
        x.strokeStyle = '#a9a59e';
        x.lineWidth = 2;
        for (let i = 0; i <= 4; i++) {
          x.beginPath();
          x.moveTo(i * 64, 0);
          x.lineTo(i * 64, h);
          x.moveTo(0, i * 64);
          x.lineTo(w, i * 64);
          x.stroke();
        }
      },
      0.4
    );

    const shape = new THREE.Shape();
    const r = 1.4;
    const XR = 23.17;
    const YB = 11.95;
    shape.moveTo(0, 0);
    shape.lineTo(XR - r, 0);
    shape.absarc(XR - r, r, r, -Math.PI / 2, 0, false);
    shape.lineTo(XR, YB - r);
    shape.absarc(XR - r, YB - r, r, 0, Math.PI / 2, false);
    shape.lineTo(0, YB);
    shape.lineTo(0, 0);

    const fl = new THREE.Mesh(
      new THREE.ShapeGeometry(shape, 24),
      M('#ffffff', 0.95, { map: carpet, side: THREE.DoubleSide })
    );
    fl.rotation.x = Math.PI / 2;
    fl.position.set(-CX, 0.002, -CY);
    fl.receiveShadow = true;
    scene.add(fl);

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), M('#0b2742', 1));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.06;
    ground.receiveShadow = true;
    scene.add(ground);

    const slab = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape, { depth: 0.3, bevelEnabled: false, curveSegments: 24 }),
      M('#5d646e', 0.9)
    );
    slab.rotation.x = Math.PI / 2;
    slab.position.set(-CX, -0.02, -CY);
    scene.add(slab);

    const zone = (X1, Y1, X2, Y2, mat, y = 0.006) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(X2 - X1, Y2 - Y1), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(wx((X1 + X2) / 2), y, wz((Y1 + Y2) / 2));
      m.receiveShadow = true;
      scene.add(m);
      return m;
    };
    zone(17.28, 8.82, 21.77, 11.95, M('#fff', 0.7, { map: woodF }));
    zone(21.77, 8.82, 23.17, 10.55, M('#fff', 0.7, { map: woodF }));
    zone(0, 8.78, 12.73, 11.95, M('#fff', 0.6, { map: tile }));
    zone(0, 7.74, 17.28, 8.78, M('#6d6a66', 0.85));
    zone(12.73, 8.78, 17.28, 9.0, M('#6d6a66', 0.85));
    zone(19.2, 0, 21.77, 8.82, M('#3a3633', 0.95));
    zone(21.77, 1.4, 23.17, 8.82, M('#3a3633', 0.95));

    // Walls + glass
    const wallG = new THREE.Group();
    wallGRef.current = wallG;
    scene.add(wallG);
    const H = 2.8;
    const seg = (X1, Y1, X2, Y2, mat, h = H, t = 0.12, y0 = 0) => {
      const dx = X2 - X1;
      const dy = Y2 - Y1;
      const L = Math.hypot(dx, dy);
      if (L < 0.01) return;
      const m = new THREE.Mesh(G.box, mat);
      m.scale.set(L, h, t);
      m.position.set(wx((X1 + X2) / 2), y0 + h / 2, wz((Y1 + Y2) / 2));
      m.rotation.y = -Math.atan2(dy, dx);
      m.castShadow = mat !== MAT.glass;
      m.receiveShadow = true;
      m.userData = { h, y0 };
      wallG.add(m);
      return m;
    };
    const run = (X1, Y1, X2, Y2, mat, gaps = []) => {
      const L = Math.hypot(X2 - X1, Y2 - Y1);
      let a = 0;
      for (const [g1, g2] of [...gaps, [L, L]]) {
        if (g1 > a) {
          const f = (s) => [X1 + ((X2 - X1) * s) / L, Y1 + ((Y2 - Y1) * s) / L];
          seg(...f(a), ...f(g1), mat);
        }
        a = g2;
      }
    };
    const glassRun = (pts, step = 1.5) => {
      for (let i = 0; i < pts.length - 1; i++) {
        const [X1, Y1] = pts[i];
        const [X2, Y2] = pts[i + 1];
        seg(X1, Y1, X2, Y2, MAT.glass, H, 0.03);
        const L = Math.hypot(X2 - X1, Y2 - Y1);
        const n = Math.max(1, Math.round(L / step));
        for (let k = 0; k <= n; k++) {
          const X = X1 + ((X2 - X1) * k) / n;
          const Y = Y1 + ((Y2 - Y1) * k) / n;
          seg(X - 0.025, Y - 0.025, X + 0.025, Y + 0.025, MAT.frame, H, 0.05);
        }
        seg(X1, Y1, X2, Y2, MAT.frame, 0.05, 0.05, H - 0.05);
        seg(X1, Y1, X2, Y2, MAT.frame, 0.05, 0.05, 0);
      }
    };
    const arc = (cx, cy, a0, a1, n = 8) =>
      Array.from({ length: n + 1 }, (_, i) => {
        const a = a0 + ((a1 - a0) * i) / n;
        return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
      });

    glassRun([[0, 0], [XR - r, 0]]);
    glassRun(arc(XR - r, r, -Math.PI / 2, 0), 9);
    glassRun([[XR, r], [XR, YB - r]]);
    glassRun(arc(XR - r, YB - r, 0, Math.PI / 2), 9);
    glassRun([[XR - r, YB], [17.28, YB]]);
    run(0, 0, 0, YB, MAT.wallLight);
    run(0, YB, 17.28, YB, MAT.wall);
    for (const X of [1.45, 6.5, 12.8, 17.2]) {
      add(wallG, G.box, MAT.wallLight, wx(X), H / 2, wz(0.25), 0.6, H, 0.5).userData = { h: H, y0: 0 };
    }
    run(0, 7.74, 17.28, 7.74, MAT.wall, [[14.1, 15.9]]);
    glassRun([[14.1, 7.74], [15.9, 7.74]], 0.9);
    run(0, 8.78, 12.73, 8.78, MAT.wall, [[2.6, 3.5], [6.4, 7.3], [10.7, 11.5]]);
    run(6.15, 8.78, 6.15, YB, MAT.wall);
    run(7.65, 8.78, 7.65, YB, MAT.wall);
    run(12.73, 8.78, 12.73, YB, MAT.wall);
    run(2.9, 8.78, 2.9, 10.4, MAT.wall);
    glassRun([[19.2, 0], [19.2, 2.6]]);
    glassRun([[19.2, 3.5], [19.2, 4.05]]);
    glassRun([[19.2, 4.95], [19.2, 8.82]]);
    glassRun([[19.2, 3.9], [XR, 3.9]]);
    run(19.2, 8.82, XR, 8.82, MAT.wall);

    const lift = add(wallG, G.box, MAT.wall, wx(15.005), H / 2, wz(10.475), 4.55, H, 2.95);
    lift.userData = { h: H, y0: 0 };
    for (const X of [13.85, 15.95]) {
      const d = add(wallG, G.box, MAT.metal, wx(X), 1.05, wz(8.995), 1.1, 2.1, 0.02, false);
      d.userData = { h: 2.1, y0: 0 };
    }
    for (let i = 0; i < 9; i++) {
      add(scene, G.box, M('#8d8a85', 0.8), wx(8.4 + i * 0.34), 0.09 + i * 0.17, wz(10.0), 0.34, 0.18 + i * 0.34, 1.1);
      add(scene, G.box, M('#8d8a85', 0.8), wx(11.1 - i * 0.34), 1.62 + i * 0.17 - 0.09, wz(11.3), 0.34, 0.2, 1.1);
    }
    add(scene, G.box, M('#6b7079', 0.8), wx(-0.93), 0.02, wz(5.65), 1.85, 0.05, 3.58);
    for (let i = 0; i < 3; i++) {
      add(scene, G.box, M('#c9ccd1', 0.6), wx(-0.93 + (i - 1) * 0.55), 0.35, wz(5.2 + i * 0.4), 0.5, 0.7, 0.35);
    }
    for (let i = 0; i < 10; i++) {
      add(scene, G.box, M('#8d8a85', 0.8), wx(-0.93), 0.09 + i * 0.17, wz(11.6 - i * 0.4), 1.6, 0.18 + i * 0.34, 0.4);
    }

    // Fixed furniture
    const chairObj = (p, x, z, rot = 0, mat = MAT.seat) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.y = rot;
      p.add(g);
      add(g, G.box, mat, 0, 0.46, 0, 0.48, 0.07, 0.46);
      add(g, G.box, mat, 0, 0.8, -0.22, 0.46, 0.55, 0.06);
      add(g, G.cyl, MAT.metal, 0, 0.23, 0, 0.03, 0.42, 0.03);
      add(g, G.cyl, mat, 0, 0.03, 0, 0.24, 0.04, 0.24);
      return g;
    };
    const plant = (X, Y, s = 1) => {
      const g = new THREE.Group();
      g.position.set(wx(X), 0, wz(Y));
      g.scale.setScalar(s);
      scene.add(g);
      add(g, G.cyl, MAT.pot, 0, 0.25, 0, 0.2, 0.5, 0.2);
      for (const [x, y, z, k] of [
        [0, 0.75, 0, 0.28],
        [0.12, 0.95, 0.05, 0.2],
        [-0.1, 0.98, -0.06, 0.22],
        [0, 1.15, 0, 0.17],
      ]) {
        add(g, G.sph, MAT.plant, x, y, z, k, k, k);
      }
    };

    // Meeting room, director, pantry, WC, plants, signs
    add(scene, G.box, MAT.wood, wx(21.2), 0.74, wz(6.6), 1.2, 0.05, 2.4);
    add(scene, G.box, MAT.black, wx(21.2), 0.37, wz(6.6), 0.3, 0.72, 1.8);
    for (let i = 0; i < 4; i++) {
      chairObj(scene, wx(20.35), wz(5.7 + i * 0.6), Math.PI / 2);
      chairObj(scene, wx(22.05), wz(5.7 + i * 0.6), -Math.PI / 2);
    }
    chairObj(scene, wx(21.2), wz(5.0), 0);
    chairObj(scene, wx(21.2), wz(8.2), Math.PI);
    add(scene, G.box, MAT.black, wx(21.2), 1.55, wz(3.97), 1.6, 0.92, 0.05);
    add(scene, G.box, M('#16324f', 0.3, { emissive: '#0d2a45' }), wx(21.2), 1.55, wz(4.0), 1.52, 0.84, 0.01, false);

    add(scene, G.box, MAT.wood, wx(19.45), 1.0, wz(1.3), 0.4, 2.0, 2.0);
    for (const X of [21.3, 22.15]) {
      const g = chairObj(scene, wx(X), wz(2.85), Math.PI, M('#6b4a35', 0.7));
      g.scale.set(1.2, 1, 1.1);
    }
    plant(22.7, 0.5, 1.1);

    add(scene, G.box, M('#e9e6e0', 0.5), wx(20.6), 0.52, wz(9.95), 3.3, 1.05, 0.55);
    add(scene, G.box, MAT.wood, wx(20.6), 1.06, wz(9.95), 3.4, 0.04, 0.65);
    for (let i = 0; i < 6; i++) {
      const X = 19.2 + i * 0.56;
      for (const Y of [9.35, 10.55]) {
        add(scene, G.cyl, MAT.black, wx(X), 0.6, wz(Y), 0.17, 0.05, 0.17);
        add(scene, G.cyl, MAT.metal, wx(X), 0.3, wz(Y), 0.025, 0.6, 0.025);
        add(scene, G.cyl, MAT.black, wx(X), 0.02, wz(Y), 0.15, 0.03, 0.15);
      }
    }
    add(scene, G.box, MAT.white, wx(17.6), 0.95, wz(9.6), 0.65, 1.9, 0.7);
    add(scene, G.box, MAT.wood, wx(17.6), 0.45, wz(11.0), 0.6, 0.9, 1.8);
    plant(18.2, 8.0);

    add(scene, G.box, MAT.wood, wx(6.9), 0.45, wz(11.6), 1.4, 0.9, 0.55);
    add(scene, G.box, MAT.white, wx(6.9), 0.92, wz(11.6), 1.4, 0.04, 0.58);
    for (const X of [0.8, 1.8, 4.0, 5.2]) {
      add(scene, G.box, MAT.white, wx(X), 0.25, wz(11.55), 0.4, 0.5, 0.55);
    }
    for (const X of [1.3, 4.6]) run(X, 10.9, X, YB, MAT.wallLight);
    [
      [0.5, 0.6],
      [3.9, 0.6],
      [9.9, 0.6],
      [16.6, 0.6],
      [18.2, 0.6],
      [0.5, 7.3],
      [16.8, 7.3],
    ].forEach(([X, Y]) => plant(X, Y));

    const sign = (w, h, draw) => {
      const t = tex(1024, Math.round((1024 * h) / w), draw);
      return new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.6 })
      );
    };
    const ctrl = sign(3.0, 0.75, (x, w, h) => {
      const keys = [
        ['Ctrl', 0],
        ['+', 1],
        ['Alt', 2],
        ['+', 3],
        ['Del', 4],
      ];
      keys.forEach(([k, i]) => {
        const cx = w * (0.1 + i * 0.2);
        if (k === '+') {
          x.fillStyle = '#fff';
          x.font = '700 120px sans-serif';
          x.textAlign = 'center';
          x.textBaseline = 'middle';
          x.fillText('+', cx, h / 2);
        } else {
          x.fillStyle = '#f4802b';
          x.beginPath();
          x.roundRect(cx - 95, h / 2 - 95, 190, 190, 28);
          x.fill();
          x.fillStyle = '#fff';
          x.font = '700 64px sans-serif';
          x.textAlign = 'center';
          x.textBaseline = 'middle';
          x.fillText(k, cx, h / 2);
        }
      });
    });
    ctrl.position.set(wx(0.08), 1.8, wz(4.9));
    ctrl.rotation.y = Math.PI / 2;
    scene.add(ctrl);

    const logo = sign(2.6, 0.6, (x, w, h) => {
      x.fillStyle = '#ffffff';
      x.font = '800 150px sans-serif';
      x.textBaseline = 'middle';
      x.fillText('APEX', 20, h / 2 - 20);
      x.fillStyle = '#8fd3ff';
      x.font = '600 54px sans-serif';
      x.fillText('SOUTHERN CROSS', 470, h / 2 - 40);
      x.fillText('ENGINEERING', 470, h / 2 + 30);
    });
    logo.position.set(wx(7.0), 1.9, wz(7.67));
    logo.rotation.y = Math.PI;
    scene.add(logo);

    const label = (t, X, Y, rot = 0, size = 0.42) => {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 128;
      const x = c.getContext('2d');
      x.fillStyle = 'rgba(255,255,255,.85)';
      x.font = '700 64px sans-serif';
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.fillText(t.toUpperCase(), 256, 64);
      const texLbl = new THREE.CanvasTexture(c);
      texLbl.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(size * 4, size),
        new THREE.MeshBasicMaterial({ map: texLbl, transparent: true, depthWrite: false })
      );
      m.rotation.set(-Math.PI / 2, 0, rot);
      m.position.set(wx(X), 0.02, wz(Y));
      scene.add(m);
    };
    label('Phòng giám đốc', 21.3, 3.4, 0, 0.32);
    label('Phòng họp', 21.2, 8.4, 0, 0.32);
    label('Pantry 2', 20.6, 11.4);
    label('Khu WC', 2.1, 9.6, 0, 0.32);
    label('Pantry 1', 6.9, 10.0, Math.PI / 2, 0.28);
    label('Thang bộ', 10.2, 9.3, 0, 0.3);
    label('Sảnh thang', 15.0, 8.4, 0, 0.32);
    label('Thang máy', 15.0, 10.4, 0, 0.32);

    // Shared animated code screens
    const SCR = [0, 1, 2, 3].map(() => {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 80;
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.userData = {
        x: c.getContext('2d'),
        off: (Math.random() * 40) | 0,
        lines: Array.from({ length: 30 }, () => ({
          i: (Math.random() * 4) | 0,
          w: 15 + Math.random() * 70,
          col: ['#8fd3ff', '#ff5c8a', '#c3f584', '#ffd479', '#ffffff'][(Math.random() * 5) | 0],
        })),
      };
      return t;
    });
    const scrOn = SCR.map((t) => new THREE.MeshBasicMaterial({ map: t }));
    const scrOff = new THREE.MeshBasicMaterial({ color: '#07090d' });
    const drawScr = () => {
      for (const t of SCR) {
        const { x, lines } = t.userData;
        t.userData.off++;
        x.fillStyle = '#0b1e33';
        x.fillRect(0, 0, 128, 80);
        for (let k = 0; k < 11; k++) {
          const L = lines[(k + t.userData.off) % lines.length];
          x.fillStyle = L.col;
          x.globalAlpha = 0.85;
          x.fillRect(6 + L.i * 7, 5 + k * 6.6, L.w, 3);
        }
        x.globalAlpha = 1;
        t.needsUpdate = true;
      }
    };

    const buildDesk = (s, kind = 'staff') => {
      const g = new THREE.Group();
      g.position.set(wx(s.X), 0, wz(s.Y));
      g.rotation.y = s.rot;
      scene.add(g);
      const w = s.w - 0.03;
      const top = add(g, G.box, kind === 'staff' ? M('#94653f', 0.55) : MAT.wood, 0, 0.74, 0.45, w, 0.035, s.boss ? 0.74 : 0.6);
      for (const k of [-1, 1]) add(g, G.box, MAT.black, k * (w / 2 - 0.05), 0.36, 0.45, 0.04, 0.72, 0.52);
      if (!s.boss) add(g, G.box, MAT.black, 0, 0.62, 0.73, w - 0.1, 0.04, 0.03);
      if (kind === 'printer') {
        add(g, G.box, M('#e4e6ea', 0.5), 0, 0.93, 0.45, 0.5, 0.36, 0.42);
        add(g, G.box, M('#3a3f48', 0.5), 0, 1.115, 0.45, 0.46, 0.02, 0.36);
        add(g, G.box, M('#f7f7f5', 0.6), 0, 0.86, 0.69, 0.3, 0.01, 0.12, false);
        add(g, G.box, M('#2e7d32', 0.4, { emissive: '#2e7d32' }), 0.18, 1.0, 0.665, 0.03, 0.03, 0.01, false);
        return { g };
      }
      add(g, G.box, MAT.black, 0, 0.765, 0.62, 0.22, 0.012, 0.14);
      add(g, G.box, MAT.black, 0, 0.86, 0.66, 0.04, 0.2, 0.025);
      add(g, G.box, MAT.black, 0, 1.0, 0.67, 0.54, 0.33, 0.025);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.29), scrOff);
      scr.position.set(0, 1.0, 0.655);
      scr.rotation.y = Math.PI;
      g.add(scr);
      add(g, G.box, M('#2b2f38', 0.6), 0, 0.765, 0.38, 0.38, 0.015, 0.12, false);
      add(g, G.box, MAT.black, 0.3, 0.765, 0.4, 0.05, 0.02, 0.08, false);
      if (kind === 'empty') {
        chairObj(g, 0, -0.12, 0.15);
        return { g, scr };
      }
      chairObj(g, 0, -0.12, 0);
      const pickBox = new THREE.Mesh(G.box, new THREE.MeshBasicMaterial());
      pickBox.visible = false;
      pickBox.scale.set(1.1, 1.9, 1.4);
      pickBox.position.set(0, 0.95, 0.15);
      g.add(pickBox);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.4, 0.5, 32),
        new THREE.MeshBasicMaterial({ color: '#8fd3ff', transparent: true, opacity: 0.7, depthWrite: false })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(0, 0.015, -0.05);
      g.add(ring);
      return { g, scr, pickBox, ring, top, scrMat: scrOn[(Math.random() * 4) | 0] };
    };

    const blockDiv = [
      [0.23, 3.23],
      [4.63, 9.13],
      [10.53, 16.53],
    ];
    for (const Y of [2.03, 4.83]) {
      for (const [a, b] of blockDiv) {
        add(scene, G.box, M('#3d4a5a', 0.9), wx((a + b) / 2), 0.93, wz(Y), b - a, 0.36, 0.03);
      }
    }

    // Apply initial low walls
    for (const m of wallG.children) {
      const { h, y0 } = m.userData || {};
      if (h == null) continue;
      if (y0 > 0) {
        m.position.y = 1.1 - h + h / 2;
        continue;
      }
      const nh = Math.min(h, 1.1);
      m.scale.y = nh;
      m.position.y = nh / 2;
    }

    // Camera & controls
    const V = { yaw: 0, pitch: 0.95, dist: 24, tgt: new THREE.Vector3(0, 0, 0.6) };
    const placeCam = () => {
      const c = Math.cos(V.pitch);
      cam.position.set(
        V.tgt.x + Math.sin(V.yaw) * c * V.dist,
        V.tgt.y + Math.sin(V.pitch) * V.dist,
        V.tgt.z + Math.cos(V.yaw) * c * V.dist
      );
      cam.lookAt(V.tgt);
    };
    const homeView = () => {
      const w = stage.clientWidth || 1;
      const h = stage.clientHeight || 1;
      const a = w / h;
      return a < 0.9
        ? { yaw: Math.PI / 2, pitch: 1.2, dist: a < 0.6 ? 36 : 30, tgt: new THREE.Vector3(0, 0, 0) }
        : { yaw: 0, pitch: 0.95, dist: a < 1.4 ? 28 : 22, tgt: new THREE.Vector3(0, 0, 0.6) };
    };
    const flyTo = (to) => {
      flyRef.current = {
        from: { yaw: V.yaw, pitch: V.pitch, dist: V.dist, tgt: V.tgt.clone() },
        to,
        u: 0,
      };
    };
    homeViewFnRef.current = () => flyTo(homeView());

    let inited = false;
    const resize = () => {
      const w = stage.clientWidth;
      const h = stage.clientHeight;
      if (!w || !h) return;
      if (!inited) {
        inited = true;
        Object.assign(V, homeView());
      }
      renderer.setSize(w, h, false);
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
      placeCam();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(stage);

    const ptr = new Map();
    let drag = null;
    const pdist = () => {
      const [a, b] = [...ptr.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const ray = new THREE.Raycaster();
    const mv = new THREE.Vector2();
    let boxes = [];

    const hitAt = (e) => {
      const rect = stage.getBoundingClientRect();
      mv.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      ray.setFromCamera(mv, cam);
      const h = ray.intersectObjects(boxes, false)[0];
      return h ? h.object.userData.pid : null;
    };

    const onContextMenu = (e) => e.preventDefault();
    const onPointerDown = (e) => {
      if (e.target.closest('.office3d-tools')) return;
      ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
      stage.setPointerCapture(e.pointerId);
      flyRef.current = null;
      drag = {
        x: e.clientX,
        y: e.clientY,
        moved: false,
        pan: e.button === 2 || e.shiftKey,
        pinch: ptr.size === 2 ? pdist() : 0,
        dist: V.dist,
      };
    };
    const onPointerMove = (e) => {
      if (!drag) {
        hoverId = hitAt(e);
        stage.style.cursor = hoverId ? 'pointer' : 'grab';
        return;
      }
      const last = ptr.get(e.pointerId);
      if (!last) return;
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      last.x = e.clientX;
      last.y = e.clientY;
      if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 5) drag.moved = true;
      if (ptr.size === 2) {
        if (!drag.pinch) {
          drag.pinch = pdist();
          drag.dist = V.dist;
        }
        V.dist = Math.max(3, Math.min(55, (drag.dist * drag.pinch) / pdist()));
        placeCam();
        return;
      }
      if (drag.pan) {
        const k = V.dist * 0.0016;
        const f = new THREE.Vector3(Math.sin(V.yaw), 0, Math.cos(V.yaw));
        const rt = new THREE.Vector3(f.z, 0, -f.x);
        V.tgt.addScaledVector(rt, -dx * k).addScaledVector(f, -dy * k);
        V.tgt.x = Math.max(-14, Math.min(14, V.tgt.x));
        V.tgt.z = Math.max(-9, Math.min(9, V.tgt.z));
      } else {
        V.yaw -= dx * 0.006;
        V.pitch = Math.max(0.2, Math.min(1.45, V.pitch + dy * 0.005));
      }
      placeCam();
    };
    const onPointerUp = (e) => {
      ptr.delete(e.pointerId);
      if (drag && !drag.moved && e.type === 'pointerup' && ptr.size === 0) {
        const id = hitAt(e);
        if (id) {
          selId = selId === id ? null : id;
          if (selId) {
            const p = peopleRef.current.find((x) => x.d.id === selId);
            if (p) {
              const v = new THREE.Vector3();
              p.desk.g.getWorldPosition(v);
              v.y = 0.9;
              flyTo({ yaw: V.yaw, pitch: 0.7, dist: 7, tgt: v });
            }
          }
        } else {
          selId = null;
        }
      }
      if (ptr.size === 0) drag = null;
    };
    const onWheel = (e) => {
      e.preventDefault();
      flyRef.current = null;
      V.dist = Math.max(3, Math.min(55, V.dist * (1 + e.deltaY * 0.0012)));
      placeCam();
    };

    stage.addEventListener('contextmenu', onContextMenu);
    stage.addEventListener('pointerdown', onPointerDown);
    stage.addEventListener('pointermove', onPointerMove);
    stage.addEventListener('pointerup', onPointerUp);
    stage.addEventListener('pointercancel', onPointerUp);
    stage.addEventListener('wheel', onWheel, { passive: false });

    // Load 3 GLB models & mount characters
    const ZT = tex(64, 64, (x) => {
      x.font = '800 52px sans-serif';
      x.fillStyle = '#fff';
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.fillText('Z', 32, 34);
    });
    const TPL = {};
    const ldr = new GLTFLoader();
    const SC = 1.75;
    const tplKey = (d) => (d.boss ? 'b' : d.g === 'nu' ? 'f' : 'm');
    const buildChar = (d) => {
      const g = TPL[tplKey(d)];
      const model = SkeletonUtils.clone(g.scene);
      model.scale.setScalar(SC);
      model.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = !o.material.transparent;
          o.receiveShadow = true;
          o.frustumCulled = false;
        }
      });
      const root = new THREE.Group();
      root.add(model);
      const mixer = new THREE.AnimationMixer(model);
      const acts = {};
      for (const c of g.animations) acts[c.name] = mixer.clipAction(c);
      const zs = [0, 1, 2].map(() => {
        const sp = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: ZT, transparent: true, depthWrite: false, color: '#ffc2d4' })
        );
        sp.visible = false;
        root.add(sp);
        return sp;
      });
      return { root, mixer, acts, cur: null, zs };
    };

    Promise.all(['m', 'f', 'b'].map((k) => ldr.loadAsync(`/models/apex_${k}.glb`).then((gltf) => { TPL[k] = gltf; })))
      .then(() => {
        if (disposed) return;
        setLoadingMsg('');

        const curEmployees = employeesRef.current;
        for (const s of SEATS) {
          if (!curEmployees.some((d) => d.seat === s.id)) {
            buildDesk(s, PRINTER.includes(s.id) ? 'printer' : 'empty');
          }
        }
        const people = curEmployees.map((d) => {
          const s = SEATS.find((x) => x.id === d.seat);
          const desk = buildDesk(s);
          const p = { d: { ...d }, s, desk, rz: 0, phase: Math.random() * 10 };
          desk.pickBox.userData.pid = d.id;
          p.c = buildChar(p.d);
          desk.g.add(p.c.root);
          return p;
        });
        peopleRef.current = people;
        boxes = people.map((p) => p.desk.pickBox);

        const staffPeople = people.filter((p) => !p.d.boss);
        const working = staffPeople.filter((p) => p.d.tasks.length > 0).length;
        setCounts({ working, sleeping: staffPeople.length - working });
      })
      .catch((err) => {
        if (!disposed) {
          setLoadingMsg(`Không tải được mô hình 3D: ${err?.message || err}`);
        }
      });

    // Animation loop
    const clock = new THREE.Clock();
    const v = new THREE.Vector3();
    let scrT = 0;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ease = (u) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);

    resize();
    placeCam();

    const tick = () => {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.elapsedTime;
      scrT += dt;

      const fly = flyRef.current;
      if (fly) {
        fly.u = Math.min(1, fly.u + dt / 1.1);
        const k = ease(fly.u);
        const a = fly.from;
        const b = fly.to;
        V.yaw = a.yaw + (b.yaw - a.yaw) * k;
        V.pitch = a.pitch + (b.pitch - a.pitch) * k;
        V.dist = a.dist + (b.dist - a.dist) * k;
        V.tgt.lerpVectors(a.tgt, b.tgt, k);
        placeCam();
        if (fly.u >= 1) flyRef.current = null;
      }

      if (scrT > 0.15) {
        drawScr();
        scrT = 0;
      }

      let activeTag = null;
      for (const p of peopleRef.current) {
        const isBoss = Boolean(p.d.boss);
        const work = isBoss ? true : p.d.tasks.length > 0;
        const closed = !work;
        const want = work ? 'Type' : 'Sleep';
        const c = p.c;
        const k = 1 - Math.exp(-dt * 4);

        if (c.cur !== want) {
          const a = c.acts[want];
          if (a) {
            a.reset();
            a.time = Math.random() * a.getClip().duration;
            a.play();
            if (c.cur && c.acts[c.cur]) a.crossFadeFrom(c.acts[c.cur], 0.6, false);
          }
          c.cur = want;
        }
        c.mixer.update(reduce ? 0 : dt);
        p.rz += ((work ? 0 : -0.15) - p.rz) * k;
        c.root.position.z = p.rz;

        c.zs.forEach((z, i) => {
          const u = (t * 0.45 + i / 3 + p.phase) % 1;
          z.visible = closed && !reduce;
          z.position.set(0.3 + u * 0.4, 1.4 + u * 0.7, 0.45);
          z.material.opacity = Math.sin(u * Math.PI);
          z.scale.setScalar(0.1 + u * 0.14);
        });

        p.desk.scr.material = work ? p.desk.scrMat : scrOff;
        if (isBoss) {
          p.desk.ring.visible = false;
          p.desk.top.material.color.set('#94653f');
        } else {
          p.desk.ring.visible = true;
          p.desk.ring.material.color.set(work ? '#ff3b3b' : '#2ecc71');
          p.desk.top.material.color.set(work ? '#e0383e' : '#2fb35f');
        }

        if (p.d.id === selId || p.d.id === hoverId) {
          p.desk.g.getWorldPosition(v);
          v.y += closed ? 1.55 : 2.05;
          v.project(cam);
          activeTag = {
            name: p.d.name,
            seat: p.d.seat,
            boss: isBoss,
            work,
            count: p.d.tasks.length,
            left: ((v.x + 1) / 2) * stage.clientWidth,
            top: ((1 - v.y) / 2) * stage.clientHeight,
          };
        }
      }
      setHoverTag(activeTag);

      renderer.render(scene, cam);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      stage.removeEventListener('contextmenu', onContextMenu);
      stage.removeEventListener('pointerdown', onPointerDown);
      stage.removeEventListener('pointermove', onPointerMove);
      stage.removeEventListener('pointerup', onPointerUp);
      stage.removeEventListener('pointercancel', onPointerUp);
      stage.removeEventListener('wheel', onWheel);
      peopleRef.current = [];
      wallGRef.current = null;
      deepDispose(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === stage) {
        stage.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={stageRef}
      className={`lg:col-span-2 relative h-full min-h-[340px] rounded-2xl overflow-hidden select-none touch-none cursor-grab border ${
        isDark ? 'border-slate-800/80' : 'border-slate-200/80'
      } bg-[#0d2c4c] shadow-sm`}
    >
      {/* Top Bar */}
      <div className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="flex flex-wrap gap-2 pointer-events-auto">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#0a2540]/85 text-white border border-[#24507d] backdrop-blur-sm">
            <b className="text-[#ff6b6b] text-sm">{counts.working}</b> có task (bàn đỏ)
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#0a2540]/85 text-white border border-[#24507d] backdrop-blur-sm">
            <b className="text-[#4ade80] text-sm">{counts.sleeping}</b> rảnh (bàn xanh)
          </span>
        </div>

        <div className="office3d-tools flex gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={() => homeViewFnRef.current?.()}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#16466f] hover:border-[#8fd3ff] text-white border border-[#24507d] cursor-pointer transition-colors"
          >
            Toàn cảnh
          </button>
          <button
            type="button"
            aria-pressed={wallsLow}
            onClick={() => setWallsLow((v) => !v)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
              wallsLow
                ? 'bg-[#8fd3ff] text-[#0a2540] border-[#8fd3ff]'
                : 'bg-[#16466f] text-white border-[#24507d] hover:border-[#8fd3ff]'
            }`}
          >
            Hạ tường
          </button>
        </div>
      </div>

      {/* Loading Indicator */}
      {loadingMsg && (
        <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
          <span className="px-4 py-2 rounded-lg bg-[#0a2540]/85 text-[#a9c3de] text-sm font-medium border border-[#24507d]">
            {loadingMsg}
          </span>
        </div>
      )}

      {/* Hover / Selected Character Tag */}
      {hoverTag && (
        <div
          className="absolute z-20 -translate-x-1/2 -translate-y-full pointer-events-none whitespace-nowrap text-xs font-semibold px-2.5 py-1 rounded-full bg-[#0a2540]/90 text-white border border-[#8fd3ff]"
          style={{ left: hoverTag.left, top: hoverTag.top }}
        >
          {hoverTag.name} <span className="text-[#a9c3de]">({hoverTag.seat})</span>
          {!hoverTag.boss && (
            <i className={`not-italic ml-1.5 ${hoverTag.work ? 'text-[#8fd3ff]' : 'text-[#ff5c8a]'}`}>
              {hoverTag.work ? `● ${hoverTag.count} task` : 'Zzz'}
            </i>
          )}
        </div>
      )}

      {/* Bottom Hint */}
      <div className="hidden sm:block absolute left-3 bottom-2.5 z-10 pointer-events-none text-[11px] text-[#a9c3de] bg-[#0a2540]/65 px-2 py-0.5 rounded">
        Kéo để xoay · Chuột phải hoặc Shift + kéo để dời · Cuộn để phóng to
      </div>
    </div>
  );
};

export default Office3DWidget;
