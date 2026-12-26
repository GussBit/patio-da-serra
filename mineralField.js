import * as T from 'three'
import {weather} from './weather.js'

// A single linear RGBA8 tile shared by the whole site (341 KiB with mips).
// RG encodes the normal, B broad variations and A aggregate / fissures.
// The periodic lattice makes all four channels continuous at wrap boundaries.
export function makeMineralTile(){
  const size=256, count=size*size
  const data=new Uint8Array(count*4), lattice=new Float32Array(count)
  let seed=39241
  for(let i=0;i<count;i++){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0
    lattice[i]=seed/4294967296-.5
  }
  function noise(x,y,step){
    const a=x&-step,b=y&-step,c=(a+step)&255,d=(b+step)&255
    let u=(x-a)/step,v=(y-b)/step
    u*=u*(3-2*u)
    v*=v*(3-2*v)
    return (lattice[a+b*size]*(1-u)+lattice[c+b*size]*u)*(1-v)
      +(lattice[a+d*size]*(1-u)+lattice[c+d*size]*u)*v
  }
  const pack=n=>Math.max(0,Math.min(255,Math.round(255*(.5+n))))
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=x+y*size
    const broad=noise(x,y,64),fine=noise(x,y,8),sand=noise(x,y,2)
    const base=.63*broad+.34*noise(x,y,32)+.22*noise(x,y,16)+.11*fine
    const vein=Math.max(0,1-Math.abs(base+.08*fine+.044*sand)*37)
    data[i*4+2]=pack(base)
    data[i*4+3]=pack(.32*fine+.48*sand+.40*lattice[i]-.41*vein)
  }
  const height=(x,y)=>data[((x&255)+(y&255)*size)*4+3]/255
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=4*(x+y*size)
    data[i]=pack(height(x-1,y)-height(x+1,y))
    data[i+1]=pack(height(x,y-1)-height(x,y+1))
  }
  const texture=new T.DataTexture(data,size,size)
  texture.name='Mineral · normais, manchas e agregado'
  texture.wrapS=texture.wrapT=T.RepeatWrapping
  texture.generateMipmaps=true
  texture.minFilter=T.LinearMipmapLinearFilter
  texture.magFilter=T.LinearFilter
  texture.needsUpdate=true
  return texture
}

// Dusk is the per-site clock uniform shared by the facade and the landscape.
// Keep quality state local when two independent views coexist.
const fields=new WeakMap()
export function mineralField(clock){
  if(fields.has(clock))return fields.get(clock)
  const stage=new URLSearchParams(globalThis.location?.search).get('materiais')
  const limit=/^[0-3]$/.test(stage)?Number(stage):3
  const uMineral={value:null},uMaterialStage={value:0}
  const field={
    uniforms:{uMineral,uMaterialStage},
    configure(config){
      const name=config?.name??config
      const next=Math.min(limit,name==='ultra'?3:name==='high'?2:name==='balanced'?1:0)
      if(next===uMaterialStage.value)return
      if(next>0)uMineral.value??=makeMineralTile()
      else {uMineral.value?.dispose();uMineral.value=null}
      uMaterialStage.value=next
    }
  }
  fields.set(clock,field)
  return field
}

// Project in metres on the dominant plane. Samples at rotated, non-integer
// scales break up repetitions. Mip filtering averages slopes at long range.
export const mineralGLSL=/* glsl */`
  uniform sampler2D uMineral;
  uniform float uMaterialStage;
  vec2 mineralSample(vec3 positionM,vec3 n,float scale,out vec3 slope){
    vec3 major=abs(n);
    bool top=major.y>max(major.x,major.z);
    bool side=major.x>major.z;
    vec2 p=top?positionM.xz:(side?positionM.zy:positionM.xy);
    vec4 cloud=texture2D(uMineral,p*.0667+vec2(.162,.498))-.5;
    vec2 q=mat2(.8,.6,-.6,.8)*p;
    vec4 grain=texture2D(uMineral,q*scale)-.5;
    vec2 d=mat2(.8,-.6,.6,.8)*grain.rg;
    slope=top?vec3(d.x,0.,d.y):(side?vec3(0.,d.y,d.x):vec3(d,0.));
    return vec2(cloud.b+.42*grain.b,grain.a+.3*cloud.a);
  }
`

