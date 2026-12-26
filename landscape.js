import {atmosphere} from './atmosphere.js'
import {finishLandscape} from './mineralField.js'
import {createMovingSUV,createSUVs} from './suv.js'
import {createTraffic} from './traffic.js'
import {createLandDetail,prototypeGeometry,sectorAt,sectors} from './landDetail.js'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {createPlants} from './plants.js'
import {createSiteLighting} from './lighting.js'
import {courtyardProbe,glassLight} from './glazing.js'
import {outdoorFurniture} from './outdoorFurniture.js'
import {houses} from './catalog.js'

function paintedMap(size, draw) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  draw(canvas.getContext('2d'), size)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.anisotropy = 4
  return map
}

function falloff(c, size) {
  const radial = c.createRadialGradient(size/2,size/2,0,size/2,size/2,size/2)
  for (const [at,alpha] of [[0,1],[.18,.72],[.47,.29],[.8,.045],[1,0]])
    radial.addColorStop(at,'rgba(255,255,255,'+alpha+')')
  c.fillStyle=radial
  c.fillRect(0,0,size,size)
}

// Tileable waves for the specular highlights and refracted light on the floor.
function poolMaps() {
  const size = 256
  const tiles = paintedMap(size,(ctx,s)=>{
    ctx.fillStyle = '#83bf9f'
    ctx.fillRect(0,0,s,s)
    for(let x=0;x<s;x+=8) for(let y=0;y<s;y+=8) {
      const tone = Math.sin((x+14)*(y+19)) * 8
      ctx.fillStyle = `rgb(${35+tone},${142+tone},${101+tone})`
      ctx.fillRect(x,y,7.6,7.6)
    }
  })
  const normal = paintedMap(size,(ctx,s)=>{
    const pixels = ctx.createImageData(s,s)
    const bottom = tiles.image.getContext('2d')
    const caustics = bottom.getImageData(0,0,s,s)
    for(let i=0;i<s*s;i++) {
      const u = (i%s)*2*Math.PI/s
      const v = Math.floor(i/s)*2*Math.PI/s
      const a = Math.cos(5*u + 4*v + 2*Math.sin(3*v+u))
      const b = Math.cos(14*v - 3*u + Math.cos(8*u))
      const c = Math.sin(8*u - 11*v + 2*Math.sin(3*u+4*v))
      const d = Math.sin(19*v + 4*u + Math.sin(8*v-9*u))
      pixels.data.set([128+33*a+20*c-7*b,128+35*b-22*c+14*d,242,255],i*4)
      const glint = Math.max(0,1-Math.abs(a+b+.55*c+.21*d)*4)
      for(let channel=0;channel<3;channel++) caustics.data[4*i+channel] += 26*glint + 8*d
    }
    ctx.putImageData(pixels,0,0)
    bottom.putImageData(caustics,0,0)
  })
  normal.colorSpace = T.NoColorSpace
  normal.repeat.set(3.5,1.4)
  tiles.repeat.set(6,2)
  return {normal,tiles}
}

