import * as T from 'three'
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js'
import './frost.css'

// Replace many independently composited backdrop filters with one shared
// optical surface. The DOM still owns tint, text, rim, shadow and hit tests.
// All offsets and radii are CSS pixels, even with a supersampled canvas.
const gaussian=/* glsl */`
  uniform sampler2D image;
  vec4 frost(vec2 uv,vec2 stride){
    vec4 total=.126*texture2D(image,uv);
    // Adjacent taps of a 17-tap Gaussian folded into bilinear samples.
    vec2 d=stride*1.463;
    total+=.223*(texture2D(image,uv+d)+texture2D(image,uv-d));
    d=stride*3.414;
    total+=.138*(texture2D(image,uv+d)+texture2D(image,uv-d));
    d=stride*5.368;
    total+=.059*(texture2D(image,uv+d)+texture2D(image,uv-d));
    d=stride*7.324;
    total+=.017*(texture2D(image,uv+d)+texture2D(image,uv-d));
    return total;
  }
`
const horizontal=/* glsl */`
  varying vec2 uv0;
  uniform vec2 stepUV;
  ${gaussian}
  void main(){gl_FragColor=frost(uv0,vec2(stepUV.x,0.));}
`
const plate=/* glsl */`
  varying vec2 delta,halfSize,screenUV;
  varying float sheet;
  uniform vec2 size,stepUV;
  uniform vec3 sky,end;
  uniform bool night;
  ${gaussian}
  // CSS backdrop below the transparent studio grid and shadow receiver.
  vec3 studio(){
    vec2 axis=vec2(.309017,.951057);
    float t=dot(screenUV*size,axis)/dot(size,axis);
    vec2 center=night?vec2(.48,.43):vec2(.48,.44);
    vec2 radii=night?vec2(.63,.58):vec2(.73,.66);
    float f=max(0.,1.-length((screenUV-center)/radii));
    return mix(mix(sky,end,t),night?vec3(.518,.604,.729):vec3(1.),f*(night?.161:.333));
  }
  void main(){
    float r=sheet>.5?27.:min(halfSize.x,halfSize.y);
    float d=length(max(abs(delta)-halfSize+r,0.))-r;
    float a=clamp(.5-d/max(.001,fwidth(d)),0.,1.);
    if(a<=0.)discard;
    vec2 uv=vec2(screenUV.x,1.-screenUV.y);
    vec2 stride=vec2(0.,stepUV.y);
    vec4 sum;
    if(sheet>.5){
      // Wider reading surface. Variances add, so only the difference
      // between 19 and 32 px remains to be convolved on the horizontal.
      vec2 dx=vec2(36./size.x,0.);
      stride*=night?1.62:1.68;
      sum=.5*frost(uv,stride)+.25*(frost(uv+dx,stride)+frost(uv-dx,stride));
    }else sum=frost(uv,stride);
    vec3 rgb=sum.rgb+(1.-sum.a)*studio();
    vec3 luma=vec3(dot(rgb,vec3(.213,.715,.072)));
    if(sheet>.5)rgb=night?.51*mix(rgb,luma,.12):.8658*mix(rgb,luma,.05)+.13;
    else rgb=night?.74*mix(rgb,luma,.15):(.836*rgb+.1);
    gl_FragColor=vec4(rgb,a);
  }
`

