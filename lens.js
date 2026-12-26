import * as T from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'

const STORAGE_KEY='patio-da-serra:lens'
export const lensDefaults=Object.freeze({
  blur:100,depth:100,focusMode:'auto',focusDistance:45,vignette:100,size:100,
})
export const lensRanges=Object.freeze({
  blur:[0,150],depth:[35,220],focusDistance:[1,220],vignette:[0,165],size:[65,140],
})
export const lensSettings={...lensDefaults,bypass:false,diagnostic:false,pointOffset:0}
try{
  const saved=JSON.parse(localStorage.getItem(STORAGE_KEY))
  if(saved){
    for(const [key,[min,max]] of Object.entries(lensRanges)){
      if(Number.isFinite(saved[key]))lensSettings[key]=T.MathUtils.clamp(saved[key],min,max)
    }
    if(saved.focusVersion===2&&saved.focusMode==='manual')lensSettings.focusMode='manual'
  }
}catch{
  // The preview still works when browser storage is unavailable.
}
export function saveLensSettings(){
  try{
    const {bypass,diagnostic,pointOffset,...values}=lensSettings
    localStorage.setItem(STORAGE_KEY,JSON.stringify({...values,focusVersion:2}))
  }catch{
    // Keep the current values in memory.
  }
}

// Optical attachment, in the same MSAA pass as the architecture. R is
// unbiased eye depth, G the circle-of-confusion fraction at this surface,
// B the protected object, A actual geometry coverage (zero in empty sky).
// Evaluate the nonlinear lens function *before* resolving MSAA samples.
export const opticalSurface = /* glsl */`
  uniform vec4 uLens;
  uniform float uDepthRange;
  vec4 opticalSurface(float signal,float protectedPart){
    float separation=1./gl_FragCoord.w-uLens.z;
    float coc=smoothstep(.025,.26,separation/(max(4.,uLens.z)*uDepthRange));
    // With at most four MSAA samples, even one sharp foreground sample
    // limits the resolved value to .75. Reserve [.8,1] for eligible
    // surfaces; a thin unselected rail is neither a donor nor a receiver.
    float support=coc>.001&&protectedPart==0. ? .8+.2*coc:0.;
    return vec4(signal,support,protectedPart,1.);
  }
`

const optics = /* glsl */`
  uniform vec4 uLens;
  uniform vec2 uExtent;
  uniform sampler2D uOptics;
  uniform bool uCinema;
  // Never hardware-interpolate depth across a railing or an alpha cutout.
  vec4 surfaceAt(ivec2 xy){
    vec4 s=texelFetch(uOptics,xy,0);
    if(s.a>0.){
      if(s.a<1.)s.rgb/=s.a;
      if(uCinema)s.b=step(.5,s.b);
      s.g=clamp((s.g-.8)*5.,0.,1.);
    }
    return s;
  }
  float apertureAt(vec2 uv){
    float edge=smoothstep(.18,1.,length((uv-uLens.xy)*uExtent));
    return uLens.w*(24.+8.*edge);
  }
  // Relative eye distance in the encoded domain, including an R8
  // quantisation allowance. Reject both nearer and farther layers.
  float sameLayer(float a,float b){
    float gap=max(abs(a-b)-.004,0.);
    return 1.-smoothstep(.012,.068,gap/max(.015,a*(1.-b)));
  }
`

