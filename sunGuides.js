import {BufferGeometry,CanvasTexture,DoubleSide,LinearFilter,Float32BufferAttribute,MathUtils,Mesh,ShaderMaterial,Vector2,Vector3} from 'three'
import {solarSteps} from './solarClock.js'

// Project the sun and its daily track onto the same low sky dome.
// Its intersection with the ground is the compass ring.
export const solarRadius=63
const radius=solarRadius, sink=26, ground=-.79
const radians=Math.PI/180
const reach=angle=>Math.hypot(radius,sink*Math.sin(angle))-sink*Math.sin(angle)

// One small atlas for the eight bearings. The faceted compass points rotate
// with the plot while the lettering stays upright, including in plan view.
const names=['N','NE','L','SE','S','SO','O','NO']
function roseAtlas(redraw){
  const c=document.createElement('canvas')
  c.width=512;c.height=128
  const ctx=c.getContext('2d')
  const texture=new CanvasTexture(c)
  texture.minFilter=LinearFilter
  texture.generateMipmaps=false
  ctx.fillStyle='white'
  function ray(length,base,alpha){
    for(const side of [-1,1]){
      ctx.globalAlpha=alpha*(side<0?1:.43)
      ctx.beginPath();ctx.moveTo(0,-length)
      ctx.lineTo(side*base,0);ctx.lineTo(0,0)
      ctx.fill()
    }
  }
  names.forEach((name,i)=>{
    ctx.save()
    ctx.translate(32+64*i,32)
    if(i===0){
      for(let j=0;j<8;j++){
        ray(j===0?29:j%2?13:20,j%2?4:6,j%2?.67:1)
        ctx.rotate(Math.PI/4)
      }
      ctx.globalAlpha=1
      ctx.beginPath();ctx.arc(0,0,3.2,0,2*Math.PI);ctx.fill()
    }else{
      ray(28,i%2?9:11,1)
      ctx.rotate(Math.PI)
      ray(16,i%2?9:11,.86)
    }
    ctx.restore()
  })
  function letter(){
    ctx.clearRect(0,64,c.width,64)
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    names.forEach((name,i)=>{
      ctx.font=(i%2?'640 33px':'760 45px')+' "DM Sans Variable", sans-serif'
      ctx.fillText(name,32+i*64,98,58)
    })
    texture.needsUpdate=true
  }
  letter()
  document.fonts.ready.then(()=>{letter();redraw()})
  return texture
}

function drafting(){
  const pos=[],tangent=[],pen=[],indices=[]
  // One indexed strip per stroke, extruded in CSS pixels by the vertex shader.
  function stroke(points,width,opacity,kind,progress){
    let base=pos.length/3
    for(let i=0;i<points.length;i++){
      const a=points[Math.max(0,i-1)],b=points[Math.min(i+1,points.length-1)]
      for(const side of [-1,1]){
        pos.push(...points[i])
        tangent.push(b[0]-a[0],b[1]-a[1],b[2]-a[2])
        pen.push(side,width,kind===1?(progress??i/solarSteps):opacity,kind)
      }
      if(i)indices.push(base-2,base-1,base,base,base-1,base+1)
      base+=2
    }
  }
  const horizon=(a,r=radius)=>[Math.sin(a)*r,ground,Math.cos(a)*r]
  stroke(Array.from({length:241},(_,i)=>horizon(i*Math.PI/120)),10,.082,0)
  for(let i=0;i<72;i++){
    if(i%9===0)continue
    const a=i*Math.PI/36,major=i%3===0
    stroke([horizon(a,radius-.15),horizon(a,radius+(major?.76:.28))],major?1.3:1,major?.27:.16,0)
  }
  // Reserve the strip and ticks in the same draw as the compass.
  const trackStart=pos.length/3
  const empty=[0,0,0]
  stroke(Array(solarSteps+1).fill(empty),11,0,1)
  for(let i=1;i<12;i++)stroke([empty,empty],1.15,0,1,i/12)
  stroke([[0,ground,radius-1.15],[0,ground,radius+.8]],2.1,.54,2)
  function badge(id,extent,point=[0,0,0],index=0,shift=0){
    const k=pos.length/3
    for(const [x,y] of [[-1,-1],[1,-1],[-1,1],[1,1]]){
      pos.push(...point)
      tangent.push(x,y,extent)
      pen.push(index,shift,1,id)
    }
    indices.push(k,k+1,k+2,k+2,k+1,k+3)
  }
  // Zero azimuth is -Z. Positive geographic bearings advance clockwise.
  names.forEach((_,i)=>{
    const p=horizon(Math.PI-i*Math.PI/4)
    badge(5,i===0?14:i%2?6.5:9,p,i,i===0?6:0)
    badge(6,i===0?11:10,p,i,i===0?29:i%2?16:19)
  })
  badge(3,3.1)
  badge(4,31)
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(pos,3))
  geometry.setAttribute('aTangent',new Float32BufferAttribute(tangent,3))
  geometry.setAttribute('aPen',new Float32BufferAttribute(pen,4))
  geometry.setIndex(indices)
  const points=Array.from({length:solarSteps+1},()=>new Vector3())
  const direction=new Vector3(),across=new Vector3(),tick=new Vector3()
  const {position,aTangent}=geometry.attributes
  let currentPath
  function setPath(path){
    if(currentPath===path)return
    currentPath=path
    let vertex=trackStart
    function write(point,axis){
      for(let side=0;side<2;side++){
        position.setXYZ(vertex,point.x,point.y,point.z)
        aTangent.setXYZ(vertex++,axis.x,axis.y,axis.z)
      }
    }
    function axisAt(i){
      return direction.subVectors(points[Math.min(solarSteps,i+1)],points[Math.max(0,i-1)])
    }
    for(let i=0;i<=solarSteps;i++){
      const p=points[i].fromArray(path,3*i)
      // Rise/set refer to the upper limb. Keep the centre on the horizon
      // for the few minutes when the physical centre is just below it.
      p.y=Math.max(0,p.y)
      p.normalize().multiplyScalar(Math.hypot(radius,sink*p.y)-sink*p.y)
      p.y+=ground
    }
    for(let i=0;i<=solarSteps;i++)write(points[i],axisAt(i))
    for(let i=1;i<12;i++){
      const k=i*solarSteps/12,p=points[k]
      across.set(p.x,p.y-ground+sink,p.z).cross(axisAt(k)).normalize()
      write(tick.copy(p).addScaledVector(across,-.18),across)
      write(tick.copy(p).addScaledVector(across,i%3===0?.65:.3),across)
    }
    position.needsUpdate=aTangent.needsUpdate=true
  }
  return {geometry,setPath}
}

