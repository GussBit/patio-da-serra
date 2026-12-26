import * as THREE from 'three'
import { furnitureBatch, materialSamples } from './interiorFinishes.js'
import { plans } from './plans.js'
import { createCells } from './roomCells.js'

const floorHeight = 3.15
const eye = 1.55
const unitBox = new THREE.BoxGeometry()
const shapes = {
  box: unitBox,
  disc: new THREE.CylinderGeometry(.5, .5, 1, 24),
  orb: new THREE.SphereGeometry(.5, 12, 9),
  plane: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI/2),
}

// Material samples are generated only when a furnished floor is requested.
function surface(draw, size = 512) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  draw(ctx, size)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  return map
}

function finishes() {
  const art = surface((ctx,size) => {
    ctx.fillStyle = '#eee2c9'
    ctx.fillRect(0,0,size,size)
    function circle(x,y,r,color) {
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(x,y,r,0,Math.PI*2)
      ctx.fill()
    }
    circle(295,180,119,'#b45e3e')
    circle(75,440,242,'#6a6c4c')
    circle(440,620,303,'#293d32')
    ctx.strokeStyle = '#e3c794'
    ctx.lineWidth = 2
    for (let i=0; i<18; i++) {
      ctx.beginPath()
      ctx.arc(134, -20, 240+i*9, 0, Math.PI)
      ctx.stroke()
    }
  })
  const contact = surface((ctx,size) => {
    const r = size / 2
    const gradient = ctx.createRadialGradient(r,r,r*.3,r,r,r)
    gradient.addColorStop(0,'rgba(43,25,12,.46)')
    gradient.addColorStop(.62,'rgba(55,36,17,.19)')
    gradient.addColorStop(1,'rgba(55,36,17,0)')
    ctx.fillStyle = gradient
    ctx.fillRect(0,0,size,size)
  },96)
  const standard = options => new THREE.MeshStandardMaterial({roughness:.76,...options})
  return {
    plain: standard({}),
    ...materialSamples(),
    art: standard({map:art}),
    shadow: new THREE.MeshBasicMaterial({map:contact, transparent:true, depthWrite:false}),
    glass: standard({color:0x92b5bf, metalness:.2, roughness:.13, opacity:.16, transparent:true, depthWrite:false}),
    metal: standard({metalness:.47, roughness:.26}),
    lamp: standard({color:0xffe1a3, emissive:0xffb85b, emissiveIntensity:0}),
  }
}

// Bake repeated parts into per-floor batches. The floor can still be hidden
// independently, picked as a unit and reused across visits.
function builder(parent, materials, furnished=false, lod=0) {
  const furniture=furnitureBatch(parent,materials,lod)
  const batches = new Map()
  const transform = new THREE.Object3D()
  function part(shape, material, color, x,y,z, width,height,depth, yaw=0, pitch=0, roll=0) {
    // Only retire sub-centimetre trim at small projected sizes. Structural
    // jambs, guard rails, stair treads and exterior edges are never reduced.
    if(lod && furnished && (material==='shadow' && width<.42 ||
      lod===2 && (Math.max(width,height,depth)<.18 || height<.009))) return
    transform.position.set(x,y,z)
    transform.rotation.set(pitch,yaw,roll,'YXZ')
    const detailed=furnished && material!=='lamp' &&
      (Boolean(materials[material].bumpMap) || (shape==='disc' ? width>.1 : Math.min(width,height,depth)>.008))
    if (shape==='soft' || ((shape==='box' || shape==='disc') && (material==='oak' || detailed))) {
      transform.scale.setScalar(1)
      transform.updateMatrix()
      furniture.add(shape,material,color,transform.matrix,width,height,depth)
      return
    }
    const key = shape + ':' + material
    let batch = batches.get(key)
    if (!batch) {
      batch = {shape, material, entries:[]}
      batches.set(key, batch)
    }
    transform.scale.set(width,height,depth)
    transform.updateMatrix()
    batch.entries.push([transform.matrix.clone(), new THREE.Color(color)])
  }
  function box(x,y,z,w,h,d,color,material='plain',yaw=0) {
    part('box', material, color,x,y,z,w,h,d,yaw)
  }
  function cloth(x,y,z,w,h,d,color,yaw=0, pitch=0, roll=0) {
    part('soft','linen',color,x,y,z,w,h,d,yaw,pitch,roll)
  }
  function disc(x,y,z,w,h,color,material='plain') {
    part('disc',material,color,x,y,z,w,h,w)
  }
  function shade(x,z,w,d,height=.012) {
    part('plane','shadow',0xffffff,x,height,z,w,1,d)
  }
  function flush() {
    furniture.flush()
    for (const {shape,material,entries} of batches.values()) {
      const geo=shapes[shape]
      if(materials[material].vertexColors && !geo.attributes.color) {
        geo.setAttribute('color',new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count*3).fill(1),3))
      }
      const mesh = new THREE.InstancedMesh(geo,materials[material],entries.length)
      entries.forEach(([matrix,color],i) => {
        mesh.setMatrixAt(i,matrix)
        mesh.setColorAt(i,color)
      })
      mesh.receiveShadow = material !== 'shadow'
      mesh.castShadow = !['glass','shadow','lamp'].includes(material)
      parent.add(mesh)
    }
  }
  return {part,box,cloth,disc,shade,flush}
}

