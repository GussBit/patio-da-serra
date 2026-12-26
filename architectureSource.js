import * as THREE from 'three'
import { finish as surface } from './facade.js'

const ivory = 0xede6d7
const limestone = 0xd7cbb4
const shadow = 0x776c5d
const steel = 0x343833
const bronze = 0x594439
const cedar = [0xbb8252, 0xae7544, 0xad754c, 0xc58c5a, 0x936039]
const olive = [0x3d5a36,0x547437,0x648442,0x4f6f42,0x7f9252,0x446835]
const grasses = [0x898c45,0x7d9845,0x758657,0x597846,0x9ca864]
const leafFaces=[[0,1,2],[0,2,3],[1,4,2],[4,5,2],[2,5,3],[5,6,3],[4,7,5],[5,7,6]]
const narrowFaces=[[0,1,2],[0,2,3],[1,4,2],[2,4,3]]
const vineProfile=[[.09,.82],[.28,1],[.56,.83],[.8,.46]]
const boxShape = new THREE.BoxGeometry()
const panelShape = new THREE.PlaneGeometry()
// Capped by the two rails. A square, open profile only needs 8 triangles.
const baluster = new THREE.CylinderGeometry(Math.SQRT1_2, Math.SQRT1_2, 1, 4, 1, true).rotateY(Math.PI / 4)
const simplePot = new THREE.CylinderGeometry(.47,.30,1,8).translate(0,.5,0)
const trimmedBox = chamferTopology()
const potShape = new THREE.CylinderGeometry(.5, .38, 1, 10)
const vessel = new THREE.LatheGeometry([
  [.283,0],[.283,.033],[.328,.04],[.348,.053],[.365,.091],
  [.469,.76],[.486,.945],[.483,.98],[.469,1],[.428,1],[.419,.981],[.413,.883]
].map(([r,h])=>new THREE.Vector2(r,h)),28)
const soil = new THREE.CircleGeometry(.416,28).rotateX(-Math.PI/2)
const teak = 0xb58151, brass = 0xb59163, charcoal = 0x232a28
const travertine = [0xcdbfa7,0xcec4b0,0xd4c7b2,0xd5c8b3,0xd3c6ae]
const plinth = [0x9e998c,0xaaa596,0xa19c8f,0xa7a091,0xada797]
const basePanels = [0xc5bfae,0xc3bdae,0xc7c1b4,0xccc5b8]
const cap = 0xf5efe3
const cladding = [0xe3dfd3,0xe5dfd2,0xe5e1d7,0xe8e1d4]
const color = new THREE.Color()
const point = new THREE.Vector3()
const normal = new THREE.Vector3()

// The same unit cube can be bevelled at any scale. Its 24 original face
// vertices become the inset face corners. Bridge them around each edge and
// triangle; the unmodified face normals keep broad planes perfectly flat.
function chamferTopology() {
  const shape = boxShape.clone()
  const points = shape.attributes.position
  const normals = shape.attributes.normal
  const triangles = [...shape.index.array]
  const corners = new Map()
  for (let i = 0; i < points.count; i++) {
    const x = Math.sign(points.getX(i)), y = Math.sign(points.getY(i)), z = Math.sign(points.getZ(i))
    const key = (x > 0 ? 1 : 0) + (y > 0 ? 2 : 0) + (z > 0 ? 4 : 0)
    if (!corners.has(key)) corners.set(key, [])
    const axis = normals.getX(i) ? 0 : normals.getY(i) ? 1 : 2
    corners.get(key)[axis] = i
  }
  // Determine winding once, using an arbitrarily inset unit shape.
  const inset = Array.from({length: points.count}, (_, i) =>
    new THREE.Vector3().fromBufferAttribute(points, i).multiplyScalar(.8)
      .addScaledVector(new THREE.Vector3().fromBufferAttribute(normals, i), .1))
  function triangle(a, b, c) {
    const ab = inset[b].clone().sub(inset[a])
    const ac = inset[c].clone().sub(inset[a])
    if (ab.cross(ac).dot(inset[a]) > 0) triangles.push(a, b, c)
    else triangles.push(a, c, b)
  }
  for (const [key, corner] of corners) {
    triangle(...corner)
    for (let axis = 0; axis < 3; axis++) {
      const bit = 1 << axis
      if (key & bit) continue
      const end = corners.get(key | bit)
      const u = (axis + 1) % 3, v = (axis + 2) % 3
      triangle(corner[u], corner[v], end[v])
      triangle(corner[u], end[v], end[u])
    }
  }
  shape.setIndex(triangles)
  return shape
}

const profiles = new Map()
const finishes = new Map([
  ...plinth.map(tint=>[tint,surface.limestone]),
  ...basePanels.map(tint=>[tint,surface.limestone]),
  [cap,surface.concrete],
  ...travertine.map(tint=>[tint,surface.limestone]),
  ...cladding.map(tint=>[tint,surface.concrete]),
  [teak,surface.cedar], [brass,surface.metal], [charcoal,surface.metal],
  [0xbfac90,surface.limestone],
  [0x59643f,surface.concrete],
  ...cedar.map(tint => [tint, surface.cedar]),
  [0x805530, surface.cedar], [steel, surface.metal], [bronze, surface.metal],
  [limestone, surface.limestone], [0xbaab8f, surface.limestone], [0xb9ae97, surface.limestone],
  [0xb8ae99, surface.limestone], [0xbab3a4, surface.limestone],
  [ivory, surface.concrete], [0xcac2af, surface.concrete],
])

