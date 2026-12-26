import * as THREE from 'three'
import { sectorAt, sectors, prototypeGeometry } from './landDetail.js'

const TAU = Math.PI * 2
const goldenAngle = Math.PI * (3 - Math.sqrt(5))
const vec = (x, y, z) => new THREE.Vector3(x, y, z)
const polar = (a, r, y) => vec(Math.cos(a) * r, y, Math.sin(a) * r)
const tint = (color, brightness) => new THREE.Color(color).multiplyScalar(brightness)

// Keep nursery variation repeatable between reloads and independent of frame rate.
function randomRange(seed) {
  const next = (lo = 0, hi = 1) => {
    seed = Math.imul(1664525, seed) + 1013904223 >>> 0
    return lo + (hi - lo) * seed / 4294967296
  }
  next.copy = () => randomRange(seed)
  return next
}

function canvasTexture(size, draw) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  draw(canvas.getContext('2d'), size)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

// One atlas for twelve branching patterns, three individual leaf types
// and a fine cypress spray. Keep the alpha cutouts for real leaf shadows.
function foliageTexture() {
  const rand = randomRange(4859)
  const map = canvasTexture(1024, ctx => {
    ctx.lineCap = 'round'
    function leaf(x, y, a, length, width, shade, curve = 0, veins = false) {
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(a)
      ctx.scale(width, length)
      const tip = curve * .38
      const blade = new Path2D()
      blade.moveTo(0, 0)
      blade.bezierCurveTo(-.36, -.08, -.62+curve, -.48, tip, -1)
      blade.bezierCurveTo(.4+curve, -.58, .5, -.24, 0, 0)
      ctx.clip(blade)
      const tone = (s,warm=0) => {
        const n = Math.min(255, Math.round(shade*s))
        return 'rgb('+(n+warm)+','+n+','+(n-warm-4)+')'
      }
      // A narrow crease along the midrib and a soft reflection on one blade.
      const light = ctx.createLinearGradient(-.34,0,.34,-.04)
      for(const [t,s] of [[0,.86],[.26,1.11],[.48,1.02],[.51,.74],[.79,.94],[1,.87]])
        light.addColorStop(t,tone(s,6))
      ctx.fillStyle=light
      ctx.fillRect(-1,-1,2,1)
      const tipLight=ctx.createLinearGradient(0,0,0,-1)
      tipLight.addColorStop(0,'rgba(52,59,40,.4)')
      tipLight.addColorStop(.55,'rgba(246,252,188,0)')
      tipLight.addColorStop(1,'rgba(250,254,201,.33)')
      ctx.fillStyle=tipLight
      ctx.fillRect(-1,-1,2,1)
      ctx.strokeStyle='rgba(255,253,191,.8)'
      ctx.lineWidth=veins?.008:.026
      ctx.beginPath()
      ctx.moveTo(0,0)
      ctx.quadraticCurveTo(curve*.19,-.58,tip,-1)
      ctx.stroke()
      if(veins){
        ctx.lineWidth=.0038
        for(const side of [-1,1])for(let i=1;i<=12;i++){
          const t=i/14+rand(-.014,.014)
          ctx.strokeStyle='rgba(255,255,208,'+rand(.16,.42)+')'
          ctx.beginPath()
          ctx.moveTo(t*tip,-t)
          ctx.quadraticCurveTo(side*.22,-t-.05,side*.41,-t-.30)
          ctx.stroke()
        }
      }
      ctx.restore()
    }
    for(let tile=0;tile<16;tile++){
      ctx.save()
      ctx.translate(tile%4*256,Math.floor(tile/4)*256)
      ctx.beginPath()
      ctx.rect(3,3,250,250)
      ctx.clip()
      if(tile>=12&&tile<=14){
        leaf(128,252,0,248,[320,251,174][tile-12],233,0,true)
      }else{
        const dense=tile>=6&&tile<10, conifer=tile===15, sparse=tile===10||tile===11
        const stem=(x,y,ex,ey,side,count)=>{
          const dx=ex-x,dy=ey-y
          const bow=rand(-9,9)*Math.abs(side)
          const px=t=>x+dx*t+bow*t*(1-t)*4
          const py=t=>y+dy*t+side*5*Math.sin(t*Math.PI)
          ctx.strokeStyle=conifer?'#cabd81':'#a78d67'
          ctx.lineWidth=side?1.65:2.8
          ctx.beginPath()
          ctx.moveTo(x,y)
          for(let j=1;j<=8;j++)ctx.lineTo(px(j/8),py(j/8))
          ctx.stroke()
          const leaves=[]
          for(let j=0;j<count;j++){
            const t=.06+j/count*.88
            const angle=Math.atan2(dx+bow*4*(1-2*t),-dy)
            const split=(j%2?1:-1)*rand(.55,1.32)
            const l=conifer?rand(16,31):sparse?rand(38,52):rand(27,43)
            const w=l*(conifer?.18:dense?rand(.80,1.1):rand(.47,.86))
            leaves.push([px(t),py(t),angle+split,l,w,rand(179,255),rand(-.17,.17)])
          }
          leaves.push([ex,ey,Math.atan2(dx,-dy),conifer?18:29,conifer?4:19,255])
          return leaves
        }
        const dx=rand(-24,24)
        const leaves=stem(128,250,128+dx,40,0,conifer?20:dense?12:9)
        const branches=sparse?2:conifer?9:dense?6:4
        for(let i=0;i<branches;i++){
          const side=(i%2?1:-1)*(tile%2?1:-1)
          const t=.1+i/branches*.63
          const x=128+dx*t, y=250-210*t
          leaves.push(...stem(x,y,x+side*rand(53,80)*(1.13-t*.6),y-rand(30,68),side,
            conifer?16:sparse?3:dense?6:4))
        }
        for(const args of leaves)leaf(...args)
      }
      ctx.restore()
    }
    // Keep background RGB above black when mipmapping fine cutouts.
    ctx.globalCompositeOperation='destination-over'
    ctx.fillStyle='rgba(183,194,169,.043)'
    ctx.fillRect(0,0,1024,1024)
  })
  map.anisotropy=4
  return map
}

