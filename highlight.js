import {createAerial,applyAerial} from './aerialPerspective.js'
import { createCinema } from './cinema.js'
import * as T from 'three'
import { units, houses } from './catalog.js'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { createLens, lensComposite, opticalSurface } from './lens.js'

const slots = new Map(units.map((u, i)=>[u.id,i]))
const apartmentCount=units.filter(u=>u.floor).length
const zones = ['piscina','praca','jardim']
// Boundaries are in the same X/Z coordinates as the water coping, plaza,
// planted walk and hedges in landscape.js. Interaction and shader share them.
const areas=[
  [-13,8.3,8.21,2.96], [-11.4,16.9,7.75,2.075], [-26.0,10.35,2.74,9.04]
]
export function amenityAt(x,z) {
  const i=areas.findIndex(([cx,cz,w,d])=>Math.abs(x-cx)<=w&&Math.abs(z-cz)<=d)
  if(i!==-1)return zones[i]
  if(x>=-23.3&&x<=-3.3&&z>=3&&z<=13.7)return 'piscina'
  return null
}

// The three attachments share the same depth test, MSAA samples and leaf
// cutouts. Colour, commercial IDs and optical coverage travel independently.
const coverage = `
  uniform vec3 uUnits[${units.length}];
  uniform vec3 uTower;
  uniform vec3 uLensSubject;
  vec3 coverage(out float focus){
    int slot=int(vResidence.x+.5);
    if(slot < ${apartmentCount}){
      // Vines hanging below a slab belong to the tower, not a floor stripe.
      if(vResidence.z < -.30){
        focus=uLensSubject.z;
        return uTower;
      }
      if(vResidence.y >= 0.)slot++;
    }
    focus=step(uLensSubject.x,float(slot))*step(float(slot),uLensSubject.y);
    return uUnits[slot];
  }
`

const ground = `
  varying vec3 vSite;
  uniform vec4 uBounds[3];
  uniform vec2 uZone;
  uniform float uLensArea;
  uniform vec4 uPlot;
  uniform vec3 uLine;
  uniform float uEntry;
  uniform float uDuskAmount;
  float distanceToEdge(vec4 box){
    vec2 toEdge=abs(vSite.xz-box.xy)-box.zw;
    vec2 gradient=max(fwidth(vSite.xz),vec2(.0001));
    return max(toEdge.x/gradient.x,toEdge.y/gradient.y);
  }
  vec3 siteLines(vec3 base,inout float focus){
    if (vSite.y>.24 || vSite.y<-.66) return base;
    float px=distanceToEdge(uPlot);
    if(uPlot.z>0. && vSite.y>.09 && abs(px)<2.2) {
      float hairline=(1.-smoothstep(.45,1.45,abs(px)))*uEntry;
      base=mix(base,uLine,.47*hairline);
    }
    for(int i=0; i<3; ++i){
      bool activeZone=abs(uZone.x-float(i))<.1;
      bool over=abs(uZone.y-float(i))<.1;
      bool isFocus=abs(uLensArea-float(i))<.1;
      if(!activeZone && !over && !isFocus) continue;
      float q=distanceToEdge(uBounds[i]);
      if(q>.75)continue;
      if(isFocus)focus=1.;
      if(!activeZone && !over)continue;
      float edge=abs(q+.98);
      float edgeAmount=1.-smoothstep(activeZone?1.18:.31,activeZone?2.35:1.32,edge);
      float halo=exp(-edge*.32);
      vec3 tint=activeZone?uLine:vec3(.97,.99,.91);
      float ink=activeZone?uEntry*(.054+.94*edgeAmount+(.17+.26*uDuskAmount)*halo):.033+.87*edgeAmount;
      base=mix(base,tint,clamp(ink,0.,1.));
    }
    return base;
  }
`

