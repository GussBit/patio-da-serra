import * as T from 'three'
import {weather} from './weather.js'

const palette = [
  // Hour, upper sky, sun, fill, bounce, sun/fill powers, elevation, IBL, horizon.
  [6, 0xd4cbc6,0xffae68,0xf0dfd5,0xbdaea7,1.76,1.59,9,.166,0xf7dfc6],
  [9, 0xe9e9e4,0xffecd1,0xedf4ff,0xc9c1b4,3.28,1.54,35,.224,0xf6f3ec],
  [12,0xf0f2ef,0xfff5e8,0xf0f6ff,0xd6d7d2,2.92,1.89,71,.235,0xf9f6ed],
  [15,0xe9e8e3,0xffe7c5,0xfbf6ef,0xd8cfc0,2.82,1.77,44,.22,0xf8efdf],
  [17,0xdcd7d0,0xffc070,0xdee5f3,0xc3b6af,3.49,1.49,21,.187,0xf7dcc0],
  [18,0xbabdc9,0xffa157,0xcdddf8,0xada6af,3.81,1.37,14,.148,0xf2c8a8],
  [18.7,0x84869e,0xff7944,0xbcc9ea,0x92818b,2.8,1.12,3,.107,0xc8a69d],
  [19.45,0x36425c,0x9ab5f2,0x9db9fa,0x62708d,.63,1.04,17,.081,0x58667c],
  [21,0x132032,0xa2c4ff,0x8ca8dc,0x566988,.58,.88,37,.066,0x223247],
  [22,0x111c2c,0x99baff,0x859ed6,0x506384,.55,.85,40,.062,0x1b2b40],
]

// Decode palette entries once. Interpolation and lighting stay in linear light.
const skyKeys=palette.map(row=>row.map((value,index)=>
  (index>=1&&index<=4)||index===9?new T.Color(value):value))