// Half-size gather. Both the receiver and every contributing surface have
// to admit the sample. An empty pixel has no depth of its own, so a blurred
// silhouette can extend into it only by that silhouette's own radius.
const blur = /* glsl */`
  varying vec2 vUv;
  uniform sampler2D uImage;
  uniform vec2 uPixel;
  layout(location=1) out highp vec4 softDepth;
  ${optics}
  void main(){
    ivec2 size=textureSize(uOptics,0);
    ivec2 xy=ivec2(vUv*vec2(size));
    vec4 center=surfaceAt(xy);
    bool empty=center.a==0.;
    float radius=apertureAt(vUv)*(empty?1.:center.g);
    softDepth=vec4(0.);
    gl_FragColor=vec4(0.);
    if(center.b>0.||radius<.2)return;

    // A four-phase disk gives adjacent half-size pixels complementary
    // sample positions, without noise that changes from frame to frame.
    float phase=dot(mod(floor(gl_FragCoord.xy),2.),vec2(1.5707963,3.1415927));
    phase+=6.283185*fract(dot(floor(gl_FragCoord.xy*.5),vec2(.75487767,.56984029)));
    vec2 axis=vec2(cos(phase),sin(phase));
    // Keep near spill separate from the current layer. Farther samples
    // can only fill the uncovered part of an already defocused surface.
    vec4 layer=empty?vec4(0.):texelFetch(uImage,xy,0);
    vec4 front=vec4(0.),behind=vec4(0.);
    float layerW=1.,frontW=0.,behindW=0.;
    // Same 32 samples. Rotate the disk once per pixel and use the
    // multiplicative recurrence of exp(-1.6*(i+.5)/32).
    float nextWeight=.975309912;
    for(int i=0;i<32;i++){
      float t=(float(i)+.5)/32.;
      axis=mat2(-.737369,.67549,-.67549,-.737369)*axis;
      float offset=sqrt(t)*radius;
      vec2 pos=vUv+axis*offset*uPixel;
      ivec2 samplePos=clamp(ivec2(pos*vec2(size)),ivec2(0),size-1);
      vec4 m=surfaceAt(samplePos);
      float weight=nextWeight; nextWeight*=.951229425;
      if(m.a==0.){behindW+=weight;continue;}
      if(m.b>0.||m.g==0.)continue;
      float support=apertureAt(pos)*m.g;
      float spill=1.-smoothstep(max(0.,support-1.),support+1.,offset);
      if(spill<=0.){if(empty)frontW+=weight;continue;}
      vec4 color=texelFetch(uImage,samplePos,0);
      if(empty){
        front+=color*weight*spill;
        frontW+=weight;
        continue;
      }
      float same=sameLayer(center.r,m.r);
      float own=weight*same*spill;
      layer+=color*own;
      layerW+=own;
      float other=weight*(1.-same);
      if(m.r<center.r){
        front+=color*other*spill;
        frontW+=other*spill;
      }else{
        // Do not gather from behind unless *both* footprints reach
        // this position. In particular, a sharp occluder has no holes.
        behind+=color*other*spill;
        behindW+=other*spill;
      }
    }
    float total=layerW+frontW+behindW;
    vec4 result=layer/layerW;
    float uncovered=behindW/(layerW+behindW);
    if(behindW>0.)result=mix(result,behind/behindW,uncovered*smoothstep(.08,.78,center.g));
    gl_FragColor=result*(1.-frontW/total)+front/total;
    softDepth=vec4(center.r,center.g,center.a,1.);
  }
`

