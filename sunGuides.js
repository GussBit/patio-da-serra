import {BufferGeometry,DoubleSide,Float32BufferAttribute,MathUtils,Mesh,ShaderMaterial,Vector2} from 'three'

// The two circles intersect on the horizon. A centre below grade keeps
// the meridian's crown in frame. Intersect it with the true solar ray.
// The outer corners of the clock and date sit about 52 m from the centre.
export const solarRadius=56
const radius=solarRadius, sink=30, ground=-.79
const radians=Math.PI/180
const reach=angle=>Math.hypot(radius,sink*Math.sin(angle))-sink*Math.sin(angle)

function drafting(){
  const pos=[],tangent=[],pen=[],indices=[]
  // One indexed strip per stroke, extruded in CSS pixels by the vertex shader.
  function stroke(points,width,opacity,kind){
    let base=pos.length/3
    for(let i=0;i<points.length;i++){
      const a=points[Math.max(0,i-1)],b=points[Math.min(i+1,points.length-1)]
      for(const side of [-1,1]){
        pos.push(...points[i])
        tangent.push(b[0]-a[0],b[1]-a[1],b[2]-a[2])
        pen.push(side,width,opacity,kind)
      }
      if(i)indices.push(base-2,base-1,base,base,base-1,base+1)
      base+=2
    }
  }
  const horizon=(a,r=radius)=>[Math.sin(a)*r,ground,Math.cos(a)*r]
  const section=(a,dr=0)=>{
    const d=reach(a)+dr
    return [0,ground+Math.sin(a)*d,Math.cos(a)*d]
  }
  stroke(Array.from({length:241},(_,i)=>horizon(i*Math.PI/120)),10,.082,0)
  for(let i=0;i<36;i++){
    const a=i*Math.PI/18,major=i%9===0
    stroke([horizon(a,radius-.24),horizon(a,radius+(major?.87:.34))],major?1.5:1.15,major?.24:.16,0)
  }
  stroke(Array.from({length:141},(_,i)=>section(i*Math.PI/140)),11,.094,1)
  for(let i=1;i<12;i++){
    const a=i*Math.PI/12
    stroke([section(a,-.18),section(a,i%3===0?.65:.3)],1.15,.17,1)
  }
  stroke([[0,ground,radius-1.15],[0,ground,radius+.8]],2.1,.54,2)
  // Two camera-facing quads for the bearing and sun. No bitmap or DOM hitbox.
  for(const [id,extent] of [[3,3.1],[4,18]]){
    const k=pos.length/3
    for(const [x,y] of [[-1,-1],[1,-1],[-1,1],[1,1]]){
      pos.push(0,0,0)
      tangent.push(x,y,extent)
      pen.push(0,0,1,id)
    }
    indices.push(k,k+1,k+2,k+2,k+1,k+3)
  }
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(pos,3))
  geometry.setAttribute('aTangent',new Float32BufferAttribute(tangent,3))
  geometry.setAttribute('aPen',new Float32BufferAttribute(pen,4))
  geometry.setIndex(indices)
  return geometry
}

