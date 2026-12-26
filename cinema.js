import * as T from 'three'
import { atmosphere } from './atmosphere.js'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'

// Super alta. Reuse coverage from the selection pass. No second opaque scene
// pass, velocity buffer or history of the colour image. A high precision
// depth texture is needed for metric radii on a site over 60 metres across.
const vertexShader=`
  varying vec2 vUv;
  void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}
`
const common=/* glsl */`
  varying vec2 vUv;
  uniform highp sampler2D uDepth;
  uniform sampler2D uRaw,uOptics;
  // Perspective projection, including off-axis sheet offsets. Reconstruct
  // positions at the actual texel centres; never filter Z across a railing.
  uniform vec4 uRay;
  uniform vec2 uZ;
  uniform vec2 uTexel;
  ivec2 pixelAt(vec2 uv){
    return clamp(ivec2(floor(uv*vec2(textureSize(uDepth,0))+.01)),ivec2(0),textureSize(uDepth,0)-1);
  }
  float eyeZ(ivec2 xy){return 1./(texelFetch(uDepth,xy,0).r*uZ.x+uZ.y);}
  vec3 atView(vec2 uv){
    ivec2 xy=pixelAt(uv);
    return vec3((vec2(xy)+.5)*uRay.xy+uRay.zw,-1.)*eyeZ(xy);
  }
  int flagsAt(ivec2 xy){return int(texelFetch(uOptics,xy,0).b*255.+.5);}
  int flags(vec2 uv){return flagsAt(pixelAt(uv));}
`