// Expanding rings are fixed in site metres. Keep each crest inside its
// own cell and fade before the projected wavelength becomes subpixel.
const drops=/* glsl */`
  uniform float uDropGain,uDropSeconds;
  vec2 ringSlope(vec2 uv){
    vec3 h=fract(floor(uv).xyx*vec3(.1031,.11369,.13787));
    h+=dot(h,h.yzx+19.19);
    vec3 seed=fract((h.xxy+h.yzz)*h.zyx);
    float age=fract(uDropSeconds*(1.45+.83*seed.y)+seed.z);
    vec2 d=fract(uv)-.5-.39*(seed.xy-.5);
    float radius=length(d);
    float t=(radius-.253*age)*19.;
    float wave=t*max(0.,1.-t*t)*(1.-age)*smoothstep(0.,.12,age);
    return d*(wave/max(radius,.012));
  }
`
function rainSurface(shader){
  Object.assign(shader.uniforms,{uDropGain:weather.rain,uDropSeconds:weather.time})
  shader.fragmentShader=drops+shader.fragmentShader
}

function poolRain(water){
  const prior=water.onBeforeCompile.bind(water),key=water.customProgramCacheKey()
  water.customProgramCacheKey=()=>key+'-rain-rings'
  water.onBeforeCompile=(shader,renderer)=>{
    prior(shader,renderer)
    rainSurface(shader)
    shader.fragmentShader=shader.fragmentShader.replace('#include <clearcoat_normal_fragment_maps>',/* glsl */`
      #include <clearcoat_normal_fragment_maps>
      if(uDropGain>0.){
        vec2 xz=(cameraPosition-vViewPosition*mat3(viewMatrix)).xz;
        float detail=1.-smoothstep(.014,.080,length(fwidth(xz)));
        if(detail>.001){
          vec2 ripples=ringSlope(xz*1.36)+.65*mat2(.8,.6,-.6,.8)*ringSlope(mat2(.8,-.6,.6,.8)*xz*1.82+17.5);
          vec3 slope=mat3(viewMatrix)*vec3(ripples.x,0.,ripples.y)*(.39*uDropGain*detail);
          normal=normalize(normal+slope);
          #ifdef USE_CLEARCOAT
            clearcoatNormal=normalize(clearcoatNormal+slope);
          #endif
        }
        roughnessFactor+=.065*uDropGain;
        diffuseColor.a+=.036*uDropGain;
      }
    `)
  }
}