// Bake the fixed lighting footprints once, in the same metres as landscape.js.
// R = bollards, G = overhead spots, B = underwater lights, A = contact shade.
// One filtered lookup shades actual surfaces without a point light per fixture.
export function createSiteLighting(){
  const width=960, height=704, scale=16
  const data=new Uint8Array(width*height*4)
  const map=new T.DataTexture(data,width,height)
  map.generateMipmaps=true
  map.minFilter=T.LinearMipmapLinearFilter
  map.magFilter=T.LinearFilter
  map.needsUpdate=true
  const strength={value:0}
  // Bake penumbrae from the actual fixture, even if its footprint is
  // offset towards a path. Only nearby static stems and posts participate.
  const obstacles=[],lights=[]
  function stamp(channel,x,z,rx,rz,power,coreX=0,coreZ=0,left=-30,right=30,sx=x,sz=z){
    const blockers=channel<2?obstacles.filter(o=>Math.abs(o.x-x)<rx+o.r&&Math.abs(o.z-z)<rz+o.r):[]
    const u=x*scale+width/2, v=z*scale+height/2
    const dx=(rx+coreX)*scale, dz=(rz+coreZ)*scale
    const x0=Math.max(Math.floor((left+30)*scale),Math.floor(u-dx))
    const x1=Math.min(Math.ceil((right+30)*scale),Math.ceil(u+dx))
    const z0=Math.max(0,Math.floor(v-dz)),z1=Math.min(height,Math.ceil(v+dz))
    for(let j=z0;j<z1;j++)for(let i=x0;i<x1;i++){
      const a=Math.max(0,Math.abs(i+.5-u)/scale-coreX)/rx
      const b=Math.max(0,Math.abs(j+.5-v)/scale-coreZ)/rz
      const f=1-a*a-b*b
      if(f<=0)continue
      const index=4*(i+j*width)+channel
      let transmission=1
      for(const o of blockers){
        const px=(i+.5-width/2)/scale-sx,pz=(j+.5-height/2)/scale-sz
        const ox=o.x-sx,oz=o.z-sz
        const t=(px*ox+pz*oz)/Math.max(.001,px*px+pz*pz)
        if(t<=0||t>=1)continue
        const penumbra=.043+.18*(1-t)
        const edge=Math.hypot(ox-t*px,oz-t*pz)-o.r
        transmission*=1-o.opacity*(1-T.MathUtils.smoothstep(edge,-penumbra,penumbra))
      }
      const amount=Math.round(255*power*f*f*f*transmission)
      data[index]=channel===3?Math.max(data[index],amount):Math.min(255,data[index]+amount)
    }
  }
  function apply(material){
    const compile=material.onBeforeCompile.bind(material)
    const key=material.customProgramCacheKey()
    material.customProgramCacheKey=()=>key+'-site-light'
    material.onBeforeCompile=(shader,renderer)=>{
      compile(shader,renderer)
      shader.uniforms.siteIllumination={value:map}
      shader.uniforms.sitePower=strength
      shader.vertexShader='varying vec3 vLandscape;\n'+shader.vertexShader.replace('#include <project_vertex>',`
        #include <project_vertex>
        vec4 localSite=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          localSite=instanceMatrix*localSite;
        #endif
        vLandscape=(modelMatrix*localSite).xyz;
      `)
      shader.fragmentShader='varying vec3 vLandscape; uniform sampler2D siteIllumination; uniform float sitePower;\n'+
        shader.fragmentShader.replace('#include <opaque_fragment>',`
          float hSite=vLandscape.y;
          if(hSite<2.88 && hSite>-.6){
            vec4 field=texture2D(siteIllumination,.5+vLandscape.xz/vec2(60.,44.));
            float up=inverseTransformDirection(normal,viewMatrix).y;
            float contact=field.a*(1.-smoothstep(.18,.55,hSite));
            if(sitePower>0.){
              // Keep each light below its fixture. Vertical faces pick up a
              // fraction of the flux, preserving details in shrubs and paving.
              float low=field.r*(1.-smoothstep(.28,1.04,hSite));
              float down=field.g*(1.-smoothstep(1.54,2.88,hSite));
              float pool=field.b*(1.-smoothstep(.08,.14,hSite));
              float facing=clamp(.39+.61*up,.035,1.);
              vec3 warm=vec3(1.14,.54,.182)*(low+1.18*down)*facing*smoothstep(.05,.12,hSite);
              vec3 cool=vec3(.14,1.02,1.08)*pool*(.73+.27*facing);
              outgoingLight+=(warm+cool)*diffuseColor.rgb*sitePower;
            }
            outgoingLight*=1.-contact;
          }
          #include <opaque_fragment>
        `)
    }
  }
  return {
    volumeMap:map,
    blocker:(x,z,r,opacity=.87)=>obstacles.push({x,z,r,opacity}),
    path:(x,z,rx,rz,power,sx,sz)=>lights.push([0,x,z,rx,rz,power,0,0,-30,30,sx,sz]),
    overhead:(x,z,rx,rz,power,left,right)=>lights.push([1,x,z,rx,rz,power,0,0,left,right]),
    bake:()=>{for(const light of lights)stamp(...light)},
    underwater:(x,z,rx,rz,power)=>stamp(2,x,z,rx,rz,power),
    contact:(x,z,w,d,blur,power)=>stamp(3,x,z,blur,blur,power,w/2,d/2),
    apply,
    update:night=>{strength.value=night},
  }
}
function createStudioGrid(){
  const lightTheme={value:0}
  const material=new T.MeshBasicMaterial({
    color:0x374842,opacity:1,transparent:true,depthWrite:false,toneMapped:false
  })
  material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec2 vGridGround;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vGridGround=position.xy;')
    shader.uniforms.uGridLightTheme=lightTheme
    shader.uniforms.uGridNight={value:new T.Color(0xb9d4ee)}
    shader.fragmentShader='varying vec2 vGridGround; uniform float uGridLightTheme; uniform vec3 uGridNight;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      vec2 sampleWidth=max(fwidth(vGridGround),vec2(.001));
      vec2 fine=abs(fract(vGridGround/2.4+.5)-.5)*2.4;
      float dotDistance=length(fine);
      float pixel=max(sampleWidth.x,sampleWidth.y);
      float dots=(1.-smoothstep(.027,.055+pixel*.53,dotDistance))*
        (1.-smoothstep(.35,1.05,pixel));
      vec2 coarse=abs(fract(vGridGround/9.6+.5)-.5)*9.6;
      // A soft one-pixel core in projection keeps receding lines legible
      // without widening them into bands during a close orbit.
      float dusk=4.*uGridLightTheme*(1.-uGridLightTheme);
      vec2 halfWidth=clamp(.017/sampleWidth,vec2(.40),vec2(.85))+.42*dusk;
      vec2 lines=(1.-smoothstep(halfWidth-.36,halfWidth+.48+.56*dusk,coarse/sampleWidth))*
        (1.-smoothstep(vec2(.26),vec2(1.32),sampleWidth));
      float outward=length(vGridGround/vec2(1.08,1.));
      float falloff=1.-smoothstep(46.,145.,outward);
      float stroke=max(lines.x,lines.y);
      // At twilight the centre stays dark until the edges have turned light.
      // Mixing the entire line at once would match the sky and disappear.
      float edge=.66*(1.-max(stroke,dots));
      float ink=smoothstep(edge,edge+.34,uGridLightTheme);
      diffuseColor.rgb=mix(uGridNight,diffuseColor.rgb,ink);
      float dotStrength=mix(.15,.21,uGridLightTheme);
      float lineStrength=mix(.16,.25,uGridLightTheme);
      diffuseColor.a*=falloff*max(dotStrength*dots,lineStrength*stroke);
    `)
  }
  const grid=new T.Mesh(new T.PlaneGeometry(340,340),material)
  grid.name='Studio grid'
  grid.rotation.x=-Math.PI/2
  grid.position.y=-.95
  grid.renderOrder=-30
  return {grid,lightTheme}
}

export function createLighting(scene,renderer) {
  const sun = new T.DirectionalLight(), hemi=new T.HemisphereLight()
  sun.castShadow=true
  Object.assign(sun.shadow.camera,{left:-39,right:39,top:40,bottom:-37,near:1,far:180})
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.mapSize.set(2048,2048)
  sun.shadow.normalBias=.035
  sun.shadow.bias=-.00012
  sun.shadow.radius=3
  scene.add(sun,hemi)
  // The studio shadow fades to exactly zero at ±34.34 / ±26.34 m.
  // Bound the receiver, so sky pixels never run the 16/17-tap PCF kernel.
  const ground = new T.Mesh(new T.PlaneGeometry(70,54),new T.ShadowMaterial({depthWrite:false,opacity:.175,color:0x28241a}))
  // The studio backdrop only catches the soft spill beside the plinth.
  // A high roof mustn't project a clipped shadow far outside the site.
  ground.material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec2 vStudio;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\n vStudio=position.xy;')
    shader.fragmentShader='varying vec2 vStudio;\n'+shader.fragmentShader.replace(
      '#include <tonemapping_fragment>',`
        float outside=length(max(abs(vStudio)-vec2(30.14,22.14),vec2(0.)));
        gl_FragColor.a*=1.-smoothstep(.12,4.2,outside);
        #include <tonemapping_fragment>
      `)
  }
  ground.rotation.x=-Math.PI/2
  ground.position.y=-.937
  ground.receiveShadow=true
  const {grid,lightTheme}=createStudioGrid()
  scene.add(grid,ground)
  const c=document.createElement('canvas')
  c.width=512;c.height=256
  const ctx=c.getContext('2d')
  const sky=ctx.createLinearGradient(0,0,0,256)
  for(const [at,shade] of [[0,'#719ebf'],[.38,'#cbd9eb'],[.5,'#fffbe8'],[.515,'#686653'],[1,'#b4aa95']])sky.addColorStop(at,shade)
  ctx.fillStyle=sky
  ctx.fillRect(0,0,512,256)
  ctx.fillStyle='#ffffff';ctx.fillRect(80,60,56,28)
  const map=new T.CanvasTexture(c)
  map.mapping=T.EquirectangularReflectionMapping
  map.colorSpace=T.SRGBColorSpace
  scene.environment=map
  const base=document.createElement('canvas')
  base.width=256;base.height=256
  const brush=base.getContext('2d')
  brush.filter='blur(9px)'
  brush.fillStyle='#282317'
  brush.fillRect(22,22,212,212)
  const contact=new T.Mesh(new T.PlaneGeometry(72,53),new T.MeshBasicMaterial({
    transparent:true,map:new T.CanvasTexture(base),opacity:.55,depthWrite:false}))
  contact.position.set(0,-.92,0);contact.rotation.x=-Math.PI/2
  scene.add(contact)
  const root=document.documentElement
  sun.name='Sol'
  scene.add(sun.target)
  let changed=true,lastShadow=-Infinity,lastAzimuth,lastAltitude
  const direction=new T.Vector3(),anchor=new T.Vector3()
  const skyColor=new T.Color(),horizon=new T.Color()
  const contactDay=new T.Color(0x282317),contactNight=new T.Color(0x020814)
  let previousSky,previousHorizon,previousWarmth
  const cloud=new T.Color(0x74879e),cloudEdge=new T.Color(0xbfcbd1),diffuseSky=new T.Color(0xe4eeff)
  const update=({phase:hour,night,altitude,sceneAzimuth:az})=>{
    const i=Math.max(1,skyKeys.findIndex(row=>row[0]>=hour))
    const a=skyKeys[i-1],b=skyKeys[i],alpha=(hour-a[0])/(b[0]-a[0])
    const mix=i=>T.MathUtils.lerp(a[i],b[i],alpha)
    const elev=T.MathUtils.degToRad(altitude)
    const darkness=skyKeys.at(-1)
    direction.set(Math.sin(az)*Math.cos(elev),Math.sin(elev),Math.cos(az)*Math.cos(elev)).multiplyScalar(85)
    const rain=weather.rain.value
    ground.material.opacity=.165*(1-night)*(1-.72*rain)
    ground.visible=night<1
    contact.material.color.lerpColors(contactDay,contactNight,night)
    sun.color.lerpColors(a[2],b[2],alpha);sun.intensity=mix(5)*T.MathUtils.smoothstep(altitude,-.833,5)
    hemi.color.lerpColors(a[3],b[3],alpha).lerp(darkness[3],night)
    hemi.groundColor.lerpColors(a[4],b[4],alpha).lerp(darkness[4],night)
    hemi.intensity=T.MathUtils.lerp(mix(6),darkness[6],night)
    scene.environmentIntensity=T.MathUtils.lerp(mix(8),darkness[8],night)
    scene.environmentRotation.y=az
    skyColor.lerpColors(a[1],b[1],alpha).lerp(darkness[1],night)
    horizon.lerpColors(a[9],b[9],alpha).lerp(darkness[9],night)
    // Diffuse light under cloud. Leave the astronomical direction, lamp
    // schedule and the night palette intact. Zero rain is an exact bypass.
    if(rain>0){
      const day=rain*(1-night)
      skyColor.lerp(cloud,.83*day)
      horizon.lerp(cloudEdge,.84*day)
      sun.color.lerp(diffuseSky,.88*day)
      sun.intensity*=1-.87*rain
      hemi.color.lerp(diffuseSky,.58*day)
      hemi.intensity*=1+.13*day
      scene.environmentIntensity*=1+.23*rain
    }
    const luminance=skyColor.r*.2126+skyColor.g*.7152+skyColor.b*.0722
    lightTheme.value=T.MathUtils.smoothstep(luminance,.085,.26)
    const skyHex=skyColor.getHex(),endHex=horizon.getHex(),warmth=(night*100).toFixed(1)
    if(previousSky!==skyHex)root.style.setProperty('--sky','#'+skyHex.toString(16).padStart(6,'0'))
    if(previousHorizon!==endHex)root.style.setProperty('--sky-end','#'+endHex.toString(16).padStart(6,'0'))
    if(previousWarmth!==warmth)root.style.setProperty('--active-warmth',warmth+'%')
    previousSky=skyHex;previousHorizon=endHex;previousWarmth=warmth
    root.classList.toggle('warm-led',night>=.26)
    root.classList.toggle('dark',luminance<.24)
    root.classList.toggle('twilight',luminance>=.18&&luminance<.54)
    sun.position.copy(direction).add(anchor)
    renderer.toneMappingExposure=1.06+.055*night
    changed=changed||az!==lastAzimuth||altitude!==lastAltitude
    lastAzimuth=az
    lastAltitude=altitude
    return night
  }
  // Hold the last valid shadow between clock samples. Discrete volume changes
  // always refresh immediately. No redraw on a stationary orbit.
  update.shadows=(now,config,interior,live)=>{
    const {shadow}=sun
    const size=Math.min(config.shadow,renderer.capabilities.maxTextureSize)
    // r180's PCFSoft filter has a fixed kernel. Use the variable-radius
    // kernel for presentation quality, with a penumbra in site metres.
    const ultra=config.name==='ultra'
    const filter=ultra?T.PCFShadowMap:T.PCFSoftShadowMap
    if(renderer.shadowMap.type!==filter){
      renderer.shadowMap.type=filter
      renderer.shadowMap.needsUpdate=true
      const materials=new Set()
      scene.traverse(o=>{
        if(Array.isArray(o.material))o.material.forEach(m=>materials.add(m))
        else if(o.material)materials.add(o.material)
      })
      for(const m of materials)if(m.lights||m.isMeshStandardMaterial||m.isMeshLambertMaterial||
        m.isMeshPhongMaterial||m.isShadowMaterial)m.needsUpdate=true
    }
    const x=interior==='502'?-10:interior==='C01'?8:0
    const span=interior==='502'?29:interior==='C01'?26:41
    if(ultra){
      const grazing=1-T.MathUtils.smoothstep(direction.y/85,.16,.75)
      shadow.radius=T.MathUtils.clamp((.029+.026*grazing)*size/(2*span),1,2.8)
    }
    if(shadow.mapSize.x!==size||shadow.camera.right!==span||anchor.x!==x){
      if(shadow.mapSize.x!==size){
        shadow.map?.dispose();shadow.map=null
        shadow.mapSize.set(size,size)
      }
      anchor.set(x,interior==='502'?9:4,interior==='C01'?6:0)
      sun.target.position.copy(anchor)
      sun.position.copy(direction).add(anchor)
      Object.assign(shadow.camera,{left:-span,right:span,top:span,bottom:-span})
      shadow.camera.updateProjectionMatrix()
      shadow.normalBias=Math.max(.009,.034*(span/41)*2048/size)
      shadow.bias=interior?-.000055:-.00012
      renderer.shadowMap.needsUpdate=true
    }
    // Reuse solar depth during the clock gesture. The release invalidation
    // and geometry changes still render the final shadow without throttling.
    const throttle=config.compact?75:ultra?52:config.name==='high'&&!config.mobile?42:60
    if(changed&&(!live||now-lastShadow>=throttle))renderer.shadowMap.needsUpdate=true
    if(renderer.shadowMap.needsUpdate){changed=false;lastShadow=now}
  }
  return update
}
