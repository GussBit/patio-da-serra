import {weather} from './weather.js'
import {mineralField,mineralGLSL} from './mineralField.js'
import * as THREE from 'three'
import { glassLight, recess } from './glazing.js'

// One image contains three independent seamless relief fields. Coordinates
// are in physical metres before tiling, with timber along the local V axis.
export function surfaceMap(size=512) {
  const data = new Uint8Array(size * size * 4)
  const lattice = new Float32Array(size * size)
  let seed = 6879
  for (let i = 0; i < lattice.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    lattice[i] = seed / 4294967296 - .5
  }
  function noise(u, v, nx, ny) {
    const x = u * nx, y = v * ny
    const i = Math.floor(x), j = Math.floor(y)
    const a = i & (nx - 1), b = (i + 1) & (nx - 1)
    const row = (j & (ny - 1)) * size, next = ((j + 1) & (ny - 1)) * size
    const tx = x - i, ty = y - j
    return (lattice[row + a] * (1 - tx) + lattice[row + b] * tx) * (1 - ty)
      + (lattice[next + a] * (1 - tx) + lattice[next + b] * tx) * ty
  }
  for (let i = 0; i < lattice.length; i++) {
    const u = (i % size) / size, v = Math.floor(i / size) / size
    const grain = lattice[i], clouds = noise(u, v, 8, 8)
    const pores = grain < -.456 ? -.28 : .014
    const concrete = .50 + .20 * clouds + .24 * noise(u, v, 64, 64) + .33 * grain + pores
    const sediment = v + .038 * noise(u, v, 4, 4) + .006 * clouds + .005 * noise(u,v,32,16)
    const speck=noise(u,sediment,128,256)
    const stone = .51 + .40 * noise(u, sediment, 4, 32) + .25 * noise(u, sediment, 32, 128)
      + .21 * grain + .21*speck - (speck < -.31 && grain < .17 ? .25 : 0)
    const fiber = u + .049 * noise(u, v, 4, 2) + .012 * noise(u, v, 8, 8) + .003 * noise(u,v,32,32)
    const rings = 2*Math.PI*(54*fiber+noise(fiber,v,16,2)*.59)
    const cedar = .50 + .33 * noise(fiber, v, 16, 4) + .39 * noise(fiber, v, 128, 8)
      + .082*Math.sin(rings)+.05*Math.cos(2*rings)+.12*grain
    data[4 * i] = THREE.MathUtils.clamp(concrete * 255, 0, 255)
    data[4 * i + 1] = THREE.MathUtils.clamp(stone * 255, 0, 255)
    data[4 * i + 2] = THREE.MathUtils.clamp(cedar * 255, 0, 255)
    data[4 * i + 3] = 255
  }
  const map = new THREE.DataTexture(data, size, size)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.generateMipmaps = true
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.magFilter = THREE.LinearFilter
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}

export const finish = { plain: 0, concrete: 1, limestone: 2, cedar: 3, metal: 4, leaf: 5 }

