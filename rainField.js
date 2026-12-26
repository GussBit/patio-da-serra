import * as T from 'three'
import {houses} from './catalog.js'
import {weather} from './weather.js'

// Horizontal catch surfaces, in the same metres and datum as architectureSource.
// Intersect the slanted trajectory once. The roof at the crossing can be
// different from the building directly above the eventual ground point.
const caps=[
  [-16.84,-10.02,4.26,2.47,23.62],[-9.21,-4.99,2.89,2.44,23.23],
  [-15,-7,10.31,7.21,20.52],[-10.4,-15.12,2.48,1.18,3.12],
  [-1.42,20.17,4.45,1.55,3.43],[-14,17,4.25,1.96,3.38]
]
for(const [id,[x,z]] of Object.entries(houses)){
  const side=Number(id.slice(1))%2?1:-1
  caps.push([x,z+.22,5.01,5.08,6.56],[x+side*1.4,z-2.52,2.21,1.59,7.61],
    [x+.8,z-4.59,1.34,.80,2.95])
  if(id==='C01'||id==='C04')caps.push([x+side*1.86,z+1.75,2.21,1.97,8.96])
}
caps.sort((a,b)=>b[4]-a[4])
const parasols=[[-18.54,4.14],[-7.88,4.14],[-7.88,13.04]]
const capacity=8200

function trajectories(){
  const geo=new T.InstancedBufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute([-1,0,0,1,0,0,1,1,0,-1,1,0],3))
  geo.setIndex([0,1,2,0,2,3])
  const paths=new Float32Array(capacity*4),phases=new Float32Array(capacity*4)
  let seed=857387
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  for(let i=0;i<capacity;i++){
    const x=(rand()-.5)*59.2,z=(rand()-.5)*43.3
    const dx=.068+.052*rand(),dz=-.035+.039*rand()
    const pool=Math.abs(x+13)<7.89&&Math.abs(z-8.3)<2.64
    let y=pool?.15:.181
    for(const [cx,cz,w,d,h] of caps){
      if(Math.abs(x-h*dx-cx)<=w&&Math.abs(z-h*dz-cz)<=d){y=h;break}
    }
    if(y<1)for(const [cx,cz] of parasols){
      const distance=Math.hypot(x-2.55*dx-cx,z-2.55*dz-cz)
      if(distance<1.34){y=2.85-.35*distance;break}
    }
    paths.set([x,z,y,dx],4*i)
    phases.set([dz,rand(),7.5+4.25*rand(),pool?2:y<1?1:0],4*i)
  }
  geo.setAttribute('pathData',new T.InstancedBufferAttribute(paths,4))
  geo.setAttribute('phaseData',new T.InstancedBufferAttribute(phases,4))
  return geo
}

const vertexShader=/* glsl */`
  attribute vec4 pathData,phaseData;
  uniform float uRain,uClock,uFreeze;
  uniform vec2 uCss;
  varying vec2 vLocal;
  varying float vWeight,vRing;
  void main(){
    float floorY=pathData.z,speed=phaseData.z;
    vec2 slope=vec2(pathData.w,phaseData.x);
    float top=28.+phaseData.y*3.;
    float lifetime=(top-floorY)/speed;
    float splash=.115*phaseData.w;
    float cycle=lifetime+splash;
    float remaining=lifetime-fract(phaseData.y+uClock*(1.-uFreeze)/cycle)*cycle;
    float y=floorY+max(0.,remaining)*speed;
    vec2 xz=pathData.xy-y*slope;
    vec3 point=vec3(xz.x,y,xz.y);
    vec4 eye=viewMatrix*vec4(point,1.);
    float depth=-eye.z;
    vLocal=position.xy;
    vRing=0.;
    vWeight=0.;
    if(depth<.95){gl_Position=vec4(2.,2.,2.,1.);return;}
    float brightness=.62+.38*fract(phaseData.y*75.83);
    float weight=brightness*smoothstep(.0,1.1,30.-abs(xz.x))*smoothstep(.0,1.,22.-abs(xz.y));
    weight*=smoothstep(.95,4.,depth)*smoothstep(.0,7.5,top-y);
    if(remaining<0.){
      // The same instance becomes an expanding crown at the exact impact.
      float f=clamp(-remaining/max(splash,.001),0.,1.);
      float radius=(.035+.105*f)*phaseData.w;
      vLocal.y=position.y*2.-1.;
      point.xz+=vLocal*radius;
      point.y+=.006+.034*f*(1.-f);
      gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
      vRing=1.;
      weight*=1.-f;
    }else{
      // Project a short exposure of the drop's physical path. Widen only
      // across its screen-space normal, retaining true depth along the streak.
      vec3 trail=vec3(-slope.x,1.,-slope.y)*speed*(.031+.021*uRain);
      vec4 base=projectionMatrix*eye;
      vec4 tip=base+projectionMatrix*viewMatrix*vec4(trail,0.);
      vec2 delta=(tip.xy/tip.w-base.xy/base.w)*uCss;
      float len=length(delta);
      vec2 normal=vec2(-delta.y,delta.x)/max(.001,len);
      gl_Position=mix(base,tip,position.y);
      float width=1.12+min(.68,projectionMatrix[1][1]*uCss.y*.003/depth);
      gl_Position.xy+=position.x*normal*width*gl_Position.w/uCss;
      weight*=smoothstep(.1,2.,len);
    }
    vWeight=weight*smoothstep(0.,.25,uRain)*(.40+.60*uRain);
  }
`