// A fixed, signed storey ID keeps lights and recesses in local coordinates
// while each storey descends. ±1/±2 identify mirrored houses, 3 the terrace.
function batch(seed, storey, lod) {
  // Each level makes exactly the same RNG calls, including the parts it
  // omits. Changing levels must never turn the lamps of a residence on/off.
  let blades = 0
  const house=Math.abs(storey)===1 || Math.abs(storey)===2
  const positions = [], normals = [], colors = [], lamps = [], glass = [], indices = []
  const uvs = [], finishIds = []
  function random() {
    seed = (1664525 * seed + 1013904223) >>> 0
    return seed / 4294967296
  }
  function choice(list) {
    return list[Math.floor(random() * list.length)]
  }

  function part(shape, x, y, z, w, h, d, tint, angle = 0, light = 0, isPane = false, bevel = 0) {
    if(lod){
      if(shape===trimmedBox && (lod===2 || bevel<.015)){
        shape=boxShape
        bevel=0
      }
      if(shape===vessel)shape=simplePot
      if(shape===soil)return
      if(lod===2 && !isPane && !light && Math.max(w,h,d)<.16)return
    }
    const finishId = finishes.get(tint) ?? surface.plain
    const wood = finishId === surface.cedar
    const uScale = wood ? .62 : finishId === surface.limestone ? 2.42 : 1.36
    const vScale = wood ? 3.75 : uScale
    // Break up repetitions between adjacent slats, without changing their orientation.
    const offsetU = (x * .317 + z * .681) % 1
    const offsetV = (z * .253 + y * .415 + x * .734) % 1
    const { position, normal: face } = shape.attributes
    const first = positions.length / 3
    const cos = Math.cos(angle), sin = Math.sin(angle)
    color.set(tint)
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i)
      normal.fromBufferAttribute(face, i)
      const px = point.x * (w - 2 * bevel * (1 - Math.abs(normal.x)))
      const py = point.y * (h - 2 * bevel * (1 - Math.abs(normal.y)))
      const pz = point.z * (d - 2 * bevel * (1 - Math.abs(normal.z)))
      positions.push(x + px * cos + pz * sin, y + py, z - px * sin + pz * cos)
      const side = Math.abs(normal.x) > .7
      const top = Math.abs(normal.y) > .7
      const alongX = wood && w > h && w > d
      const alongZ = wood && d > h && d > w
      const u = alongX ? (top ? pz : py) : side ? (alongZ ? py : pz) : px
      const v = alongX ? (side ? pz : px) : alongZ ? (top || side ? pz : py) : top ? pz : py
      // One UV domain across the entire opening, including intervening mullions.
      if(isPane)uvs.push(isPane.origin+point.x*isPane.span,point.y+.5)
      else uvs.push(u / uScale + offsetU, v / vScale + offsetV)
      finishIds.push(finishId)
      normal.set(normal.x / w, normal.y / h, normal.z / d).normalize()
      normals.push(normal.x * cos + normal.z * sin, normal.y, -normal.x * sin + normal.z * cos)
      const shade = normal.y < -.5 ? .79 : normal.y > .5 ? 1 : .91 + Math.max(-.5, Math.min(.5, point.y)) * .16
      colors.push(color.r * shade, color.g * shade, color.b * shade)
      lamps.push(light)
      glass.push(isPane ? w / (h * isPane.span) : 0)
    }
    const index = shape.index
    const count = index ? index.count : position.count
    for (let i = 0; i < count; i++) indices.push(first + (index ? index.getX(i) : i))
  }

  function box(x, y, z, w, h, d, tint, angle = 0, light = 0) {
    const width = Math.min(w,h,d)
    const timber = finishes.get(tint) === surface.cedar
    const rail = tint === bronze && w > 2 && h < .1
    const stone = finishes.get(tint)===surface.limestone
    const trim = timber || rail || (stone && width>=.054) || (tint === ivory && width>=.13)
    const bevel = trim ? Math.min(timber ? .005 : rail ? .008 : stone && width<.13 ? .004 : .03, width * .14) : 0
    part(trim ? trimmedBox : boxShape, x, y, z, w, h, d, tint, angle, light, false, bevel)
  }
  function slab(x, y, z, w, h, d, r, tint) {
    const key=[lod,w,h,d,r].join('/')
    if(profiles.has(key)){
      part(profiles.get(key),x,y,z,1,1,1,tint)
      return
    }
    // Low-poly curved corners keep the long horizontal balcony ribbons legible.
    const s = new THREE.Shape()
    const a = w / 2, b = d / 2
    s.moveTo(-a + r, -b)
    s.lineTo(a - r, -b)
    s.quadraticCurveTo(a, -b, a, -b + r)
    s.lineTo(a, b - r)
    s.quadraticCurveTo(a, b, a - r, b)
    s.lineTo(-a + r, b)
    s.quadraticCurveTo(-a, b, -a, b - r)
    s.lineTo(-a, -b + r)
    s.quadraticCurveTo(-a, -b, -a + r, -b)
    // Offset the bevel inwards so the outside edge and finished floor
    // elevation remain identical to the architectural dimensions.
    const bevel = lod===2 ? 0 : Math.min(.046, h * .19)
    const shape = new THREE.ExtrudeGeometry(s, {
      depth: h - 2 * bevel, curveSegments: [4,3,2][lod], bevelEnabled: !!bevel,
      bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel,
      bevelSegments: !lod && h > .12 ? 2 : 1,
    })
    shape.rotateX(-Math.PI / 2).translate(0, bevel - h / 2, 0)
    // Average normals only at coincident bevel vertices. Top and bottom
    // retain their exact axis normal right up to the first rounded band.
    const {position,normal}=shape.attributes
    const sums=new Map(), keys=[]
    for(let i=0;i<position.count;i++){
      const key=[position.getX(i),position.getY(i),position.getZ(i)].map(v=>Math.round(v*1e5)).join()
      keys.push(key)
      if(!sums.has(key))sums.set(key,new THREE.Vector3())
      sums.get(key).add(new THREE.Vector3().fromBufferAttribute(normal,i))
    }
    for(let i=0;i<position.count;i++){
      const y=position.getY(i)
      if(Math.abs(y)>h/2-.00001)normal.setXYZ(i,0,Math.sign(y),0)
      else{
        const n=sums.get(keys[i]).normalize()
        normal.setXYZ(i,n.x,n.y,n.z)
      }
    }
    profiles.set(key,shape)
    part(shape, x, y, z, 1, 1, 1, tint)
  }

  // Foliage is indexed straight into its floor batch. A folded blade is
  // tapered at both ends and shares its midrib across the two curved halves.
  function botanicalVertex(x,y,z,nx,ny,nz,tint,value,s=0,t=0,finish=surface.plain){
    positions.push(x,y,z)
    const k=1/Math.hypot(nx,ny,nz)
    normals.push(nx*k,ny*k,nz*k)
    colors.push(tint.r*value,tint.g*value,tint.b*value)
    uvs.push(s,t)
    lamps.push(0)
    glass.push(0)
    finishIds.push(finish)
  }
  function blade(x,y,z,a,reach,rise,arch,width,tint,narrow=false){
    if(lod===2 && ++blades%2===0)return
    const first=positions.length/3
    const dx=Math.sin(a), dz=Math.cos(a)
    color.set(tint)
    const vertex=(t,s)=>{
      const across=width*s
      const offset=t*reach
      const height=rise*t+4*arch*t*(1-t)-Math.abs(across)*.37
      const slope=(rise+4*arch*(1-2*t))/reach
      botanicalVertex(x+dx*offset+dz*across,y+height,z+dz*offset-dx*across,
        -slope*dx+dz*s*.51,1,-slope*dz-dx*s*.51,color,.62+t*.61+s*.075,s,t,surface.leaf)
    }
    if(lod){
      // Two-sided kite. Use the same root and tip, widen to keep coverage.
      const side=lod===2?1.7:1.15
      vertex(0,0);vertex(.46,-side);vertex(.46,side);vertex(1,0)
      indices.push(first,first+1,first+2, first+1,first+3,first+2,
        first+2,first+1,first, first+2,first+3,first+1)
      return
    }
    vertex(0,0)
    vertex(.39,-1);vertex(.47,0);vertex(.39,1)
    if(!narrow){vertex(.74,-.72);vertex(.76,0);vertex(.74,.72)}
    vertex(1,0)
    // Both windings are needed because the opaque façade culls back faces.
    for(const [a,b,c] of narrow?narrowFaces:leafFaces){
      indices.push(first+a,first+b,first+c,first+c,first+b,first+a)
    }
  }
  function stem(x,y,z,tx,ty,tz,radius,taper=.64){
    const first=positions.length/3
    if(lod && radius<.012*lod)return
    const dx=tx-x,dy=ty-y,dz=tz-z, span=Math.hypot(dx,dz)
    const length=Math.hypot(dx,dy,dz)
    const ux=span?dz/span:1, uz=span?-dx/span:0
    color.set(0x66523c)
    for(let i=0;i<4;i++){
      const n=first+2*i,m=first+2*((i+1)%4)
      const c=Math.cos(i*Math.PI/2),s=Math.sin(i*Math.PI/2)/length
      const a=c*ux+s*dy*uz,b=s*span,d=c*uz-s*dy*ux
      botanicalVertex(x+a*radius,y+b*radius,z+d*radius,a,b,d,color,.78)
      botanicalVertex(tx+a*radius*taper,ty+b*radius*taper,tz+d*radius*taper,a,b,d,color,1)
      indices.push(n,m,n+1,n+1,m,m+1)
    }
  }
  // Hanging heart-shaped leaves point down and curl towards the light.
  // Keep the centre vein continuous as each blade twists around the stem.
  function vineLeaf(x,y,z,side,phase,t){
    const first=positions.length/3
    const reach=(.89+.22*Math.sin(phase*2.9))*(1-.27*t)
    const width=.068*reach, drop=.179*reach
    const dx=side*(.079+.029*Math.sin(phase))
    const depth=.051+.048*Math.cos(phase*.61)
    const tilt=.56*Math.cos(phase*1.17)
    color.set(olive[Math.floor(phase*5)%olive.length])
    function vertex(u,s){
      const roll=tilt+.35*u*side
      const wx=width*Math.cos(roll),wz=width*Math.sin(roll)
      const wy=(dx*wx+depth*wz)/drop
      const lift=.036*4*u*(1-u)-.018*s*s
      const slope=(depth+.144*(1-2*u))/drop
      botanicalVertex(x+dx*u+s*wx,y-drop*u+wy*s,z+depth*u+wz*s+lift,
        -Math.sin(roll)+.42*s,.19+slope,Math.cos(roll),color,.67+.42*u+s*.09,s,u,surface.leaf)
    }
    const face=(a,b,c)=>indices.push(a,b,c,c,b,a)
    vertex(0,0)
    if(lod){
      vertex(.42,-1);vertex(.42,1);vertex(1,0)
      face(first,first+1,first+2)
      face(first+1,first+3,first+2)
      return
    }
    for(const [u,s] of vineProfile){
      const i=positions.length/3
      vertex(u-(u<.1?.067:0),-s);vertex(u,0);vertex(u-(u<.1?.067:0),s)
      if(i===first+1){
        face(first,i,i+1);face(first,i+1,i+2)
      }else for(let j=i;j<i+2;j++){
        face(j-3,j,j+1);face(j-3,j+1,j-2)
      }
    }
    const tip=positions.length/3
    vertex(1,0)
    face(tip-3,tip-2,tip);face(tip-2,tip-1,tip)
  }
  function rosette(x,y,z,size,trailing){
    const phase=random()*6.28
    const accent=random()<.27
    const count=house?(accent?18:13):11
    for(let i=0;i<count;i++){
      const age=i/count,a=phase+i*2.4
      const reach=size*(.29+age*.83+random()*.22)
      const rise=size*(1.42-age*1.68+random()*.28)
      blade(x,y,z,a,reach,rise,size*(.26+age*.22),
        size*(accent?.067:.22)*(.74+random()*.4),choice(accent?grasses:olive),accent||!house)
    }
    if(!trailing)return
    let ax=x,ay=y+.08,az=z
    const countLeaves=Math.ceil(trailing/(house?.081:.119))+4
    for(let i=0;i<countLeaves;i++){
      const t=i/(countLeaves-1)
      const bx=x+.08*Math.sin(t*5+phase)
      const by=y+.08+.08*Math.sin(Math.min(1,4*t)*Math.PI)-trailing*Math.max(0,(t-.23)/.77)
      const bz=z+.54*Math.min(1,4*t)+.024*Math.sin(i)
      stem(ax,ay,az,bx,by,bz,.006,.92)
      if(t>.18)vineLeaf(bx,by,bz,i%2?-1:1,phase+i,t)
      ax=bx;ay=by;az=bz
    }
  }
  function sapling(x,y,z,h){
    const potH=h<1.7?.53:.62
    part(vessel,x,y,z,.71,potH,.71,0xbfac90)
    part(soil,x,y+potH*.9,z,.71,1,.71,0x403b29)
    const root=y+potH*.86
    const span=h-potH
    let ax=x,ay=root,az=z
    for(let i=0;i<5;i++){
      const u=(i+1)/5
      const bx=x+.061*Math.sin(i*1.52),by=root+span*u,bz=z+.043*Math.cos(i*1.38)
      stem(ax,ay,az,bx,by,bz,.034-.004*i,.88)
      if(i>0)for(let k=0;k<3;k++){
        const a=i*2.5+k*2.094,r=h*(.12+random()*.087)
        const tx=bx+r*Math.sin(a),ty=by+span*(.085+random()*.129),tz=bz+r*Math.cos(a)
        stem(bx,by,bz,tx,ty,tz,.013,.45)
        for(let j=0;j<7;j++){
          const t=.32+j*.11
          blade(bx+t*(tx-bx),by+t*(ty-by),bz+t*(tz-bz),a+(j%2?1:-1)*(1.83-1.46*t),
            h*(.07+.083*random()),h*(.14*random()-.05),h*.037,h*(.021+random()*.014),choice(olive),true)
        }
      }
      ax=bx;ay=by;az=bz
    }
    for(let i=0;i<3;i++)rosette(x+.14*Math.sin(i*2.1),root+.036,z+.14*Math.cos(i*2.1),.112)
  }
  function roofBed(side){
    const x=side*2.91
    box(x,3.232,.17,2.96,.17,8.85,0x59643f)
    for(const edge of [-1,1]){
      box(x+edge*1.49,3.29,.17,.063,.19,8.91,travertine[2])
      box(x,3.29,.17+edge*4.429,2.962,.18,.052,travertine[3])
    }
    // Irregular planting clusters with small grasses near the exposed edges.
    for(let i=0;i<12;i++){
      const z=-3.8+.711*i
      rosette(side*(3.52+Math.sin(i*2.34)*.36),3.312,z,.47+.13*Math.cos(i))
      rosette(side*(2.22+Math.cos(i*1.53)*.31),3.312,z+.17,.34+.084*Math.cos(i))
      for(let j=0;j<4;j++){
        const xx=x+(j-1.5)*.735+random()*.18
        const zz=z+.36*random()-.27
        for(let k=0;k<6;k++)blade(xx,3.315,zz,k*2.4+i,.076+.115*random(),.08+.14*random(),
          .045,.019+random()*.022,choice(grasses),true)
      }
    }
  }

  function planter(x, y, z, width, deep = false) {
    if(house){
      box(x,y+.035,z,width-.17,.065,.4,charcoal)
      box(x,y+.227,z,width,.36,.53,limestone)
      box(x,y+.405,z,width-.045,.021,.49,0x493c31)
      for(const s of [-1,1]){
        box(x,y+.418,z+s*.247,width,.045,.047,travertine[1])
        box(x+s*(width/2-.024),y+.418,z,.047,.045,.45,travertine[1])
      }
    }else{
      box(x,y+.225,z,width,.45,.55,limestone)
      box(x,y+.45,z,width-.06,.035,.49,0x493c31)
    }
    const count = Math.ceil(width / .41)
    for (let i = 0; i < count; i++) {
      rosette(x - width / 2 + width * (i + .5) / count, y + (house?.407:.452), z,
        .21 + random() * (house?.19:.12), deep && random() > .46 ? .45 + random() * .6 : 0)
    }
  }

  // A facade coordinate system: lateral distance along the wall and
  // projection beyond its plane. Positive angle turns the front towards +X.
  function plane(x, z, angle) {
    const cos = Math.cos(angle), sin = Math.sin(angle)
    return (offset, y, depth, w, h, d, tint, light = 0, shape = boxShape, isPane = false) => {
      // Glass and curtains lie flush against a fully closed frame.
      if (shape === panelShape) depth += d / 2
      const px = x + offset * cos + depth * sin, pz = z - offset * sin + depth * cos
      if (shape === boxShape) box(px, y, pz, w, h, d, tint, angle, light)
      else part(shape, px, y, pz, w, h, d, tint, angle, light, isPane)
    }
  }

  function glazing(face, x, width, height, bays, lit) {
    const panel = width / bays
    const intensity = lit ? .52 + random() * .49 : .012
    const tint = choice([0x3b504f,0x4b5e5a,0x344a4b,0x506365,0x46606a])
    const glow=intensity*(.78+random()*.22)
    const left=x-width/2
    const setback=house?-.045:0
    face(x,height/2,setback-.019,width,height,.07,steel)
    for (let i = 0; i < bays; i++) {
      const cx=left+panel*(i+.5)
      const pane={origin:(cx-left-.027)/(width-.054),span:(panel-.054)/(width-.054)}
      face(cx,height/2,.062+setback,panel-.054,height-.14,.028,tint,glow,panelShape,pane)
    }
    if(house){
      // Two narrow tracks, flush gaskets and projecting bronze pull handles.
      for(let i=0;i<=bays;i++){
        const pos=left+panel*i
        face(pos,height/2,.019,.058,height-.05,.107,charcoal)
        face(pos,height/2,.074,.032,height-.15,.018,bronze)
      }
      for(const y of [.101,height-.069]){
        face(x,y,.028,width,.066,.151,steel)
        face(x,y+.016,.103,width,.016,.023,bronze)
      }
      for(const y of [.96,1.33])face(left+panel,y,.105,.023,.025,.083,brass)
      face(left+panel,1.145,.144,.024,.409,.028,brass)
      face(x,height-.044,.136,width-.10,.021,.035,0xac8a67,lit?1.39:.12)
      return
    }
    // Projecting mullions retain a dark edge between occupied rooms at
    // oblique angles. Each one is still part of the opaque storey batch.
    for(let i=1;i<bays;i++)face(left+panel*i,height/2,.069,.048,height-.13,.062,steel)
    face(x, .073, .098, width, .086, .14, steel)
    face(x, height - .02, .16, width, .05, .095, 0xae8967, lit ? 1.43 : .27)
  }

  function timber(face, x, w, h, count, offset = .18) {
    const step = w / count
    if(house){
      for(const y of [.127,h-.104])face(x,y,offset-.072,w,.051,.055,bronze)
      for(let i=0;i<count;i++){
        const cx=x-w/2+(i+.5)*step
        face(cx,h*.5+.021,offset,step*.425,h-.125,.132,choice(cedar),.02)
      }
      return
    }
    for (let i = 0; i < count; i++) {
      face(x - w / 2 + (i + .5) * step, h * .5, offset, step * .49, h, .147, choice(cedar), .052)
    }
  }
  function rail(face, x, w, elevation = 0) {
    if(house){
      const n=Math.ceil(w/1.46)
      const span=w/n
      const count=Math.ceil(span/.123)
      const base=elevation+.058
      face(x,base+.091,0,w,.041,.051,charcoal)
      face(x,base+.997,0,w+.036,.042,.061,charcoal)
      face(x,base+1.041,0,w+.091,.049,.086,teak)
      for(let i=0;i<=n;i++){
        const cx=x-w/2+span*i
        face(cx,base+.497,0,.041,.965,.056,steel)
        face(cx,base+.013,0,.098,.031,.125,bronze)
        face(cx,base+.925,.031,.044,.056,.017,brass)
        if(i<n)for(let k=1;k<count;k++)
          face(cx+span*k/count,base+.546,0,.017,.876,.036,steel,0,baluster)
      }
      return
    }
    const count = Math.ceil(w / .19)
    face(x, elevation + 1.038, 0, w + .038, .065, .075, bronze)
    face(x, elevation + .125, 0, w, .047, .047, steel)
    for (let k = 0; k <= count; k++) {
      face(x - w / 2 + k * w / count, elevation + .565, 0, .029, .92, .031, steel, 0, baluster)
    }
  }

  function pergola(x, y, z, w, d, height) {
    for (const sign of [-1, 1]) {
      for (const end of [-1, 1]) {
        box(x + sign * (w / 2 - .13), y + height * .5, z + end * (d / 2 - .13), .13, height, .13, bronze)
        if(house)box(x+sign*(w/2-.13),y+.046,z+end*(d/2-.13),.186,.092,.186,charcoal)
      }
      box(x, y + height, z + sign * (d / 2 - .13), w, .15, .15, bronze)
      box(x, y + height - .082, z + sign * (d / 2 - .13), w - .42, .048, .11, 0xe2b78b, 0, 1.75)
    }
    const count = Math.ceil(w / .24)
    for (let i = 0; i < count; i++) {
      box(x + (i + .5) * w / count - w / 2, y + height + .13, z, .132, .18, d + .24, choice(cedar))
    }
  }

  function lounge(x, y, z, side = 1) {
    if(house){
      const upholstered=(x,y,z,w,h,d,r,tint,rot=0)=>part(trimmedBox,x,y,z,w,h,d,tint,rot,0,false,r)
      for(const s of [-1,1]){
        box(x+s*.99,y+.156,z,.092,.284,.68,teak)
        box(x+s*1.174,y+.433,z,.082,.453,.872,teak)
        upholstered(x+s*.564,y+.378,z,1.126,.202,.818,.047,0xe8dec7)
        upholstered(x+s*.562,y+.646,z-side*.313,1.109,.523,.196,.053,0xd8cbb2)
        upholstered(x+s*.862,y+.637,z-side*.123,.419,.408,.192,.079,s<0?0x9c6845:0x74865a,s*.24)
      }
      box(x,y+.252,z,2.36,.083,.86,teak)
      box(x,y+.539,z-side*.424,2.31,.561,.052,teak)
      part(vessel,x+1.62,y,z,.432,.425,.432,bronze)
      part(soil,x+1.62,y+.45,z,.89,1,.89,limestone)
      part(potShape,x+1.62,y+.43,z,.733,.035,.733,limestone)
      return
    }
    box(x, y + .18, z, 2.3, .28, .87, bronze)
    box(x, y + .37, z, 2.34, .22, .88, 0xe1d6bc)
    box(x, y + .63, z - side * .37, 2.34, .47, .2, 0xc7b898)
    box(x + .67, y + .61, z - side * .18, .43, .46, .16, 0x849059, .08)
    part(potShape, x + 1.62, y + .22, z, .48, .44, .48, bronze)
    part(potShape, x + 1.62, y + .47, z, .75, .065, .75, limestone)
  }

  // Baked-in light falloff on the roof decks avoids an extra point light
  // for every small baliza. The same dusk uniform drives the whole terrace.
  function deck(x, y, z, width, depth, lampsites) {
    const wood = [0xac805a, 0xab8059, 0xb48960, 0xb68a62]
    const columns = Math.ceil(width / .23)
    const rows = Math.ceil(depth / [.23,.48,.92][lod])
    const step = width / columns
    box(x, y - .075, z, width, .13, depth, bronze)
    for (let i = 0; i < columns; i++) {
      color.set(choice(wood))
      const first = positions.length / 3
      for (let j = 0; j <= rows; j++) {
        const pz = z - depth / 2 + depth * j / rows
        for (const edge of [0, 1]) {
          const px = x - width / 2 + step * (i + edge) - .006 * edge
          let intensity = 0
          for (const [lx, lz] of lampsites) {
            const r2 = (px - lx) ** 2 + (pz - lz) ** 2
            intensity += .63 / (1 + 2.8 * r2) ** 1.45
          }
          positions.push(px, y, pz)
          normals.push(0, 1, 0)
          colors.push(color.r, color.g, color.b)
          lamps.push(intensity)
          glass.push(0)
          uvs.push(px / .62 + i * .19, pz / 3.75 + i * .29)
          finishIds.push(surface.cedar)
        }
        if (j) {
          const a = first + 2 * (j - 1)
          indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
        }
      }
    }
    for (const [lx, lz] of lampsites) {
      box(lx, y + .19, lz, .092, .38, .092, steel)
      box(lx, y + .465, lz, .14, .2, .14, ivory, 0, 3)
      box(lx, y + .568, lz, .16, .031, .16, steel)
    }
  }

  function finish() {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geometry.setAttribute('lamp', new THREE.Float32BufferAttribute(lamps, 1))
    geometry.setAttribute('glass', new THREE.Float32BufferAttribute(glass, 1))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geometry.setAttribute('finishId', new THREE.Uint8BufferAttribute(finishIds, 1))
    geometry.setAttribute('storey', new THREE.Int8BufferAttribute(new Int8Array(finishIds.length).fill(storey), 1))
    geometry.setIndex(indices)
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    return geometry
  }
  return { box, slab, planter, treePot:sapling, roofBed, plane, glazing, timber, rail, pergola, lounge, deck, finish }
}