// A fine bark grain on the left half, old petiole scars on the right.
function barkTexture(){
  const rand=randomRange(782)
  return canvasTexture(512,c=>{
    c.fillStyle='#faf7ed'
    c.fillRect(0,0,512,512)
    for(let i=0;i<3200;i++){
      const x=rand(1,502),y=rand(-50,511)
      c.strokeStyle='rgba(82,64,45,'+rand(.04,.33)+')'
      c.lineWidth=rand(.45,1.6)
      c.beginPath()
      c.moveTo(x,y)
      c.quadraticCurveTo(x+rand(-2,2),y+9,x+rand(-3,3),y+rand(5,x>256?27:53))
      c.stroke()
    }
    for(let y=2;y<504;y+=rand(10,18)){
      const dy=rand(-3,3)
      for(const [offset,tone] of [[0,'#a7987e'],[1.3,'#fffef0']]){
        c.strokeStyle=tone
        c.lineWidth=1.5
        c.beginPath()
        c.moveTo(258,y+offset)
        c.bezierCurveTo(324,y+dy+offset,392,y-dy+offset,501,y+offset)
        c.stroke()
      }
    }
    c.fillStyle='white'
    c.fillRect(493,0,19,19)
  })
}

// The same prototypes are shared by all instances. Interpolated radial
// normals keep even the thin, five-sided supporting branches round.
class Surface {
  constructor(lod,key) {
    this.lod=lod
    this.shoots=0
    const sparse=key.endsWith(' perimeter')
    this.stride=lod===0||sparse?1:key==='column'?2:lod===1?2:3
  }
  positions = []
  colors = []
  normals = []
  uvs = []

  triangle(a, b, c, color, normal, uv) {
    const face = normal ?? b.clone().sub(a).cross(c.clone().sub(a)).normalize()
    for(const [i,p] of [a,b,c].entries()){
      const n = face[i] || face, v = color[i] || color
      this.positions.push(p.x,p.y,p.z)
      this.colors.push(v.r,v.g,v.b)
      this.normals.push(n.x,n.y,n.z)
      if(uv)this.uvs.push(...uv[i])
      else this.uvs.push(.987,.986)
    }
  }