const bronze = 0x352f26
const plaster = 0xf2eade
const walnut = 0xa18166
const brass = 0xc5a174

function architecture(b, plan, level, height) {
  const {box} = b
  const segments = plan.walls.filter(w => w[4] === level)
  for (const [xa,za,xb,zb] of segments) {
    const x = (xa+xb)/2
    const z = (za+zb)/2
    const w = Math.abs(xb-xa)
    const d = Math.abs(zb-za)
    const belowStairs = plan === plans.C01 && level === 0 && za === .85 && zb === .85
    const wallHeight = belowStairs ? 2.12 : height
    box(x,wallHeight/2,z,w+.14,wallHeight,d+.14, plaster)
    box(x,.055,z,w+.16,.11,d+.16,0xcbbfaf)
    box(x,wallHeight+.005,z,w+.14,.012,d+.14,0x817569)
  }
  for (const [xa,za,xb,zb,story] of plan.windows) {
    if (story !== level) continue
    const alongX = xa !== xb
    const length = Math.abs(xb-xa) + Math.abs(zb-za)
    const count = Math.max(2, Math.round(length/1.1))
    const midpointX = (xa+xb)/2, midpointZ = (za+zb)/2
    function pane(y,h,thickness,color,material) {
      box(midpointX,y,midpointZ,alongX ? length : thickness,h,alongX ? thickness : length,color,material)
    }
    pane(height/2,height,.012,0xffffff,'glass')
    pane(height-.14,.28,.15,plaster)
    pane(.054,.1,.11,bronze)
    pane(height-.31,.06,.1,bronze)
    for (let i=0; i<=count;i++) {
      box(xa+(xb-xa)*i/count,(height-.28)/2,za+(zb-za)*i/count,.048,height-.28,.048,bronze)
    }
  }
}

function door(b,x,z,width,height,alongZ=false,closed=false) {
  const yaw = alongZ ? Math.PI/2 : 0
  b.box(x, (height+2.36)/2,z,width,height-2.36,.14,plaster,'plain',yaw)
  b.box(x,2.335,z,width,.05,.185,walnut,'oak',yaw)
  for (const side of [-1,1]) {
    const offset = side*(width/2-.08)
    b.box(x+(alongZ?0:offset),1.16,z+(alongZ?offset:0),.055,2.32,.185,walnut,'oak',yaw)
  }
  if (closed) {
    b.box(x,1.155,z,width-.18,2.31,.065,0xc4a383,'oak',yaw)
    b.box(x+(alongZ?0:.32),1,z+(alongZ?.32:0),.14,.05,.15,brass,'metal',yaw)
  }
}

function artFrame(b,x,y,z,w,h,yaw=0) {
  const layer = (offset,thick,margin,color,material) => {
    b.box(x+offset*Math.sin(yaw),y,z+offset*Math.cos(yaw),w-margin, h-margin,thick,color,material,yaw)
  }
  layer(0,.05,0,bronze)
  layer(.028,.01,.04,0xf9f3df)
  layer(.037,.008,.16,0xffffff,'art')
}

function plant(b,x,z,size=1,base=0) {
  const {part,disc} = b
  b.shade(x,z,size*.9,size*.87,base+.006)
  disc(x,base+.21*size,z,.45*size,.42*size,0xe1c39f,'stone')
  disc(x,base+.422*size,z,.384*size,.018*size,0x3d3724)
  for (let i=0; i<16; i++) {
    const a = i*2.4
    const length = (.57 + .2*Math.sin(i*8))*size
    const tilt = .26+.91*i/16
    const radius = Math.sin(tilt)*length*.49
    const leaf = [0x31432b,0x637842,0x435f37,0x82935a][i%4]
    part('orb','plain',leaf,x+radius*Math.cos(a),base+.34*size+length*.58*Math.cos(tilt),z-radius*Math.sin(a),
      .095*size,length,.226*size,a,0,-tilt)
  }
}

function wardrobe(b,x,z,width,depth) {
  const wide=width>depth
  const normal=wide ? -1 : x>5 ? 1 : -1
  const dx=wide ? 0 : normal, dz=wide ? normal : 0
  b.shade(x,z,width*1.34+.25,depth*1.34+.25)
  b.box(x, .04, z, width-.08,.08,depth-.08,bronze)
  b.box(x-.012*dx,1.24,z-.012*dz,width-(wide ? 0 : .024),2.32,depth-(wide ? .024 : 0),0x866c53,'oak')
  const count = Math.round(Math.max(width,depth)/.52)
  const panel=Math.max(width,depth)/count
  for (let i = 0;i<count;i++) {
    const offset=(i+.5-count/2)*panel
    const cx=x+(wide ? offset : dx*(width/2-.012))
    const cz=z+(wide ? dz*(depth/2-.012) : offset)
    b.box(cx,1.24,cz,wide ? panel-.005 : .024,2.315,wide ? .024 : panel-.005,0xe3cdb1,'oak')
    const shift=(panel/2-.045)*(i%2 ? -1 : 1)
    b.box(cx+(wide ? shift : dx*.026),1.04,cz+(wide ? dz*.026 : shift),
      wide ? .016 : .03,.59,wide ? .03 : .016,bronze,'metal')
  }
}