// Half resolution ambient visibility & integrated in-scattering. A separate
// MRT output seeds only luminous fragments, never specular white surfaces.
const field=common+/* glsl */`
  #include <packing>
  layout(location=1) out highp vec4 sources;
  uniform mat4 uWorld,uLightSpace;
  uniform sampler2D uShadow,uSiteLight;
  uniform vec3 uToSun;
  uniform float uLit;
  uniform float uRadius,uAir,uSunlight,uFalloff,uAerial,uNearSite;
  uniform bool uOcclude,uBloom;
  float noise(vec2 px){return fract(52.982*fract(dot(floor(px),vec2(.06711056,.00583715))));}
  vec3 tangentAt(vec3 p,vec2 d){
    vec3 a=atView(vUv+d)-p,b=p-atView(vUv-d);
    return abs(a.z)<abs(b.z)?a:b;
  }
  float contact(vec3 p,float jitter){
    vec3 crossN=cross(tangentAt(p,vec2(uTexel.x,0.)),tangentAt(p,vec2(0.,uTexel.y)));
    vec3 normal=crossN*inversesqrt(max(1.e-14,dot(crossN,crossN)));
    float radius=clamp(-p.z*.006,.35,1.12);
    float pixels=clamp(uRadius*radius/-p.z,2.5,74.);
    float angle=jitter*6.283185;
    vec2 dir=vec2(cos(angle),sin(angle));
    float occ=0.;
    for(int i=0;i<14;i++){
      float r=(float(i)+.65)/14.;
      vec3 delta=atView(vUv+dir*uTexel*(1.+pixels*r*r))-p;
      float len=length(delta);
      float bias=max(.006,-p.z*.000078);
      float h=max(0.,(dot(delta,normal)-bias)/max(.0001,len)-.095);
      occ+=h*(1.-smoothstep(radius*.18,radius,len));
      dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
    }
    return min(.49,occ*(2.45/14.));
  }
  // Integrate only the air in front of the visible surface. Quadratic
  // spacing favours the thin layer surrounding lamps and planting beds.
  // Output independent solar and local terms. Warm and pool lights occupy
  // separate footprints, encoded with opposite signs in the last channel.
  vec2 airAlong(vec3 p,float jitter){
    vec3 surface=(uWorld*vec4(p,1.)).xyz;
    if(surface.y>26.||surface.y<-.32||abs(surface.x)>30.2||abs(surface.z)>22.2)return vec2(0.);
    // Measure distance into the model from its front supporting plane.
    // An orbit far outside the plinth must not put the entire studio in fog.
    float depth=clamp((-p.z-uNearSite)/62.,0.,1.);
    float height=max(0.,surface.y)*uFalloff;
    float aerial=uAerial*depth*(.34+.66*depth)*(.18+.82*exp2(-height*.32));
    // A shallow, shadowed layer below the aerial perspective. Stable, broad
    // variations follow the site in world space rather than swimming in UVs.
    float banks=1.+.107*sin(dot(surface.xz,vec2(.24,.16)))+.075*sin(dot(surface.xz,vec2(-.12,.36)));
    vec3 ray=normalize(uWorld[3].xyz-surface);
    float travel=min(length(p),min(42.,(26.-surface.y)/max(.01,ray.y)));
    vec3 start=(uLightSpace*vec4(surface,1.)).xyz;
    vec3 line=(uLightSpace*vec4(ray,0.)).xyz;
    float forward=max(0.,dot(-ray,uToSun));
    float phase=.62+1.97*forward*forward*forward;
    float solar=0.,local=0.;
    for(int i=0;i<10;i++){
      float u=(float(i)+jitter)*.1;
      float t=travel*u*u;
      vec3 w=surface+ray*t;
      if(abs(w.x)>30.||abs(w.z)>22.)break;
      float density=exp2(-max(w.y,0.)*uFalloff)*(1.-smoothstep(26.,30.,abs(w.x)))*(1.-smoothstep(18.,22.,abs(w.z)));
      float optical=density*(travel*.01*(2.*float(i)+1.));
      vec3 light=start+line*t;
      float vis=0.;
      if(uSunlight>.01&&all(greaterThan(light,vec3(0.)))&&all(lessThan(light,vec3(1.)))){
        vis=step(light.z-.00032,unpackRGBAToDepth(textureLod(uShadow,light.xy,0.)));
      }
      solar+=optical*(.24+vis*phase*uSunlight);
      if(uLit>0. && w.y<3.1){
        vec3 source=textureLod(uSiteLight,.5+w.xz/vec2(60.,44.),2.6).rgb;
        float path=source.r*(1.-smoothstep(.73,2.46,w.y));
        float spot=source.g*(1.-smoothstep(1.6,3.1,w.y));
        float pool=source.b*(1.-smoothstep(.28,1.65,w.y));
        local+=optical*(path+.78*spot-.79*pool);
      }
    }
    // Exponential extinction keeps even high user settings continuous.
    // Retain a floor of unscattered light for the dark window frames.
    float tau=(aerial+uAir*solar)*banks;
    float haze=.76*(1.-exp2(-1.898*tau));
    return vec2(haze,clamp(local*uLit,-1.8,1.8));
  }
  vec3 lamp(vec2 uv){
    ivec2 pos=pixelAt(uv);
    if((flagsAt(pos)&64)==0)return vec3(0.);
    vec3 hdr=texelFetch(uRaw,pos,0).rgb;
    return max(hdr-vec3(.24),vec3(0.))*smoothstep(1.,1.85,max(max(hdr.r,hdr.g),hdr.b));
  }
  void main(){
    sources=vec4(0.);
    if(uBloom){
      vec2 d=.5*uTexel;
      sources.rgb=.25*(lamp(vUv+d)+lamp(vUv-d)+lamp(vUv+vec2(d.x,-d.y))+lamp(vUv+vec2(-d.x,d.y)));
    }
    vec3 p=atView(vUv);
    sources.a=dot(sources.rgb,vec3(.33333))*min(-p.z,640.);
    if(p.z < -575. || (flags(vUv)&32)!=0){
      gl_FragColor=vec4(0.,0.,640.,0.);
      return;
    }
    float j=noise(gl_FragCoord.xy);
    float ao=uOcclude?contact(p,j):0.;
    vec2 air=uAir>0.?airAlong(p,j):vec2(0.);
    gl_FragColor=vec4(ao,air.x,-p.z,air.y);
  }
`