  stem(start,end,r1,r2,color,sides=5,bark=false){
    if(this.lod && r1 < .0028*this.lod)return
    if(this.lod)sides=Math.max(3,Math.ceil(sides*(this.lod===1?.64:.45)))
    const dir=end.clone().sub(start).normalize()
    const u=vec(0,0,1).cross(dir).normalize()
    const v=dir.clone().cross(u)
    const radial=i=>u.clone().multiplyScalar(Math.cos(i*TAU/sides)).addScaledVector(v,Math.sin(i*TAU/sides))
    const uv=(i,p)=>[(bark==='palm'?.515:.008)+i/sides*.453,.025+Math.min(1,p.y)*.95]
    let prev=radial(0)
    for(let i=1;i<=sides;i++){
      const next=radial(i)
      const a=start.clone().addScaledVector(prev,r1), b=start.clone().addScaledVector(next,r1)
      const c=end.clone().addScaledVector(next,r2), d=end.clone().addScaledVector(prev,r2)
      this.triangle(a,b,c,color,[prev,next,next],bark&&[uv(i-1,a),uv(i,b),uv(i,c)])
      this.triangle(a,c,d,color,[prev,next,prev],bark&&[uv(i-1,a),uv(i,c),uv(i-1,d)])
      prev=next
    }
  }

  uv(tile,u,v){
    return [(tile%4+.008+u*.984)*.25,1-(Math.floor(tile/4)+.992-v*.984)*.25]
  }

  shoot(base,angle,width,height,slope,roll,color,normal,tile){
    // Thin whole sprays instead of individual triangles. Slightly broaden the
    // remaining cutouts and keep stems, radial normals and the same atlas.
    if(this.shoots++%this.stride)return
    width*=1+.16*(this.stride-1)
    const axis=polar(angle,Math.cos(slope),Math.sin(slope))
    const side=polar(angle+Math.PI/2,width*.5,0).applyAxisAngle(axis,roll)
    const end=base.clone().addScaledVector(axis,height)
    const a=base.clone().sub(side),b=base.clone().add(side)
    const c=end.clone().add(side),d=end.clone().sub(side)
    const lower=tint(color,.71)
    const n=normal.clone().normalize()
    const upper=n.clone().addScaledVector(axis,.36).normalize()
    const uv=(u,v)=>this.uv(tile,u,v)
    this.triangle(a,b,c,[lower,lower,color],[n,n,upper],[uv(0,0),uv(1,0),uv(1,1)])
    this.triangle(a,c,d,[lower,color,color],[n,upper,upper],[uv(0,0),uv(1,1),uv(0,1)])
  }

  geometry(){
    const g=new THREE.BufferGeometry()
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.positions,3))
    g.setAttribute('normal',new THREE.Float32BufferAttribute(this.normals,3))
    g.setAttribute('color',new THREE.Float32BufferAttribute(this.colors,3))
    g.setAttribute('uv',new THREE.Float32BufferAttribute(this.uvs,2))
    return g
  }
}

function canopy(foliage,rand,center,radius,height,count,base,dense=false) {
  for(let i=0;i<count;i++){
    const a=goldenAngle*i+rand(-.36,.36)
    const y=(i+.5)*2/count-1
    const slope=Math.asin(y)*.93+.18
    const spread=rand(.9,1.62)
    const color=tint(base,rand(.99,1.58)*(1.12+.23*y))
    const normal=polar(a,.66,.56+.45*y)
    foliage.shoot(center,a,radius*rand(1.03,1.5),height*spread,slope,rand(-1.45,1.45),
      color,normal,Math.floor(dense ? rand(6,10) : count<8 ? rand(10,12) : rand(0,6)))
  }
}

