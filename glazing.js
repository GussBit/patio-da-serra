import * as T from 'three'

// The glazing and the cars share one GPU texture. Materials can bind the
// uniform before the site is assembled and the panorama starts decoding.
export const courtyardProbe={value:null}

// The tower sees the sky above the courtyard. The houses also have their
// own local panorama. Both use the sun bearing of the exterior light rig.
export const glassLight = /* glsl */`
  uniform vec3 uSunBearing;
  float glassGlint(vec3 n,vec3 ray) {
    float lit=smoothstep(0.,.50,dot(n.xz,uSunBearing.xy));
    float towardSun=smoothstep(.42,1.,dot(ray.xz,uSunBearing.xy));
    return uSunBearing.z*lit*towardSun*towardSun*smoothstep(-.48,.04,ray.y);
  }
  float glassFresnel(vec3 eye,vec3 n){
    float grazing=1.-clamp(dot(eye,n),0.,1.);
    return grazing*grazing*grazing;
  }
`

// Shared by the tower and houses. Intersect a viewing ray with the recess
// behind each opening. UVs span the complete window, including its mullions.
// All distances here are fractions of the height of the clear opening.
export const recess = /* glsl */`
  vec3 roomLight(vec3 eye,vec3 n,vec2 uv,float aspect,float lamp,float night) {
    float facing=clamp(dot(eye,n),.035,1.);
    vec2 slope=-vec2(dot(eye,cross(vec3(0.,1.,0.),n)),eye.y)/facing;
    vec2 size=vec2(aspect,1.);
    vec2 start=uv*size;
    vec2 t=mix(start,size-start,step(vec2(0.),slope))/max(abs(slope),vec2(.0001));
    float depth=min(1.2,min(t.x,t.y));
    vec2 p=clamp(start+slope*depth,vec2(0.),size);
    float seed=fract(lamp*5.315+aspect*.518);
    // Keep the folds visible in the brightest rooms. The lowest values
    // are unoccupied rooms and only receive the dim ambient contribution.
    float light=smoothstep(.12,.93,night)*lamp/(1.+.12*lamp);
    float side=step(t.x,min(1.2,t.y));
    float floorHit=step(t.y,min(1.2,t.x));
    float floorY=1.-step(.5,p.y);
    float spread=exp(-depth*1.85);
    vec3 fabric=vec3(.93,.86,.72);
    vec3 room=mix(vec3(.34,.32,.28),vec3(.61,.57,.46),side);
    vec3 floorColor=mix(vec3(.60,.55,.43),vec3(.38,.25,.16),floorY);
    room=mix(room,floorColor,floorHit);
    // Reveal the timber lining and a slim strip of indirect ceiling light.
    float wallU=mix(p.x,depth,side);
    float timber=step(.52,seed)*side;
    room=mix(room,vec3(.30,.18,.104)*(.88+.12*sin(wallU*164.)),timber);
    float base=1.-smoothstep(.0,.085,p.y);
    float edge=mix(min(p.x,aspect-p.x),1.2-depth,side);
    room*=mix(.64,1.,smoothstep(0.,.18,edge))*(1.-.41*base);
    room*=.78+.22*smoothstep(.0,.16,abs(1.-p.y)+floorHit);
    vec3 ambient=mix(vec3(.136,.171,.18),vec3(.014,.024,.038),night);
    vec3 warm=vec3(1.,.53,.21);
    vec3 lightRoom=ambient*(.51+spread)+warm*light*(.39+.72*p.y+.57*pow(p.y,9.));
    vec3 result=room*lightRoom;
    // Recessed joinery and a suspended opal lamp sit at different depths.
    vec2 back=start+slope*.94;
    if(depth>.94){
      float panel=smoothstep(.058,.067,back.y)*(1.-smoothstep(.265,.278,back.y));
      float reveal=smoothstep(.0,.011,abs(fract(back.x*5.)-.5));
      result=mix(result,vec3(.23,.145,.09)*(.6+.4*reveal)*lightRoom,panel);
    }
    if(depth>.54&&seed>.46){
      vec2 pendant=start+slope*.54-vec2(aspect*(.26+.48*seed),.78);
      float r=length(pendant);
      float wire=(1.-smoothstep(.001,.003,abs(pendant.x)))*step(0.,pendant.y);
      result*=1.-.84*wire;
      result+=vec3(1.,.62,.28)*light*(.055*exp(-r*9.));
      float highlight=1.-smoothstep(.0,.044,length(pendant-vec2(-.011,.012)));
      result=mix(result,fabric*(ambient*(.41+.74*highlight)+light*vec3(2.6,1.75,.89)),1.-smoothstep(.031,.035,r));
    }
    // Ripple-fold linen behind the glass, with the folds softening in the distance.
    vec2 cloth=start+slope*.055;
    float u=cloth.x+.003*cos(cloth.y*4.+seed*9.);
    float waves=126.*u+1.25*sin(u*31.+seed*10.)+.64*sin(u*15.)+.49*cos(u*14.+cloth.y*2.);
    float detail=1.-smoothstep(.004,.032,fwidth(start.x));
    float pleat=.74+detail*(.24*sin(waves)+.11*sin(2.*waves+.7))+.079*sin(35.*u);
    float opening=min(cloth.x-aspect*(.07+.28*seed),aspect*(.70+.22*seed)-cloth.x);
    float curtain=1.-smoothstep(-.004,.005,opening+.009*cos(waves));
    vec3 daylight=vec3(.43,.456,.448)*(1.-.94*night);
    vec3 linen=fabric*pleat*(daylight+vec3(1.12,.69,.33)*light)*(.72+.28*uv.y);
    result=mix(result,linen,curtain*.87);
    float rim=min(min(start.x,aspect-start.x),min(uv.y,1.-uv.y));
    return result*(.58+.42*smoothstep(.0,.038,rim));
  }
`