const composite = `
  varying vec2 vUv;
  ${lensComposite}
  uniform sampler2D uImage;
  uniform sampler2D uMask;
  uniform bool uSmoothEdges;
  uniform bool uGlow;
  uniform vec2 uZone;
  uniform vec2 uPixel;
  uniform vec3 uLine;
  uniform float uDuskAmount;
  uniform float uEntry;
  float centerDepth;
  vec3 sampleIntent(vec2 offset){
    vec4 sampleAt=texture2D(uMask,vUv+offset*uPixel);
    // An occluder in front of this pixel is not an edge of the subject.
    bool nearer=sampleAt.a>.0001 && sampleAt.a+.005 < centerDepth;
    return nearer?vec3(1.):sampleAt.rgb;
  }
  vec3 minimumRing(float r){
    vec2 d=vec2(r,0.);
    return min(min(sampleIntent(d),sampleIntent(-d)),min(sampleIntent(d.yx),sampleIntent(-d.yx)));
  }
  float glowRing(float r) {
    vec2 d=vec2(r,0.),e=vec2(.707*r);
    float a=sampleIntent(d).r+sampleIntent(-d).r+sampleIntent(d.yx).r+sampleIntent(-d.yx).r;
    float b=sampleIntent(e).r+sampleIntent(-e).r+sampleIntent(vec2(e.x,-e.y)).r+sampleIntent(vec2(-e.x,e.y)).r;
    return .125*(a+b);
  }
  void main(){
    vec4 color=texture2D(uImage,vUv);
    vec4 mask=texture2D(uMask,vUv);
    // Directional edge filter when MSAA on three attachments would exceed
    // the memory budget. Never filter the independent focus/selection IDs.
    if(uSmoothEdges){
      vec2 dp=1./vec2(textureSize(uImage,0));
      vec4 n=texture2D(uImage,vUv+vec2(0.,dp.y)),s=texture2D(uImage,vUv-vec2(0.,dp.y));
      vec4 e=texture2D(uImage,vUv+vec2(dp.x,0.)),w=texture2D(uImage,vUv-vec2(dp.x,0.));
      vec4 y=vec4(.25,.5,.25,.5);
      float dy=abs(dot(n-s,y)),dx=abs(dot(e-w,y));
      color=mix(color,(dx>dy?e+w:n+s)*.5,.29*smoothstep(.075,.28,max(dx,dy)));
    }
    color=develop(color);
    if(uDiagnostic){gl_FragColor=color;return;}
    centerDepth=mask.a;
    // Restrict all layers to the target. No light is extracted from windows
    // or lamps and the neighbouring apartment receives no spill.
    if(max(mask.r,max(mask.g,mask.b))>.001){
      vec3 fine=1.-minimumRing(1.);
      vec3 result=color.rgb;
      if(mask.b>.012 && uZone.x<0.) {
        result=mix(result,vec3(.19,.74,.61),mask.b*(.075+.55*fine.b));
      }
      if(mask.r>0.) {
        float border=1.-minimumRing(1.45).r;
        float broad=uGlow?1.-glowRing(3.6):0.;
        float falloff=uGlow?clamp(.73*broad+.27*(1.-glowRing(5.8)),0.,1.):0.;
        float amt=mask.r*uEntry;
        vec3 inner=mix(vec3(.99,.9,.60),vec3(1.,.60,.16),uDuskAmount);
        result=mix(result,uLine,.027*amt);
        result=mix(result,inner,amt*falloff*(.16+.29*uDuskAmount));
        result=mix(result,uLine,.62*amt*border);
        result=mix(result,mix(vec3(.98,.98,.84),vec3(1.,.93,.70),uDuskAmount),amt*fine.r*.54);
      }
      if(mask.g>0.){
        float strength=mask.g*(1.-mask.r*.38);
        result=mix(result,vec3(.06,.19,.17),.64*strength*(1.-minimumRing(1.55).g));
        result=mix(result,vec3(.98,1.,.93),strength*(.027+.96*fine.g));
      }
      color.rgb=result;
    }
    gl_FragColor=color;
  }
`