function broadleaf(wood, foliage, rand) {
  const bark = new THREE.Color('#796750')
  const root = vec(0, 0, 0)
  const fork = polar(rand(0, TAU), .022, .27)
  const spine = polar(rand(0, TAU), .047, .55)
  const top = polar(rand(0, TAU), .046, .88)
  const flare = root.clone().lerp(fork,.28)
  wood.stem(root, flare, .032, .024, tint(bark,.75), 12,true)
  wood.stem(flare, fork, .024, .018, bark, 12,true)
  for (let i=0; i<6; i++) {
    const toe = polar(i*goldenAngle,.057 + (i%3)*.008,-.003)
    wood.stem(flare, toe, .014, .004, tint(bark,.76))
  }
  wood.stem(fork, spine, .018, .012, bark, 9,true)
  wood.stem(spine, top, .013, .005, bark, 6,true)
  for (let i = 0; i < 11; i++) {
    const t = i / 10
    const a = i * goldenAngle + rand(-.4, .4)
    const start = fork.clone().lerp(spine, t)
    const outer = polar(a, rand(.141, .246) * (1 - .64 * t ** 3), .51 + .37 * t + rand(-.05, .05))
    const bend = start.clone().lerp(outer, .51).add(polar(a + .64, .029, -.018))
    const joint = start.clone().lerp(bend,.43).add(polar(a-.66,.011,.016))
    wood.stem(start, joint, .013, .009, bark)
    wood.stem(joint, bend, .0093, .007, bark)
    wood.stem(bend, outer, .0072, .004, bark)
    for (let j = -1; j <= 1; j++) {
      const bud = outer.clone().add(polar(a + j * 1.6, rand(.052, .105), rand(.002, .056)))
      const origin = bend.clone().lerp(outer, rand(.42, .83))
      wood.stem(origin, bud, .004, .001, bark, 4)
      const r = rand(.077, .118)
      // Each dense terminal spray carries smaller shoots beyond the silhouette.
      const sprout = bud.clone().add(polar(a+j*1.3,r*.84,r*(j===0?.64:-.29)))
      wood.stem(bud,sprout,.0026,.0007,bark,3)
      canopy(foliage, rand, bud, r, r, 14, tint('#ffffff', .76 + .52 * t))
      canopy(foliage, rand, sprout, r*.72, r*.71, 7, tint('#f7fbd7', .86 + .54 * t))
    }
  }
  canopy(foliage, rand, top, .104, .105, 24, new THREE.Color('#fffbe5'))
}

function palm(wood,rand){
  const bend=rand(.02,.078)
  let start=vec(0,0,0)
  const rings=[18,9,5][wood.lod]
  for(let i=1;i<=rings;i++){
    const t=i/rings, end=vec(bend*t*t,.85*t,0)
    const r=s=>.016+.013*(1-s)**4+.006*s**9
    const bark=new THREE.Color('#ad9d83').lerp(new THREE.Color('#78804a'),Math.max(0,(t-.77)*4))
    wood.stem(start,end,r((i-1)/rings),r(t),tint(bark,.88+t*.12),12,'palm')
    start=end
  }
  // Each frond has a bowed rachis, asymmetric droop and tapered leaflets.
  for(let i=0;i<16;i++){
    const a=i*goldenAngle+rand(-.095,.095),t=i/15
    const span=(.214+.114*Math.sin(t*Math.PI))*rand(.96,1.08)
    const lift=-.265+.45*t
    const base=new THREE.Color('#425e36').lerp(new THREE.Color('#879d57'),t**1.5)
    const arc=rand(.084,.13)
    const spine=s=>start.clone().add(polar(a,span*s,Math.sin(s*Math.PI)*arc+lift*s))
    for(let k=0;k<7;k++){
      wood.stem(spine(k/7),spine((k+1)/7),.0039-k*.0005,.0034-k*.0005,tint(base,.92),3)
    }
    for(let j=0;j<21;j++)for(const sign of [-1,1]){
      const s=.073+j*.043+rand(-.007,.007)
      const k=Math.floor(s*7)
      const joint=spine(k/7).lerp(spine((k+1)/7),s*7-k)
      const length=Math.sin(s*Math.PI)**.65*rand(.08,.117)
      const across=a+sign*rand(.94,1.32)
      const drop=rand(.66,1.15)*length*(1.21-.42*t)
      const p=u=>joint.clone().add(polar(across+sign*u*.17,length*u,-u*u*drop))
      const edge=polar(a,rand(.0043,.0067),(.35-s)*.008)
      if(j%(wood.lod+1)){rand();continue}
      edge.multiplyScalar(1+.76*wood.lod)
      const near=p(.23),far=p(.54),last=p(.79),end=p(1)
      const b=near.clone().sub(edge),c=near.clone().add(edge)
      const d=far.clone().addScaledVector(edge,.62),e=far.clone().addScaledVector(edge,-.62)
      const top=polar(across,.3,.97), normal=polar(across,.68,.76), low=polar(across,.96,.35)
      const col=tint(base,rand(.84,1.27)),dark=tint(col,.74),light=tint(col,1.17)
      if(wood.lod===2){
        wood.triangle(joint,e,d,[dark,col,light],top)
        wood.triangle(e,end,d,[col,light,light],low)
        continue
      }
      wood.triangle(joint,b,c,[dark,col,light],top)
      wood.triangle(b,e,d,[col,dark,col],[top,normal,normal])
      wood.triangle(b,d,c,[col,col,light],[top,normal,top])
      if(wood.lod){
        wood.triangle(e,end,d,[col,light,light],low)
        continue
      }
      const f=last.clone().addScaledVector(edge,-.32),g=last.clone().addScaledVector(edge,.32)
      wood.triangle(e,f,g,[dark,dark,col],[normal,low,low])
      wood.triangle(e,g,d,[dark,col,col],[normal,low,normal])
      wood.triangle(f,end,g,[dark,light,col],low)
    }
  }
}