function bed(b,x,z,direction) {
  const {box,cloth,disc,shade} = b
  const head = z - direction * 1.12
  box(x,.025,z+.3*direction,2.64,.04,2.3,0xbbb5a7,'linen')
  shade(x,z,3.28,3.5,.055)
  shade(x,z,2.67,2.93,.053)
  box(x,.19,z,1.88,.27,2.18,walnut,'oak')
  for(let i=0;i<9;i++) {
    box(x,.7515,z+direction*(.67+.038*i),1.84,.002,.012,0x52634a,'linen')
  }
  cloth(x,.44,z,1.83,.32,2.12,0xfbf9f5)
  cloth(x,.62,head,2.2,1.15,.15,0xb3997b)
  cloth(x,.626,z+direction*.27,1.87,.14,1.68,0xfffbf1)
  cloth(x,.715,z+direction*.81,1.9,.073,.53,0x818872)
  for (const s of [-1,1]) {
    cloth(x+s*.43,.73,z-direction*.78,.82,.24,.51,0xfffcf3,0,-direction*.23)
    cloth(x+s*.4,.76,z-direction*.5,.64,.25,.43,0xdac7a6,0,-direction*.12)
    const tx=x+s*1.3, tz=z-direction*.85
    shade(tx,tz,1,.91,.052)
    box(tx,.27,tz,.53,.48,.49,walnut,'oak')
    for(let i=0;i<2;i++) box(tx,.17+i*.224,tz+.25*direction,.512,.216,.022,0xc0a281,'oak')
    shade(tx,tz,.38,.36,.513)
    disc(tx,.522,tz,.192,.02,brass,'metal')
    disc(tx,.63,tz,.04,.22,brass,'metal')
    disc(tx,.82,tz,.29,.27,0xfff6da,'lamp')
  }
  artFrame(b.decor,x,1.83,head-direction*.08,1.49,.96,direction>0?0:Math.PI)
}

function lounge(b,x,z) {
  const {box,cloth,part,disc,shade} = b
  box(x-.91,.022,z,3.06,.035,3.77,0xd3c3a8,'linen')
  for (const side of [-1,1]) {
    for (let i=0; i<4;i++) {
      box(x-.91,.042,z+side*(1.64+i*.042),2.98,.006,.019,0x8f826a,'linen')
    }
  }
  shade(x,z,2.5,4.5,.049)
  for(const p of [-1,0,1]) shade(x,z+p,1.87,2.03,.047)
  box(x,.14,z,1.02,.16,3.19,walnut,'oak')
  cloth(x,.29,z,1.1,.23,3.25,0xe8dbc4)
  cloth(x+.4,.62,z,.32,.79,3.21,0xe8dbc4,0,0,-.09)
  for (let i=-1; i<=1;i++) {
    cloth(x-.1,.45,z+i*.94,.87,.23,.92,0xfff8eb)
    cloth(x+.18,.74,z+i*.94,.31,.6,.92,0xfff8eb,0,0,-.19)
  }
  for (const side of [-1,1]) {
    cloth(x-.05,.56,z+side*1.52,1.02,.36,.22,0xe8dbc4)
    cloth(x-.09,.8,z+side*1.14,.21,.57,.58,side===1?0x9b693d:0x63705a,.08,side*.22,-.42)
  }
  const table = x-1.52
  shade(table,z+.15,1.84,2.6,.049)
  shade(table,z-.12,1.31,1.31,.051)
  shade(table+.12,z+.65,.81,.81,.051)
  disc(table,.21,z-.12,.68,.34,walnut,'oak')
  disc(table,.418,z-.12,1.12,.08,0xfff5ed,'stone')
  disc(table+.12,.16,z+.65,.42,.24,bronze)
  disc(table+.12,.303,z+.65,.68,.074,walnut,'oak')
  shade(table-.035,z-.33,.67,.43,.461)
  shade(table,z+.07,.37,.37,.461)
  box(table-.035,.474,z-.33,.37,.035,.23,0x524437,'plain',.12)
  box(table-.03,.503,z-.34,.32,.024,.21,0xe0d7ca,'plain',.19)
  part('orb','stone',0xb59772,table,.58,z+.07,.29,.3,.29)
  disc(table,.72,z+.07,.125,.09,0xcbad87,'stone')
  disc(x,1,z-1.79,.034,1.84,brass,'metal')
  shade(x,z-1.79,.65,.65,.047)
  disc(x,.08,z-1.79,.36,.1,bronze)
  disc(x,1.73,z-1.79,.43,.43,0xfff7ea,'lamp')
  plant(b,x,z+1.95,1.23)
}