export function createSunGuides(scene){
  const uniforms={
    uPixelStep:{value:new Vector2()},uBandScale:{value:1},uBearing:{value:0},uNorth:{value:0},
    uHeight:{value:0},uDistance:{value:0},uInk:{value:1}
  }
  const material=new ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,depthTest:true,toneMapped:false,
    side:DoubleSide,forceSinglePass:true,
    vertexShader:`
      attribute vec3 aTangent;
      attribute vec4 aPen;
      uniform vec2 uPixelStep;
      uniform float uNorth,uBearing,uHeight,uDistance,uBandScale;
      varying vec4 vPen;
      vec3 orient(vec3 p,float a){
        float c=cos(a),s=sin(a);
        return vec3(p.x*c+p.z*s,p.y,p.z*c-p.x*s);
      }
      void main(){
        float kind=aPen.w;
        float bearing=kind==0.?uNorth:uBearing;
        vec3 p=position;
        if(kind>=3.){
          float a=kind==3.?0.:uHeight;
          float r=kind==3.?${radius}.:uDistance;
          p=vec3(0.,${ground}+r*sin(a),r*cos(a));
        }
        vec4 clip=projectionMatrix*modelViewMatrix*vec4(orient(p,bearing),1.);
        vec2 offset;
        if(kind>=3.){
          offset=aTangent.xy*aTangent.z;
          vPen=vec4(offset,1.,kind);
        }else{
          vec4 dir=projectionMatrix*modelViewMatrix*vec4(orient(aTangent,bearing),0.);
          vec2 axis=(dir.xy*clip.w-clip.xy*dir.w)/uPixelStep;
          float halfWidth=aPen.y*.5*(aPen.y>3. ? uBandScale : 1.);
          float side=aPen.x*(halfWidth+.72);
          offset=vec2(-axis.y,axis.x)/max(length(axis),.00001)*side;
          vPen=vec4(side,halfWidth,aPen.z,kind);
          if(kind==1.){
            float a=atan(p.y-(${ground}),p.z);
            float visibleArc=1.-smoothstep(uHeight-.009,uHeight+.009,a);
            vPen.z*=mix(1.,.56,smoothstep(1.32,2.7,a));
            vPen.z+=visibleArc*(aPen.y>3. ? .088 : .112);
            vPen.w+=visibleArc;
          }
        }
        clip.xy+=offset*uPixelStep*clip.w;
        gl_Position=clip;
      }`,
    fragmentShader:`
      uniform float uInk;
      varying vec4 vPen;
      void main(){
        vec3 bronze=vec3(.44,.184,.032);
        vec3 gold=vec3(.99,.59,.12);
        float alpha;
        vec3 ink;
        if(vPen.w<2.5){
          // A translucent brushed band with a soft shoulder, no opaque centre line.
          float feather=max(.55,.48*vPen.y);
          alpha=(1.-smoothstep(vPen.y-feather,vPen.y+.55,abs(vPen.x)))*vPen.z;
          ink=mix(vec3(.073,.085,.082),bronze,max(vPen.w-1.,0.));
        }else{
          float r=length(vPen.xy);
          float foot=step(vPen.w,3.5);
          float core=1.-smoothstep(mix(3.4,1.4,foot),mix(4.45,2.3,foot),r);
          float rim=(1.-smoothstep(.02,1.02,abs(r-6.7)))*(1.-foot);
          alpha=core+(.41*rim+.21*exp(-.014*r*r))*(1.-foot);
          ink=mix(gold,mix(vec3(1.,.905,.46),bronze,foot),core);
        }
        gl_FragColor=vec4(ink,min(1.,alpha)*uInk);
        #include <colorspace_fragment>
      }`
  })
  const mark=new Mesh(drafting(),material)
  mark.name='Azimute e altura do Sol'
  mark.frustumCulled=false
  mark.raycast=()=>{}
  mark.renderOrder=-18
  mark.visible=false
  scene.add(mark)
  return function update(sample,width,height,scale,visible){
    if(!visible){mark.visible=false;return}
    const elevation=sample.altitude*radians
    const strength=MathUtils.smoothstep(sample.altitude,-1,1.2)*MathUtils.smoothstep(scale,.5,.84)
    mark.visible=strength>.001
    if(!mark.visible)return
    uniforms.uInk.value=strength
    uniforms.uBandScale.value=MathUtils.clamp(Math.min(width/1180,height/800),.55,1.25)
    uniforms.uPixelStep.value.set(2/width,2/height)
    uniforms.uHeight.value=Math.max(0,elevation)
    uniforms.uDistance.value=reach(uniforms.uHeight.value)
    uniforms.uNorth.value=sample.site.north*radians
    uniforms.uBearing.value=sample.sceneAzimuth
  }
}