function perimeterBroadleaf(wood, foliage, rand) {
  const bark = new THREE.Color('#796750')
  const fork = vec(0,.48,0)
  wood.stem(vec(0,0,0),fork,.030,.018,bark,7,true)
  wood.stem(fork,vec(0,.90,0),.018,.004,bark,6,true)
  for(let i=0;i<9;i++){
    const t=i/8, a=i*goldenAngle
    const tip=polar(a,rand(.16,.25)*(1-.58*t*t),.52+.33*t)
    wood.stem(fork,tip,.009,.003,bark,4)
    // Denser sprays retain their silhouette in the overview mip levels,
    // without adding leaf cards to the instanced perimeter trees.
    canopy(foliage,rand,tip,.146,.134,9,tint('#f4f6e5',.94+.12*t),true)
  }
  canopy(foliage,rand,vec(0,.87,0),.12,.117,10,new THREE.Color('#f4f6e5'),true)
}

function cypress(wood,foliage,rand,simple=false){
  wood.stem(vec(0,0,0),vec(0,.94,0),.021,.004,new THREE.Color('#695840'),7,true)
  const count=simple?42:134
  for(let i=0;i<count;i++){
    const t=i/count,a=i*goldenAngle
    const w=Math.sin(Math.PI*t**.7)**.55
    const joint=polar(a,w*rand(.015,.046),.08+.82*t)
    const scale=simple?1.16:1
    foliage.shoot(joint,a,(.052+.108*w)*scale,(.15+.106*w)*scale,rand(.94,1.58),rand(-.72,.72),
      tint('#ffffff',(simple?rand(1.31,1.53):rand(1.22,1.83))*(.76+t*.45)),polar(a,.74,.74),15)
  }
}

function hedgeSection(wood,foliage,rand){
  wood.stem(vec(0,.002,0),vec(0,.58,0),.043,.028,new THREE.Color('#69573e'),4,true)
  // Layer darker internal twigs behind clipped but irregular growing tips.
  // The sides remain porous even close up, with no polygonal core.
  for(let k=0;k<4;k++){
    const a=k*Math.PI/2
    for(let i=0;i<3;i++){
      const base=polar(a,.22,.036).add(polar(a+Math.PI/2,(i-1)*.31,0))
      foliage.shoot(base,a,.89,.84,1.32+i*.068,rand(-.42,.42),tint('#ebedd9',.82),polar(a,.67,.67),6+(k+i)%4)
    }
    for(let j=0;j<10;j++){
      const y=(j%3)*.2+rand(.03,.14)
      const base=polar(a,rand(.255,.42),y).add(polar(a+Math.PI/2,rand(-.47,.47),0))
      const normal=polar(a,.76,.36+y*.49)
      foliage.shoot(base,a+rand(-.46,.46),rand(.56,.74),rand(.40,.53),rand(.91,1.43),rand(-.72,.72),
        tint('#ffffff',rand(1.06,1.66)*(.79+y*.51)),normal,Math.floor(rand(6,10)))
    }
  }
  for(let i=0;i<15;i++){
    const a=i*goldenAngle
    const p=vec(rand(-.31,.31),rand(.69,.78),rand(-.31,.31))
    foliage.shoot(p,a,rand(.38,.68),rand(.46,.61),rand(.25,.52),rand(-.38,.38),
      tint('#ffffe3',rand(1.25,1.67)),vec(0,1,0),Math.floor(rand(6,10)))
  }
}

function shrubClump(foliage,rand){
  for(let i=0;i<74;i++){
    const a=i*goldenAngle+rand(-.26,.26)
    const t=i/74, s=.38+t*1.19
    const base=polar(a,.11*(1-t),.04+t*.19)
    const length=rand(.74,1.06)*(1+.16*Math.sin(a*3))
    foliage.shoot(base,a,rand(.49,.82),length,s,rand(-1.17,1.17),
      tint('#ffffef',rand(1.12,1.81)),polar(a,.75,.36+t),Math.floor(rand(6,10)))
  }
}