function dining(b,x,z,sideways=false) {
  const {box,disc,cloth} = b
  const yaw = sideways ? Math.PI/2 : 0
  b.shade(x,z,sideways?2.7:3.3,sideways?3.3:2.7)
  for (const s of [-1,1]) {
    const tx=x+(sideways?0:s*.73), tz=z+(sideways?s*.73:0)
    b.shade(tx,tz,.78,.78)
    disc(tx,.37,tz,.31,.73,walnut,'oak')
    for (const i of [-.7,0,.7]) {
      const cx=x+(sideways?s*.72:i), cz=z+(sideways?i:s*.72)
      b.shade(cx,cz,.91,.83)
      for (const dx of [-.18,.18]) for (const dz of [-.18,.18]) {
        const rear=(sideways ? dx : dz)*s>0
        const height=rear ? .566 : .38
        b.shade(cx+dx,cz+dz,.16,.16,.008)
        box(cx+dx,height*.5,cz+dz,.045,height,.045,walnut,'oak',yaw)
      }
      box(cx,.371,cz,.458,.067,.443,walnut,'oak',yaw)
      cloth(cx,.451,cz,.51,.11,.5,0xa89370,yaw)
      box(cx+(sideways?s*.237:0),.72,cz+(sideways?0:s*.237),.53,.4,.08,0xbc9064,'oak',yaw)
    }
  }
  box(x,.76,z,2.35,.085,1,0xc8a784,'oak',yaw)
  plant(b,x,z,.36,.807)
}

function kitchen(b,x,z,width) {
  const {box,disc} = b
  const n=Math.round(width/.58)
  const column=width/n
  box(x,.046,z-.039,width-.075,.092,.578,bronze)
  box(x,.486,z-.014,width-.008,.786,.642,0x6a513c,'oak')
  box(x,1.91,z-.142,width-.008,.808,.392,0x766858)
  for (let i=0;i<n;i++) {
    const cx=x-width*.5 + column*(.5+i)
    b.shade(cx,z+.12,column*2.21,1.09)
    if (Math.abs(cx-x-.62)>.33) {
      box(cx,.375,z+.321,column-.006,.557,.028,0xb89b80,'oak')
      box(cx,.77,z+.321,column-.006,.22,.028,0xb89b80,'oak')
      box(cx,.824,z+.35,column*.68,.018,.05,bronze,'metal')
    } else box(cx,.486,z+.321,column-.006,.786,.028,0xb89b80,'oak')
    box(cx,1.91,z+.068,column-.006,.81,.028,0xe5decb)
  }
  box(x,1.16,z-.305,width,.72,.056,0xf7f5f2,'stone')
  box(x,.92,z,width+.05,.085,.73,0xfbf9f6,'stone')
  box(x,1.493,z-.125,width-.09,.024,.31,0xffffff,'lamp')
  box(x-.55,.965,z,.68,.007,.43,0x555d5d,'metal')
  box(x-.55,.97,z,.644,.004,.397,0x313737,'metal')
  for(const side of [-1,1]) {
    box(x-.55+side*.331,.974,z,.018,.016,.426,0xa9a598,'metal')
    box(x-.55,.974,z+side*.206,.653,.016,.018,0xa9a598,'metal')
  }
  disc(x-.55,.975,z-.08,.091,.007,0xaea89c,'metal')
  disc(x-.55,.98,z-.08,.067,.004,bronze)
  disc(x-.55,1.16,z-.24,.035,.39,brass,'metal')
  box(x-.55,1.35,z-.135,.038,.035,.24,brass,'metal')
  disc(x-.55,1.326,z-.037,.037,.056,brass,'metal')
  box(x+.62,.973,z,.8,.022,.49,0x242923)
  for (const s of [-1,1]) {
    disc(x+.62+s*.19,.991,z,.26,.018,0x565b52,'metal')
  }
  // Inset oven and accessories under the stone worktop.
  box(x+.62,.45,z+.367,.72,.678,.044,0x292b28,'metal')
  box(x+.62,.41,z+.394,.613,.434,.025,0x3c3d38)
  box(x+.62,.661,z+.429,.56,.034,.068,0xa99f89,'metal')
  for (let i=-1;i<=1;i++) box(x+.62+i*.2,.744,z+.399,.045,.045,.036,brass,'metal')
  for (let i=0;i<3;i++) {
    const jarX=x-width*.427+i*.193
    b.shade(jarX,z,.36,.29,.965)
    disc(jarX,1.078,z,.17,.23,0xe7ccad,'stone')
    disc(jarX,1.205,z,.174,.035,walnut,'oak')
  }
  plant(b,x+width*.41,z,.37,.969)
}

function deckChair(b,x,z,yaw) {
  b.shade(x,z,1.36,1.38)
  b.disc(x,.17,z,.66,.34,walnut,'oak')
  b.cloth(x,.405,z,.83,.23,.83,0xf0dec6,yaw)
  b.cloth(x-.33*Math.sin(yaw),.633,z-.33*Math.cos(yaw),.86,.63,.24,0x8d9675,yaw,-.1)
}

