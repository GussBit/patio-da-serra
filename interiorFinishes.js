import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Metres per repeat. Wood fibres run along V. All maps are periodic and shared
// by both apartments and the house, independent of object size.
const samples = { oak:[.84,2.4], planks:[1.68,2.4], stone:[1.3,1.3], linen:[.24,.24] }
const profiles = new Map()
const tinted = new WeakMap()
let shared

export function materialSamples(scale=1) {
  if (shared && scale===1) return shared
  const resolution=scale===1 && typeof window !== "undefined" ? .25 : scale
  let seed = 7925
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  const lattice = Float32Array.from({length:256*256},()=>random()-.5)
  function noise(u,v,w,h) {
    const x=u*w, y=v*h, ix=Math.floor(x), iy=Math.floor(y)
    const tx=x-ix, ty=y-iy, s=tx*tx*(3-2*tx), t=ty*ty*(3-2*ty)
    const a=ix&(w-1), b=(ix+1)&(w-1), c=(iy&(h-1))*256, d=((iy+1)&(h-1))*256
    return (lattice[c+a]*(1-s)+lattice[c+b]*s)*(1-t) + (lattice[d+a]*(1-s)+lattice[d+b]*s)*t
  }
  function texture(pixels,size,albedo=false) {
    const tex = new THREE.DataTexture(pixels,size,size)
    if (albedo) tex.colorSpace=THREE.SRGBColorSpace
    tex.wrapS=tex.wrapT=THREE.RepeatWrapping
    tex.minFilter=THREE.LinearMipMapLinearFilter
    tex.magFilter=THREE.LinearFilter
    tex.generateMipmaps=true
    tex.anisotropy=4
    tex.needsUpdate=true
    return tex
  }
  // One linear texture holds both height (red) and roughness (green).
  function sample(size,r,g,b,bumpScale,paint) {
    size = Math.max(1,Math.round(size*resolution))
    const base=new Uint8ClampedArray(size*size*4)
    const relief=new Uint8ClampedArray(base.length)
    let i=0
    function pixel(tone,height,roughness) {
      base[i]=r+tone
      base[i+1]=g+tone
      base[i+2]=b+tone
      relief[i]=height
      relief[i+1]=roughness
      base[i+3]=relief[i+3]=255
      i+=4
    }
    for(let y=0;y<size;y++) for(let x=0;x<size;x++) paint(x/size,y/size,pixel,x,y)
    const packed=texture(new Uint8Array(relief.buffer),size)
    return new THREE.MeshStandardMaterial({vertexColors:true,map:texture(new Uint8Array(base.buffer),size,true),
      bumpMap:packed,bumpScale,roughnessMap:packed,roughness:1})
  }
  function grain(u,v,pixel,tone=0,joint=0) {
    const bend=u+.028*noise(u,v,8,2)+.007*noise(u,v,32,4)
    const rings=Math.sin((bend*67+noise(bend,v,16,4))*Math.PI*2)
    const fibre=noise(bend,v,256,16), grain=noise(bend,v,32,4)
    const pores=Math.max(0,.15+fibre)*Math.max(0,rings)
    const light=grain*31+rings*5+fibre*14-pores*22+(random()-.5)*9
    pixel(light+tone-joint*44,152+light*1.5-55*pores-joint*94,139-light*1.5+50*pores+joint*64)
  }
  const oak=sample(512,205,168,127,.0017,(u,v,pixel)=>grain(u,v,pixel))
  const planks=sample(512,202,163,124,.0024,(u,v,pixel)=>{
    const board=Math.floor(u*8), across=u*8-board
    const along=(v+board*.384)%1
    const joint=Math.min(across*64,along*512)<1 ? 1 : 0
    grain(across*.25+board*.313,along,pixel,Math.sin(board*4)*8,joint)
  })
  const stone=sample(512,222,213,198,.0021,(u,v,pixel)=>{
    const drift=noise(u,v,4,4), y=v+.075*drift+.017*noise(u,v,16,8)
    const sediment=noise(u,y,8,64), grit=noise(u,y,128,256)
    const vein=Math.max(0,.08-Math.abs(noise(u,y,8,16)+grit*.11))*212
    const pores=Math.max(0,grit+.37*random()-.55)
    const flecks=random()-.5
    pixel(drift*24+sediment*18+flecks*15-vein-pores*174,
      168+sediment*28+flecks*14-pores*420,112+sediment*46+pores*350)
  })
  const linen=sample(256,226,217,204,.00068,(u,v,pixel,x,y)=>{
    // Alternate the threads passing over each other at each crossing.
    const over=((x>>2)+(y>>2))%2
    const warp=Math.cos((x+.5)*Math.PI*.5), weft=Math.cos((y+.5)*Math.PI*.5)
    const thread=over ? weft+warp*.27 : warp+weft*.27
    const fibre=(random()-.5)*24+noise(u,v,32,4)*14+noise(u,v,4,32)*14
    pixel(thread*16+fibre,132+thread*83+fibre,220-thread*22)
  })
  const result={oak,planks,stone,linen}
  if (scale===1) shared=result
  return result
}