export function createFrost(renderer,invalidate){
  const gl=renderer.getContext()
  const single=!gl.getContextAttributes().antialias
  const root=document.documentElement
  const accessible=matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)')
  const surface=renderer.domElement.parentElement
  const markerLayer=document.querySelector('#markers'),panel=document.querySelector('#panel')
  const tools=document.querySelector('.tools')
  const small=new T.WebGLRenderTarget(1,1,{depthBuffer:false}),soft=small.clone()
  const camera=new T.OrthographicCamera()
  const size=new T.Vector2(),stepUV=new T.Vector2(),sky=new T.Color(),end=new T.Color()
  const max=40
  const rects=new T.InstancedBufferAttribute(new Float32Array(max*4),4).setUsage(T.DynamicDrawUsage)
  const geo=new T.InstancedBufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3))
  geo.setIndex([0,2,1,0,3,2])
  geo.setAttribute('box',rects)
  const prefilter=new FullScreenQuad(new T.ShaderMaterial({
    toneMapped:false,depthTest:false,depthWrite:false,blending:T.NoBlending,
    uniforms:{image:{value:small.texture},stepUV:{value:stepUV}},
    vertexShader:'varying vec2 uv0; void main(){uv0=uv; gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:horizontal
  }))
  const material=new T.ShaderMaterial({
    transparent:true,toneMapped:false,depthTest:false,depthWrite:false,
    uniforms:{image:{value:soft.texture},size:{value:size},stepUV:{value:stepUV},
      night:{value:false},sky:{value:sky},end:{value:end}},
    vertexShader:`
      attribute vec4 box;
      uniform vec2 size;
      varying vec2 delta,halfSize,screenUV;
      varying float sheet;
      void main(){
        sheet=step(box.w,0.);
        halfSize=abs(box.zw);
        delta=position.xy*(halfSize+.5);
        screenUV=(box.xy+delta)/size;
        gl_Position=vec4((screenUV*2.-1.)*vec2(1.,-1.),0.,1.);
      }
    `,
    fragmentShader:plate
  })
  const mesh=new T.Mesh(geo,material)
  mesh.frustumCulled=false
  let arrows=[],gallery,fixed=[],enabled=false,sliding=false
  function measure(){
    gallery=document.querySelector('#site-gallery')
    arrows=gallery?.querySelectorAll('.gallery-nav button')||[]
    fixed=[]
    for(const control of surface.querySelectorAll('.head-actions button,.tools>.round,.tools>.stack,#hint button,#trail:not(:empty),#panel:not([hidden]),#orbit-gizmo')){
      const {x,y,width,height}=control.getBoundingClientRect()
      if(!width||!height)continue
      const k=control.id==='orbit-gizmo'?44/104:.5
      fixed.push([x+width/2,y+height/2,width*k,control===panel?-height*k:height*k])
    }
  }
  // Expanding a floor plan resizes the sheet without a window resize.
  // Phones use native glass. Avoid measuring a second layout while the
  // breadcrumbs and time controls are resizing behind a full-screen tour.
  const layout=new ResizeObserver(()=>{measure();invalidate()})
  const plates=[panel,tools,document.querySelector('#trail')]
  accessible.addEventListener('change',invalidate)
  for(const type of ['transitionrun','transitionend','transitioncancel'])tools.addEventListener(type,e=>{
    if(e.target!==tools||e.propertyName!=='right')return
    sliding=type==='transitionrun'
    if(!sliding)measure()
    invalidate()
  })
  function draw(width,height,pins,allowed){
    const use=single&&allowed&&width>=900&&height>=466&&!sliding&&!accessible.matches
    if(use!==enabled){
      enabled=use
      surface.classList.toggle('shared-frost',use)
      if(use){
        for(const node of plates)layout.observe(node)
        measure()
      }else{
        layout.disconnect()
        small.setSize(1,1);soft.setSize(1,1)
      }
    }
    if(!use)return
    let n=0
    for(const box of fixed)rects.setXYZW(n++,...box)
    if(!markerLayer.classList.contains('arriving')&&gallery&&!gallery.hidden&&gallery.classList.contains('physical')){
      for(const arrow of arrows)if(arrow.glassCenter&&!arrow.classList.contains('obscured'))
        rects.setXYZW(n++,arrow.glassCenter.x,arrow.glassCenter.y,16,16)
    }
    if(!markerLayer.classList.contains('arriving')){
      for(const {a,b,rect} of pins)if(n<max)rects.setXYZW(n++,a,b,(rect.right-rect.left)/2,(rect.bottom-rect.top)/2)
    }
    if(!n)return
    geo.instanceCount=n
    rects.needsUpdate=true
    size.set(width,height)
    sky.set(root.style.getPropertyValue('--sky')).convertLinearToSRGB()
    end.set(root.style.getPropertyValue('--sky-end')).convertLinearToSRGB()
    const dark=material.uniforms.night.value=root.classList.contains('dark')
    const sigma=dark?21:19
    stepUV.set(sigma/(3.14*width),sigma/(3.14*height))
    // One GPU-only downsample after the 3D scene. Finish the vertical
    // convolution only on the pixels actually covered by controls.
    small.setSize(Math.ceil(width/6),Math.ceil(height/6))
    soft.setSize(small.width,small.height)
    renderer.setRenderTarget(small)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null)
    gl.blitFramebuffer(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,0,0,small.width,small.height,gl.COLOR_BUFFER_BIT,gl.LINEAR)
    // Restore both bindings explicitly. Three tracks FRAMEBUFFER, not READ.
    renderer.setRenderTarget(soft)
    prefilter.render(renderer)
    renderer.setRenderTarget(null)
    const clear=renderer.autoClear
    renderer.autoClear=false
    renderer.render(mesh,camera)
    renderer.autoClear=clear
  }
  return {measure,draw}
}

