import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Box, EnemyView, Frame, Room, Unit, V } from './model';

const AMBER = 0xffc16b;
const JADE = 0x75f2d5;
const RED = 0xff7055;
const ringGeo = new T.RingGeometry(.88, 1, 48);
ringGeo.rotateX(-Math.PI / 2);
const contactGeo = new T.PlaneGeometry(1, 1);
contactGeo.rotateX(-Math.PI / 2);

function metal(color: number, roughness = .74) {
  return new T.MeshStandardMaterial({ color, roughness, metalness: .18 });
}

function lamp(color: number) {
  return new T.MeshBasicMaterial({ color });
}

const kit = {
  ink: metal(0x242c2d), steel: metal(0x465659), edge: metal(0x617573),
  ash: metal(0x30383a), beam: metal(0x263335), pipe: metal(0x506763),
  ochre: metal(0x95704a), rust: metal(0x9f4635), vermilion: metal(0xd16e49),
  ivory: metal(0xb0aa91), gold: metal(0xc09358), glass: metal(0x213e42, .29),
  jet: metal(0x778f8b), exhaust: lamp(0xff9d50), lens: lamp(JADE),
  danger: lamp(RED), pin: lamp(0x917451), low: lamp(0x536851),
  mark: lamp(0x34403d), tar: lamp(0x1b2526),
};

type Mat = T.MeshStandardMaterial | T.MeshBasicMaterial;

class Parts {
  private batches = new Map<Mat, T.BufferGeometry[]>();

  add(material: Mat, geometry: T.BufferGeometry, x = 0, y = 0, z = 0) {
    const piece = geometry.index ? geometry.toNonIndexed() : geometry;
    if (piece !== geometry) geometry.dispose();
    piece.translate(x, y, z);
    const pieces = this.batches.get(material) ?? [];
    pieces.push(piece);
    this.batches.set(material, pieces);
  }

  box(m: Mat, x: number, y: number, z: number, w: number, h: number, d: number) {
    this.add(m, new T.BoxGeometry(w, h, d), x, y, z);
  }

  cyl(m: Mat, x: number, y: number, z: number, r: number, h: number, count = 10, flat = false) {
    const shape = new T.CylinderGeometry(r, r, h, count);
    if (flat) shape.rotateX(Math.PI / 2);
    this.add(m, shape, x, y, z);
  }