export function createSunGuides(scene,redraw){
  const uniforms={
    uCompass:{value:roseAtlas(redraw)},uActivity:{value:0},uLabelScale:{value:1},
    uPixelStep:{value:new Vector2()},uBandScale:{value:1},uBearing:{value:0},uNorth:{value:0},
    uProgress:{value:0},uHeight:{value:0},uDistance:{value:0},uInk:{value:1}
  }
  const material=new ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,depthTest:true,toneMapped:false,
    side:DoubleSide,forceSinglePass:true,
    vertexShader:`
      attribute vec3 aTangent;
      attribute vec4 aPen;
      uniform vec2 uPixelStep;
      uniform float uNorth,uBearing,uHeight,uDistance,uBandScale,uLabelScale;
      varying vec4 vPen;
      varying float vProgress;
      vec3 orient(vec3 p,float a){
        float c=cos(a),s=sin(a);
        return vec3(p.x*c+p.z*s,p.y,p.z*c-p.x*s);
      }
      void main(){
        float kind=aPen.w;
        float bearing=kind==1.?0.:(kind==0.||kind>=5.)?uNorth:uBearing;
        vProgress=kind==1.?aPen.z:-1.;
        vec3 p=position;
        if(kind>=3.&&kind<5.){
          float a=kind==3.?0.:uHeight;
          float r=kind==3.?${radius}.:uDistance;
          p=vec3(0.,${ground}+r*sin(a),r*cos(a));
        }
        vec4 clip=projectionMatrix*modelViewMatrix*vec4(orient(p,bearing),1.);
        vec2 offset;
        if(kind>=5.){
          // Derive the local radial direction after perspective projection.
          vec4 dir=projectionMatrix*modelViewMatrix*vec4(orient(vec3(p.x,0.,p.z),bearing),0.);
          vec2 axis=(dir.xy*clip.w-clip.xy*dir.w)/uPixelStep;
          vec2 outward=axis/max(length(axis),.0001);
          vec2 corner=aTangent.xy;
          vec2 local=kind==5. ? mat2(outward.y,-outward.x,outward.x,outward.y)*corner : corner;
          offset=(local*aTangent.z+outward*aPen.y)*uLabelScale;
          vec2 tile=vec2(aPen.x,6.-kind);
          vPen=vec4((tile+.5+.49*corner)/vec2(8.,2.),aPen.x,kind);
        }else if(kind>=3.){
          offset=aTangent.xy*aTangent.z;
          vPen=vec4(offset,1.,kind);
          if(kind==4.)offset*=mix(.78,1.,smoothstep(.55,1.,uBandScale));
        }else{
          vec4 dir=projectionMatrix*modelViewMatrix*vec4(orient(aTangent,bearing),0.);
          vec2 axis=(dir.xy*clip.w-clip.xy*dir.w)/uPixelStep;
          float halfWidth=aPen.y*.5*(aPen.y>3. ? uBandScale : 1.);
          float side=aPen.x*(halfWidth+.72);
          offset=vec2(-axis.y,axis.x)/max(length(axis),.00001)*side;
          vPen=vec4(side,halfWidth,aPen.z,kind);
        }
        clip.xy+=offset*uPixelStep*clip.w;
        gl_Position=clip;
      }`,
    fragmentShader:`
      uniform float uInk,uActivity,uHeight,uProgress;
      uniform sampler2D uCompass;
      varying vec4 vPen;
      varying float vProgress;
      void main(){
        vec3 bronze=vec3(.44,.184,.032);
        vec3 gold=vec3(.99,.59,.12);
        float alpha;
        vec3 ink;
        if(vPen.w>4.5){
          bool north=vPen.z<.5;
          bool major=mod(vPen.z,2.)<.5;
          ink=north?vec3(.35,.057,.019):vec3(.027,.048,.059);
          float weight=north?.99:(major?.92:.73);
          alpha=texture2D(uCompass,vPen.xy).a*weight*mix(.56,1.,uActivity);
        }else if(vPen.w<2.5){
          // A translucent brushed band with a soft shoulder, no opaque centre line.
          float feather=max(.55,.48*vPen.y);
          float edge=1.-smoothstep(vPen.y-feather,vPen.y+.55,abs(vPen.x));
          if(vProgress>=0.){
            // Only elapsed daylight is amber. The soft leading edge always
            // ends under the disc, including on the descending half.
            float behind=uProgress-vProgress;
            float trail=smoothstep(-.0015,.0015,behind);
            float warmth=1.-smoothstep(0.,.2,abs(behind));
            float future=mix(.037,.11,uActivity);
            float lit=mix(.18,.36,uActivity)+.10*warmth;
            alpha=edge*mix(future,lit,trail)*(vPen.y<1.?1.45:1.);
            ink=mix(vec3(.073,.085,.082),mix(bronze,gold,.31+.54*warmth),trail);
          }else{
            alpha=edge*vPen.z*mix(.39,1.15,uActivity);
            ink=mix(vec3(.073,.085,.082),bronze,max(vPen.w-1.,0.));
          }
        }else if(vPen.w>3.5){
          // Analytic sun glyph in screen pixels, with a warm limb on light
          // skies and a restrained glow that stays local to the marker.
          float r=length(vPen.xy);
          float disk=1.-smoothstep(7.6,8.7,r);
          float core=1.-smoothstep(5.2,7.5,r);
          float angle=atan(vPen.y,vPen.x+.0001);
          float rays=smoothstep(.82,.986,cos(8.*angle))*
            smoothstep(10.,11.2,r)*(1.-smoothstep(14.,15.4,r));
          float halo=.56*exp(-.0043*r*r)*(1.-smoothstep(21.,30.,r));
          alpha=mix(halo+.78*rays,1.,disk)*mix(.95,1.,uActivity);
          ink=mix(vec3(1.,.41,.028),vec3(.91,.235,.012),max(disk,rays));
          ink=mix(ink,vec3(1.,.935,.55),core);
        }else{
          float core=1.-smoothstep(1.4,2.3,length(vPen.xy));
          alpha=core*mix(.59,1.,uActivity);
          ink=bronze;
        }
        // Only the azimuth pointer loses its meaning directly overhead.
        if(vPen.w>1.5 && vPen.w<3.5)alpha*=smoothstep(0.,.087,cos(uHeight));
        gl_FragColor=vec4(ink,min(1.,alpha)*uInk);
        #include <colorspace_fragment>
      }`
  })
  const {geometry,setPath}=drafting()
  const mark=new Mesh(geometry,material)
  mark.name='Azimute e altura do Sol'
  mark.frustumCulled=false
  mark.raycast=()=>{}
  mark.renderOrder=-18
  mark.visible=false
  scene.add(mark)
  let activity=0,exposure=0,lastFrame
  function approach(value,goal,dt,rise,fall){
    if(value===goal)return goal
    const next=MathUtils.lerp(value,goal,1-Math.exp(-dt/(goal>value?rise:fall)))
    return Math.abs(next-goal)<.003?goal:next
  }
  return function update(sample,width,height,scale,exterior,enabled,active,now,reduced){
    if(!exterior){
      mark.visible=false
      activity=exposure=0
      lastFrame=undefined
      return false
    }
    const dt=lastFrame==null?16:MathUtils.clamp(now-lastFrame,0,40)
    lastFrame=now
    const focus=active?1:0,display=enabled?1:0
    activity=reduced?focus:approach(activity,focus,dt,62,215)
    exposure=reduced?display:approach(exposure,display,dt,122,76)
    const settling=activity!==focus||exposure!==display
    const elevation=sample.altitude*radians
    const strength=exposure*MathUtils.smoothstep(sample.altitude,-1.3,2.3)*MathUtils.smoothstep(scale,.52,.9)
    mark.visible=strength>.0001
    if(!mark.visible)return false
    setPath(sample.path)
    uniforms.uProgress.value=sample.progress
    uniforms.uInk.value=strength
    uniforms.uActivity.value=activity
    uniforms.uLabelScale.value=MathUtils.clamp(width/870,.86,1.05)
    uniforms.uBandScale.value=MathUtils.clamp(Math.min(width/1180,height/800),.55,1.25)
    uniforms.uPixelStep.value.set(2/width,2/height)
    uniforms.uHeight.value=Math.max(0,elevation)
    uniforms.uDistance.value=reach(uniforms.uHeight.value)
    uniforms.uNorth.value=sample.site.north*radians
    uniforms.uBearing.value=sample.sceneAzimuth
    return settling
  }
}