// Ambient contact in metres, in the same local frame as the mesh. A narrow
// junction and a broader penumbra have separate falloffs. The slab fascia
// remains a single illuminated ribbon, even as the storey moves.
const contacts = /* glsl */`
  float falloffAt(float distanceToEdge,float width) {
    float t=clamp(1.-abs(distanceToEdge)/width,0.,1.);
    return t*t;
  }
  float contactLight(vec3 p,float storey,float up){
    bool roof=storey>2.5;
    bool house=abs(storey)>.5&&!roof;
    float head=roof?2.89:house?2.91:3.073;
    float sill=roof?.235:house?.057:.04;
    float top=head-p.y;
    float base=p.y-sill;
    float x=abs(p.x);
    float z=abs(p.z);
    float recessed=0.,pier=0.;
    if(roof){
      if(abs(p.x+1.84)>4.18||abs(p.z+2.02)>2.52)return 1.;
      recessed=1.;
    }else if(house){
      recessed=1.-smoothstep(4.18,5.05,z);
      if(z>3.8){
        float jamb=falloffAt(x-4.54,.48);
        float depth=falloffAt(z-4.10,.67);
        pier=depth*jamb;
      }
    }else{
      recessed=1.-smoothstep(6.,7.97,p.z);
      if(p.z>5.92){
        float jamb=min(abs(x-.325),abs(x-9.56));
        pier=falloffAt(jamb,.64)*falloffAt(p.z-6.09,1.92);
      }else if(p.z< -5.8){
        float jamb=min(min(abs(x-1.98),abs(x-5.84)),abs(x-9.88));
        pier=falloffAt(jamb,.56)*falloffAt(p.z+6.,.8);
      }
    }
    float shade=0.;
    if(base>=-.006&&top>=-.018){
      // Broad shade inside the balcony. Exposed rails and fins stay light.
      float canopy=.29*falloffAt(top,.31)+.27*falloffAt(top,1.22);
      float foot=.26*falloffAt(base,.40);
      shade=(canopy*mix(.31,1.,recessed)+foot)*(1.-abs(up));
      shade+=.32*pier+.11*recessed;
    }
    if(base<.06&&up>.25){
      float opening=house?z-4.1:roof?p.z-.26:p.z-6.08;
      shade+=.43*falloffAt(opening,.59)*up;
    }else if(up<-.25){
      // Undersides are authored on the following storey.
      float under=max(falloffAt(p.y+.25,.29),falloffAt(top,.18));
      shade+=.33*under*recessed*(-up);
    }
    return 1.-min(.62,shade);
  }
`

// Local coordinates follow houseFloor's sconces and recessed soffit spots.
// The level and the actual return of each wall restrict their spill.
const wallLighting = /* glsl */`
  varying vec4 vWall;
  float wallLamp(float dx,float y,float halfHeight){
    vec2 separation=vec2(dx,max(0.,abs(y-1.594)-halfHeight));
    return .55*exp(-length(separation)*6.7);
  }
  float wallWash(vec3 p,float level){
    float intensity=0.;
    float dx=min(abs(p.x),abs(abs(p.x)-2.58));
    float fall=max(.0,2.91-p.y);
    float width=.21+.35*fall;
    float cone=exp(-dx*dx/(width*width))*smoothstep(.0,.55,fall)*exp(-fall*.94);
    if(p.z>3.92&&abs(p.x)<4.69){
      intensity+=.68*cone;
      if(abs(level)>1.&&p.z<4.45)intensity+=wallLamp(p.x+.13,p.y,.83);
    }else if(p.z< -3.92&&p.z> -4.73&&abs(p.x)<4.69){
      intensity+=.47*cone;
      if(abs(level)>1.)intensity+=wallLamp(p.x+.351,p.y,.263);
      else{
        intensity+=wallLamp(p.x+.179,p.y,.263)+wallLamp(p.x-2.63,p.y,.83);
        intensity+=.31*smoothstep(.0,.29,fall)*exp(-abs(2.51-p.y)*1.43)*
          (1.-smoothstep(.98,1.38,abs(p.x-.8)))*step(p.y,2.54);
      }
    }else if(abs(p.x)>4.73&&abs(p.z)<3.9){
      float side=level<0.?-1.:1.;
      if(p.x*side>0.)intensity+=wallLamp(p.z+side*.18,p.y,.83);
    }
    return intensity;
  }
`