  hull(m: Mat, points: number[][], y: number, thickness: number, bevel = .045) {
    const shape = new T.Shape();
    for (const [i, [x, z]] of points.entries()) {
      if (i === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    }
    shape.closePath();
    const board = new T.ExtrudeGeometry(shape, {
      depth: thickness, bevelEnabled: bevel > 0, bevelThickness: bevel,
      bevelSize: bevel, bevelSegments: 1, curveSegments: 1,
    });
    board.rotateX(-Math.PI / 2);
    this.add(m, board, 0, y, 0);
  }

  group() {
    const group = new T.Group();
    for (const [material, pieces] of this.batches) {
      const geometry = mergeGeometries(pieces);
      for (const piece of pieces) piece.dispose();
      if (geometry) group.add(new T.Mesh(geometry, material));
    }
    return group;
  }
}

function chamfer(w: number, d: number, cut: number, x = 0, z = 0) {
  const a = w / 2;
  const b = d / 2;
  return [[-a + cut, -b], [a - cut, -b], [a, -b + cut], [a, b - cut], [a - cut, b], [-a + cut, b], [-a, b - cut], [-a, -b + cut]]
    .map(([u, v]) => [u + x, v + z]);
}

function makeMech() {
  const body = new Parts();
  body.hull(kit.ink, chamfer(1.12, 1.46, .17), .42, .34);
  body.hull(kit.ivory, [[-.55,-.52],[.45,-.59],[.63,-.24],[.55,.43],[.28,.78],[-.31,.72],[-.63,.28]], .77, .25, .065);
  body.hull(kit.gold, [[-.51,-.6],[.38,-.65],[.5,-.36],[.36,-.12],[-.44,-.16]], 1.02, .12);
  body.hull(kit.glass, [[-.33,.14],[.32,.14],[.26,.61],[-.2,.64]], 1.035, .092);
  body.box(kit.lens, .0, 1.112, .54, .37, .04, .10);
  body.box(kit.ash, -.04, 1.155, .27, .075, .04, .25);
  for (const sign of [-1, 1]) {
    const x = .67 * sign;
    body.cyl(kit.steel, x, .61, -.12, .23, .2, 8);
    body.hull(kit.steel, chamfer(.42,.86,.09,x,.05), .74,.21);
    body.hull(kit.gold, chamfer(.37,.52,.08,x,.02), .95,.107);
    body.box(kit.ink,x,.54,.36,.26,.28,.63);
    body.cyl(kit.steel,x,.61,.81,.115,.57,8,true);
    body.cyl(kit.ink,x,.61,1.12,.084,.08,8,true);
    body.box(kit.edge,x,.78,.77,.12,.06,.47);
    body.box(kit.pin,x,.99,-.13,.09,.03,.12);
  }
  for (let i = 0; i < 4; i++) body.box(kit.ink, -.32 + .19 * i, 1.16, -.38, .085, .031, .24);

  const foot = new Parts();
  foot.hull(kit.ink, chamfer(.45, .79, .09), .02,.16);
  foot.hull(kit.steel, chamfer(.39,.59,.10,0,.085), .16,.18);
  foot.box(kit.gold,0,.36,.13,.22,.09,.34);
  foot.box(kit.ash,0,.48,-.08,.21,.39,.29);
  foot.cyl(kit.edge,0,.34,.24,.13,.13,8,true);
  foot.box(kit.ink,0,.12,.415,.33,.12,.064);
  const group = body.group();
  const left = foot.group();
  const right = left.clone(true);
  left.name = 'left actuator';
  right.name = 'right actuator';
  group.add(left,right);
  return group;
}

function makeJet() {
  const jet = new Parts();
  jet.hull(kit.steel, [[-1.66,-.86],[-1.56,-.42],[-.38,.53],[-.23,1.01],[0,1.62],[.23,1.01],[.38,.53],[1.56,-.42],[1.66,-.86],[.68,-.70],[.40,-1.08],[-.40,-1.08],[-.68,-.70]], .09, .14);
  jet.hull(kit.jet, [[-1.60,-.71],[-1.44,-.49],[-.45,.46],[-.24,.88],[0,1.52],[.24,.88],[.45,.46],[1.44,-.49],[1.60,-.71],[.23,-.45],[-.23,-.45]], .23,.105,.035);
  jet.hull(kit.ivory, [[-.42,-.83],[-.30,.48],[0,1.43],[.30,.48],[.42,-.83],[.16,-1.06],[-.16,-1.06]], .30,.19,.068);
  jet.hull(kit.glass, [[-.17,-.17],[-.16,.5],[0,.82],[.16,.5],[.17,-.17],[0,-.39]], .51,.12,.035);
  jet.hull(kit.lens, [[-.06,.12],[0,.57],[.06,.12],[0,.02]], .642,.016,.002);
  for (const side of [-1,1]) {
    const x = .49 * side;
    jet.hull(kit.steel, chamfer(.36,1.04,.083,x,-.50), .29,.17);
    jet.hull(kit.gold, chamfer(.29,.65,.08,x,-.51), .46,.08);
    jet.cyl(kit.ink,x,.27,-1.015,.19,.15,10,true);
    jet.cyl(kit.exhaust,x,.275,-1.107,.125,.036,10,true);
    jet.box(kit.jet,side * .68,.59,-.68,.08,.38,.39);
    jet.box(kit.pin,side * 1.37,.37,-.51,.14,.037,.11);
    jet.hull(kit.gold, [[side * 1.51,-.64],[side * 1.42,-.55],[side * .89,-.20],[side * .96,-.39]], .357,.013,.004);
  }
  return jet.group();
}

function makeEnemy(kind: Unit['kind']) {
  const p = new Parts();
  if (kind === 'scout') {
    p.hull(kit.ink, [[0,1.01],[.58,.18],[.63,-.63],[.24,-.5],[0,-.74],[-.24,-.5],[-.63,-.63],[-.58,.18]], .16,.21);
    p.hull(kit.vermilion, [[0,.88],[.44,.24],[.49,-.49],[0,-.31],[-.49,-.49],[-.44,.24]], .38,.17);
    p.hull(kit.ash, chamfer(.42,.61,.13,0,.04), .56,.14);
    p.box(kit.danger,0,.71,.28,.25,.055,.09);
    p.box(kit.ink,0,.3,.83,.16,.145,.40);
    for (const side of [-1,1]) {
      p.cyl(kit.steel,.47 * side,.39,-.32,.16,.31,8,true);
      p.cyl(kit.exhaust,.47 * side,.39,-.5,.10,.04,8,true);
    }
  } else {
    const boss = kind === 'boss';
    const k = boss ? 1.4 : 1;
    p.hull(kit.ink, chamfer(1.52,1.49,.24), .18,.32);
    p.hull(kit.rust, chamfer(1.39,1.32,.23), .54,.32,.075);
    p.hull(kit.ash, chamfer(1.04,.80,.24,0,.11), .87,.20);
    p.cyl(kit.vermilion,0,1.11,.07,.29,.15, boss ? 8 : 6);
    p.box(kit.danger,0,1.21,.24,.27,.045,.09);
    for (const side of [-1,1]) {
      p.hull(kit.steel,chamfer(.42,1.76,.17,side * .77), .15,.36);
      p.hull(kit.rust,chamfer(.36,1.50,.12,side * .77), .55,.16);
      p.box(kit.ink,side * .58,.71,.47,.31,.27,.61);
      p.cyl(kit.steel,side * .58,.73,.93,.121,.51,8,true);
      p.cyl(kit.ink,side * .58,.73,1.22,.091,.067,8,true);
      for (let i = 0; i < 5; i++) p.box(kit.ink,side * .77,.735,-.57 + i * .19,.22,.031,.077);
      if (boss) {
        p.box(kit.vermilion,side * .88,.77,-.28,.29,.38,.56);
        p.box(kit.danger,side * .88,.99,-.27,.11,.046,.31);
      }
    }
    const group = p.group();
    group.scale.setScalar(k);
    return group;
  }
  return p.group();
}

function cover(p: Parts, { x, z, w, d, kind }: Box) {
  const length = Math.max(w,d);
  const longX = w >= d;
  const narrow = Math.min(w,d);
  const h = { bulkhead: 1.65, cargo: 1.15, reactor: 1.68, rail: .85 }[kind];
  // The base marks the collision very nearly edge to edge.
  p.hull(kit.ink,chamfer(w,d, Math.min(.13,narrow * .13),x,z), .015,.27,.015);
  p.box(kit.beam,x,.34,z,w * .97,.24,d * .95);
  p.hull(kind === 'cargo' ? kit.ochre : kit.steel,
    chamfer(w * .89,d * .87,Math.min(.22,narrow * .2),x,z), .43,h - .43,.045);
  p.hull(kit.ash,chamfer(w * .75,d * .72,Math.min(.18,narrow *.18),x,z), h + .016,.042,.019);
  const segments = Math.max(2,Math.floor(length / .87));
  for (let i = 0; i < segments; i++) {
    const step = length * (.84 * ((i + .5) / segments - .5));
    const u = longX ? x + step : x;
    const v = longX ? z : z + step;
    const rib = kind === 'rail' ? kit.ochre : kind === 'cargo' ? kit.edge : kit.beam;
    if (kind === 'reactor') {
      p.box(kit.ink, u,h + .074,v, longX ? .30 : w * .66,.075,longX ? d * .66 : .30);
      p.box(kit.low, u,h + .115,v, longX ? .09 : w * .52,.022,longX ? d * .52 : .09);
    } else {
      p.box(rib,u,h + .061,v,longX ? .11 : w * .90,.12,longX ? d * .90 : .11);
      if (i % 3 === 0) p.box(kit.pin,u,h + .13,v,longX ? .09 : w * .48,.022,longX ? d * .48 : .09);
    }
  }
  for (const side of [-1,1]) {
    const u = longX ? x + side * w *.461 : x;
    const v = longX ? z : z + side * d *.461;
    p.box(kit.edge,u,h * .56,v,longX ? .16 : w * .94,h * .84,longX ? d * .94 : .16);
    p.box(kit.ochre,u,h + .04,v,longX ? .17 : w * .76,.077,longX ? d * .76 : .17);
  }
}

function edgeFor(room: Room, v: V) {
  return Math.abs(v.x) / room.w > Math.abs(v.z) / room.d
    ? { axis: 'x', sign: Math.sign(v.x) }
    : { axis: 'z', sign: Math.sign(v.z) };
}

function perimeter(p: Parts, room: Room) {
  const openings = [room.entry,room.exit].map(point => ({point,...edgeFor(room,point)}));
  for (const axis of ['x','z']) {
    const runAlongX = axis === 'z';
    const length = runAlongX ? room.w : room.d;
    const edge = runAlongX ? room.d / 2 : room.w / 2;
    for (const sign of [-1,1]) {
      const gate = openings.find(g => g.axis === axis && g.sign === sign);
      const at = gate ? (runAlongX ? gate.point.x : gate.point.z) : 0;
      const sections = gate ? [[-length/2, at - 1.42],[at + 1.42,length/2]] : [[-length/2,length/2]];
      const wall = (m: Mat,l: number,y: number,offset: number,w: number,h: number,d: number) => {
        const a = sign * (edge + offset);
        p.box(m,runAlongX ? l : a,y,runAlongX ? a : l,runAlongX ? w : d,h,runAlongX ? d : w);
      };
      for (const [a,b] of sections) {
        if (b <= a) continue;
        const mid = (a + b) / 2;
        wall(kit.ink,mid,.39,.34,b-a,.89,.82);
        wall(kit.steel,mid,.89,.42,b-a,.23,.66);
        wall(kit.beam,mid,.65,.62,b-a,.39,.47);
        wall(kit.mark,mid,.022,-.19,b-a,.022,.095);
        for (let n = a+.34; n < b; n += 1.92) {
          wall(kit.edge,n,.76,.25,.16,.68,.60);
          wall(kit.pin,n,1.112,.25,.11,.021,.15);
          wall(kit.ochre,n,.038,-.22,.35,.019,.096);
        }
      }
      if (gate) {
        for (const corner of [-1,1]) {
          wall(kit.ink,at + corner * 1.53,.68,.39,.32,1.43,.82);
          wall(kit.ochre,at + corner * 1.53,1.32,.34,.29,.24,.71);
          wall(kit.pin,at + corner * 1.53,1.455,.24,.17,.033,.25);
        }
        wall(kit.steel,at,.043,.07,2.8,.10,.65);
        for (let i = -5; i <= 5; i++) wall(kit.ink,at + i*.225,.105,.07,.11,.021,.58);
      }
    }
  }
}

function floorTexture(room: Room) {
  const source = document.createElement('canvas');
  const unit = Math.min(32,1024 / Math.max(room.w,room.d));
  source.width = Math.max(32,Math.round(room.w * unit));
  source.height = Math.max(32,Math.round(room.d * unit));
  const ctx = source.getContext('2d')!;
  ctx.setTransform(source.width / room.w,0,0,source.height / room.d,source.width / 2,source.height / 2);
  ctx.fillStyle = '#3a4947';
  ctx.fillRect(-room.w/2,-room.d/2,room.w,room.d);
  let n = 982321;
  function rng() {
    n = (Math.imul(1664525,n)+1013904223) >>> 0;
    return n / 4294967296;
  }
  for (let z = -room.d/2; z < room.d/2; z += 2.15) {
    for (let x = -room.w/2; x < room.w/2; x += 2.15) {
      ctx.fillStyle = rng() < .42 ? 'rgba(12,23,26,.13)' : 'rgba(177,168,133,.028)';
      ctx.fillRect(x + .026,z + .023,2.10,2.10);
      ctx.strokeStyle = '#2c3737';
      ctx.lineWidth = .038;
      ctx.strokeRect(x,z,2.15,2.15);
      ctx.strokeStyle = '#61726b48';
      ctx.lineWidth = .021;
      ctx.beginPath();
      ctx.moveTo(x + .028,z + 2.12);
      ctx.lineTo(x + 2.11,z + 2.12);
      ctx.stroke();
      const dirt = 3 + Math.floor(rng()*5);
      for (let i = 0; i < dirt; i++) {
        ctx.fillStyle = i % 2 ? '#0b15191a' : '#bac0ad20';
        ctx.fillRect(x + rng()*2.1,z + rng()*2.1,.07 + rng()*.29,.025 + rng()*.04);
      }
      ctx.fillStyle = '#263536';
      ctx.fillRect(x + .12,z + .12,.082,.083);
      ctx.fillRect(x + 1.92,z + 1.92,.082,.083);
    }
  }
  for (const point of [room.entry,room.exit]) {
    const side = edgeFor(room,point);
    ctx.save();
    ctx.translate(point.x,point.z);
    ctx.rotate(side.axis === 'x' ? side.sign * Math.PI / 2 : side.sign < 0 ? Math.PI : 0);
    ctx.strokeStyle = '#ad905354';
    ctx.lineWidth = .052;
    ctx.setLineDash([.18,.15]);
    ctx.strokeRect(-1.45,-1.35,2.9,2.7);
    ctx.setLineDash([]);
    ctx.fillStyle = '#b2986670';
    ctx.font = '.26px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(point === room.entry ? 'DROP ZONE' : 'TRANSFER',0,-1.56);
    ctx.restore();
  }
  const map = new T.CanvasTexture(source);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

function radialTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(32,32,0,32,32,32);
  gradient.addColorStop(0,'rgba(0,0,0,.66)');
  gradient.addColorStop(.53,'rgba(0,0,0,.42)');
  gradient.addColorStop(1,'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0,0,64,64);
  return new T.CanvasTexture(canvas);
}

class DynamicLines {
  readonly item: T.LineSegments;
  private readonly points: Float32Array;
  private readonly positions: T.BufferAttribute;
  private count = 0;

  constructor(color: number, opacity: number, capacity: number) {
    this.points = new Float32Array(capacity * 6);
    this.positions = new T.BufferAttribute(this.points,3).setUsage(T.DynamicDrawUsage);
    const geom = new T.BufferGeometry();
    geom.setAttribute('position',this.positions);
    geom.setDrawRange(0,0);
    this.item = new T.LineSegments(geom,new T.LineBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: false }));
    this.item.frustumCulled = false;
  }