// Foliage in the terracotta pots uses individual arched, folded blades and
// slim petioles so leaves remain legible at the scale of a courtyard table.
function potted(wood,foliage,rand,compact){
  for(let i=0;i<20;i++){
    const t=i/20, a=i*goldenAngle+rand(-.25,.26)
    const r=.21+.19*(1-t)
    const joint=polar(a,r,compact?.21+t*.35:rand(.36,.76)+t*.64)
    const root=polar(a,.075,0)
    wood.stem(root,joint,.013,.008,tint('#617537',rand(.7,1.2)),4)
    const leaf=compact?12:Math.floor(rand(12,15)), length=compact?rand(.64,.87):rand(.72,1.05)
    const tilt=(compact?.34:-.11)+t*1.23+rand(-.15,.15)
    const color=tint(compact?'#fafad8':'#e0f3ed',rand(.99,1.62)*(.89+.44*t))
    const side=polar(a+Math.PI/2,.39*length,rand(-.24,.24))
    const center=u=>joint.clone().add(polar(a,length*Math.cos(tilt)*u,length*(u*Math.sin(tilt)+.23*Math.sin(Math.PI*u)-.24*u*u)))
    let row
    const segments=[7,3,1][foliage.lod]
    for(let j=0;j<=segments;j++){
      const v=j/segments,p=center(v)
      const points=[-1,0,1].map(s=>p.clone().addScaledVector(side,s).add(vec(0,.099*Math.abs(s),0)))
      const normals=[-1,0,1].map(s=>polar(a,.86*v-.22,1).addScaledVector(side,-s*1.1).normalize())
      const uvs=[0,.5,1].map(u=>foliage.uv(leaf,u,v))
      if(row)for(let k=0;k<2;k++){
        const l=k+1
        foliage.triangle(row.p[k],points[k],points[l],color,[row.n[k],normals[k],normals[l]],[row.uv[k],uvs[k],uvs[l]])
        foliage.triangle(row.p[k],points[l],row.p[l],color,[row.n[k],normals[l],row.n[l]],[row.uv[k],uvs[l],row.uv[l]])
      }
      row={p:points,n:normals,uv:uvs}
    }
  }
}

function groundCover(leaves,rand,agave){
  const count=agave?16:21
  // Shorter outer leaves shelter the emerging upright blades in the centre.
  for(let i=0;i<count;i++){
    const a=i*goldenAngle+rand(-.09,.09), t=i/count
    const reach=rand(.31,.45)*(1-t*.91)
    const height=rand(.32,.56)*(.56+t*.71)
    const width=agave?rand(.047,.067):rand(.011,.022)
    if(leaves.lod===2&&i%2){rand();rand();continue}
    const side=polar(a+Math.PI/2,width*(leaves.lod===2?1.48:1),0)
    const base=polar(a,reach*.12,0)
    const mid=polar(a,reach*.32,height*.49)
    const far=polar(a+.08,reach*.67,height*.87)
    const end=polar(a+.11,reach,height-(1-t)*(agave?.05:.17))
    const b=mid.clone().sub(side), c=mid.clone().add(side)
    const d=far.clone().addScaledVector(side,.64),e=far.clone().addScaledVector(side,-.64)
    const tone=new THREE.Color(agave?'#69816a':'#838f5f')
    const light=tint(tone,rand(1.28,1.76)), dark=tint(tone,rand(.56,.83))
    const n=polar(a,.74,.48),up=polar(a,.42,.9)
    if(leaves.lod){
      leaves.triangle(base,b,c,[dark,tone,tone],n)
      leaves.triangle(b,end,c,[tone,light,tone],up)
      continue
    }
    leaves.triangle(base,b,c,[dark,dark,tone],n)
    leaves.triangle(b,e,d,[dark,tone,light],[n,up,up])
    leaves.triangle(b,d,c,[dark,light,tone],[n,up,n])
    leaves.triangle(e,end,d,[tone,light,light],up)
    if(!agave&&i%7===0){
      const bud=polar(a,reach*.92,height+.085)
      const tip=polar(a,reach*1.13,height+.19)
      const base=bud.clone().addScaledVector(side,.51)
      leaves.triangle(mid,bud,base,light,up)
      leaves.triangle(bud,tip,base,new THREE.Color('#f2e1b7'),up)
    }
  }
}