function towerFloor(floor, lod) {
  const b = batch(937 * floor, 0, lod)
  const { box, slab, plane, glazing, timber, rail, planter, treePot } = b
  const h = 3.35
  const right = Math.floor((floor - 1) / 2) % 2 ? -1 : 1
  const base=floor===1
  const pier=base?plinth[2]:ivory
  slab(0, -.09, 1, 20.58, .26, 14.36, .94, base?plinth[0]:ivory)
  slab(0, -.245, 1, 20.18, .065, 13.96, .76, shadow)
  box(0, 1.52, 0, 19.92, 3.06, 11.91, base?plinth[1]:limestone)
  box(0, 1.52, 6.89, .2, 3.06, 2.12, pier)
  const front = plane(0, 6, 0)
  const back = plane(0, -6, Math.PI)
  const balcony = plane(0, 7.965, 0)

  for (const side of [-1, 1]) {
    const lit = (floor + (side === 1 ? 0 : 1)) % 3 !== 0
    glazing(front, side * 2.225, 3.55, 3.09, 3, lit)
    glazing(front, side * 5.15, 2.3, 3.09, 2, lit)
    glazing(front, side * 7.925, 3.25, 3.09, 3, lit)
    back(side * 7.92, 1.54, .045, 3.78, 3.09, .14, 0xb9ae97)
    timber(back, side * 7.92, 3.72, 3.1, 19, .21)
    back(side * 5, 1.39, .09, 1.22, 2.8, .17, bronze)
    back(side * 5.41, 1.25, .19, .054, 1.03, .065, 0xcba480, .13)
    timber(back, side * 2.72, 1.28, 3.1, 8)
    back(side * 5.84, 1.54, .2, .22, 3.07, .59, pier)
    back(side * 9.88, 1.54, .2, .25, 3.07, .61, pier)

    const end = plane(side * 10, 0, side * Math.PI / 2)
    glazing(end, -side * 3.8, 2.6, 3.07, 3, lit)
    glazing(end, side * 3.35, 2.3, 3.07, 2, !lit)
    end(-side * .15, 1.53, .11, 4.63, 3.12, .33, base?shadow:ivory)
    // Honed stone courses with shadow joints on the ground-floor returns.
    // Their front stays within the projecting fins and existing footprint.
    if(base){
      for(let row=0;row<4;row++)for(let col=0;col<3;col++){
        const x=-side*.15+(col-1)*1.54
        end(x,.46+.736*row,.267,1.525,.722,.055,plinth[(col+3*row)%plinth.length])
      }
      end(-side*.15,.114,.293,4.62,.15,.087,plinth[0])
    }
    timber(end, -side * 1.31, 1.52, 3.09, 8, .26)
    end(side * .86, 1.52, .297, .046, 2.59, .04, 0xa69479, 1.55)
    end(side * .09, 1.52, .297, .035, 3.02, .035, 0xb6a488)

    // Projecting wood screens alternate in pairs, leaving the central views open.
    const screenWidth = right === side ? 2.12 : 1.22
    const center = side * (9.61 - screenWidth * .5)
    timber(front, center, screenWidth, 3.14, Math.ceil(screenWidth / .18), 1.76)
    front(side * 9.68, 1.55, .95, .24, 3.11, 1.77, pier)
    front(side * .24, 1.55, .95, .17, 3.11, 1.86, pier)
    rail(balcony, side * 4.8, 9.38)
    if (side === right) {
      planter(side * 2.1, .04, 7.75, 3.68, floor > 1)
      treePot(side * 7.08, .04, 6.81, 1.9)
    } else {
      planter(side * 7.39, .04, 7.75, 3.44, floor > 1)
      treePot(side * 1.46, .04, 6.76, 1.66)
    }
    if (floor !== 5) b.lounge(side * 4.32, .04, 6.72)
    front(side * 4.88, h - .29, .53, 7.14, .052, .05, 0xa87a50, 1.75)
    front(side * 4.88, h - .255, 1.96, 8.92, .068, .092, 0xd4be9e, .75)
    front(side * 9.68, 1.55, 1.845, .067, 2.65, .04, 0xb49a76, .68)
  }
  back(0, 1.55, .25, 3.96, 3.12, .86, pier)
  glazing(plane(0, -6.69, Math.PI), 0, 1.67, 3.1, 2, true)
  if (floor === 1) {
    slab(4.6, 2.84, -7.12, 4.95, .2, 2.35, .32, ivory)
    for(const x of [2.4,6.8]){
      box(x,1.4,-7.84,.12,2.8,.12,bronze)
      box(x,.24,-7.84,.26,.48,.26,plinth[0])
    }
  }
  return b.finish()
}