// An actual translucent layer above the recess. Project the reflected ray
// onto a local courtyard-sized probe, so the trees move across the windows
// as the eye moves. The four daylight panoramas are baked by qa/reflexos.mjs.
function glassMaterial(dusk,sunBearing,refresh,profile) {
  const choices={
    high:new URL('./reflexos.jpg',import.meta.url).href,
    balanced:new URL('./reflexos-1536.webp',import.meta.url).href,
    economy:new URL('./reflexos-1024.webp',import.meta.url).href
  }
  const atlas=new T.Texture()
  let current,image
  function adapt(config){
    const url=choices[config.compact?'economy':config.mobile?'balanced':config.name==='ultra'?'high':config.name]
    if(current===url)return
    current=url
    if(image)image.onload=null
    image=new Image()
    image.decoding='async'
    image.onload=()=>{
      if(url!==current)return
      if(atlas.image)atlas.dispose()
      atlas.image=image
      atlas.needsUpdate=true
      refresh()
    }
    image.src=url
  }
  adapt(profile)
  atlas.colorSpace=T.SRGBColorSpace
  courtyardProbe.value=atlas
  const skin=new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    uniforms:{uDusk:dusk,uSunBearing:sunBearing,uCourtyard:{value:atlas}},
    vertexShader:`
      attribute vec2 tile;
      varying vec2 vTile;
      varying vec3 vLocal,vEye,vN;
      void main(){
        vec4 world=modelMatrix*vec4(position,1.);
        vTile=tile;
        vLocal=position;
        vLocal.y=world.y-3.;
        vEye=cameraPosition-world.xyz;
        vN=mat3(modelMatrix)*normal;
        gl_Position=projectionMatrix*viewMatrix*world;
      }
    `,
    fragmentShader:`
      ${glassLight}
      varying vec2 vTile;
      varying vec3 vLocal,vEye,vN;
      uniform sampler2D uCourtyard;
      uniform float uDusk;
      void main(){
        vec3 eye=normalize(vEye),n=normalize(vN);
        vec3 outRay=reflect(-eye,n);
        vec3 ray=normalize(vLocal+outRay*8.0);
        vec2 pano=vec2(atan(ray.x,ray.z)*.15915494,asin(clamp(ray.y,-1.,1.))*.31830989)+.5;
        vec2 lookup=(clamp(pano,.006,.994)+vTile)*.5;
        vec3 sky=textureLod(uCourtyard,lookup,.65).rgb;
        float gold=glassGlint(n,outRay);
        sky*=mix(vec3(.46,.57,.60),vec3(.019,.037,.079),uDusk);
        sky=mix(sky,sky*vec3(1.78,.95,.56)+vec3(.075,.029,.006),gold);
        sky+=vec3(.016,.034,.041)*(1.-.78*uDusk);
        float alpha=mix(.29,.85,glassFresnel(eye,n))*(1.-.37*uDusk);
        gl_FragColor=vec4(sky,alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  })
  skin.addEventListener('dispose',()=>atlas.dispose())
  return {skin,adapt}
}

export function installGlazing(buildings,refresh,profile={name:"balanced"}){
  const {skin,adapt}=glassMaterial(buildings.dusk,buildings.sunBearing,refresh,profile)
  for(const [code,house] of Object.entries(buildings.houses)){
    const index=Number(code.slice(1))-1
    for(const floor of house.children){
      const {glass,position,normal}=floor.geometry.attributes
      const xyz=[],normals=[],tile=[],indices=[]
      // Copy just the pane triangles, leaving floor cuts and picking on the
      // original structure. The 12 mm gap clears the gaskets at steep angles.
      const ids=new Map()
      for(let i=0;i<glass.count;i++){
        if(!glass.getX(i))continue
        ids.set(i,xyz.length/3)
        for(let c=0;c<3;c++){
          const n=normal.getComponent(i,c)
          normals.push(n)
          xyz.push(position.getComponent(i,c)+n*.012)
        }
        tile.push(index%2,1-Math.floor(index/2))
      }
      if(!ids.size)continue
      for(const i of floor.geometry.index.array)if(ids.has(i))indices.push(ids.get(i))
      const geo=new T.BufferGeometry()
      geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
      geo.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
      geo.setAttribute('tile',new T.Float32BufferAttribute(tile,2))
      geo.setIndex(indices)
      const mesh=new T.Mesh(geo,skin)
      mesh.name='Vidro · '+code
      mesh.raycast=()=>{}
      floor.add(mesh)
    }
  }
  return adapt
}