function bath(b,x,z) {
  b.shade(x,z,1.76,1.03)
  b.shade(x,z+1.06,.93,1.21)
  b.box(x,.43,z,.89,.79,.53,walnut,'oak')
  b.box(x,.86,z,.95,.09,.56,0xf8f6ed,'stone')
  b.disc(x,.948,z,.413,.109,0xfefdfb)
  b.disc(x,1.01,z-.2,.034,.22,brass,'metal')
  b.part('soft','metal',0xb9cbc8,x,1.59,z-.268,.72,.82,.047)
  b.part('soft','plain',0xf8f7f4,x,.25,z+1.06,.49,.51,.66)
}

function apartmentShell(b) {
  architecture(b,plans['502'],0,3.08)
  door(b,5,-6,1.2,3.08,false,true)
  door(b,4.25,-2.45,1.2,3.08,true)
  door(b,5.75,-2.45,1.2,3.08,true)
  door(b,2.6,.025,1.05,3.08,true,true)
  door(b,8.5,-1,1,3.08,false,true)
  b.box(5.15,2.94,6,2.3,.28,.15,plaster)
  b.box(5.15,.024,6,2.3,.042,.13,bronze)
  // Repeated verticals on the exposed edge match the exterior balconies.
  for(let i=0;i<50;i++) b.box(.1+i*.2,.536,7.906,.024,1.06,.034,bronze)
  b.box(5,1.062,7.9,10,.069,.082,0xc3946c,'oak')
  b.box(5,.102,7.9,10,.168,.14,plaster)
}

function furnishApartment(b,cell) {
  b.box(5,-.113,0,10,.226,12,0xf7ebe1,'planks')
  b.box(5,-.113,7,10,.226,2,0xfaf3e4,'stone')
  for (let i=0;i<10;i++) b.box(i+.04,.001,7,.009,.002,2,0xa19c91)
  for (const x of [1.3,8.7]) {
    b.box(x,.003,.1,2.56,.006,2.1,0xffffff,'stone')
    bath(b,x<5?.8:9.35,-.547)
  }
  cell('quarto', b=>{
    bed(b,2,-4.61,1)
    wardrobe(b,1.76,-1.37,3,.52)
  })
  cell('suite',b=>{
    bed(b,8,-4.61,1)
    wardrobe(b,6.2,-4.78,.52,2.2)
  })
  cell('sala',b=>{
    kitchen(b,2.16,1.61,3.93)
    b.shade(.55,2.78,1.45,2.58)
    b.box(.51,.045,2.78,.58,.09,1.68,bronze)
    b.box(.496,.535,2.78,.652,.89,1.75,0x735c42,'oak')
    for(let i=0;i<3;i++) b.box(.836,.535,2.78+(i-1)*.583,.028,.89,.577,0xc5af98,'oak')
    b.box(.51,1.01,2.78,.71,.07,1.75,0xffffff,'stone')
    dining(b,2.32,4.54)
    lounge(b,8.94,3.59)
    deckChair(b,6.82,2.10,.46)
    artFrame(b.decor,8.74,1.69,1.302,1.6,1.03)
    artFrame(b.decor,.12,1.78,4.58,1.38,1.22,Math.PI/2)
  })
  cell('varanda',b=>{
    deckChair(b,1.94,7,1.19)
    deckChair(b,8.15,7,-1.32)
    for (const x of [.85,9.18]) {
      plant(b,x,6.98,1.15)
      const tableX = x<5 ? 2.77 : 7.33
      b.shade(tableX,7.13,.68,.68)
      b.disc(tableX,.24,7.13,.09,.45,bronze)
      b.disc(tableX,.448,7.13,.57,.055,walnut,'oak')
    }
  })
}

function stair(b) {
  for (let i=0;i<18;i++) {
    const height = floorHeight*(i+1)/18
    const z = -2.52+i*.27
    b.box(-3.86,height-.135,z,1.56,.27,.279,0xEEE5D5)
    b.box(-3.86,height+.01,z,1.574,.033,.29,0xd7bb92,'oak')
    b.box(-3.11,height+.49,z,.028,.965,.028,bronze)
  }
  b.part('box','oak',walnut,-3.109,2.654,-.23,.084,.078,5.77,0,-Math.atan2(3.15,4.86))
}

function houseShell(b,level) {
  architecture(b,plans.C01,level,2.95)
  if (level===0) {
    door(b,.8,-4,1.3,2.95,false,true)
    door(b,-3.05,1.925,.95,2.95,true,true)
    b.box(.525,2.81,4,2.25,.28,.15,plaster)
    b.box(.525,.024,4,2.25,.042,.13,bronze)
  } else {
    door(b,-1.35,2.8,1.16,2.95,true)
    door(b,-1.35,-1.45,1.14,2.95,true)
    door(b,-.345,1.6,1.03,2.95,false,true)
    door(b,-2.23,-2.3,.98,2.95,false,true)
    for (let i=0;i<25;i++) b.box(-3.046,.47,-2.68+i*.198,.035,.95,.035,bronze)
    b.box(-3.046,.978,-.30,.086,.069,4.88,walnut,'oak')
  }
}