let branchMap, contactMap, barkMap
export function createPlants(detail) {
  const rand = randomRange(84210)
  const group = new THREE.Group()
  group.name = 'Paisagismo'
  const batches = new Map()
  // The exterior can evict a full-size atlas on profile changes without
  // affecting a second scene that still samples the nursery originals.
  const atlas=source=>detail?source.clone():source
  const leafMaterial = new THREE.MeshLambertMaterial({
    vertexColors: true, map: atlas(branchMap ??= foliageTexture()), alphaTest: .27, side: THREE.DoubleSide,
  })
  // A leaf cluster is visible from both sides while its normal points away
  // from the crown, regardless of the viewing angle.
  leafMaterial.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\nnormal *= faceDirection;')
  }
  const solidMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, map: atlas(barkMap ??= barkTexture()), side: THREE.DoubleSide })
  solidMaterial.onBeforeCompile = leafMaterial.onBeforeCompile
  const shadeMaterial = new THREE.MeshBasicMaterial({
    map: contactMap ??= canvasTexture(96, (ctx, size) => {
      const gradient = ctx.createRadialGradient(48, 48, 0, 48, 48, 48)
      gradient.addColorStop(0, 'rgba(13,20,10,.55)')
      gradient.addColorStop(.36, 'rgba(18,25,15,.24)')
      gradient.addColorStop(1, 'rgba(18,25,15,0)')
      ctx.fillStyle = gradient
      ctx.fillRect(0, 0, size, size)
    }),
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
  })

  let plantId = 0, owner
  function add(key, x, y, z, width, height, depth, angle, color = 0xffffff, accessory = 0) {
    if (!batches.has(key)) batches.set(key, [])
    // Each contact patch follows its plant, including when a palm and
    // a shrub are planted at exactly the same coordinates.
    if (key !== 'shadow') {
      plantId++
      // The occlusion collector negates plant IDs. Reuse the pot's
      // accessory ID so the stems and soil always fade together.
      owner = accessory ? -accessory : plantId
    }
    batches.get(key).push({ x, y, z, width, height, depth, angle, color, plantId:owner })
  }
  function shadow(x, y, z, w, d) {
    add('shadow', x, y + .012, z, w, 1, d, 0)
  }
  const pick = palette => palette[Math.floor(rand(0, palette.length))]
  // The perimeter reads as a continuous olive belt from the aerial view.
  // Vary lightness between neighbours rather than introducing new hues.
  const olives = [0x727d55, 0x7e895e, 0x69744e, 0x818d61, 0x8c966e, 0x737f5d]
  const greens = [0x83965d, 0x648156, 0x84975e, 0x5c7650, 0x909e60, 0x658568]
  function tree(x, z, height, style = 'broad', y = .12, perimeter = false) {
    const variant = style === 'broad' ? Math.floor(rand(0, 3)) : 0
    const key = perimeter ? style + ' perimeter' : style === 'broad' ? 'broad' + variant : style
    const palette=perimeter ? olives : greens
    const color = style === 'column' ? (perimeter ? 0x76835e : 0x688257)
      : style === 'palm' ? 0xffffff : pick(palette)
    const span = height * rand(.88, 1.09)
    add(key, x, y, z, span, height, span, rand(0, TAU), color)
    const size = height * (style === 'broad' ? .71 : .37)
    shadow(x, y, z, size, size)
  }
  function shrub(x, z, radius, y = .12, accessory = 0, perimeter=false) {
    const raised=y>.24
    const scale=rand(.84,1.03)
    const key = !raised ? 'shrub' : radius < .25 ? 'shrub herb' : 'shrub pot'
    add(key,x,y,z,radius,radius*scale,radius,rand(0,TAU),pick(perimeter?olives:greens),accessory)
    shadow(x, y, z, radius * 2.4, radius * 2.4)
  }
  function hedge(x, z, width, depth, height = .85, y = .12, perimeter=false) {
    const nx = Math.ceil(width / .93)
    const nz = Math.ceil(depth / .93)
    const dx = width / nx
    const dz = depth / nz
    const green = perimeter ? pick([0x68734d,0x65704d,0x707d54]) : pick([0x61774c,0x586f4c,0x69835c])
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        const cx = x - width / 2 + (i + .5) * dx
        const cz = z - depth / 2 + (j + .5) * dz
        const turn=(i+j*3)%4
        add('hedge',cx,y,cz,turn%2?dz:dx,height*rand(.96,1.04),turn%2?dx:dz,turn*Math.PI/2,tint(green,rand(.94,1.07)))
        shadow(cx, y, cz, dx * 2.2, dz * 2.2)
      }
    }
  }
  function bed(x, z, width, depth, y = .12) {
    const nx = Math.max(1, Math.round(width / .45))
    const nz = Math.max(1, Math.round(depth / .45))
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        const cx = x + width * ((i + rand(.31, .69)) / nx - .5)
        const cz = z + depth * ((j + rand(.31, .69)) / nz - .5)
        const s = rand(.78, 1.23)
        add(rand() < .32 ? 'agave' : 'grass', cx, y, cz, s, rand(.71, 1.28), s, rand(0, TAU))
        shadow(cx, y, cz, .78, .78)
      }
    }
  }

  function instances(name, variants, material, items,sector) {
    const levels=variants.map(prototypeGeometry)
    const mesh = new THREE.InstancedMesh(levels[0], material, items.length)
    mesh.name = name
    mesh.userData.plants = items.map(item => item.plantId)
    const transform = new THREE.Object3D()
    items.forEach(({ x, y, z, width, height, depth, angle, color }, index) => {
      transform.position.set(x, y, z)
      transform.scale.set(width, height, depth)
      transform.rotation.y = angle
      transform.updateMatrix()
      mesh.setMatrixAt(index, transform.matrix)
      if (material === leafMaterial) mesh.setColorAt(index, new THREE.Color(color))
    })
    mesh.castShadow = mesh.receiveShadow = material !== shadeMaterial
    mesh.raycast = () => {}
    if(detail){
      // Use one height for all parts of a plant. Ground cover and pots
      // benefit from detail much sooner than a large tree silhouette.
      const small=/^(grass|agave|hedge|shrub)/.test(name)
      const span=items.reduce((max,item)=>Math.max(max,item.height),0)
      detail.register(mesh,sector,levels.length>1?levels:null,small?126:285,small?42:84,span)
    }
    group.add(mesh)
  }

  function finish() {
    for (const [key, items] of batches) {
      // A sector per small specimen would cost more draws than it can
      // save. Batch sparse ornamentals by wing and keep all AO in one draw.
      const cells=detail ? sectors(items,({x,z})=>{
        if(key==='shadow')return 'base'
        if((items.length<=12&&key!=='palm')||key==='shrub')return x<0?'west':'east'
        return sectorAt(x,z)
      }) : new Map([['interior',items]])
      if(key==='shadow'){
        const plane=new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2)
        for(const [sector,batch] of cells)instances(key,[plane],shadeMaterial,batch,sector)
        continue
      }
      const stems=[],leaves=[]
      // Seed replicas before advancing the main stream so another species
      // never changes shape as a side effect of adding detail levels.
      const seeds=detail?[rand,rand.copy(),rand.copy()]:[rand]
      for(const [lod,seed] of seeds.entries()){
        const wood=new Surface(lod,key)
        const foliage=new Surface(lod,key)
        if(/^broad[0-2]$/.test(key))broadleaf(wood,foliage,seed)
        if(key==='column')cypress(wood,foliage,seed)
        if(key==='broad perimeter')perimeterBroadleaf(wood,foliage,randomRange(90404))
        if(key==='column perimeter')cypress(wood,foliage,randomRange(90405),true)
        if(key==='palm')palm(wood,seed)
        if(key==='hedge')hedgeSection(wood,foliage,seed)
        if(key==='shrub')shrubClump(foliage,seed)
        if(key.startsWith('shrub '))potted(wood,foliage,seed,key==='shrub herb')
        if(key==='grass'||key==='agave')groundCover(wood,seed,key==='agave')
        if(wood.positions.length)stems.push(wood.geometry())
        if(foliage.positions.length)leaves.push(foliage.geometry())
      }
      for(const [sector,batch] of cells){
        if(stems.length)instances(key,stems,solidMaterial,batch,sector)
        if(leaves.length)instances(key+' foliage',leaves,leafMaterial,batch,sector)
      }
    }
    return group
  }
  return { tree, shrub, hedge, bed, finish }
}