// Energy-preserving, progressively wider lobes. Alpha accumulates the
// luminance-weighted distance of the glowing surfaces, not their opacity.
const diffuse=/* glsl */`
  varying vec2 vUv;
  uniform sampler2D uSeed;
  uniform vec2 uStep;
  uniform bool uWide;
  void main(){
    vec2 d=uStep;
    vec4 a=texture2D(uSeed,vUv)*4.;
    a+=texture2D(uSeed,vUv+d)+texture2D(uSeed,vUv-d);
    a+=texture2D(uSeed,vUv+vec2(d.x,-d.y))+texture2D(uSeed,vUv+vec2(-d.x,d.y));
    // Complete the tent only on the 1/16 and 1/32 veil levels. This fills
    // diagonal gaps around small path lights without an extra blur pass.
    if(uWide){
      vec2 x=vec2(d.x,0.),y=vec2(0.,d.y);
      a+=2.*(texture2D(uSeed,vUv+x)+texture2D(uSeed,vUv-x)+texture2D(uSeed,vUv+y)+texture2D(uSeed,vUv-y));
    }
    gl_FragColor=a*(uWide?.0625:.125);
  }
`

// Resolve linear light before ACES. Keep HTML, photographs and the selection
// contour outside the lens. Motion comes from the previous view-projection
// and rigid transforms, not from a constant radial kernel.
const compose=common+/* glsl */`
  #include <tonemapping_pars_fragment>
  uniform sampler2D uField,uCore,uHalo,uVeil;
  uniform mat4 uPrev,uWorld,uCar;
  uniform vec3 uDelta[17],uAirColor;
  uniform float uShutter,uMaxSpeed,uGlowPower;
  uniform bool uBloom,uSceneMotion;
  vec3 filtered(float distanceToEye){
    ivec2 size=textureSize(uField,0);
    vec2 p=vUv*vec2(size)-.5;
    ivec2 origin=ivec2(floor(p));
    vec2 frac=fract(p);
    vec3 result=vec3(0.);
    float sum=0.;
    for(int i=0;i<4;i++){
      ivec2 k=ivec2(i%2,i/2);
      vec4 s=texelFetch(uField,clamp(origin+k,ivec2(0),size-1),0);
      float dz=(s.b-distanceToEye)/max(.14,.004*distanceToEye);
      vec2 area=mix(1.-frac,frac,vec2(k));
      float w=(.12+area.x*area.y)/(1.+dz*dz);
      result+=w*s.rga;
      sum+=w;
    }
    return result/max(.09,sum);
  }
  vec3 spill(vec4 light,float z){
    float energy=dot(light.rgb,vec3(.33333));
    // A nearer opaque volume must stop light from a lamp behind it.
    float reach=max(.55,z*.017);
    float blocked=smoothstep((z+reach)*energy,(z+3.2*reach)*energy+.00001,light.a);
    return light.rgb*(1.-blocked);
  }
  vec3 exposeMoving(vec3 base,vec3 p,int tag){
    vec4 w=uWorld*vec4(p,1.);
    int id=tag&31;
    if(id==17)w=uCar*w;
    else w.xyz+=uDelta[min(16,id)];
    vec4 before=uPrev*w;
    if(before.w<.1)return base;
    vec2 travel=(.5+.5*before.xy/before.w-vUv)/uTexel;
    float len=length(travel);
    // Brief shutter for the moving SUV, stationary focus for selected units.
    float span=min(len*uShutter,id==17?.65:uMaxSpeed);
    if(span<.48||len>uMaxSpeed*42.)return base;
    vec2 stepUv=travel*uTexel*span/(len*6.);
    vec3 sum=base;
    float weight=1.;
    for(int i=1;i<=6;i++){
      vec2 uv=vUv+float(i)*stepUv;
      ivec2 at=pixelAt(uv);
      if((flagsAt(at)&159)!=(tag&159))continue;
      float gap=abs(eyeZ(at)+p.z);
      float wgt=(1.-smoothstep(.16,.42-.008*p.z,gap))*(1.-float(i)*.10);
      sum+=texture2D(uRaw,uv).rgb*wgt;
      weight+=wgt;
    }
    return sum/weight;
  }
  void main(){
    vec4 raw=texture2D(uRaw,vUv);
    if(raw.a<.001){gl_FragColor=vec4(0.);return;}
    int tag=flags(vUv);
    vec3 p=atView(vUv);
    vec3 color=raw.rgb;
    if((tag&32)==0 && p.z> -575.){
      if(uShutter>0. && (uSceneMotion||(tag&31)==17) && (tag&128)==0)color=exposeMoving(color,p,tag);
      vec3 f=filtered(-p.z);
      color=mix(color*(1.-f.x),uAirColor,f.y);
      color+=vec3(.199,.092,.036)*max(f.z,0.)+vec3(.017,.122,.139)*max(-f.z,0.);
      if(uBloom){
        vec3 core=spill(texture2D(uCore,vUv),-p.z);
        vec3 halo=spill(texture2D(uHalo,vUv),-p.z);
        vec3 veil=spill(texture2D(uVeil,vUv),-p.z);
        float scatter=min(1.65,f.y*5.6+.82*abs(f.z));
        color+=uGlowPower*(core*.26+(halo*.72+veil*1.45)*(1.+scatter));
      }
    }
    color=max(color,vec3(0.))/raw.a;
    if((tag&32)==0)color=ACESFilmicToneMapping(color);
    gl_FragColor=vec4(sRGBTransferOETF(vec4(color,1.)).rgb*raw.a,raw.a);
  }
`