  line(a: V, b: V, y = .08) {
    const i = this.count * 3;
    if (i >= this.points.length) return;
    this.points[i] = a.x;
    this.points[i + 1] = y;
    this.points[i + 2] = a.z;
    this.points[i + 3] = b.x;
    this.points[i + 4] = y;
    this.points[i + 5] = b.z;
    this.count += 2;
  }

  arc(center: V, from: number, to: number, radius: number, parts: number, y?: number) {
    for (let i = 0; i < parts; i++) {
      const a = from + (to - from) * i / parts;
      const b = from + (to - from) * (i + 1) / parts;
      this.line(offset(center,a,radius),offset(center,b,radius),y);
    }
  }

  finish() {
    this.item.geometry.setDrawRange(0,this.count);
    this.positions.needsUpdate = true;
    this.count = 0;
  }
}

function offset(v: V, angle: number, radius: number) {
  return { x:v.x+Math.cos(angle)*radius, z:v.z+Math.sin(angle)*radius };
}

function mix(a: V, b: V, t: number) {
  return {x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t};
}

function makeRing(color: number, opacity = 1) {
  return new T.Mesh(ringGeo,new T.MeshBasicMaterial({color,transparent: opacity < 1,opacity,depthWrite:false,side:T.DoubleSide}));
}