// Fade display colours, never the depth buffer or the original materials.
// This also works in the direct overview pass, without a full-screen outline.
function contextShader(shader,group,material,uniforms,mask){
  const weights='uniform float uContextFade['+(units.length+1)+'];'
  const site='uContextFade['+units.length+']'
  shader.uniforms.uContextFade=uniforms.uContextFade
  shader.uniforms.uContextTint=uniforms.uContextTint
  let fragment
  if(group==='residence'){
    // Each storey shares one mesh. Split its slabs at the same local X
    // as the selection mask, not at the triangle vertices.
    shader.vertexShader='attribute float residence; varying vec3 vResidence;\n'+
      shader.vertexShader.replace(/void\s+main\s*\(\s*\)\s*\{/,match=>match+'\n vResidence=vec3(residence,position.xy);\n')
    fragment=weights+`
      varying vec3 vResidence;
      ${mask?coverage:''}
      float contextWeight(){
        int slot=int(vResidence.x+.5);
        if(slot<${apartmentCount} && vResidence.y>=0.)slot++;
        return uContextFade[slot];
      }`
  }else{
    const attr=group==='accessory'?'attribute float accessory;':''
    const weight=group==='accessory'?site+'*step(.5,accessory)':site
    shader.vertexShader=`${attr} ${weights} varying float vContextFade;
    `+shader.vertexShader.replace(/void\s+main\s*\(\s*\)\s*\{/,match=>match+'\n vContextFade='+weight+';\n')
    fragment='varying float vContextFade; float contextWeight(){return vContextFade;}'
  }
  // Dim contact patches and additive glows with their own props. Reflective
  // panes instead share the colour mix of the opaque room behind the glass.
  const grade=material.transparent&&group!=='residence'?
    'gl_FragColor.a*=1.-contextWeight();':
    'gl_FragColor.rgb=mix(gl_FragColor.rgb,uContextTint,contextWeight());'
  shader.fragmentShader=fragment+'\nuniform vec3 uContextTint;\n'+
    shader.fragmentShader.replace('#include <colorspace_fragment>','#include <colorspace_fragment>\n'+grade)
}

function attach(material,kind,group,buffer,uniforms,vehicle=false){
  const prior=material.onBeforeCompile.bind(material)
  const key=material.customProgramCacheKey()
  material.customProgramCacheKey=()=>key+'-patio-'+kind+'-'+group+(vehicle?'-moving':'')
  material.onBeforeCompile=(shader,renderer)=>{
    prior(shader,renderer)
    const picking=renderer.getRenderTarget()===buffer
    applyAerial(shader,material,group,kind)
    if(group)contextShader(shader,group,material,uniforms,picking&&kind==='facade')
    // Three keeps one uniform table per material across cached program
    // variants. The mirror can compile last, even if the MRT was prewarmed.
    // Keep the same bindings in every variant so the next main pass still
    // receives its HDR switch, focus mask and per-object motion IDs.
    Object.assign(shader.uniforms,uniforms)
    if(!picking)return
    let defs='', intent='vec4(0.,0.,0.,eyeDepth)', grade=''
    if(kind==='facade'){
      intent='vec4(coverage(focus),eyeDepth)'
    }else if(kind==='ground'){
      defs=ground
      shader.vertexShader='varying vec3 vSite;\n'+shader.vertexShader.replace('#include <project_vertex>',`
        #include <project_vertex>
        vec4 siteLocal=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          siteLocal=instanceMatrix*siteLocal;
        #endif
        vSite=(modelMatrix*siteLocal).xyz;
      `)
      grade='gl_FragColor.rgb=siteLines(gl_FragColor.rgb,focus);'
    }else if(kind==='occluder'){
      // A small depth bias keeps fine leaves and furniture in front of the
      // façade from picking up its rim under subpixel MSAA coverage.
      intent='vec4(0.,0.,0.,max(.005,eyeDepth-.018))'
    }else if(kind==='photo'){
      // Keep the exhibit sharp in the depth-of-field pass, without a selection ID.
      intent='vec4(0.,0.,0.,.004)'
    }else if(kind==='transparent'){
      // With normal/additive blending a zero alpha keeps the underlying ID.
      intent='vec4(0.)'
    }
    // Three renders to linear targets without the default framebuffer's
    // conversions. Use its built-in ACES implementation and exposure once.
    const optical=kind==='transparent'?'vec4(0.)':kind==='photo'?
      'vec4(eyeDepth,0.,0.,1.)':'opticalSurface(eyeDepth,focus)'
    // In the unmultisampled HDR path, pack flags into optical coverage B.
    // bit 7 stays reserved for the focus mask, 6 marks real emission,
    // 5 preserves display artwork, 0..4 identify the moving rigid body.
    const body=vehicle?'17.':kind==='facade'?'1.+vResidence.x':'0.'
    const emitter=material.isMeshStandardMaterial?
      '64.*step(1.001,max(max(totalEmissiveRadiance.r,totalEmissiveRadiance.g),totalEmissiveRadiance.b))':'0.'
    const flag=kind==='photo'||!material.toneMapped?'32.':body+'+'+emitter
    shader.fragmentShader='uniform bool uCinema;\nlayout(location=1) out highp vec4 patioMask;\n'+
      'layout(location=2) out highp vec4 patioOptics;\n'+opticalSurface+defs+'\n'+
      (material.toneMapped?'#include <tonemapping_pars_fragment>\n':'')+
      shader.fragmentShader.replace('#include <tonemapping_fragment>',material.toneMapped?
        'if(!uCinema)gl_FragColor.rgb=ACESFilmicToneMapping(gl_FragColor.rgb);':'')
        .replace('#include <colorspace_fragment>',`
          if(!uCinema)gl_FragColor=sRGBTransferOETF(gl_FragColor);
          float eyeDepth=1.0/(1.0+64.0*gl_FragCoord.w);
          float focus=0.;
          patioMask=${intent};
          ${grade}
          patioOptics=${optical};
          if(uCinema && patioOptics.a>.5)patioOptics.b=(128.*patioOptics.b+${flag})/255.;
        `)
  }
}

export function createSelection(scene,buildings,land,renderer,reduced,surface) {
  const unitFlags=new Float32Array(units.length*3)
  const fade=new Float32Array(units.length+1),from=fade.slice(),to=fade.slice()
  const dayTint=new T.Vector3(.94,.93,.89),nightTint=new T.Vector3(.095,.14,.196)
  const buffer=new T.WebGLRenderTarget(1,1,{count:3,samples:Math.min(4,renderer.capabilities.maxSamples),resolveDepthBuffer:false})
  const uniforms={
    uCinema:{value:false},uSmoothEdges:{value:false},uGlow:{value:true},uContextFade:{value:fade},uContextTint:{value:new T.Vector3()},
    uUnits:{value:unitFlags},uTower:{value:new T.Vector3()},uLensSubject:{value:new T.Vector3(1,0,0)},
    uBounds:{value:areas.map(zone=>new T.Vector4(...zone))},
    uZone:{value:new T.Vector2(-1,-1)},uPlot:{value:new T.Vector4()},
    uOptics:{value:buffer.textures[2]},uLensArea:{value:-1},
    uImage:{value:buffer.textures[0]},uMask:{value:buffer.textures[1]},
    uEntry:{value:1},uLine:{value:new T.Vector3()},uPixel:{value:new T.Vector2()},
    uDuskAmount:{value:0}
  }
  const aerial=createAerial(scene,uniforms)
  const lens=createLens(renderer,uniforms)
  const quad=new FullScreenQuad(new T.ShaderMaterial({
    uniforms,blending:T.NoBlending,depthWrite:false,toneMapped:false,
    vertexShader:'varying vec2 vUv; void main(){vUv=uv; gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:composite
  }))
  const types=new Map(),groups=new Map()
  buildings.group.traverse(mesh=>{
    if(!mesh.isMesh)return
    const {kind,floor,id}=mesh.userData.kind?mesh.userData:mesh.parent.userData
    const code=kind==='tower'?floor+'01':id
    const attr=new Uint8Array(mesh.geometry.attributes.position.count).fill(slots.get(code))
    mesh.geometry.setAttribute('residence',new T.BufferAttribute(attr,1))
    groups.set(mesh.material,'residence')
    types.set(mesh.material,mesh.material.transparent?'transparent':'facade')
  })
  const shared=new Map()
  land.group.traverse(({geometry})=>{
    if(geometry)shared.set(geometry,(shared.get(geometry)||0)+1)
  })
  land.group.traverse(mesh=>{
    if(!mesh.isMesh)return
    const {plants,accessories}=mesh.userData
    if(plants)groups.set(mesh.material,'plant')
    // ID zero belongs to the fixed base, pavement or deck. Several batches
    // use the same primitive for both these surfaces and small fixtures.
    if(accessories?.some(Boolean)){
      if(shared.get(mesh.geometry)>1)mesh.geometry=mesh.geometry.clone()
      mesh.geometry.setAttribute('accessory',new T.InstancedBufferAttribute(new Uint16Array(accessories),1))
    }
    if(mesh.geometry.attributes.accessory)groups.set(mesh.material,'accessory')
    if(mesh.parent===land.group&&!mesh.material.transparent)types.set(mesh.material,'ground')
  })
  scene.traverse(obj=>{
    if(obj.material && !types.has(obj.material))types.set(obj.material,obj.material.transparent?'transparent':'occluder')
  })
  const car=land.group.getObjectByName('SUV em circulação')
  for(const [material,kind] of types)attach(material,kind,groups.get(material),buffer,uniforms,material===car?.material)
  function registerGallery(group){
    group.traverse(mesh=>{
      if(!mesh.isMesh)return
      for(const material of [mesh.material].flat()){
        if(types.has(material))continue
        const kind=material.transparent?'transparent':'photo'
        types.set(material,kind)
        attach(material,kind,null,buffer,uniforms)
      }
    })
  }
  const size=new T.Vector2(), ink=new T.Vector3(.32,.39,.34), duskInk=new T.Vector3(.20,.35,.38), amber=new T.Vector3(1.,.64,.16)
  let enabled=false,active='',since=0
  let cue='',fadeStart=-Infinity,outline=1,outlineFrom=1,outlineTo=1
  // Hover previews are temporary. Once a subject has been selected, its
  // focus survives pointer exits, camera gestures, sheets and floor cuts.
  function setContrast(view,hover){
    const {mode,id,floor}=view
    const overFloor=mode==='tower'&&hover?.startsWith('floor:')
    const temporary=hover==='tower'||hover==='houses'||hover?.startsWith('unit:')
    let next=''
    if(mode==='unit')next='unit:'+id
    else if(overFloor)next=hover
    else if(mode==='isolated'||(mode==='tower'&&floor))next='floor:'+floor
    else if(mode==='tower')next='tower'
    else if(['overview','houses','list'].includes(mode)&&temporary)next=hover
    else if(mode==='houses')next='houses'
    const rim=overFloor?0:1
    if(next===cue&&rim===outlineTo)return
    cue=next
    fadeStart=performance.now()
    from.set(fade)
    outlineFrom=outline
    outlineTo=rim
    const [key,value]=cue.split(':')
    const house=key==='houses'||(key==='unit'&&houses[value])
    const entire=key==='tower'||key==='houses'
    to[units.length]=cue ? .48 : 0
    for(const [i,u] of units.entries()){
      const outside=house?!!u.floor:!u.floor
      const subject=entire||(key==='unit'?u.id===value:u.floor===Number(value))
      // A selected apartment stays clear. The rest of its own tower
      // recedes less than the neighbouring houses and landscape.
      if(!cue||(!outside&&subject))to[i]=0
      else to[i]=outside||house ? .56 : .245
    }
  }
  const mark=(code,channel)=>{
    if(slots.has(code))unitFlags[3*slots.get(code)+channel]=1
  }
  function apply(action,channel){
    if(!action)return
    const [key,value]=action.split(':')
    if(key==='tower'||key==='houses'){
      if(key==='tower')uniforms.uTower.value.setComponent(channel,1)
      for(const u of units)if((key==='tower')===!!u.floor)mark(u.id,channel)
    }else if(key==='floor'){
      mark(value+'01',channel);mark(value+'02',channel)
    }else if(key==='unit')mark(value,channel)
    else if(key==='poi')uniforms.uZone.value.setComponent(channel,zones.indexOf(value))
  }
  function update(view,results,hover){
    setContrast(view,hover)
    const next=view.mode==='tower'?(view.floor?'floor:'+view.floor:'tower'):
      view.mode==='unit'?'unit:'+view.id:view.mode==='amenity'?'poi:'+view.poi:''
    if(next!==active){
      active=next
      since=performance.now()
    }
    unitFlags.fill(0)
    uniforms.uTower.value.set(0,0,0)
    uniforms.uZone.value.set(-1,-1)
    uniforms.uPlot.value.set(0,0,0,0)
    if(view.mode==='isolated'){enabled=false;return}
    if(view.mode==='unit'&&houses[view.id]){
      const [x,z]=houses[view.id]
      uniforms.uPlot.value.set(x,z+2,5.77,7.56)
    }
    if((view.mode==='list'||view.fromFilter)&&results.length<units.length){
      for(const id of results)if(id!==view.id)mark(id,2)
    }
    apply(active,0)
    if(cue!==hover&&active!==hover)apply(hover,1)
    enabled=unitFlags.some(Boolean)||uniforms.uZone.value.x>=0||uniforms.uZone.value.y>=0
  }
  function protectLensSubject(action){
    uniforms.uLensArea.value=action?.startsWith('poi:')?zones.indexOf(action.slice(4)):-1
    const subject=uniforms.uLensSubject.value
    if(action==='tower'){subject.set(0,apartmentCount-1,1);return}
    const [kind,id]=(action||'').split(':')
    const first=slots.get(kind==='floor'?id+'01':id)
    if(first==null){subject.set(1,0,0);return}
    subject.set(first,kind==='floor'?slots.get(id+'02'):first,0)
  }
  let config,pass=()=>{},idle,cinema
  function release(){
    clearTimeout(idle);idle=0
    buffer.setSize(1,1)
    cinema?.free()
    lens.release()
  }
  function warmup(camera){
    if(!renderer.compileAsync||!renderer.extensions.has('KHR_parallel_shader_compile'))return
    const previous=renderer.getRenderTarget()
    try{
      renderer.setRenderTarget(buffer)
      return renderer.compileAsync(scene,camera).catch(()=>{})
    }finally{renderer.setRenderTarget(previous)}
  }
  function configure(profile,tag){
    config=profile;pass=tag
    uniforms.uGlow.value=profile.name!=='economy'
    release()
    const hdr=profile.name==='ultra'&&renderer.extensions.has('EXT_color_buffer_float')
    if(hdr)aerial(null,0,true)
    if(hdr===!!cinema)return
    uniforms.uCinema.value=hdr
    buffer.dispose()
    buffer.textures[0].type=hdr?T.HalfFloatType:T.UnsignedByteType
    buffer.depthTexture=hdr?new T.DepthTexture(1,1,T.UnsignedIntType):null
    buffer.resolveDepthBuffer=hdr
    cinema?.dispose()
    cinema=hdr?createCinema(scene,buildings,car,renderer,buffer,land.volumeMap):null
    uniforms.uImage.value=buffer.textures[0]
  }
  function suspend(){
    aerial(null,0,true)
    fade.fill(0)
    from.fill(0)
    to.fill(0)
    cue=''
    release()
  }
  function draw(camera,now,hour,night,cut=false,stationary=reduced,moving=false){
    aerial(camera,night,cut||!!cinema)
    const f=T.MathUtils.smoothstep(now-fadeStart,0,215)
    for(let i=0;i<fade.length;i++)fade[i]=T.MathUtils.lerp(from[i],to[i],f)
    outline=T.MathUtils.lerp(outlineFrom,outlineTo,f)
    uniforms.uContextTint.value.copy(dayTint).lerp(nightTint,night)
    if(!cinema&&!enabled&&!lens.active()){
      if(!idle&&buffer.width>1)idle=setTimeout(release,config.compact?900:5500)
      surface.draw(scene,camera);return f<1
    }
    clearTimeout(idle);idle=0
    renderer.getDrawingBufferSize(size)
    const samples=config.name==='high'&&!config.compact&&!config.mobile&&size.x*size.y<2100000?Math.min(4,renderer.capabilities.maxSamples):0
    if(buffer.samples!==samples){release();buffer.samples=samples}
    uniforms.uSmoothEdges.value=!samples
    buffer.setSize(size.x,size.y)
    const ratio=renderer.getPixelRatio()
    uniforms.uPixel.value.set(ratio/size.x,ratio/size.y)
    const t=!active||reduced?1:T.MathUtils.clamp((now-since)/330,0,1)
    uniforms.uEntry.value=(1-Math.pow(1-t,3))*outline
    uniforms.uDuskAmount.value=night
    uniforms.uLine.value.copy(ink).lerp(duskInk,T.MathUtils.smoothstep(hour,15,18)).lerp(amber,night)
    renderer.setRenderTarget(buffer)
    renderer.render(scene,camera)
    // A supersampled overview is already antialiased. Skip the extra 4K
    // resolve and its colour target when neither focus nor outlines need it.
    const direct=cinema&&!enabled&&!lens.active()&&ratio>=1.4
    const finishMotion=cinema?.draw(camera,now,night,cut,stationary,pass,direct)
    if(direct)return f<1||finishMotion
    if(cinema)uniforms.uImage.value=cinema.texture
    lens.prepare(size.x,size.y,config.blur,moving)
    if(enabled)pass('selection')
    renderer.setRenderTarget(null)
    quad.render(renderer)
    return t<1||f<1||!!finishMotion
  }
  return {warmup,configure,suspend,registerGallery,update,draw,protectLensSubject,focus:lens.focus,lensState:lens.state,lensDepth:lens.depth}
}