function furnishHouse(b,level,cell) {
  if (level===0) {
    b.box(0,-.095,0,9.6,.19,8,0xf6ebd8,'planks')
    stair(b)
    cell('sala',b=>{
      lounge(b,3.83,1.6)
      kitchen(b,3.02,-3.52,3.24)
      b.shade(2.92,-1.48,3.38,1.81)
      b.box(2.92,.047,-1.48,2.03,.094,.75,bronze)
      b.box(2.92,.49,-1.48,2.174,.794,.803,0x534133,'oak')
      for(let i=0;i<4;i++) {
        for(const side of [-1,1]) {
          b.box(2.92+(i-1.5)*.545,.495,-1.48+side*.415,.54,.8,.03,0xc2a283,'oak')
        }
      }
      b.box(2.92,.925,-1.48,2.23,.085,.93,0xfffbf4,'stone')
      b.disc(2.92,1,-1.48,.348,.064,0x484236,'stone')
      b.shade(2.92,-1.48,.61,.61,.97)
      dining(b,-1.45,1.53,true)
      artFrame(b.decor,-4.69,1.89,-1.3,1.7,1.18,Math.PI/2)
      artFrame(b.decor,-1.62,1.57,-3.88,1.53,1.08)
      plant(b,-2.47,3.32,1.15)
    })
    bath(b,-3.93,1.28)
  } else {
    // The slab is split to keep an open stairwell.
    b.box(.885,-.105,0,7.83,.21,8,0xf6ebd8,'planks')
    b.box(-3.915,-.105,3.11,1.77,.21,1.78,0xf6ebd8,'planks')
    b.box(-3.915,-.105,-3.37,1.77,.21,1.26,0xf6ebd8,'planks')
    cell('suite',b=>{
      bed(b,2.62,1.39,1)
      wardrobe(b,4.35,1.75,.62,2.9)
      plant(b,-.75,3.52,.86)
    })
    cell('quarto',b=>{
      bed(b,2.62,-1.39,-1)
      wardrobe(b,4.35,-1.75,.62,2.9)
      plant(b,-.76,-3.45,.97)
    })
    bath(b,-2.17,-3.58)
    bath(b,.31,.38)
  }
}

// The model sits on an editorial plinth. Only eye-level tours need a horizon.
// A continuous ring of hills provides a parallax reference through the windows.
function valley(cover) {
  const radius = 134
  const panorama = document.createElement('canvas')
  panorama.width = 1536
  panorama.height = 384
  const ctx = panorama.getContext('2d')
  const {width,height} = panorama
  const sky = ctx.createLinearGradient(0,0,0,height*.56)
  sky.addColorStop(0,'#6889ac')
  sky.addColorStop(.72,'#c7e0ea')
  sky.addColorStop(1,'#fff2d2')
  ctx.fillStyle=sky
  ctx.fillRect(0,0,width,height)
  let state=9603
  function random() {
    state=state*16807%2147483647
    return state/2147483647
  }
  const layers = ['#b6c7c6','#93aca6','#798d7d','#627762','#495d47']
  layers.forEach((color,i)=>{
    const baseline = 169 + i*9
    ctx.fillStyle=color
    ctx.beginPath()
    ctx.moveTo(0,height)
    for(let x=0;x<=width;x++) {
      const a=x/width*Math.PI*2
      const ridge=18*Math.sin((6+i)*a+i*3)+10*Math.sin((12+i)*a-i*1.8)+
        6*Math.cos((25+i*3)*a)+2*Math.sin(70*a)
      const y=baseline + ridge*(1.27-i*.18)*.5-random()*(1+i*1.5)
      ctx.lineTo(x,y)
    }
    ctx.lineTo(width,height)
    ctx.fill()
  })
  const texture=new THREE.CanvasTexture(panorama)
  texture.colorSpace=THREE.SRGBColorSpace
  const backdrop = new THREE.MeshBasicMaterial({map:texture,side:THREE.BackSide,toneMapped:false})
  const hills=new THREE.Mesh(new THREE.CylinderGeometry(radius,radius,210,112,1,true),backdrop)
  const ground = new THREE.MeshBasicMaterial({color:0x697a54, toneMapped:false})
  const grass=new THREE.Mesh(new THREE.CircleGeometry(radius+1,96),ground)
  hills.position.y=8-cover.parent.position.y
  grass.rotation.x=-Math.PI/2
  grass.position.y=-1-cover.parent.position.y
  cover.add(hills,grass)
  const twilight=new THREE.Color(0xffab78), dark=new THREE.Color(0x2b4261)
  const groundColor=ground.color.clone()
  return (night,hour)=>{
    const warm=THREE.MathUtils.smoothstep(hour,15,18.3)
    backdrop.color.set(0xffffff).lerp(twilight,warm).lerp(dark,night)
    ground.color.copy(groundColor).multiply(backdrop.color)
  }
}