function roofTerrace(lod) {
  const b = batch(884, 3, lod)
  b.slab(0, -.09, 1, 20.62, .29, 14.41, .94, cap)
  b.slab(0, -.26, 1, 20.17, .076, 13.96, .75, shadow)
  b.slab(0, .091, 1, 20.18, .105, 13.97, .79, shadow)
  b.slab(0, .173, 1, 20.24, .08, 14.03, .79, ivory)
  b.slab(0, .216, 1, 19.78, .042, 13.57, .64, 0xb8ae99)
  for (const side of [-1, 1]) {
    b.box(0, .47, 1 + side * 6.76, 19.13, .53, .19, limestone)
    b.box(side * 9.83, .47, 1, .17, .53, 12.59, limestone)
    b.rail(b.plane(0, 1 + side * 6.74, 0), 0, 19, .18)
    b.rail(b.plane(9.81 * side, 1, Math.PI / 2), 0, 12.61, .18)
    b.planter(4.68 * side, .24, 7.32, 8.9, true)
    b.planter(5.32 * side, .24, -5.25, 7.92)
    for (let i = 0; i < 6; i++) b.planter(side * 9.22, .24, -4.84 + 1.86 * i, .77)
  }
  b.box(-1.84, 1.59, -2.02, 8.07, 2.69, 4.5, limestone)
  b.slab(-1.84, 3.01, -2.02, 8.51, .24, 4.94, .24, ivory)
  b.slab(-1.84, 3.136, -2.02, 8.04, .045, 4.45, .14, 0xbab3a4)
  b.glazing(b.plane(-1.84, .25, 0), .18, 7.03, 2.85, 6, true)
  b.timber(b.plane(-1.84, .25, 0), -2.34, 2.49, 2.85, 13)
  for (let i = 0; i < 5; i++) {
    b.box(-4.55 + i * 1.36, 3.24, -2.02, 1.29, .13, 2.65, steel)
    b.box(-4.55 + i * 1.36, 3.32, -2.02, 1.22, .034, 2.57, 0x435356)
  }
  b.deck(5.82, .35, 2.67, 5.82, 7.21, [[3.37, 5.84], [8.36, 2.17], [3.61, -.6]])
  b.box(5.82, .36, 6.22, 5.77, .026, .09, 0xc7ae91, 0, 1.9)
  b.pergola(5.79, .35, 3.01, 5.78, 4.87, 2.45)
  b.lounge(5.32, .35, 1.53)
  b.lounge(5.32, .35, 4.59, -1)
  for (const x of [-8.34, -6.16, 1.33, 8.05]) b.treePot(x, .24, 5.84, 2.54)
  b.planter(-3.57, .24, 2.44, 8.38)
  b.lounge(-2.6, .24, 3.31)
  b.treePot(7.28, .24, -3.1, 2.94)
  return b.finish()
}