export const lensComposite = /* glsl */`
  uniform sampler2D uSoft,uSoftDepth;
  uniform bool uDiagnostic;
  ${optics}
  vec4 diagnose(vec4 sharp,vec4 surface){
    if(surface.a==0.)return sharp;
    vec3 tint=mix(vec3(.19,.49,.99),vec3(1.,.57,.09),smoothstep(.2,1.65,surface.g*apertureAt(vUv)));
    tint=mix(tint,vec3(.04,.92,.69),surface.b);
    return vec4(mix(sharp.rgb,tint*sharp.a,.64),sharp.a);
  }
  vec4 develop(vec4 sharp){
    if(!uDiagnostic&&uLens.w==0.)return sharp;
    vec4 target=surfaceAt(ivec2(gl_FragCoord.xy));
    if(uDiagnostic)return diagnose(sharp,target);
    bool empty=target.a==0.;
    float radius=apertureAt(vUv)*target.g;
    if(target.b>0.||(!empty&&radius<.2))return sharp;

    // Resolve neighbouring taps independently against full-size geometry.
    // Bilinear filtering a depth first can invent a surface that isn't there.
    ivec2 size=textureSize(uSoft,0);
    vec2 p=vUv*vec2(size)-.5;
    vec4 sum=vec4(0.),feather=vec4(0.);
    float total=0.,featherW=0.;
    ivec2 base=ivec2(floor(p+.5));
    float falloff=mix(1.85,.58,smoothstep(1.,6.,empty?apertureAt(vUv):radius));
    // Factor the separable 3x3 kernel and fold the clamped borders.
    ivec3 xs=clamp(base.x+ivec3(-1,0,1),0,size.x-1);
    ivec3 ys=clamp(base.y+ivec3(-1,0,1),0,size.y-1);
    vec3 dx=vec3(xs)-p.x,dy=vec3(ys)-p.y;
    vec3 wx=exp(-dx*dx*falloff),wy=exp(-dy*dy*falloff);
    for(int i=0;i<9;++i){
      ivec2 q=ivec2(xs[i%3],ys[i/3]);
      vec4 layer=texelFetch(uSoftDepth,q,0);
      if(layer.a==0.)continue;
      bool sky=layer.b==0.;
      float weight=wx[i%3]*wy[i/3];
      vec4 sampleColor=texelFetch(uSoft,q,0);
      // A subpixel branch or gap may have no matching centre in the
      // reduced image. Only use a blurred silhouette for that fallback.
      if((sky||layer.g>.45)&&(empty||target.g>.45)){
        feather+=sampleColor*weight;
        featherW+=weight;
      }
      if(empty!=sky)continue;
      if(!empty)weight*=sameLayer(target.r,layer.r)*(1.-smoothstep(.06,.31,abs(target.g-layer.g)));
      sum+=sampleColor*weight;
      total+=weight;
    }
    if(total<.0001&&featherW<.0001)return sharp;
    vec4 soft=total<.0001?feather/featherW:sum/total;
    if(empty)return soft+sharp*(1.-soft.a);
    return mix(sharp,soft,smoothstep(.2,1.65,radius));
  }
`