class Fan {
  readonly item: T.Mesh;
  private array = new Float32Array(256 * 9);
  private attribute = new T.BufferAttribute(this.array,3).setUsage(T.DynamicDrawUsage);

  constructor() {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position',this.attribute);
    geo.setDrawRange(0,0);
    this.item = new T.Mesh(geo,new T.MeshBasicMaterial({color:0x4ed0b1,transparent:true,opacity:.135,depthWrite:false,side:T.DoubleSide}));
    this.item.frustumCulled = false;
    this.item.renderOrder = 1;
  }

  update(poly: V[], edges: DynamicLines) {
    const origin = poly[0];
    let count = 0;
    if (origin && poly.length > 2) {
      for (let i = 1; i + 1 < poly.length && count * 3 < this.array.length; i++) {
        const a = poly[i];
        const b = poly[i + 1];
        this.array.set([origin.x,.038,origin.z,a.x,.038,a.z,b.x,.038,b.z],count * 3);
        edges.line(a,b,.065);
        count += 3;
      }
      edges.line(origin,poly[1],.065);
      edges.line(origin,poly.at(-1)!, .065);
    }
    this.item.geometry.setDrawRange(0,count);
    this.attribute.needsUpdate = true;
  }
}

type Body = { root:T.Group; rig:T.Group; shadow:T.Mesh; halo:ReturnType<typeof makeRing>; phase:number };