const fragmentShader=/* glsl */`
  uniform float uNight;
  uniform bool uHDR;
  varying vec2 vLocal;
  varying float vWeight,vRing;
  // Transparent black leaves commercial coverage and optical IDs untouched.
  layout(location=1) out highp vec4 mask;
  layout(location=2) out highp vec4 optics;
  void main(){
    float alpha;
    if(vRing>.5){
      float r=length(vLocal);
      alpha=.44*(1.-smoothstep(.08,.30,abs(r-.70)));
    }else{
      float feather=1.-smoothstep(.04,1.,abs(vLocal.x));
      alpha=.56*feather*smoothstep(0.,.17,vLocal.y)*(1.-smoothstep(.19,1.,vLocal.y));
    }
    vec3 light=mix(vec3(.62,.78,.90),vec3(.31,.47,.73),uNight);
    gl_FragColor=vec4(light,alpha*vWeight);
    if(!uHDR)gl_FragColor=sRGBTransferOETF(gl_FragColor);
    mask=vec4(0.);
    optics=vec4(0.);
  }
`

export function createRainField(scene){
  let mesh
  function update(camera,config,night,visible,reduced){
    if(!visible||weather.rain.value<=.001){
      if(mesh)mesh.visible=false
      return
    }
    if(!mesh){
      const uniforms={uRain:weather.rain,uClock:weather.time,uFreeze:{value:0},uNight:{value:0},
        uHDR:{value:false},uCss:{value:new T.Vector2()}}
      const material=new T.ShaderMaterial({
        uniforms,vertexShader,fragmentShader,transparent:true,toneMapped:false,
        depthTest:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true
      })
      mesh=new T.Mesh(trajectories(),material)
      mesh.name='Chuva e respingos'
      mesh.frustumCulled=false
      mesh.raycast=()=>{}
      // Render after opaque façades but before the spatial navigation plate.
      mesh.renderOrder=-2
      mesh.onBeforeRender=renderer=>{
        const target=renderer.getRenderTarget()
        uniforms.uHDR.value=target?.texture.type===T.HalfFloatType
        renderer.getSize(uniforms.uCss.value)
      }
      scene.add(mesh)
    }
    const uniforms=mesh.material.uniforms
    uniforms.uNight.value=night
    uniforms.uFreeze.value=reduced?1:0
    const limit=config.compact?2000:config.mobile?3200:config.name==='ultra'?capacity:5400
    mesh.geometry.instanceCount=Math.ceil(limit*(.12+.88*weather.rain.value))
    mesh.visible=true
  }
  function dispose(){
    if(!mesh)return
    mesh.removeFromParent()
    mesh.geometry.dispose()
    mesh.material.dispose()
    mesh=null
  }
  return {update,dispose}
}