const {clamp,smoothstep,lerp}=T.MathUtils
export function createLens(renderer,uniforms){
  const low=new T.WebGLRenderTarget(1,1,{count:2,depthBuffer:false})
  const lens=new T.Vector4(.5,.5,200,0),extent=new T.Vector2()
  Object.assign(uniforms,{uLens:{value:lens},uDiagnostic:{value:false},uExtent:{value:extent},uDepthRange:{value:1},uSoft:{value:low.textures[0]},uSoftDepth:{value:low.textures[1]}})
  const pass=new FullScreenQuad(new T.ShaderMaterial({
    depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false,
    uniforms:{uCinema:uniforms.uCinema,uImage:uniforms.uImage,uOptics:uniforms.uOptics,uPixel:uniforms.uPixel,
      uLens:uniforms.uLens,uExtent:uniforms.uExtent},
    vertexShader:'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader:blur
  }))
  // A separate, non-interactive layer beneath the pins keeps the light
  // vignette even when the sharp overview bypasses both fullscreen passes.
  const shade=document.createElement('div')
  shade.id='lens-vignette'
  shade.setAttribute('aria-hidden','true')
  renderer.domElement.after(shade)
  const point=new T.Vector3(),surface=new T.Vector3(),ray=new T.Ray()
  let previous,stop=25,shadeKey=''
  function focus(camera,now,pose,box,anchor,width,height,cut,reduced,detail,pointMode=false){
    const usable=width-pose.offset
    const d=pose.distance
    const proximity=1-smoothstep(d,12,145)
    const vignette=cut?0:proximity
    const radius=lerp(.57,.51,vignette)*Math.hypot(usable,height)*lensSettings.size/100
    uniforms.uDiagnostic.value=!cut&&!lensSettings.bypass&&lensSettings.diagnostic
    uniforms.uDepthRange.value=lensSettings.depth/100
    extent.set(width/radius,height/radius)
    // Interpolate stops logarithmically, then use the entrance pupil (1/N)
    // for the blur radius. Most separation appears on the last approach.
    stop=cut?25:Math.pow(25,smoothstep(Math.log(d),Math.log(9),Math.log(182)))
    const strength=Math.max(0,(1/stop-1/25)/.96)
    const opticalStrength=strength*smoothstep(strength,.029,.063)
    // Keep some separation at the fitted camera distance, even on a
    // narrow viewport. The protected mask still keeps the subject sharp.
    const manual=!cut&&lensSettings.focusMode==='manual'
    const baseBlur=(detail||manual)&&!cut?Math.max(.70,opticalStrength):opticalStrength
    const blurStrength=lensSettings.bypass?0:baseBlur*lensSettings.blur/100
    let x=.5*usable/width,y=.5+pose.offsetY/height,z=d
    if(!cut&&(box||anchor)){
      if(box)box.getCenter(point)
      else point.copy(anchor)
      surface.copy(point)
      if(box&&!box.containsPoint(camera.position)){
        ray.origin.copy(camera.position)
        ray.direction.subVectors(point,camera.position).normalize()
        ray.intersectBox(box,surface)
      }
      z=-surface.applyMatrix4(camera.matrixWorldInverse).z
      point.project(camera)
      if(z>.1){
        x=clamp(.5+.5*point.x,.09*usable/width,.91*usable/width)
        y=clamp(.5+.5*point.y,.12,.88)
      }else z=d
    }
    if(manual)z=lensSettings.focusDistance
    if(pointMode&&!cut)z=Math.max(camera.near,z+lensSettings.pointOffset)
    // Smooth the centre and focal distance separately from camera controls.
    const dt=previous==null?0:Math.min(.05,Math.max(.001,(now-previous)*.001))
    const k=reduced||previous==null?1:1-Math.exp(-18*dt)
    previous=now
    lens.x=lerp(lens.x,x,k)
    lens.y=lerp(lens.y,y,k)
    lens.z=lerp(lens.z,z,k)
    lens.w=lerp(lens.w,blurStrength,k)
    const settling=Math.abs(lens.x-x)*width>.35||Math.abs(lens.y-y)*height>.35||
      Math.abs(lens.w-blurStrength)>.003||(lens.w>.003&&Math.abs(lens.z-z)>.018)
    if(!settling)lens.set(x,y,z,blurStrength)
    else if(blurStrength===0&&lens.w<.003)lens.w=0
    const key=Math.round(lens.x*width)+'px '+Math.round((1-lens.y)*height)+'px'
    const edge=lensSettings.bypass?0:lerp(.052,.108,vignette)*lensSettings.vignette/100
    const tint=multiplier=>'rgba(19,24,29,'+(edge*multiplier).toFixed(3)+')'
    const gradient='radial-gradient(circle '+Math.round(radius)+'px at '+key+
      ',transparent 29%,'+tint(.18)+' 55%,'+tint(.85)+' 92%,'+tint(1)+' 100%)'
    if(gradient!==shadeKey){shade.style.background=gradient;shadeKey=gradient}
    return settling
  }
  function prepare(width,height,divisor=2,moving=false){
    if(lens.w===0||uniforms.uDiagnostic.value)return
    // At 4K the out-of-focus disk can be 90 physical pixels across.
    // Space its 32 contributors on a wider grid only during movement.
    // The occlusion mask, focused edges and colour stay full resolution.
    // A stationary redraw always restores the presentation grid.
    if(moving&&uniforms.uCinema.value&&width*height>4200000&&
       renderer.getPixelRatio()*lens.w*24>=24)divisor=Math.max(divisor,4)
    low.setSize(Math.ceil(width/divisor),Math.ceil(height/divisor))
    renderer.setRenderTarget(low)
    pass.render(renderer)
  }
  return {focus,prepare,release:()=>low.setSize(1,1),active:()=>lens.w>0||uniforms.uDiagnostic.value,depth:()=>lens.z,
    state:()=>({stop,depth:lens.z,center:[lens.x,lens.y],strength:lens.w,blur:lens.w>0})}
}