export function createLandscape({dusk,sunBearing}) {
  const detail=createLandDetail()
  const group = new T.Group(), plants = createPlants(detail)
  const {tree,shrub,hedge,bed} = plants
  const boxGeo = new T.BoxGeometry(), postGeo = new T.CylinderGeometry(.5,.5,1,12)
  const planeGeo = new T.PlaneGeometry()
  planeGeo.rotateX(-Math.PI/2)
  const batches = new Map(), transform = new T.Object3D()
  let accessory=0, nextAccessory=0
  const focusOnly=new Set()
  function architectureProp(){
    accessory=++nextAccessory
    focusOnly.add(accessory)
  }
  const asphalt = new T.MeshStandardMaterial({roughness:.85,name:"Asfalto"})
  const stone = new T.MeshStandardMaterial({roughness:.86})
  const roadPaint = new T.MeshStandardMaterial({roughness:.9,name:"Marcação viária"})
  const shadow = paintedMap(128,falloff)
  shadow.wrapS=shadow.wrapT=T.ClampToEdgeWrapping
  const ao = new T.MeshBasicMaterial({map:shadow, color:0x2a1f0d, transparent:true, opacity:.51,depthWrite:false})
  // Only the six footprints under the architecture respond to its height.
  // They share the original instanced contact batch with every other prop.
  const footprints=new Map()
  let contact
  function footprint(name,x,y,z,w,d){
    patch(x,y,z,w,d,ao)
    if(!footprints.has(name))footprints.set(name,[])
    footprints.get(name).push(batches.get(planeGeo).get(ao).length-1)
  }
  function setContact(name,height){
    const weight=1-T.MathUtils.smoothstep(height,0,3.8)
    for(const index of footprints.get(name)){
      if(contact.getX(index)===weight)continue
      contact.setX(index,weight)
      contact.needsUpdate=true
    }
  }
  ao.onBeforeCompile=shader=>{
    shader.vertexShader='attribute float contactWeight; varying float vContact;\n'+
      shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vContact=contactWeight;')
    shader.fragmentShader='varying float vContact;\n'+shader.fragmentShader.replace(
      '#include <alphamap_fragment>','#include <alphamap_fragment>\n diffuseColor.a*=vContact;')
  }
  const lamp = new T.MeshStandardMaterial({color:0xfff7da, emissive:0xffaa52})
  const site=createSiteLighting()
  function batch(geo, mat, color,x,y,z,w,h,d,rot=0,tilt=0) {
    if(!batches.has(geo)) batches.set(geo,new Map())
    const bucket=batches.get(geo)
    if(!bucket.has(mat)) bucket.set(mat,[])
    transform.position.set(x,y,z)
    transform.scale.set(w,h,d)
    transform.rotation.set(tilt,rot,0,'YXZ')
    transform.updateMatrix()
    bucket.get(mat).push([transform.matrix.clone(),new T.Color(color),accessory])
  }
  const box = (x,y,z,w,h,d,color,rot=0,mat=stone)=>batch(boxGeo,mat,color,x,y,z,w,h,d,rot)
  const cylinder = (x,y,z,dia,h,color,mat=stone)=>batch(postGeo,mat,color,x,y,z,dia,h,dia)
  const patch = (x,y,z,w,d,material)=>batch(planeGeo,material,0xffffff,x,y,z,w,1,d)
  // Bevels are in metres, independent of the depth or width of the cushion.
  const profiles = new Map()
  function softBox(x,y,z,w,h,d,radius,color,rot=0,tilt=0) {
    const profile = [w,h,d,radius].join(',')
    if(!profiles.has(profile)) profiles.set(profile,new RoundedBoxGeometry(w,h,d,1,radius))
    batch(profiles.get(profile),stone,color,x,y,z,1,1,1,rot,tilt)
  }
  const paved = (x,z,w,d,y=.145,color=0xd6ccba)=>box(x,y-.055,z,w,.11,d,color)
  const roadway = (x,z,w,d,y=.164)=>box(x,y-.055,z,w,.11,d,0x888781,0,asphalt)
  const dark=0x353a33, ivory=0xefe6d5
  let seed=275
  function rand(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
  const grain = paintedMap(512,(c,s)=>{
    const data=c.createImageData(s,s)
    for(let i=0;i<data.data.length;i+=4) {
      const gray=185+70*rand()
      data.data.set([gray,gray,gray,255],i)
    }
    c.putImageData(data,0,0)
  })
  grain.repeat.set(12,9)
  const grass = new T.MeshStandardMaterial({map:grain,roughness:1})
  seed = 658085355 // Tree heights are independent of the resolution of the texture maps.
  const stages=new URLSearchParams(location.search)
  const showBloom=stages.get('bloom')!=='0',showFog=stages.get('fog')!=='0'
  const haloGeo = new T.PlaneGeometry()
  // Two optical scales on the existing camera-facing light cards. A soft
  // shoulder is visible even on profiles without the full HDR compositor.
  const haze=paintedMap(128,(ctx,n)=>{
    const g=ctx.createRadialGradient(n/2,n/2,0,n/2,n/2,n/2)
    for(const [r,a] of [[0,1],[.045,.87],[.105,.49],[.22,.23],[.4,.117],[.65,.041],[.90,.007],[1,0]])
      g.addColorStop(r,'rgba(255,255,255,'+a+')')
    ctx.fillStyle=g
    ctx.fillRect(0,0,n,n)
  })
  haze.wrapS=haze.wrapT=T.ClampToEdgeWrapping
  const halo=new T.MeshBasicMaterial({map:haze,transparent:true,blending:T.AdditiveBlending,color:0xffac55,depthWrite:false,toneMapped:false})
  // Billboard all small fixtures together instead of submitting a draw per light.
  halo.onBeforeCompile = shader=>{
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>',`
      vec4 mvPosition = modelViewMatrix * instanceMatrix[3];
      mvPosition.xy += transformed.xy * instanceMatrix[0][0];
      gl_Position = projectionMatrix * mvPosition;
    `)
  }
  // An open cone immediately below each real downlight. Taper the light
  // both along its axis and at grazing angles, with depth testing on.
  const coneGeo=new T.CylinderGeometry(.075,.57,1,18,1,true)
  const beam=new T.MeshBasicMaterial({
    color:0xffba6a,transparent:true,blending:T.AdditiveBlending,depthWrite:false,toneMapped:false
  })
  beam.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec2 coneProfile;\n'+shader.vertexShader.replace('#include <project_vertex>',`
      #include <project_vertex>
      coneProfile=vec2(uv.y,dot(normalize(normalMatrix*normal),normalize(-mvPosition.xyz)));
    `)
    shader.fragmentShader='varying vec2 coneProfile;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      diffuseColor.a*=coneProfile.x*coneProfile.x*smoothstep(0.,.86,coneProfile.y);
    `)
  }
  function downlight(x,y,z,left,right) {
    cylinder(x,y-.05,z,.19,.1,dark)
    cylinder(x,y-.12,z,.16,.045,0xffffff,lamp)
    const gate=left!=null
    site.overhead(x,z,gate?1.76:1.55,gate?2.44:1.92,gate ? .90 : .74,left,right)
    batch(coneGeo,beam,0xffffff,x,y-.99,z,1,1.69,1)
    batch(haloGeo,halo,0xffffff,x,y-.15,z,1.92,1.92,1.92)
  }
  function light(x,z,y=.84,r=3,dx=0,dz=0) {
    accessory=++nextAccessory
    cylinder(x,y/2,z,.11,y,dark)
    cylinder(x,y,z,.125,.17,0xffffff,lamp)
    cylinder(x,y+.1,z,.14,.035,dark)
    site.path(x+dx,z+dz,r*.56,r*.56,.57,x,z)
    site.path(x,z,.8,.8,.28)
    patch(x,.181,z,.72,.72,ao)
    batch(haloGeo,halo,0xffffff,x,y,z,2.55,2.55,2.55)
    accessory=0
  }
  const poolX=-13, poolZ=8.3
  const poolWidth=15.8, poolDepth=5.32
  const west=poolX-poolWidth/2, east=poolX+poolWidth/2
  const north=poolZ-poolDepth/2, south=poolZ+poolDepth/2
  function aroundPool(x,z,w,d,y,h,color,mat=stone) {
    const left=x-w/2, right=x+w/2, back=z-d/2, front=z+d/2
    box(x,y,(back+north)/2,w,h,north-back,color,0,mat)
    box(x,y,(front+south)/2,w,h,front-south,color,0,mat)
    box((left+west)/2,y,poolZ,west-left,h,poolDepth,color,0,mat)
    box((right+east)/2,y,poolZ,right-east,h,poolDepth,color,0,mat)
  }
  // Layered plinth, sidewalk and boundary.
  box(0,-.79,0,60.05,.24,44.05,0xb4ad9d)
  aroundPool(0,0,60.28,44.28,-.37,.68,0xe4dccb)
  aroundPool(0,0,60,44,.04,.16,0xaeb687,grass)
  for(const x of [-29.8,29.8]){
    box(x,.5,0,.26,.92,44,0xded5c4)
    box(x,1,0,.31,.08,44,ivory)
  }
  for(const [x,z,w] of [[0,-21.85,60],[-16.5,21.85,27],[16,21.85,28]]){
    box(x,.48,z,w,.87,.25,0xded5c4)
    box(x,.94,z,w,.08,.32,ivory)
  }
  const road = (x,z,w,d)=>{
    paved(x,z,w+.8,d-.02,.155,0xe0d7c5)
    roadway(x,z,w,d)
  }
  // Stop the road and traffic 2 cm inside the lawn to avoid coplanar faces.
  const entranceEdge=21.98, laneStart=-20.4
  const mainX=-.6,mainWidth=4.1
  const rear={x:.5,z:-19.15,width:52.8,depth:3.6}
  const side={x:13.7,z:-.5,width:26.7,depth:3.7}
  const crossing={z:15.78,depth:1.47}
  road(mainX,(laneStart+entranceEdge)/2,mainWidth,entranceEdge-laneStart)
  for(const branch of [rear,side])road(branch.x,branch.z,branch.width,branch.depth)
  roadway(mainX,-19.1,mainWidth,3.1,.171)
  roadway(mainX,side.z,mainWidth,side.depth,.171)

  // Centre an even rhythm of dashes within each approach, leaving the
  // intersections and pedestrian crossing free of overlapping lines.
  function laneDashes(start,end,center,alongZ){
    const count=Math.max(1,Math.round((end-start)/2)),step=(end-start)/count
    const dash=Math.min(.9,step*.5)
    for(let i=0;i<count;i++){
      const at=start+step*(i+.5)
      box(alongZ?center:at,.173,alongZ?at:center,
        alongZ?.08:dash,.006,alongZ?dash:.08,0xd8d1bb,0,roadPaint)
    }
  }
  const clearance=.3
  laneDashes(rear.z+rear.depth/2+clearance,side.z-side.depth/2-clearance,mainX,true)
  laneDashes(side.z+side.depth/2+clearance,crossing.z-crossing.depth/2-clearance,mainX,true)
  laneDashes(crossing.z+crossing.depth/2+clearance,entranceEdge-clearance,mainX,true)
  const left=mainX-mainWidth/2-clearance,right=mainX+mainWidth/2+clearance
  laneDashes(rear.x-rear.width/2+clearance,left,rear.z,false)
  for(const branch of [rear,side]){
    laneDashes(right,branch.x+branch.width/2-clearance,branch.z,false)
  }
  paved(-3.65,1,1.28,41,.16)
  paved(-15,-16.06,21,1.9)
  paved(-15,.97,22,1.35)
  paved(-26,-7.5,1.2,17.8)
  paved(-14.9,-8,20.2,12.15,.175)
  footprint('Torre',-15,.182,-8,32,21)
  footprint('Torre',-14,.17,-.25,28,3.4)
  for(const z of [-11.2,-5.1,-.95]) light(-3.45,z,.84,3.65,-.2)
  for(const z of [-12.2,-7.1,-2]) light(-26.51,z,.77,3.71,.49)
  for(let x=-27.3;x<-3;x+=3.3){
    tree(x,-16.05,3.3+rand()*1.5,'column')
    if(x < -20 || x>-8) bed(x,-15.25,2.8,.86)
  }
  // Shorter western canopies open a line of sight to the plinth and
  // pool steps. The four outside edges use the same light nursery stock.
  for(let z=-19;z<21;z+=4.8){
    const h=3.85+rand()*1.84
    tree(-28.25,z,z>-7&&z<14?h*.73:h,'broad',.12,true)
  }
  for(let z=-16;z<20;z+=3.7)tree(28.65,z,3.45+rand()*1.75,'column',.12,true)
  hedge(-29.15,0,.8,43,.9,.12,true)
  hedge(29.18,0,.76,43,.9,.12,true)
  for(let x=-25;x<28;x+=5.6)tree(x,-21,4.05+rand()*2.1,'broad',.12,true)
  // Keep the body, foliage and ground shadows of a planter in the same
  // occlusion group. Fixed elements such as the decking use ID zero.
  const outdoor=outdoorFurniture(()=>accessory,(x,y,z,w,d)=>patch(x,y,z,w,d,ao),detail)
  function planter(x,z,base,d,h) {
    const soil=outdoor.pot(x,z,base,d,h)
    shrub(x,z,d*.58,soil,accessory)
  }
  for(const id of ['C03','C01','C04','C02']){
    const [x,z]=houses[id]
    paved(x,z,9.75,8.14,.175)
    footprint(id,x,.18,z,14,12.5)
    paved(x+.8,z-4.47,1.52,1,.18,ivory)
    outdoor.deck(x,z+5.3)
    // Warm light below the canopy and the three recessed soffit fixtures.
    // The broad falloff shares the same light map as paths and pergolas.
    site.overhead(x+.8,z-4.6,1.29,1.52,.76)
    for(const dx of [-2.58,0,2.58]){
      site.overhead(x+dx,z+4.8,1.58,1.78,.58)
      site.overhead(x+dx,z+4.8,2.23,2.61,.14)
    }
    for(const dx of [-5.32,5.32]){
      hedge(x+dx,z+2.5,.58,11.5,1.4)
      light(x+dx*.79,z+6.1,.66)
    }
    hedge(x,z+9.1,10.9,.58,1.17)
    tree(x-3.9,z+7.25,3.25+rand()*.84,'broad')
    shrub(x-2.9,z+7.75,.71)
    bed(x+3,z+8.17,3.8,1.15)
    light(x+1.95,z-4.46)
    for(const dz of [6.85,7.5,8.15]) softBox(x+.5,.125,z+dz,1.3,.11,.52,.012,ivory)
    const tableX=x+2.6, tableZ=z+5.08
    accessory=++nextAccessory
    outdoor.table(tableX,tableZ)
    planter(tableX,tableZ,.928,.18,.14)
    accessory=++nextAccessory
    // Leave room for the projecting timber brise and the upper leaves.
    planter(x-3.45,z+5.04,.18,.58,.52)
    accessory=++nextAccessory
    planter(x-2.92,z+5.18,.18,.37,.34)
    accessory=0
  }
  for(const z of [-13,6]){
    paved(15,z+2,1.3,13.4,.16)
    for(const dx of [13.85,16.15]){
      for(let i=-3;i<9;i+=4) tree(dx,z+i,4.1+rand(),'column')
    }
  }
  for(let x=4;x<29;x+=4.8){
    tree(x===4?5.07:x,19.3,(x===4?2.75:3.45)+rand()*1.2,'broad',.12,true)
    bed(x,20.5,4,1.6)
    light(x,17.9,.84,3.9,0,-.56)
  }
  paved(15.2,16.8,26.1,1.6)
  hedge(16,21,26,.84,.9,.12,true)
  // Keep the submerged steps, mosaic floor and limestone rim on separate levels.
  aroundPool(-13.3,8.35,20,10.7,.108,.11,0xe2d4b9)
  for(let i=0;i<25;i++) {
    const x=-22.9+i*.81
    if(x<west || x>east) box(x,.165,8.35,.014,.005,10.7,0xb9ac96)
    else {
      box(x,.165,4.32,.014,.005,2.64,0xb9ac96)
      box(x,.165,12.33,.014,.005,2.74,0xb9ac96)
    }
  }
  for(let i=0;i<13;i++) {
    const z=3.26+i*.81
    if(z<north || z>south) box(-13.3,.165,z,20,.005,.014,0xb9ac96)
    else {
      box(-22.1,.165,z,2.4,.005,.014,0xb9ac96)
      box(-4.2,.165,z,1.8,.005,.014,0xb9ac96)
    }
  }
  const {normal,tiles} = poolMaps()
  const mosaic = new T.MeshStandardMaterial({map:tiles,roughness:.66,emissive:0x227453,emissiveMap:tiles})
  const water = new T.MeshPhysicalMaterial({
    color:0x51bba4, transparent:true, opacity:.33, depthWrite:false, normalMap:normal,
    normalScale:new T.Vector2(.26,.24), roughness:.16, ior:1.33,
    clearcoat:.56, clearcoatNormalMap:normal, clearcoatNormalScale:new T.Vector2(.26,.24),
    clearcoatRoughness:.12, envMapIntensity:1.4, emissive:0x18816c,
  })
  const surface = new T.Mesh(new T.PlaneGeometry(poolWidth,poolDepth),water)
  surface.name='Espelho de água'
  surface.rotation.x=-Math.PI/2
  surface.position.set(poolX,.136,poolZ)
  surface.receiveShadow=true
  surface.renderOrder=1
  detail.register(surface,'west-south')
  group.add(surface)
  // Advance the ripple field only on frames already requested by the viewer.
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    let last=0
    surface.onBeforeRender=()=>{
      const now=performance.now(), dt=Math.min(.07,(now-last)/1000)
      last=now
      normal.offset.x=(normal.offset.x+dt*.018)%1
      normal.offset.y=(normal.offset.y+dt*.035)%1
    }
  }
  const lens = new T.MeshStandardMaterial({color:0xbbded6,emissive:0x8af1d7})
  box(poolX,-.62,poolZ,poolWidth,.095,poolDepth,0xffffff,0,mosaic)
  for(const sign of [-1,1]) {
    const z=poolZ+sign*poolDepth/2
    const x=poolX+sign*poolWidth/2
    site.contact(poolX,z+sign*.13,poolWidth+.4,.27,.23,.29)
    site.contact(x+sign*.14,poolZ,.27,poolDepth+.33,.23,.29)
    box(poolX,-.20,z,.02+poolWidth,.76,.045,0x5da485)
    box(x,-.20,poolZ,.045,.76,poolDepth,0x5da485)
    for(let i=0;i<20;i++) box(west+(i+.5)*poolWidth/20,.187,z+sign*.135,.784,.068,.32,ivory)
    for(let i=0;i<8;i++) box(x+sign*.145,.187,north-.29+(i+.5)*.7375,.316,.068,.73,ivory)
    for(const dx of [-4.8,-1.6,1.6,4.8]) {
      box(poolX+dx,-.058,z-sign*.034,.185,.08,.032,0xffffff,0,lens)
      site.underwater(poolX+dx,z-sign*.92,1.93,2.39,.84)
      site.underwater(poolX+dx,z-sign*.38,.69,.96,.45)
    }
  }
  for(let i=0;i<3;i++) {
    const x=west+.29+i*.54
    box(x,-.296-i*.09,poolZ,.54,.66-i*.18,poolDepth-.044,[0x9ed1b0,0x7bc29c,0x5fb28b][i])
    box(x+.249,.037-i*.18,poolZ,.04,.012,poolDepth-.047,0xc5e1ce)
  }
  for(let i=0;i<7;i++){
    const x=-19.6+i*2.13
    for(const z of [4.15,12.4]){
      accessory=++nextAccessory
      outdoor.lounger(x,z,z<poolZ?-1:1,z<poolZ?i:i+2)
      accessory=0
    }
  }
  // Keep shade over the end pairs of loungers; leave the long coping
  // and the centre bays of the ground floor visible from the home orbit.
  for(const [x,z] of [[-18.54,4.14],[-7.88,4.14],[-7.88,13.04]]){
    accessory=++nextAccessory
    outdoor.parasol(x,z)
    accessory=0
  }
  for(const x of [-22.4,-4.75]){
    for(const z of [3,8,13.2]){
      const h=4.38+rand()*1.46
      tree(x,z,h*(x===-22.4 ? .84 : 1),'palm')
      shrub(x,z,.52)
      site.contact(x,z,.32,.32,.7,.45)
      site.blocker(x,z,.235,.74)
      light(x+.55,z,.72,3.94,x<poolX?.12:-.18)
    }
  }
  for(const x of [-20,-15,-10,-6]) {
    bed(x,2.31,3.65,1.15)
    light(x,2.51,.84,3.55,0,.54)
  }
  // A pergola and public square alongside the southern garden.
  paved(-11.4,16.9,15.5,4.15,.16)
  paved(-23.95,10.35,1.36,18.1)
  paved(-21.21,17,4.12,1.46)
  // Recessed joints and a narrow border tie the garden path to the
  // square. They use the common instanced stone batch, as do the curbs.
  const joint=0xb5ab96, curb=0xc6bda7
  for(let i=1;i<20;i++)box(-23.95,.146,1.3+.905*i,1.23,.004,.012,joint)
  for(let i=1;i<5;i++)box(-23.27+i*.824,.146,17,.012,.004,1.43,joint)
  for(const x of [-24.59,-23.31]){
    if(x===-24.59)box(x,.153,10.35,.08,.019,18.1,curb)
    else{
      box(x,.153,8.785,.08,.019,14.97,curb)
      box(x,.153,18.565,.08,.019,1.67,curb)
    }
  }
  for(let i=1;i<15;i++)box(-19.15+i*15.5/15,.161,16.9,.012,.004,4.12,joint)
  for(let i=1;i<4;i++)box(-11.4,.162,14.825+i*4.15/4,15.48,.004,.012,joint)
  for(const z of [14.86,18.94])box(-11.4,.166,z,15.5,.018,.067,curb)
  site.contact(-24.76,10.35,.18,18.1,.31,.27)
  site.contact(-11.4,19.06,15.5,.12,.24,.19)
  for(const x of [-17.8,-14,-10.2]) for(const z of [15.4,18.57]){
    site.contact(x,z,.22,.22,.4,.59)
    site.blocker(x,z,.127)
    light(x-.28,z,1.05,3.58,0,z>17?-.4:.4)
  }
  architectureProp()
  outdoor.pergola()
  for(const i of [5,11,16]) downlight(-18.12+i*.388,3.17,17)
  accessory=0
  for(const x of [-16,-12,-7]){
    for(const z of [16,18]){
      accessory=++nextAccessory
      outdoor.bench(x,z)
      accessory=0
    }
  }
  for(const z of [15.36,18.42])light(-5.42,z,.82,3.64,-.62,z>17?-.38:.38)
  // Keep a low foreground across the pergola and a clear gap at the
  // gate. Concentrate the larger crowns on the corners of the site.
  for(const [x,h] of [[-26,4.36],[-22,3.89],[-18.9,2.39],[-13.6,1.86],[-8.5,2.55]]) {
    tree(x,20.09,h+rand()*.68,'broad',.12,true)
    shrub(x+1.2,20.03,.71,.12,0,true)
    bed(x,20.56,3.7,.94)
  }
  for(const z of [2.25,6.3,10.15,14.1,17.86]){
    tree(-25.85,z,2.85+rand()*1.14,'broad',.12,true)
    shrub(-26.5,z+.8,.81,.12,0,true)
    shrub(-25.9,z-1,.65,.12,0,true)
    site.blocker(-25.85,z,.18,.66)
    light(-24.65,z,.82,4.2,.48)
  }
  hedge(-17.24,21.17,22.64,.65,.78,.12,true)
  for(const z of [2.8,6.2,11.2,15.6,18.5]){
    // Set the palm crowns clear of the C01 stairwell. Offset the three
    // bollards so each light, contact patch and trunk keeps its own base.
    light(1.85,z+(z<15?.45:0),1,4.15,-.48)
    if (z<15){
      tree(1.78,z,3.3+rand()*.14,'palm')
      site.blocker(1.78,z,.175,.75)
    }
  }
  // Illuminate the turn from the crossing into the square.
  light(-3.48,17.66,.81,4.38,-.3,-.48)
  light(-3.5,14.63,.81,3.88,-.12,.38)
  // Gatehouse, canopy, booms and pedestrian crossing.
  const glass=new T.MeshStandardMaterial({
    roughness:.18,metalness:.28,envMapIntensity:1.38,emissive:0xffbf80,emissiveMap:paintedMap(128,(ctx,s)=>{
      const fade=ctx.createLinearGradient(0,0,0,s)
      for(const [t,c] of [[0,'#989898'],[.25,'#eeeeee'],[.63,'#bcbcbc'],[1,'#4b4b4b']])fade.addColorStop(t,c)
      ctx.fillStyle=fade
      ctx.fillRect(0,0,s,s)
    })
  })
  // The entrance uses the same reflection atlas as the houses. Reflect
  // the treeline at the horizon and retain the warm room behind the pane.
  glass.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{uCourtyard:courtyardProbe,uDusk:dusk,uSunBearing:sunBearing})
    shader.fragmentShader=glassLight+'uniform sampler2D uCourtyard; uniform float uDusk;\n'+
      shader.fragmentShader.replace('#include <opaque_fragment>',`
        vec3 eye=inverseTransformDirection(normalize(vViewPosition),viewMatrix);
        vec3 n=inverseTransformDirection(normal,viewMatrix);
        vec3 r=reflect(-eye,n);
        vec2 coord=vec2(atan(r.x,r.z)*.159155,asin(clamp(r.y,-1.,1.))*.31831)+.5;
        vec3 trees=textureLod(uCourtyard,(clamp(coord,.008,.992)+vec2(0.,1.))*.5,2.1).rgb;
        trees*=mix(vec3(.53,.60,.68),vec3(.028,.044,.072),uDusk);
        trees*=mix(vec3(1.),vec3(1.84,1.02,.62),glassGlint(n,r));
        outgoingLight=mix(outgoingLight,trees,(.29+.48*glassFresnel(eye,n))*(1.-.68*uDusk));
        #include <opaque_fragment>
      `)
  }
  architectureProp()
  // Continuous header up to the canopy, with a shadow gap and a timber
  // screen. Keep the glass and the entrance on the same accessory.
  box(-4.17,1.236,20.1,2.47,2.212,2.6,0xb8ac97)
  box(-4.17,2.672,20.1,2.47,.666,2.6,0x5e5344)
  softBox(-4.17,1.137,20.1,2.61,.075,2.72,.012,ivory)
  const timber=[0x996d4b,0xa67b54,0x986f50,0xaf835e]
  for(const side of [-1,1]){
    for(let i=0;i<19;i++){
      box(-5.34+i*.13,2.666,20.1+side*1.342,.078,.562,.088,timber[i%4])
      box(-4.17+side*1.277,2.666,18.876+i*.136,.088,.562,.078,timber[(i+1)%4])
    }
  }
  box(-4.17,1.77,20.1,2.51,1.14,2.62,0x576469,0,glass)
  for(const side of [-1,1]){
    box(-4.17,1.77+side*.57,20.1,2.55,.048,2.67,dark)
    for(const offset of [-1.22,0,1.22]){
      box(-4.17+offset,1.77,20.1+side*1.3,.067,1.14,.074,dark)
      box(-4.17+side*1.246,1.77,20.1+offset,.06,1.14,.054,dark)
    }
  }
  site.contact(-4.17,20.1,2.43,2.59,.54,.53)
  site.contact(2.52,20.11,.31,2.55,.42,.44)
  site.blocker(-2.58,20,.188)
  site.blocker(1.4,20,.067)
  site.blocker(2.52,18.98,.18)
  softBox(-1.42,3.18,20.17,8.9,.35,3.1,.023,ivory)
  box(-1.42,3.343,20.17,8.79,.05,3.036,0x918572)
  box(-1.42,3.38,20.17,8.7,.09,2.99,0xaaa494)
  // Stop the wash at the guardhouse and the face of the support column.
  for(const x of [-2.04,-.15,1.62]) downlight(x,3.005,21.21,-2.96,2.4)
  box(2.52,1.55,20.11,.32,3,2.55,0xbbac92)
  for(const z of [19.26,20.11,20.96]) for(const y of [.6,1.56,2.52])
    box(2.36,y,z,.043,.95,.836,y===1.56 ? 0xc2b39e : 0xbeb098)
  // A grounded pivot, stop and small reflectors on the entrance barrier.
  softBox(-2.58,.67,20,.33,1.01,.342,.023,dark)
  box(-2.58,.218,20,.404,.094,.41,0x635e55)
  box(-2.58,1.125,20,.346,.045,.35,0xb09b72)
  box(1.4,.51,20,.072,.702,.09,dark)
  box(1.4,.864,20,.125,.044,.125,dark)
  const gate=new T.Group(),gateTip=new T.Group()
  gate.name='Cancela da portaria'
  gate.position.set(-2.58,.92,20)
  gateTip.position.x=2.06
  gate.add(gateTip)
  const gatePaint=new T.MeshStandardMaterial({color:0xe2d8c1,roughness:.72})
  const stripePaint=new T.MeshStandardMaterial({color:0x856147,roughness:.72})
  for(const part of [gate,gateTip]){
    const arm=new T.Mesh(boxGeo,gatePaint)
    arm.position.x=1.03
    arm.scale.set(2.06,.09,.092)
    part.add(arm)
    for(const x of [.44,1.22]){
      const stripe=new T.Mesh(boxGeo,stripePaint)
      stripe.position.x=x
      stripe.scale.set(.236,.096,.097)
      part.add(stripe)
    }
  }
  group.add(gate)
  accessory=0
  for(let i=0;i<7;i++) box(-2.3+i*.562,.18,crossing.z,.34,.02,crossing.depth,ivory)
  const vehicles=createSUVs([
    {id:++nextAccessory,x:16,z:-.5,color:0x434941,angle:Math.PI/2},
    {id:++nextAccessory,x:-13,z:-19.26,color:0xc4c6c2,angle:Math.PI/2},
  ],(id,x,z,w,d)=>{
    accessory=id
    patch(x,.182,z,w,d,ao)
    if(w<1)patch(x,.183,z,1.16,1.16,ao)
    else patch(x,.183,z,w*.95,d*.96,ao)
    accessory=0
  },detail)
  group.add(vehicles.mesh)
  const moving=createMovingSUV()
  // The static visibility pass reserves the full driving corridor.
  const trafficBounds=new T.Box3(new T.Vector3(-7,0,-22),new T.Vector3(6,3,entranceEdge))
  moving.mesh.boundingBox=trafficBounds
  const shadowLength=5.44
  const shadowPlane=planeGeo.clone().scale(2.65,1,shadowLength)
  shadowPlane.boundingBox=trafficBounds.clone()
  // One footprint for the chassis and the four tyre patches. It follows
  // the moving mesh without invalidating the 4096px solar map every frame.
  const underbody=paintedMap(128,(c,n)=>{
    c.fillStyle='#fff'
    c.filter='blur(6px)'
    c.globalAlpha=.76
    c.fillRect(21,14,86,100)
    c.globalAlpha=1
    for(const dx of [-.817,.817])for(const dz of [-1.42,1.42]){
      const x=n*(.5+dx/2.65),y=n*(.5+dz/shadowLength)
      c.filter='blur(3px)'
      c.fillRect(x-9,y-7,18,14)
      c.filter='blur(1px)'
      c.fillRect(x-6,y-3,12,6)
    }
  })
  underbody.wrapS=underbody.wrapT=T.ClampToEdgeWrapping
  const movingShadow=new T.Mesh(shadowPlane,new T.MeshBasicMaterial({map:underbody,color:0x100e0c,
    opacity:0,transparent:true,depthWrite:false}))
  movingShadow.visible=movingShadow.frustumCulled=false
  group.add(movingShadow,moving.mesh)
  const traffic=createTraffic((x,z,angle,opacity,color)=>{
    moving.move(x,z,angle,opacity,color)
    movingShadow.position.set(x,.18,z)
    movingShadow.rotation.y=angle
    movingShadow.visible=moving.mesh.visible
    movingShadow.material.opacity=.91*opacity
  },open=>{
    gate.rotation.z=open*1.44
    gateTip.rotation.z=-gate.rotation.z
  },entranceEdge-shadowLength/2)
  // Repeated simple primitives stay instanced. Small static furniture
  // profiles share one vertex-colour buffer and a single shadow pass.
  const fixtures=[]
  const posts=[postGeo,new T.CylinderGeometry(.5,.5,1,8),new T.CylinderGeometry(.5,.5,1,5)]
  const nightOnly=[]
  function terrainSector([matrix]){
    const m=matrix.elements
    if(Math.max(Math.abs(m[0]),Math.abs(m[10]))>=18)return 'base'
    return sectorAt(m[12],m[14])
  }
  for (const [geo, byMat] of batches) for(const [mat,items] of byMat) {
    if(mat===stone&&geo!==boxGeo&&geo!==postGeo){
      for(const [matrix,tint,id] of items){
        const part=geo.index?geo.toNonIndexed():geo.clone()
        part.deleteAttribute('uv')
        const color=new Uint8Array(part.attributes.position.count*3)
        for(let i=0;i<color.length;i+=3){
          color[i]=Math.round(tint.r*255)
          color[i+1]=Math.round(tint.g*255)
          color[i+2]=Math.round(tint.b*255)
        }
        part.setAttribute('color',new T.BufferAttribute(color,3,true))
        part.setAttribute('accessory',new T.BufferAttribute(new Float32Array(part.attributes.position.count).fill(id),1))
        fixtures.push(part.applyMatrix4(matrix))
      }
      continue
    }
    // Keep the indexed footprint buffer and the few continuous surfaces
    // intact. Subdivide expensive repeated bollards and architectural trim.
    const split=geo===postGeo||mat===stone
    const regions=split?sectors(items,item=>geo===boxGeo&&item[0].elements[14]<1?'base':terrainSector(item)):new Map([[mat===lens||mat===mosaic?'west-south':'base',items]])
    for(const [sector,cell] of regions){
      const levels=(geo===postGeo?posts:[geo]).map(prototypeGeometry)
      const mesh=new T.InstancedMesh(levels[0],mat,cell.length)
      if(mat===ao){
        contact=new T.InstancedBufferAttribute(new Float32Array(cell.length).fill(1),1)
        mesh.geometry.setAttribute('contactWeight',contact)
      }
      mesh.userData.accessories=cell.map(([, ,id])=>id)
      cell.forEach(([matrix,color],i)=>{mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,color)})
      mesh.receiveShadow=geo!==planeGeo && geo!==haloGeo && geo!==coneGeo
      mesh.castShadow=mesh.receiveShadow && mat!==lamp && mat!==lens && mat!==mosaic && mat!==glass && mat!==roadPaint
      if(geo===haloGeo)mesh.renderOrder=2
      if(geo===haloGeo||geo===coneGeo)nightOnly.push(mesh)
      detail.register(mesh,sector,geo===postGeo?levels:null,110,42,.84)
      group.add(mesh)
    }
  }
  const material=stone.clone()
  material.vertexColors=true
  const furniture=new T.Mesh(mergeGeometries(fixtures),material)
  furniture.name='Mobiliário exterior'
  furniture.castShadow=furniture.receiveShadow=true
  const garden=plants.finish()
  const furnishings=outdoor.finish()
  detail.register(furniture,'base')
  group.add(furniture,...furnishings.meshes,garden)
  const receivers=new Set([asphalt,roadPaint,stone,grass,material,mosaic,furnishings.material,vehicles.mesh.material,moving.mesh.material,gatePaint,stripePaint])
  garden.traverse(mesh=>{
    if(mesh.isMesh&&!mesh.material.transparent)receivers.add(mesh.material)
  })
  site.bake()
  receivers.forEach(site.apply)
  const {roadReflection,configure}=finishLandscape(dusk,stone,grass,asphalt,roadPaint,water)
  function prepare(camera,height,quality,view,renderer,visible){
    configure(quality)
    return detail.prepare(camera,height,quality,view,renderer,visible)
  }
  return {group,surface,water,asphalt,volumeMap:site.volumeMap,roadReflection,focusOnly,setContact,traffic,prepare,update(night) {
    const pathLights=T.MathUtils.smoothstep(night,.06,.81)
    // Real fixtures stay lit when the user turns off mist or bloom.
    // The downlight belongs to the air, the lens glow to the emitter.
    const fog=showFog?atmosphere.density*.01:0
    const glow=showBloom?atmosphere.glow*.01:0
    halo.opacity=pathLights*glow*(.40+.16*fog)
    beam.opacity=pathLights*.185*Math.sqrt(fog)*atmosphere.rays*.01
    for(const fixture of nightOnly)fixture.visible=fixture.material.opacity>0
    site.update(pathLights)
    vehicles.update(pathLights)
    moving.update(pathLights)
    glass.emissiveIntensity=pathLights*.35
    lamp.emissiveIntensity=pathLights*2.65
    const illuminated=T.MathUtils.smoothstep(night,.14,.93)
    lens.emissiveIntensity=illuminated*2
    mosaic.emissiveIntensity=.05+illuminated*.18
    water.emissiveIntensity=.03+illuminated*.145
  }}
}