export class Visual {
  private readonly renderer = new T.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  private readonly scene = new T.Scene();
  private readonly camera = new T.OrthographicCamera(-1,1,1,-1,.1,220);
  private readonly ray = new T.Raycaster();
  private readonly ground = new T.Plane(new T.Vector3(0,1,0),0);
  private readonly roomParts = new T.Group();
  private readonly actorParts = new T.Group();
  private readonly bodies = new Map<number,Body>();
  private readonly fan = new Fan();
  private readonly boundary = new DynamicLines(0x73ddb2,.53,260);
  private readonly route = new DynamicLines(JADE,.94,180);
  private readonly marker = new DynamicLines(AMBER,.94,100);
  private readonly warning = new DynamicLines(RED,.97,320);
  private readonly hostile = new DynamicLines(RED,1,180);
  private readonly friendly = new DynamicLines(0xffffa2,1,180);
  private readonly health = new DynamicLines(0xff9972,.94,60);
  private readonly anchors = new DynamicLines(0x14201f,.94,100);
  private readonly contact = new T.MeshBasicMaterial({map:radialTexture(),transparent:true,depthWrite:false});
  private readonly light = new T.PointLight(0xf6d8ac,50,10,1.55);
  private readonly gate = makeRing(AMBER,.87);
  private readonly templates = { mech:makeMech(), jet:makeJet(), scout:makeEnemy('scout'), warden:makeEnemy('warden'), boss:makeEnemy('boss') };
  private room:Room | null = null;
  private size = { width: 0,height: 0 };
  private lastTime = 0;