function floor(parent,materials,id,level,cells,work) {
  const group=new THREE.Group()
  const shell=new THREE.Group()
  group.userData = {kind:'unit',id}
  group.position.y = level*floorHeight
  parent.add(group)
  group.add(shell)
  const walls = builder(shell,materials)
  const details = new THREE.Group()
  group.add(details)
  const fittings = builder(group,materials,true)
  fittings.decor = builder(details,materials)
  function cell(name,make) {
    const zone = new THREE.Group()
    zone.name = name
    group.add(zone)
    const variants=[]
    for (let lod=0;lod<=2;lod++) {
      const model = new THREE.Group()
      model.visible=lod===1
      work.push(()=>{
        const batch = builder(model,materials,true,lod)
        batch.decor=builder(model,materials,false,lod)
        make(batch)
        batch.flush()
        batch.decor.flush()
      })
      variants.push(model)
      zone.add(model)
    }
    cells.add(zone,name,variants,level)
  }
  if (id==='C01') {
    houseShell(walls,level)
    furnishHouse(fittings,level,cell)
  } else {
    apartmentShell(walls)
    furnishApartment(fittings,cell)
  }
  walls.flush()
  fittings.flush()
  fittings.decor.flush()
  return {group,shell,details}
}

// Mirror the finished layout with shared geometry and textures.
function mirrorApartment(parent,original) {
  // 501 is seen only from the cut. Share just LOD1, including instance
  // attributes, with the mirrored apartment and keep it out of room visits.
  const group=original.group.clone(false)
  for(const child of original.group.children) {
    const copy=child.clone(!child.userData.roomCell)
    if(child.userData.roomCell) copy.add(child.children[1].clone())
    group.add(copy)
  }
  group.userData.id='501'
  group.scale.x=-1
  parent.add(group)
  const [shell,details]=group.children
  return {group,shell,details}
}

// Each branch begins in the living room. The shared prefix is the corridor
// to retain when moving between branches, e.g. bedroom to suite via the hall.
function routeBetween(id,from,to) {
  const plan = plans[id]
  const [ox,oy,oz] = plan.origin
  const hall = [5,0,-2.45]
  const stairPath = [[.56,0,-3.32],[-3.86,0,-3.32],[-3.86,0,-2.665],
    [-3.86,floorHeight,2.21],[-3.86,floorHeight,2.8],[-2.15,floorHeight,2.8]]
  const paths = id==='C01'
    ? {sala:[], cozinha:[], jardim:[[.5,0,3.5],[.5,0,4.5]], suite:stairPath,
        quarto:[...stairPath,[-2.15,floorHeight,-1.45]]}
    : {sala:[], cozinha:[], varanda:[[5.2,0,5.51],[5.2,0,6.39]], quarto:[hall], suite:[hall]}
  const points = key => {
    const room = plan.rooms.find(item=>item.key===key)
    const point = [room.x,room.level*floorHeight,room.z]
    const living = plan.rooms[0]
    return key==='sala' ? [point] : [[living.x,0,living.z],...paths[key],point]
  }
  const source = points(from || to)
  const destination = points(to)
  let common = 0
  while (common<source.length && common<destination.length &&
    source[common].every((v,i)=>v===destination[common][i])) common++
  const path = [...source.slice(common-1).reverse(),...destination.slice(common)]
  return path.map(([x,y,z])=>[ox+x,oy+eye+y,oz+z])
}

// No browser task prepares every room. Yield at batch boundaries so a
// dismissed sheet can cancel before the remaining pieces are allocated.
function jobs(signal) {
  let start=performance.now()
  return async function checkpoint() {
    signal?.throwIfAborted()
    if(performance.now()-start<5)return
    if(globalThis.scheduler?.yield) await scheduler.yield()
    else await new Promise(resolve=>setTimeout(resolve,0))
    signal?.throwIfAborted()
    start=performance.now()
  }
}

// Adding scene lights would recompile every exterior PBR shader on entry.
// Interior surfaces instead share one set of fixture uniforms. The fragment
// chooses the two emitters in its own zone, even while the camera is on the
// stairs. Reuse Three's physical direct-light BRDF and distance attenuation.
const indoor={
  roomOrigin:{value:new THREE.Vector4()},
  roomFixtures:{value:Array.from({length:4},()=>new THREE.Vector3())},
  roomFlux:{value:new THREE.Color()}
}
const lampColor=new THREE.Color(0xffdaac)
function shadeRoom(shader) {
  Object.assign(shader.uniforms,indoor)
  shader.fragmentShader=`
    uniform vec4 roomOrigin;
    uniform vec3 roomFixtures[4];
    uniform vec3 roomFlux;
  `+shader.fragmentShader.replace('#include <lights_fragment_end>',`
    #include <lights_fragment_end>
    if(roomFlux.r>0.){
      vec3 local=cameraPosition-roomOrigin.xyz+geometryPosition*mat3(viewMatrix);
      bool house=roomOrigin.w>.5;
      bool upper=house ? local.y>3.13 : local.z<-.96;
      for(int i=0;i<2;i++){
        vec3 emitter=roomFixtures[(upper?2:0)+i];
        vec3 delta=emitter-local;
        float distanceToLight=length(delta);
        // The bedroom partition stops cross-light between sleeping areas.
        float transmission=1.;
        if(upper){
          float side=house ? local.z : local.x-5.;
          float sourceSide=house ? emitter.z : emitter.x-5.;
          transmission=side*sourceSide<0. ? 0. : 1.;
        }
        directLight.color=roomFlux*transmission*getDistanceAttenuation(distanceToLight,6.8,2.);
        directLight.direction=mat3(viewMatrix)*delta/max(.001,distanceToLight);
        directLight.visible=transmission>0.;
        RE_Direct(directLight,geometryPosition,geometryNormal,geometryViewDir,
          geometryClearcoatNormal,material,reflectedLight);
      }
    }
  `)
}