function screen(uniforms,fragmentShader){
  return new FullScreenQuad(new T.ShaderMaterial({
    uniforms,vertexShader,fragmentShader,blending:T.NoBlending,toneMapped:false,depthWrite:false,depthTest:false
  }))
}

export function createCinema(scene,buildings,car,renderer,buffer,volumeMap){
  const sun=scene.getObjectByName('Sol')
  const stages=new URLSearchParams(location.search)
  const allow=key=>stages.get(key)!=='0'
  const bloom=allow('bloom'),fog=allow('fog'),motion=allow('motion')
  const layers=[null,...Array.from({length:12},(_,i)=>buildings.tower.children[Math.floor(i/2)]),
    ...Object.values(buildings.houses)]
  const last=layers.map(()=>new T.Vector3())
  const previousCar=new T.Matrix4(),clip=new T.Matrix4()
  const targets=[],quads=[]
  const nightAir=new T.Color().setRGB(.041,.068,.117)
  const target=(count=1,type=T.HalfFloatType)=>{
    const rt=new T.WebGLRenderTarget(1,1,{type,count,depthBuffer:false})
    targets.push(rt)
    return rt
  }
  const low=target(2),output=target(1,T.UnsignedByteType)
  const pyramid=[target(),target(),target(),target()]
  const u={
    uTexel:{value:new T.Vector2()},uRay:{value:new T.Vector4()},uZ:{value:new T.Vector2()},uWorld:{value:null},
    uRaw:{value:buffer.textures[0]},uOptics:{value:buffer.textures[2]},uDepth:{value:buffer.depthTexture},
    uRadius:{value:0},uOcclude:{value:allow('ssao')},uAir:{value:0},uSunlight:{value:0},
    uAerial:{value:0},uFalloff:{value:0},uNearSite:{value:0},uGlowPower:{value:0},
    uSiteLight:{value:volumeMap},uToSun:{value:new T.Vector3()},uLit:{value:0},
    uShadow:{value:null},uLightSpace:{value:sun.shadow.matrix},uAirColor:{value:new T.Color()},
    uField:{value:low.texture},uBloom:{value:false},uCore:{value:null},uHalo:{value:null},uVeil:{value:null},
    uPrev:{value:new T.Matrix4()},uCar:{value:new T.Matrix4()},uDelta:{value:layers.map(()=>new T.Vector3())},
    uSceneMotion:{value:false},uShutter:{value:0},uMaxSpeed:{value:0},toneMappingExposure:{value:1}
  }
  const seed={uStep:{value:new T.Vector2()},uSeed:{value:null},uWide:{value:false}}
  const sample=screen(u,field),soften=screen(seed,diffuse),final=screen(u,compose)
  quads.push(sample,soften,final)
  let prior=-Infinity,hasCar=false
  function free(){
    prior=-Infinity
    for(const rt of targets)rt.setSize(1,1)
  }
  function dispose(){
    for(const rt of targets)rt.dispose()
    for(const q of quads)q.material.dispose()
  }
  function draw(camera,now,night,cut,reduced,pass,direct){
    const {width:w,height:h}=buffer
    const x=Math.ceil(w/2),y=Math.ceil(h/2)
    const dt=now-prior
    const stable=motion&&!reduced&&!cut&&dt>0&&dt<160&&output.width===w&&output.height===h
    prior=cut?-Infinity:now
    clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    let moving=!clip.equals(u.uPrev.value)
    for(let i=1;i<layers.length;i++){
      const pos=layers[i].position
      if(!last[i].equals(pos))moving=true
      u.uDelta.value[i].subVectors(last[i],pos)
      last[i].copy(pos)
    }
    const current=car?.visible&&car.userData.vehicleMatrix
    u.uCar.value.identity()
    if(current){
      if(hasCar)u.uCar.value.copy(current).invert().premultiply(previousCar)
      previousCar.copy(current)
    }
    hasCar=!!current
    u.uSceneMotion.value=moving
    u.uShutter.value=stable&&(moving||current)?Math.min(.5,9/dt):0
    u.uMaxSpeed.value=4*renderer.getPixelRatio()
    u.uWorld.value=camera.matrixWorld
    const inv=camera.projectionMatrixInverse.elements
    u.uRay.value.set(2*inv[0]/w,2*inv[5]/h,inv[12]-inv[0],inv[13]-inv[5])
    u.uZ.value.set(2*inv[11],inv[15]-inv[11])
    u.uTexel.value.set(1/w,1/h)
    u.uRadius.value=camera.projectionMatrix.elements[5]*h*.5
    u.uShadow.value=sun.shadow.map?.texture||null
    const lowSun=1-T.MathUtils.smoothstep((sun.position.y-sun.target.position.y)/85,.2,.69)
    u.uToSun.value.subVectors(sun.position,sun.target.position).normalize()
    const density=fog&&!cut?atmosphere.density*.01:0
    const view=camera.matrixWorldInverse.elements
    u.uNearSite.value=Math.max(0,-view[14]-30*Math.abs(view[2])-22*Math.abs(view[10]))
    u.uFalloff.value=.213/(.01*atmosphere.height)
    u.uAerial.value=.238*density*atmosphere.depth*.01
    u.uSunlight.value=u.uShadow.value?Math.min(1,sun.intensity)*atmosphere.rays*.01:0
    u.uAir.value=density*(.0058+.0104*lowSun)*(1-.33*night)
    u.uLit.value=density*T.MathUtils.smoothstep(night,.06,.81)
    u.uAirColor.value.setRGB(.56,.675,.79).lerp(sun.color,.70*lowSun).lerp(nightAir,night)
    u.uGlowPower.value=atmosphere.glow*.01
    u.uBloom.value=bloom&&night>.005&&u.uGlowPower.value>0
    u.toneMappingExposure.value=renderer.toneMappingExposure
    low.setSize(x,y)
    output.setSize(w,h)
    pass('cinema')
    renderer.setRenderTarget(low)
    sample.render(renderer)
    if(u.uBloom.value){
      let source=low.textures[1],sx=x,sy=y
      for(const rt of pyramid){
        seed.uSeed.value=source
        seed.uWide.value=rt===pyramid[2]||rt===pyramid[3]
        const span=seed.uWide.value?1.75:1
        seed.uStep.value.set(span/sx,span/sy)
        sx=Math.ceil(sx/2);sy=Math.ceil(sy/2)
        rt.setSize(sx,sy)
        renderer.setRenderTarget(rt)
        soften.render(renderer)
        source=rt.texture
      }
      u.uCore.value=pyramid[0].texture
      u.uHalo.value=pyramid[2].texture
      u.uVeil.value=pyramid[3].texture
    }else u.uCore.value=u.uHalo.value=u.uVeil.value=null
    renderer.setRenderTarget(direct?null:output)
    final.render(renderer)
    u.uPrev.value.copy(clip)
    pass('post')
    return stable&&moving
  }
  return {draw,free,dispose,texture:output.texture}
}