  constructor(private readonly host: HTMLElement) {
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.22;
    this.renderer.setClearColor(0x0b1113);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.5));
    const canvas = this.renderer.domElement;
    canvas.setAttribute('aria-label','Arena');
    canvas.setAttribute('role','img');
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;user-select:none';
    this.host.append(canvas);
    this.camera.position.set(0,60,33);
    this.camera.lookAt(0,0,0);
    this.camera.updateMatrixWorld();
    const ambient = new T.HemisphereLight(0xc8e7e3,0x4f3d32,1.02);
    const key = new T.DirectionalLight(0xf3ceaa,.68);
    key.position.set(-25,30,-16);
    const fill = new T.DirectionalLight(0x83c1d2,.33);
    fill.position.set(8,20,17);
    this.scene.add(ambient,key,fill,this.light,this.roomParts,this.actorParts,this.fan.item,this.gate);
    for (const lines of [this.boundary,this.route,this.marker,this.warning,this.hostile,this.friendly,this.health,this.anchors]) this.scene.add(lines.item);
    this.gate.renderOrder = 2;
    this.gate.visible = false;
  }

  setRoom(room: Room) {
    this.room = room;
    for (const child of this.roomParts.children) {
      child.traverse(obj => {
        if (!(obj instanceof T.Mesh) || obj.geometry === contactGeo) return;
        obj.geometry.dispose();
        if (obj.userData.floor) {
          obj.material.map.dispose();
          obj.material.dispose();
        }
      });
    }
    this.roomParts.clear();
    for (const body of this.bodies.values()) body.halo.material.dispose();
    this.bodies.clear();
    this.actorParts.clear();
    this.lastTime = 0;
    this.fit(true);

    const g = new Parts();
    g.box(kit.tar,0,-.40,0,room.w + 2.6,.72,room.d + 2.6);
    g.box(kit.ink,0,-.20,0,room.w + 1.84,.35,room.d + 1.84);
    perimeter(g,room);
    const shadows = new T.Group();
    const floor = new T.Mesh(new T.PlaneGeometry(room.w,room.d),new T.MeshStandardMaterial({map:floorTexture(room),roughness:.99,metalness:.04}));
    floor.rotation.x = -Math.PI / 2;
    floor.userData.floor = true;
    floor.position.y = .004;
    for (const box of room.boxes) {
      cover(g,box);
      const shadow = new T.Mesh(contactGeo,this.contact);
      shadow.position.set(box.x+.26,.024,box.z+.31);
      shadow.scale.set(box.w * 1.30 + .49,1,box.d * 1.30 + .52);
      shadows.add(shadow);
    }
    this.roomParts.add(floor,shadows,g.group());
  }

  private fit(force = false) {
    const {clientWidth: width,clientHeight: height} = this.host;
    if (!force && this.size.width === width && this.size.height === height) return;
    if (width < 1 || height < 1) return;
    this.size = {width,height};
    this.renderer.setSize(width,height,false);
    const aspect = width / height;
    const neededX = (this.room?.w ?? 38) / 2 + 2.04;
    const neededY = ((this.room?.d ?? 28) / 2 + 2.50) * .876 + .65;
    const halfX = Math.max(neededX,neededY * aspect);
    const halfY = halfX / aspect;
    this.camera.left = -halfX;
    this.camera.right = halfX;
    this.camera.top = halfY;
    this.camera.bottom = -halfY;
    this.camera.updateProjectionMatrix();
  }

  point(clientX:number,clientY:number):V {
    this.fit();
    const r = this.renderer.domElement.getBoundingClientRect();
    const uv = new T.Vector2((clientX-r.left) / r.width * 2 - 1, 1 - (clientY-r.top) / r.height * 2);
    this.ray.setFromCamera(uv,this.camera);
    const v = this.ray.ray.intersectPlane(this.ground,new T.Vector3());
    return v ? {x:v.x,z:v.z} : {x:0,z:0};
  }

  screen(point:V) {
    this.fit();
    const r = this.renderer.domElement.getBoundingClientRect();
    const q = new T.Vector3(point.x,0,point.z).project(this.camera);
    return { x:r.left + (q.x + 1) * r.width / 2, y:r.top + (1 - q.y) * r.height / 2 };
  }

  get diagnostics() {
    return { ...this.renderer.info.render, ...this.renderer.info.memory, dpr:this.renderer.getPixelRatio() };
  }

  private body(unit: Unit) {
    const existing = this.bodies.get(unit.id);
    if (existing) return existing;
    const rig = this.templates[unit.kind].clone(true);
    const root = new T.Group();
    if (unit.kind === 'mech') rig.scale.setScalar(1.14);
    const shadow = new T.Mesh(contactGeo,this.contact);
    const halo = makeRing(unit.kind === 'mech' || unit.kind === 'jet' ? RED : 0xf9df8c,.8);
    const body = { root, rig, shadow, halo, phase:0 };
    root.add(rig);
    this.actorParts.add(shadow,halo,root);
    this.bodies.set(unit.id,body);
    return body;
  }

  private drawBody(unit: Unit, visible: boolean, dt: number, time: number) {
    const body = this.body(unit);
    const jet = unit.kind === 'jet';
    const mech = unit.kind === 'mech';
    const floating = unit.kind === 'scout';
    const boss = unit.kind === 'boss';
    body.root.visible = visible;
    body.shadow.visible = visible;
    body.halo.visible = visible && unit.hit > 0;
    if (!visible) return;
    const { x,z } = unit.point;
    const ratio = Math.min(1,unit.speed / 3.8);
    body.phase += unit.speed * dt * 3.7;
    const stride = Math.sin(body.phase);
    body.root.position.set(x,0,z);
    body.root.rotation.y = Math.PI / 2 - unit.angle;
    const lift = jet ? 1.72 + Math.sin(time * 3.1) * .08 : floating ? .14 + Math.sin(time * 5.9 + unit.id) * .075 : 0;
    body.rig.position.y = lift + (mech ? Math.abs(stride) * .07 * ratio : 0);
    body.rig.position.z = -Math.max(0,unit.flash - .025) * (jet ? .7 : 1.45);
    body.rig.rotation.z = jet ? unit.bank * .57 : mech ? stride * .033 * ratio : 0;
    body.rig.rotation.x = jet ? -.075 : mech ? .045 * ratio : 0;
    if (mech) {
      const left = body.rig.getObjectByName('left actuator')!;
      const right = body.rig.getObjectByName('right actuator')!;
      left.position.set(-.42, Math.max(0,stride) * .13 * ratio, -.06 + stride * .30 * ratio);
      right.position.set(.42, Math.max(0,-stride) * .13 * ratio, -.06 - stride * .30 * ratio);
    }
    const shadowSize = jet ? 3.7 : boss ? 3.52 : 2.28;
    body.shadow.position.set(x+lift*.45+.09,.03,z+lift*.42+.18);
    body.shadow.scale.set(shadowSize,1,shadowSize * .83);
    const haloSize = (boss ? 1.6 : .99) + (.32 - Math.min(.32,unit.hit)) * 1.45;
    body.halo.scale.set(haloSize,1,haloSize);
    body.halo.position.set(x,.089,z);
    body.halo.material.opacity = Math.min(.88,unit.hit * 4.4);
    if (unit.flash > 0) {
      const muzzle = offset(unit.point,unit.angle,jet ? 1.42 : .85);
      const flash = unit.kind === 'jet' || unit.kind === 'mech' ? this.friendly : this.hostile;
      flash.line(offset(muzzle,unit.angle,-.21), offset(muzzle,unit.angle,.56), lift + .70);
      flash.line(offset(muzzle,unit.angle-.85,.39), offset(muzzle,unit.angle+.85,.39), lift + .70);
    }
  }

  private enemies(enemies: EnemyView[], dt:number, time:number) {
    const alive = new Set(enemies.map(unit => unit.id));
    for (const [id,body] of this.bodies) {
      if (alive.has(id)) continue;
      body.root.visible = body.shadow.visible = body.halo.visible = false;
    }
    for (const unit of enemies) {
      this.drawBody(unit,unit.visible && unit.hp > 0,dt,time);
      if (!unit.visible || unit.hp <= 0) continue;
      const width = unit.kind === 'boss' ? 2.08 : .97;
      const start = {x:unit.point.x - width / 2, z:unit.point.z - .79};
      const end = {x:start.x + width,z:start.z};
      this.anchors.line(start,end,1.06);
      this.health.line(start,mix(start,end,unit.hp / unit.maxHp),1.07);
      if (!unit.aim || unit.windup <= 0) continue;
      const reach = Math.hypot(unit.point.x-unit.aim.x,unit.point.z-unit.aim.z);
      const segments = Math.max(2,Math.min(20,Math.ceil(reach/.53)));
      for (let i = 1; i < segments; i++) {
        this.warning.line(mix(unit.point,unit.aim,i / segments),mix(unit.point,unit.aim,(i+.49) / segments),.11);
      }
      this.warning.arc(unit.point,0,Math.PI*2,unit.kind === 'boss' ? 1.64 : .91,18);
      this.warning.arc(unit.aim,0,Math.PI*2,.32,10);
    }
  }

  render(s: Frame) {
    this.fit();
    const dt = Math.max(0,Math.min(.05,s.time-this.lastTime));
    this.lastTime = s.time;
    this.enemies(s.enemies,dt,s.time);
    this.drawBody(s.player,true,dt,s.time);
    const origin = s.player.point;
    this.light.position.set(origin.x,5.3,origin.z);
    this.light.distance = Math.max(5,s.localRadius + 1.9);
    this.light.intensity = s.player.kind === 'jet' ? 42 : 51;
    this.fan.update(s.sensor.polygon,this.boundary);
    const gateSize = 1.24 + Math.sin(s.time * 4.1) * .07;
    this.gate.visible = true;
    this.gate.position.set(s.room.exit.x,.075,s.room.exit.z);
    this.gate.scale.set(gateSize,1,gateSize);
    this.gate.material.color.setHex(s.exitOpen ? JADE : 0x957447);
    this.gate.material.opacity = s.exitOpen ? .91 : .54;
    for (const point of [s.room.entry,s.room.exit]) {
      const side = edgeFor(s.room,point);
      const angle = side.axis === 'z' ? side.sign * Math.PI / 2 : side.sign > 0 ? 0 : Math.PI;
      const classLine = point === s.room.exit && s.exitOpen ? this.route : this.marker;
      const arrow = offset(point,angle,.45);
      classLine.line(arrow,offset(arrow,angle+2.4,.42));
      classLine.line(arrow,offset(arrow,angle-2.4,.42));
    }
    for (let i = 1; i < s.path.length; i++) {
      const a = s.path[i-1];
      const b = s.path[i];
      const pathHeight = s.player.kind === 'jet' ? 1.82 : .11;
      this.route.line(mix(a,b,.14),mix(a,b,.80),pathHeight);
      if (i > 2 && i % 11 === 0) {
        const angle = Math.atan2(b.z-a.z,b.x-a.x);
        this.route.line(b,offset(b,angle+2.56,.38),pathHeight);
        this.route.line(b,offset(b,angle-2.56,.38),pathHeight);
      }
    }
    if (s.command) {
      const {point,valid} = s.command;
      const line = valid ? this.marker : this.warning;
      const r = .54 + Math.sin(s.time * 7) * .057;
      for (let i = 0; i < 4; i++) {
        line.arc(point,i * Math.PI / 2 + .16,i * Math.PI / 2 + 1.39,r,5);
      }
      if (valid) {
        line.line(offset(point,0,.13),offset(point,Math.PI,.13));
        line.line(offset(point,Math.PI / 2,.13),offset(point,Math.PI * 1.5,.13));
      } else {
        line.line(offset(point,Math.PI*.25,.34),offset(point,Math.PI*1.25,.34));
        line.line(offset(point,Math.PI*.75,.34),offset(point,Math.PI*1.75,.34));
      }
    }
    if (s.hint) {
      const angle = Math.atan2(s.hint.z-origin.z,s.hint.x-origin.x);
      for (const r of [Math.min(5.8,s.localRadius * .86),Math.min(6.2,s.localRadius * .96)]) this.marker.arc(origin,angle-.15,angle+.15,r,9);
    }
    if (s.detected) {
      const r = s.player.kind === 'jet' ? 1.66 : 1.15;
      this.warning.arc(origin,s.player.angle+.47,s.player.angle+1.02,r,8);
      this.warning.arc(origin,s.player.angle-1.02,s.player.angle-.47,r,8);
    }
    for (const bolt of s.bolts) {
      if (!bolt.visible) continue;
      const trail = mix(bolt.point,bolt.previous,1.65);
      (bolt.hostile ? this.hostile : this.friendly).line(trail,bolt.point,.61);
    }
    for (const lines of [this.boundary,this.route,this.marker,this.warning,this.hostile,this.friendly,this.health,this.anchors]) lines.finish();
    this.renderer.render(this.scene,this.camera);
  }
}