export async function createInterior(id,signal) {
  const checkpoint=jobs(signal), work=[]
  const house = id === 'C01'
  const group = new THREE.Group()
  group.name = house ? 'Casa 01' : 'Quinto andar'
  group.position.set(...plans[id].origin)
  const materials = finishes()
  const cells = createCells(id)
  await checkpoint()
  const ground = floor(group,materials,id,0,cells,work)
  await checkpoint()
  const upper=house ? floor(group,materials,id,1,cells,work) : null
  for(const build of work) {
    await checkpoint()
    build()
  }
  await checkpoint()
  work.length=0
  const floors=[ground,upper || mirrorApartment(group,ground)]
  const cover = new THREE.Group()
  group.add(cover)
  await checkpoint()
  const sky=valley(cover)
  const ceiling = builder(cover,materials)
  if (house) {
    ceiling.box(0,6.19,0,9.86,.23,8.32,plaster)
    // Reinstate the overhang and balcony that belonged to the closed façade.
    const upper=builder(floors[1].group,materials)
    // Close the outside face of the stair opening at the slab junction.
    // The stairwell itself remains free along its full 4.96 m length.
    upper.box(-4.8,-.10,-.26,.14,.2,5.03,plaster)
    upper.box(0,-.11,4.54,9.86,.22,1.08,plaster)
    upper.box(0,1.06,5.04,9.8,.08,.08,walnut,'oak')
    for(let i=0;i<55;i++) upper.box(-4.84+i*.179,.52,5.04,.025,1.04,.035,bronze)
    for(const side of [-1,1]) upper.box(side*4.87,.52,4.53,.09,1.04,1.06,plaster)
    upper.flush()
  }
  else ceiling.box(0,3.16,1,20.15,.24,14.13,plaster)
  const fixturePositions = house
    ? [[2.2,2.54,1.4],[-.9,2.54,-2],[1.9,5.65,-1.35],[2.3,5.65,1.88]]
    : [[7.49,2.74,3.9],[2.42,2.74,3.9],[2.16,2.74,-3.47],[7.86,2.74,-3.47]]
  for(const [x,y,z] of fixturePositions) ceiling.disc(x,y+.27,z,.33,.058,0xfffbdf,'lamp')
  ceiling.flush()
  group.traverse(node=>{
    if(node.material?.isMeshStandardMaterial)node.material.onBeforeCompile=shadeRoom
  })
  function setView(level,inside) {
    cover.visible = inside
    floors[1].group.visible = !house || inside || level===1
    for (const {shell,details} of floors) {
      shell.scale.y = inside ? 1 : .36
      details.visible = inside
    }
    cells.setView(level,inside)
    group.updateMatrixWorld(true)
  }
  function update(night,lights,hour) {
    sky(night,hour)
    materials.lamp.emissiveIntensity = lights ? 1.6+night*1.3 : 0
    indoor.roomOrigin.value.set(...plans[id].origin,house?1:0)
    indoor.roomFixtures.value.forEach((v,i)=>v.fromArray(fixturePositions[i]))
    indoor.roomFlux.value.copy(lampColor).multiplyScalar(lights?9+night*4:0)
  }
  cells.prepare(floors)
  setView(0,false)
  function dispose() {
    group.removeFromParent()
    const privateMaterials = new Set(Object.values(materials))
    const sharedSamples = new Set(Object.values(materialSamples()))
    const geometries=new Set(), textures=new Set()
    group.traverse(node=>{
      if (!node.isMesh) return
      if(node.isInstancedMesh) node.dispose()
      if(!Object.values(shapes).includes(node.geometry)) geometries.add(node.geometry)
      privateMaterials.add(node.material)
    })
    for(const material of privateMaterials) if (!sharedSamples.has(material)) {
      if(material.map) textures.add(material.map)
      material.dispose()
    }
    textures.forEach(texture=>texture.dispose())
    geometries.forEach(geometry=>geometry.dispose())
  }
  return {group, setView, update, dispose, cells, route:(from,to)=>routeBetween(id,from,to)}
}