function houseFloor(index, level, lod) {
  const b = batch(2538 * index + level, (index%2?1:-1)*(level+1), lod)
  const { box, slab, plane, glazing, timber, rail, planter, treePot } = b
  const side = index % 2 ? -1 : 1
  const lit = (index + level) % 3 !== 0
  const front = plane(0, 4, 0), rear = plane(0, -4, Math.PI)
  const h = 2.95
  // Rainscreen modules sit proud of the window tracks. The recessed backing
  // closes the reveal behind every joint, including the corner returns.
  function wallPanels(face,x,w,stone=false,depth=.16){
    const palette=level===0?(stone?plinth:basePanels):(stone?travertine:cladding)
    const nx=Math.ceil(w/(stone?1.33:1.72)),ny=stone?3:2
    face(x,h/2,depth-.106,w,h,.189,stone?0x918a79:0xa9a59b)
    for(let i=0;i<nx;i++)for(let j=0;j<ny;j++){
      const cx=x-w/2+w*(i+.5)/nx
      face(cx,(h-.076)*(j+.5)/ny+.056,depth,w/nx-.013,(h-.076)/ny-.011,.059,
        palette[(i*3+j+index+level)%palette.length])
    }
    face(x,.066,depth-.02,w,.04,.05,shadow)
  }
  function sconce(face,x,depth,tall=false){
    const height=tall?1.66:.525
    face(x,1.594,depth,.114,height+.096,.064,bronze)
    face(x,1.594,depth+.041,.057,height,.046,0xc9ad84,1.57)
    for(const s of [-1,1])face(x,1.594+s*height*.5,depth+.049,.087,.052,.063,brass)
  }
  function soffit(face,span,depth,top){
    const strips=Math.ceil(depth/.14)
    face(0,top,.5*depth,span,.046,depth,bronze)
    for(let i=0;i<strips;i++)
      face(0,top-.025,(i+.5)*depth/strips,span-.025,.025,depth/strips-.008,cedar[(i+index)%4])
    for(const cx of [-2.58,0,2.58]){
      face(cx,top-.048,depth*.69,.142,.022,.129,charcoal)
      face(cx,top-.059,depth*.69,.096,.014,.089,0xe2bf8d,1.77)
    }
    face(0,top-.032,depth-.022,span-.06,.024,.043,0xd2b48a,.83)
  }
  slab(0,-.058,level?.22:0,9.96,.22,level?9.98:8.51,.24,level?ivory:plinth[0])
  box(0,h/2,0,9.38,h,7.8,level?limestone:basePanels[0])
  box(0,h-.001,0,9.77,.066,8.26,shadow)
  soffit(front,9.34,level?1.212:1.12,h-.005)
  soffit(rear,9.35,level?.75:.67,h-.005)
  for(const end of [-1,1]){
    const wall=plane(4.8*end,0,Math.PI/2*end)
    front(4.65*end,h/2,.49,.22,h,1.08,level?ivory:plinth[3])
    rear(4.65*end,h/2,.23,.22,h,.58,level?ivory:plinth[3])
    front(4.646*end,h/2,1.021,.12,h-.14,.036,level?travertine[2]:plinth[4])
    if(level===0&&end===1){
      glazing(wall,-1.9,2.7,h,2,lit)
      glazing(wall,2,2,h,2,!lit)
      wallPanels(wall,.225,1.55,true,.117)
      wallPanels(wall,-3.61,.72,false,.117)
      wallPanels(wall,3.48,.96,false,.117)
    }else{
      wallPanels(wall,-2.97,1.99,true,.119)
      wallPanels(wall,.997,5.946,false,.105)
      timber(wall,2.69,2.14,h,13,.236)
    }
    if(side===end)timber(wall,-.35,2.58,h,16,.244)
    else sconce(wall,.18,.186,true)
  }
  if(level===0){
    glazing(front,-1.825,2.45,h,2,lit)
    glazing(front,.525,2.25,h,2,lit)
    glazing(front,3.05,2.8,h,2,lit)
    wallPanels(front,-3.805,1.51,true)
    wallPanels(front,4.493,.086)
    timber(front,side*3.72,1.48,h,9,.48)
    front(0,.072,.17,9.08,.045,.28,travertine[2])
    // Street entrance. The 1.30 m door remains centred at world-local X=.8.
    wallPanels(rear,-3.009,3.08,true)
    wallPanels(rear,2.203,4.69,false)
    rear(-.8,h/2,.027,1.359,h,.168,charcoal)
    rear(-.8,1.353,.112,1.26,2.57,.066,0x805530)
    for(let i=0;i<9;i++)rear(-1.36+i*.14,1.344,.146,.136,2.493,.046,cedar[(i+index)%3])
    for(const y of [.732,1.665])rear(-1.278,y,.20,.044,.028,.088,bronze)
    rear(-1.278,1.198,.254,.038,.987,.043,brass)
    rear(-.307,1.184,.198,.089,.171,.055,steel)
    rear(-.307,1.212,.229,.056,.077,.012,charcoal)
    rear(-.307,1.156,.23,.034,.011,.014,0xdad6c4,.26)
    rear(-.80,.082,.354,1.67,.073,.665,travertine[1])
    timber(rear,3.61,1.75,h,10,.513)
    slab(.8,2.69,-4.59,2.68,.15,1.59,.11,ivory)
    rear(-.8,2.595,.701,2.514,.052,1.142,teak)
    rear(-.8,2.561,1.126,2.276,.017,.044,0xe5c495,1.07)
    sconce(rear,.179,.217)
    sconce(rear,-2.63,.215,true)
  }else{
    glazing(front,2.3,3.5,h,3,lit)
    wallPanels(front,-2.006,5.111,false)
    wallPanels(front,4.307,.514,true)
    sconce(front,-.13,.219,true)
    timber(front,side*3.16,2.68,h,15,.791)
    // Stone threshold, fine pickets and continuous timber cap.
    box(0,.061,4.64,9.1,.023,1.05,travertine[1])
    rail(plane(0,5.074,0),0,9.23)
    planter(-side*2.97,.073,4.754,2.95,true)
    treePot(side*1.23,.072,4.524,1.46)
    glazing(rear,-2.3,3.1,h,3,!lit)
    wallPanels(rear,1.897,5.294,true)
    wallPanels(rear,-4.207,.712,false)
    timber(rear,-side*2.83,3.19,h,19,.42)
    sconce(rear,.351,.218)
    slab(0,3.04,.22,10.02,.24,10.15,.24,cap)
    slab(0,3.18,.22,9.7,.09,9.82,.16,0xcac2af)
    for(const end of [-1,1]){
      box(0,3.31,.22+4.84*end,9.83,.27,.17,ivory)
      box(4.81*end,3.31,.22,.17,.27,9.68,ivory)
      box(0,3.449,.22+4.84*end,9.865,.03,.199,cladding[1])
      box(4.81*end,3.449,.22,.19,.03,9.48,cladding[1])
    }
    // Recessed planted roof, service core and a shaded terrace.
    b.roofBed(side)
    const center=-side*1.4
    box(center,3.64,-2.52,4.16,.82,2.95,limestone)
    box(center,4.1,-2.52,4.41,.16,3.17,ivory)
    box(center,3.66,-1.03,2.99,.465,.037,charcoal)
    for(let j=0;j<6;j++)box(center,3.47+j*.075,-1.,3.02,.027,.077,bronze)
    for(let i=-1;i<2;i++){
      const x=center+i*1.17
      box(x,4.221,-2.5,1.106,.075,2.23,steel)
      box(x,4.259,-2.5,1.076,.012,2.196,0x35464c)
      box(x,4.267,-2.5,.013,.006,2.18,0x657174)
      for(let j=1;j<7;j++)box(x,4.267,-3.596+.313*j,1.075,.005,.012,0x687774)
    }
    planter(-side*1.45,3.26,4.57,5.85)
    b.deck(-side*1.86,3.31,1.73,4.75,4.65,[[-.59*side,3.43],[-3.8*side,1.4]])
    box(-side*1.86,3.325,4.02,4.65,.026,.088,0xc7ae91,0,1.55)
    if(index===1||index===4)b.pergola(-side*1.86,3.31,1.75,4.42,3.93,2.18)
    b.lounge(-side*1.85,3.31,.21)
    treePot(-side*3.58,3.31,3.148,1.96)
  }
  return b.finish()
}

// Same datum in the offline GLBs, synchronous pick proxy and procedural
// fallback. Poses and local X therefore keep the 501/502 seam invariant.
export function regionGeometry(key,lod) {
  const [block,level]=key.split('-')
  if(block==='tower')return level==='roof'?roofTerrace(lod):towerFloor(+level,lod)
  return houseFloor(Number(block.slice(1)),+level,lod)
}