// The bevel profile uses final physical dimensions. Only rigid transforms
// are applied afterwards, even on the longest shelves and the thinnest tops.
function roundTop(diameter,height,radius) {
  const r=diameter/2, h=height/2, points=[]
  const bevelSteps=diameter>.5 ? 3 : 1
  const angles=[]
  for(const side of [-1,1]) {
    for(let i=0;i<=bevelSteps;i++) {
      const angle=(side<0?i-bevelSteps:i)*Math.PI/(2*bevelSteps)
      angles.push(angle)
      points.push(new THREE.Vector2(r-radius+Math.cos(angle)*radius,
        side*(h-radius)+Math.sin(angle)*radius))
    }
  }
  const count=diameter>.45 ? 40 : 24
  const edge=new THREE.LatheGeometry(points,count)
  const {normal,position,uv}=edge.attributes
  for(let i=0;i<position.count;i++) {
    const a=Math.floor(i/points.length)*2*Math.PI/count
    const beta=angles[i%points.length]
    normal.setXYZ(i,Math.sin(a)*Math.cos(beta),Math.sin(beta),Math.cos(a)*Math.cos(beta))
    uv.setXY(i,a*r,position.getY(i))
  }
  const caps=[-1,1].map(side=>{
    const face=new THREE.CircleGeometry(r-radius,count).rotateX(-side*Math.PI/2).translate(0,h*side,0)
    const {position,uv}=face.attributes
    for(let i=0;i<position.count;i++) uv.setXY(i,position.getX(i),position.getZ(i))
    return face
  })
  return mergeGeometries([edge,...caps]).toNonIndexed()
}

function metricBox(w,h,d,radius,segments,floor) {
  const shape=radius ? new RoundedBoxGeometry(w,h,d,segments,radius) : new THREE.BoxGeometry(w,h,d).toNonIndexed()
  const uv=shape.attributes.uv
  for(let i=0;i<uv.count;i++) {
    const axis=Math.floor(i*3/uv.count)
    const width=axis===0 ? d : w, height=axis===1 ? d : h
    const u=(uv.getX(i)-.5)*width, v=(uv.getY(i)-.5)*height
    // Align long grain with joinery, vertical on cabinet fronts.
    if(width>height && !floor) uv.setXY(i,v,u)
    else uv.setXY(i,u,v)
  }
  return shape
}

function profile(shape,material,w,h,d,lod) {
  const shortest=Math.min(w,h,d)
  const soft=shape==='soft'
  const edge=soft ? .108 : material==='stone' ? .008 : material==='oak' ? .006 : .004
  const radius=(lod===2 || (lod===1 && !soft) || material==='planks' || shortest<.009 || h<.01) ? 0 : Math.min(shortest*(soft ? .39 : .19),edge)
  const segments=soft && !lod ? 2 : 1
  const floor=material==='planks'
  const key=[shape,w,h,d,radius,segments,floor,lod].join('/')
  if (!profiles.has(key)) {
    const geometry=shape!=='disc' ? metricBox(w,h,d,radius,segments,floor)
      : !lod ? roundTop(w,h,radius)
      : new THREE.CylinderGeometry(w/2,w/2,h,lod===1 ? 16 : 8).toNonIndexed()
    profiles.set(key,geometry)
  }
  return profiles.get(key)
}

export function furnitureBatch(parent,materials,lod=0) {
  const groups=new Map()
  function add(shape,material,color,matrix,w,h,d) {
    const part=profile(shape,material,w,h,d,lod).clone()
    const {uv}=part.attributes
    const scale=samples[material]
    const x=matrix.elements[12], y=matrix.elements[13], z=matrix.elements[14]
    const variation=Math.sin(x*4.1+z*2.43+y*2.91)
    if(scale) {
      const floor=material==='planks'
      const u=floor ? x/scale[0] : variation*.47
      const v=floor ? -z/scale[1] : Math.sin(y*3+x*1.39+z*3.2)*.45
      for(let i=0;i<uv.count;i++) uv.setXY(i,uv.getX(i)/scale[0]+u,uv.getY(i)/scale[1]+v)
    }
    const tint=new THREE.Color(color)
    if (material==='oak') tint.multiplyScalar(1+.042*variation)
    const colors=new Float32Array(uv.count*3)
    for(let i=0;i<colors.length;i+=3) tint.toArray(colors,i)
    part.setAttribute('color',new THREE.BufferAttribute(colors,3))
    if (!groups.has(material)) groups.set(material,[])
    groups.get(material).push(part.applyMatrix4(matrix))
  }
  function flush() {
    for(const [key,pieces] of groups) {
      const original=materials[key]
      if(!tinted.has(original) && !original.vertexColors) {
        const material=original.clone()
        material.vertexColors=true
        tinted.set(original,material)
      }
      const mesh=new THREE.Mesh(mergeGeometries(pieces),tinted.get(original) || original)
      mesh.receiveShadow=mesh.castShadow=true
      parent.add(mesh)
    }
    groups.clear()
  }
  return {add,flush}
}