export function finishLandscape(clock,stone,grass,asphalt,roadPaint,water){
  poolRain(water)
  const field=mineralField(clock)
  const roadReflection={map:{value:null},matrix:{value:new T.Matrix4()},strength:{value:0}}
  for(const mat of [stone,grass,asphalt,roadPaint]){
    const prior=mat.onBeforeCompile.bind(mat),key=mat.customProgramCacheKey()
    const road=mat===asphalt,lawn=mat===grass,paint=mat===roadPaint
    mat.customProgramCacheKey=()=>key+'-mineral-'+(road?'road':lawn?'lawn':paint?'stripe':'stone')
    mat.onBeforeCompile=(shader,renderer)=>{
      prior(shader,renderer)
      Object.assign(shader.uniforms,field.uniforms)
      shader.fragmentShader=mineralGLSL+shader.fragmentShader.replace('#include <normal_fragment_maps>',/* glsl */`
        #include <normal_fragment_maps>
        float roadWater=0.;
        vec2 wetGrain=vec2(0.);
        if(uMaterialStage>.5${paint?' && uDropGain>0.':''}){
          vec3 grainNormal;
          vec3 face=inverseTransformDirection(normal,viewMatrix);
          vec2 deposit=mineralSample(vLandscape,face,${road?'.391':'.724'},grainNormal);
          wetGrain=deposit;
          ${paint?'':`diffuseColor.rgb*=1.+dot(deposit,vec2(${lawn?'.39,.13':road?'.24,.43':'.14,.22'}));`}
          ${lawn||paint?'':`
            if(uMaterialStage>1.5){
              ${road?`
                if(uMaterialStage>2.5 && face.y>.9){
                  float wet=deposit.x+.055*deposit.y;
                  float film=smoothstep(.063,.164,wet);
                  roadWater=smoothstep(.216,.249,wet);
                  roughnessFactor=mix(mix(.85,.20,film),.04,roadWater);
                  diffuseColor.rgb*=1.-.29*film-.07*roadWater;
                }
              `:`roughnessFactor=clamp(roughnessFactor+.14*deposit.x+.10*deposit.y,.54,.96);`}
              normal=normalize(normal+mat3(viewMatrix)*grainNormal*${road?'.42*(1.-.93*roadWater)':'.235'});
            }
          `}
        }
      `)
      if(lawn)return
      rainSurface(shader)
      shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',/* glsl */`
        float wetLayer=0.;
        vec2 drift=vec2(0.);
        if(uDropGain>0.){
          vec2 p=vLandscape.xz;
          float footprint=length(fwidth(p));
          // Stone also covers walls, furniture and the plinth. Restrict
          // rain to the exposed upward faces, not the building pads.
          float up=(normal*mat3(viewMatrix)).y;
          bool paving=(vLandscape.y>.13 && vLandscape.y<.174) ||
            (vLandscape.y>.219&&vLandscape.y<.223&&abs(p.x+13.)<8.3&&abs(p.y-8.3)<3.);
          if(up>.9 && ${road||paint?'true':'paving'}){
            vec2 gate=abs(p-vec2(-1.42,20.17))-vec2(4.45,1.55);
            float exposed=smoothstep(-.58,.25,max(gate.x,gate.y));
            float rain=uDropGain*exposed;
            // A stable basin field. Growing the water level fills the same
            // depressions in drizzle and storm, with no texture in Economy.
            vec2 folds=sin(vec2(dot(p,vec2(.62,1.29)),dot(p,vec2(-2.16,.57)))+
                           .49*sin(p.yx*3.7));
            float basin=dot(folds,vec2(.085,.062))+.73*wetGrain.x+.12*wetGrain.y;
            float pool=smoothstep(.206,.273,basin+rain*${road||paint?'.226':'.127'});
            wetLayer=smoothstep(0.,.74,rain)*(.78+.22*pool);
            roadWater=max(roadWater,pool*wetLayer);
            float soft=${road?'.238':paint?'.34':'.31'}+.096*wetGrain.y;
            roughnessFactor=mix(roughnessFactor,min(roughnessFactor,mix(soft,.065,pool)),wetLayer);
            diffuseColor.rgb*=1.-wetLayer*(${road?'.39':paint?'.15':'.25'}+.09*pool);
            float close=1.-smoothstep(.02,.078,footprint);
            vec2 slope=vec2(0.);
            if(close*roadWater*rain>.001) slope=ringSlope(p*1.65)*(.17*close*rain*roadWater);
            vec3 raised=mat3(viewMatrix)*vec3(slope.x,1.,slope.y);
            normal=normalize(mix(normal,raised,wetLayer*(.37+.56*pool)));
            drift=(normal*mat3(viewMatrix)).xz*vec2(.012,.018)*wetLayer;
          }
        }
        #include <emissivemap_fragment>
      `)
      const {map,matrix,strength}=roadReflection
      Object.assign(shader.uniforms,{uRoadImage:map,uRoadProjection:matrix,uRoadPower:strength})
      shader.fragmentShader=/* glsl */`
        uniform sampler2D uRoadImage;
        uniform mat4 uRoadProjection;
        uniform float uRoadPower;
      `+shader.fragmentShader.replace('#include <opaque_fragment>',/* glsl */`
        // Retain the prefiltered sky in every quality mode and where the
        // mirror contains no object. The clock drives its light level.
        if(wetLayer>0.){
          outgoingLight+=reflectedLight.indirectSpecular*wetLayer*(1.15+2.6*roadWater);
        }
        if(uRoadPower>0. && roughnessFactor<.53${road?'':' && wetLayer>0.'}){
          vec4 clip=uRoadProjection*vec4(vLandscape,1.);
          vec2 at=clip.xy/max(.0001,clip.w)+drift;
          vec2 edge=min(at,1.-at);
          float guard=smoothstep(.0,.035,min(edge.x,edge.y));
          if(clip.w>0. && guard>0.){
            vec4 reflected=textureLod(uRoadImage,at,roughnessFactor*5.);
            float fresnel=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),4.);
            float weight=(.14+.24*roadWater+.47*fresnel)*(1.-smoothstep(.2,.53,roughnessFactor));
            weight=min(.86,weight+.096*wetLayer)*${paint?'.46*wetLayer':road?'1.':'.71*wetLayer'};
            outgoingLight=mix(outgoingLight,reflected.rgb/max(.01,reflected.a),weight*reflected.a*guard*uRoadPower);
          }
        }
        #include <opaque_fragment>
      `)
    }
  }
  return {roadReflection,configure:field.configure}
}