export function architecturalMaterial(dusk,sunBearing) {
  const map = surfaceMap()
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .76 })
  const relief = {value:map}
  material.userData.facadeMap = relief
  material.addEventListener('dispose', () => map.dispose())
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,mineralField(dusk).uniforms)
    shader.uniforms.uRainCover = weather.rain
    shader.uniforms.uDusk = dusk
    shader.uniforms.uSunBearing = sunBearing
    shader.uniforms.uSurface = relief
    shader.vertexShader = `
      attribute float lamp;
      attribute float glass;
      attribute float finishId;
      attribute float storey;
      varying vec2 vMetricUv;
      varying vec4 vWall;
      varying float vLamp, vGlass, vFinish, vStoneOffset;
    ` + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vLamp = lamp;
      vGlass = glass;
      vFinish = finishId;
      vMetricUv = uv;
      // Adjacent floors use different strata, anchored laterally to each
      // drawer so sliding one floor cannot scroll the stone beneath it.
      vStoneOffset = modelMatrix[3].y;
      vWall=vec4(position,storey);
    `)
    shader.fragmentShader = `
      ${mineralGLSL}
      ${glassLight}
      ${recess}
      ${wallLighting}
      ${contacts}
      varying vec2 vMetricUv;
      varying float vLamp, vGlass, vFinish, vStoneOffset;
      uniform sampler2D uSurface;
      uniform float uDusk,uRainCover;
    ` + shader.fragmentShader.replace('#include <emissivemap_fragment>', `
      #include <emissivemap_fragment>
      vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
      // Projected surface footprint replaces a fixed camera-distance cutoff.
      float closeDetail=1.-smoothstep(.00012,.0032,max(dot(dx,dx),dot(dy,dy)));
      vec3 relief = (texture2D(uSurface,vMetricUv).rgb-.5)*closeDetail;
      vec3 outward=inverseTransformDirection(normal,viewMatrix);
      float contact=vFinish>4.5?1.:contactLight(vWall.xyz,vWall.w,outward.y);
      float emission = vLamp;
      float elevation=0.;
      if (vGlass > 0.0) {
        vec3 eye=inverseTransformDirection(normalize(vViewPosition),viewMatrix);
        totalEmissiveRadiance=roomLight(eye,outward,vMetricUv,vGlass,vLamp,uDusk);
        totalEmissiveRadiance*=mix(contact,1.,.75*uDusk);
        if(abs(vWall.w)<.5||vWall.w>2.5){
          // Keep the sky reflection on the original tower draw, on top of
          // the recessed room and behind all mullions and balcony rails.
          vec3 ray=reflect(-eye,outward);
          float horizon=smoothstep(-.39,.17,ray.y);
          vec3 sky=mix(vec3(.22,.32,.37),vec3(.024,.054,.102),uDusk);
          sky*=mix(.22,1.,horizon);
          sky=mix(sky,vec3(.69,.34,.14),glassGlint(outward,ray));
          float alpha=mix(.085,.61,glassFresnel(eye,outward))*(1.-.27*uDusk);
          totalEmissiveRadiance=mix(totalEmissiveRadiance,sky*contact,alpha);
        }
        emission=0.;
        diffuseColor.rgb*=.17;
        roughnessFactor = .145;
      } else if (vFinish > 4.5) {
        float transverse=abs(vMetricUv.x);
        float vein=1.-smoothstep(.012,.055,transverse);
        float rib=.5+.5*cos((vMetricUv.y-transverse*.10)*119.);
        float detail=1.-smoothstep(.024,.093,fwidth(vMetricUv.y));
        diffuseColor.rgb*=.91+.14*(1.-transverse)+detail*(.48*vein+.08*rib)+relief.r*.13;
        totalEmissiveRadiance+=diffuseColor.rgb*vec3(.12,.17,.065)*(1.-.91*uDusk);
        roughnessFactor=.57+.12*transverse;
      } else if (vFinish > 3.5) {
        metalnessFactor = .56;
        roughnessFactor = .35 + relief.r*.12;
      } else if (vFinish > 2.5) {
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(dot(diffuseColor.rgb,vec3(.24,.64,.12))),.13);
        diffuseColor.rgb *= 1.0 + relief.b * vec3(.85,1.02,1.12);
        roughnessFactor = .405 + relief.b*.215;
        elevation=.0012*relief.b;
      } else if (vFinish > 1.5) {
        diffuseColor.rgb *= 1.0 + relief.g * vec3(.90,1.02,1.16);
        roughnessFactor = .68 + relief.g*.145;
        elevation=.0024*relief.g;
      } else if (vFinish > 0.5) {
        diffuseColor.rgb *= 1.0 + relief.r * .72;
        roughnessFactor = 0.84 + relief.r * 0.25;
        elevation=.0018*relief.r;
      }
      // Retain the existing close-up relief and overlay slower mineral variation.
      if(uMaterialStage>.5 && vGlass==0. && vFinish>.5 && vFinish<2.5){
        vec3 grainNormal;
        vec2 deposit=mineralSample(vWall.xyz+vec3(0.,vStoneOffset,0.),outward,.829,grainNormal);
        diffuseColor.rgb*=1.+dot(deposit,vec2(.16,.18));
        if(uMaterialStage>1.5){
          normal=normalize(normal+mat3(viewMatrix)*grainNormal*.19);
          roughnessFactor=clamp(roughnessFactor+.11*deposit.x+.065*deposit.y,.48,.97);
        }
      }
      // Top faces only. Keep walls, planted beds, glazed rooms and sheltered
      // platforms dry. The thin water film reflects the local environment.
      float rainSheen=0.;
      if(uRainCover>0. && outward.y>.86 && vGlass==0. && vFinish<4.5 && vLamp<.05){
        vec2 p=vWall.xz;
        bool tower=vWall.w>2.5 && vWall.y>.2;
        bool house=abs(vWall.w)>1.5 && abs(vWall.w)<2.5 && vWall.y>3.1;
        float side=sign(vWall.w);
        bool sheltered=tower
          ? (vWall.y<2.94 && all(lessThan(abs(p-vec2(-1.84,-2.02)),vec2(4.25,2.47))))
          : (vWall.y<4.02 && all(lessThan(abs(p-vec2(1.4*side,-2.52)),vec2(2.2,1.58))));
        if((tower||house) && !sheltered){
          float film=smoothstep(-.45,.7,sin(p.x*1.8+p.y)*sin(p.y*2.3-p.x*.4)+relief.g);
          rainSheen=uRainCover*smoothstep(.86,.985,outward.y);
          roughnessFactor=mix(roughnessFactor,min(roughnessFactor,mix(.29,.105,film)),rainSheen);
          diffuseColor.rgb*=1.-(.19+.12*film)*rainSheen;
        }
      }
      // Resolve millimetre-scale relief in the local surface plane. The
      // hardware mip chain filters it back to a flat normal at site scale.
      vec3 tx=cross(dy,normal),ty=cross(normal,dx);
      float area=dot(dx,tx);
      vec3 slope=tx*dFdx(elevation)+ty*dFdy(elevation);
      normal=normalize(normal-sign(area)*slope/max(abs(area),1.e-10));
      float dusk = smoothstep(0.02 + 0.20 * min(vLamp, 1.0), 0.96, uDusk);
      totalEmissiveRadiance += emission * vec3(1.0, 0.462, 0.133) * dusk;
      if(abs(vWall.w)>.5 && abs(vWall.w)<2.5 && vWall.y>.03 && vWall.y<2.92 && vGlass==0.){
        if(uDusk>.001 && vLamp<.1){
          float wash=wallWash(vWall.xyz,vWall.w);
          totalEmissiveRadiance+=vec3(1.32,.63,.22)*diffuseColor.rgb*wash*uDusk;
        }
      }
    `).replace('#include <aomap_fragment>', `
      #include <aomap_fragment>
      reflectedLight.indirectDiffuse*=contact;
      reflectedLight.indirectSpecular*=mix(contact,1.,.52)*(1.+rainSheen*1.8);
      reflectedLight.directDiffuse*=mix(contact,1.,.69);
    `)
  }
  return material
}
