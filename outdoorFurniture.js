import * as T from 'three'
import {sectorAt,sectors,prototypeGeometry} from './landDetail.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

const tau=Math.PI*2
const cushions=[0xb2b397,0xf5e9cf,0xd2b587,0xf3e7cb]
const wood=0, rock=1, fabric=2, metal=3
const teak=0xa56f49, charcoal=0x3b3930, brass=0xb39361
// Texture periods in metres. V follows the long axis of each piece of timber.
const scale=[[.71,2.24],[.9,.9],[.33,.33],[.38,.38]]

// Pack the four tileable finishes into one linear sample. This keeps the
// furniture on one material even when its silhouette is being faded.
function finishes(){
  const size=384, pixels=new Uint8ClampedArray(size*size*4)
  let seed=19473
  const noise=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296-.5)
  const fibres=Float32Array.from({length:size},()=>noise()*64)
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const u=i/size*tau,v=j/size*tau
    const bend=u+.032*Math.sin(u*3+v)+.014*Math.sin(u*11-2*v)+.009*Math.cos(u*21+v)
    const offset=Math.floor(bend/tau*size+size)%size
    const fine=noise()
    const grain=Math.sin(51*bend+Math.cos(9*bend+2*v))
    const strata=Math.sin(15*v+1.4*Math.cos(2*u+v)+.35*Math.cos(12*u-v))
    const pore=Math.max(0,noise()-.423)
    const weave=(((i>>2)+(j>>2))&1)?i:j
    const a=(i+j*size)*4
    pixels[a]=128+fibres[offset]+grain*20+Math.sin(9*bend)*16+fine*18
    pixels[a+1]=128+strata*5+fine*34-pore*920+Math.sin(u+v*4)*6
    pixels[a+2]=128+Math.sin((weave+.5)*Math.PI*.5)*49+fine*37+(fibres[i]+fibres[j])*.26
    pixels[a+3]=128+fine*9+fibres[j]*.28
  }
  const map=new T.DataTexture(new Uint8Array(pixels.buffer),size,size)
  map.generateMipmaps=true
  map.minFilter=T.LinearMipMapLinearFilter
  map.magFilter=T.LinearFilter
  map.anisotropy=4
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.needsUpdate=true
  const material=new T.MeshStandardMaterial({map,vertexColors:true})
  material.customProgramCacheKey=()=>'outdoor-finishes'
  material.onBeforeCompile=shader=>{
    shader.vertexShader='attribute vec4 finishMask; attribute float accent; varying vec4 vFinish;\n'+shader.vertexShader
      .replace('#include <color_vertex>',`
        #include <color_vertex>
        vFinish=finishMask;
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb=mix(color.rgb,instanceColor.rgb,accent);
        #endif
      `)
    shader.fragmentShader='varying vec4 vFinish;\n'+shader.fragmentShader
      .replace('#include <map_fragment>',`
        float textureTone=dot(texture2D(map,vMapUv),vFinish)-.5;
        diffuseColor.rgb*=1.+textureTone*vec3(.96,1.04,1.07);
      `)
      .replace('#include <roughnessmap_fragment>',`
        float roughnessFactor=clamp(dot(vFinish,vec4(.53,.64,.89,.32))-.31*textureTone,.21,1.);
      `)
      .replace('#include <metalnessmap_fragment>','float metalnessFactor=.58*vFinish.a;')
      .replace('#include <normal_fragment_maps>',`
        vec3 sx=dFdx(-vViewPosition), sy=dFdy(-vViewPosition);
        vec3 tx=cross(sy,normal), ty=cross(normal,sx);
        float faceArea=dot(sx,tx);
        float surfaceHeight=textureTone*dot(vFinish,vec4(.0015,.0022,.00052,.00025));
        vec3 deltaHeight=tx*dFdx(surfaceHeight)+ty*dFdy(surfaceHeight);
        if(abs(faceArea)>1e-10)normal=normalize(abs(faceArea)*normal-sign(faceArea)*deltaHeight);
      `)
  }
  return material
}

// Use one cached geometry per profile. Bevel radii, upholstery welts and
// tapered legs are authored at their final dimensions, then rigidly posed.
export function outdoorFurniture(getId,contact,detail){
  const profiles=new Map(), batches=new Map()
  let pieces, patches, lod
  function shade(...patch){if(!lod)patches.push(patch)}
  const transform=new T.Object3D()
  function template(key,build){
    if(!profiles.has(key))profiles.set(key,build())
    return profiles.get(key)
  }
  function place(geo,finish,color,x,y,z,yaw=0,tilt=0,roll=0){
    transform.position.set(x,y,z)
    transform.rotation.set(tilt,yaw,roll,'YXZ')
    transform.updateMatrix()
    pieces.push({geo,finish,tint:new T.Color(color),matrix:transform.matrix.clone(),accent:false})
  }
  function block(x,y,z,w,h,d,finish,color,r=.005,yaw=0,tilt=0,roll=0){
    if(lod)r=0
    const geo=template(['block',w,h,d,r].join(),()=>{
      const g=r ? new RoundedBoxGeometry(w,h,d,1,Math.min(r,w*.46,h*.46,d*.46)) : new T.BoxGeometry(w,h,d)
      const uv=g.attributes.uv
      for(let i=0;i<uv.count;i++){
        const axis=Math.floor(i*3/uv.count)
        const a=axis===0?d:w, b=axis===1?d:h
        const s=uv.getX(i)*a,t=uv.getY(i)*b
        if(a>b)uv.setXY(i,t,s)
        else uv.setXY(i,s,t)
      }
      return r ? mergeVertices(g) : g
    })
    place(geo,finish,color,x,y,z,yaw,tilt,roll)
  }
  function turned(x,y,z,profile,finish,color,n=28,tilt=0,roll=0){
    if(lod)n=Math.max(8,Math.ceil(n/(lod===1?2:4)))
    const geo=template(['lathe',n,...profile.flat()].join(),()=>{
      const g=new T.LatheGeometry(profile.map(([r,h])=>new T.Vector2(r,h)),n)
      const {position,normal,uv}=g.attributes
      const circumference=Math.max(...profile.map(p=>p[0]))*tau
      for(let i=0;i<uv.count;i++){
        if(Math.abs(normal.getY(i))>.98)uv.setXY(i,position.getX(i),position.getZ(i))
        else uv.setXY(i,uv.getX(i)*circumference,position.getY(i))
      }
      return g
    })
    place(geo,finish,color,x,y,z,0,tilt,roll)
  }
  function pin(x,y,z,r,h,finish,color,tilt=0,roll=0,cap=r,n=12){
    if(lod)n=Math.max(5,Math.ceil(n/(lod===1?2:4)))
    const geo=template(['post',r,h,cap,n].join(),()=>{
      const g=new T.CylinderGeometry(cap,r,h,n)
      const {position,normal,uv}=g.attributes
      for(let i=0;i<uv.count;i++){
        if(Math.abs(normal.getY(i))>.98)uv.setXY(i,position.getX(i),position.getZ(i))
        else uv.setXY(i,uv.getX(i)*r*tau,position.getY(i))
      }
      return g
    })
    place(geo,finish,color,x,y,z,0,tilt,roll)
  }
  function pot(x,z,base,d,h){
    const large=d>.4
    const color=large?0xb67a57:d>.3?0xe0c7a4:0xb69370
    const profile=[[.27,0],[.31,.01],[.32,.055],[.345,.066],[.39,.19],[.436,.38],[.489,.76],
      [.5,.91],[.499,.973],[.49,.997],[.462,1],[.448,.985],[.44,.88],[.4,.78]]
    turned(x,base,z,profile.map(([r,v])=>[r*d,v*h]),rock,color,large?36:24)
    // A recessed inner wall, gravel bed and glazed foot ring.
    const soil=base+h*.918
    pin(x,soil-.012,z,d*.447,.024,rock,0x473327,0,0,d*.445,28)
    pin(x,base+.036*h,z,d*.326,h*.041,metal,0x634c39,0,0,d*.326,32)
    if(!lod)for(let i=0;i<(large?9:5);i++){
      const a=i*2.4, radius=d*(.28+.09*Math.cos(a*3))
      pin(x+Math.sin(a)*radius,soil,z+Math.cos(a)*radius,d*.047,d*.024,rock,
        i%2?0xa78763:0xcbb395,.21,0,d*.031,7)
    }
    shade(x,base+.003,z,d*1.7,d*1.7)
    return soil
  }

  function deck(x,z){
    block(x,.134,z,8.8,.048,2.6,wood,0x58412e,0)
    for(let i=0;i<16;i++){
      const split=2.14+(i*7%5)*1.04
      const cz=z-1.3+(i+.5)*2.6/16
      const tone=[0xbe946d,0xb98e69,0xc49972,0xb58760,0xb88f70]
      block(x-4.4+split/2,.169,cz,split-.005,.022,.1575,wood,tone[i%5],0)
      block(x+split/2,.169,cz,8.8-split-.005,.022,.1575,wood,tone[(i+3)%5],0)
    }
  }

  function table(x,z){
    turned(x,.18,z,[[0,0],[.25,0],[.257,.009],[.257,.022],[.23,.039],[.108,.05],[.067,.093],
      [.047,.2],[.047,.59],[.073,.642],[.18,.674],[.26,.678],[.26,.694]],metal,charcoal,32)
    pin(x,.272,z,.071,.015,metal,brass,0,0,.071,32)
    pin(x,.865,z,.49,.026,wood,teak,0,0,.49,40)
    turned(x,.9,z,[[0,-.0275],[.599,-.0275],[.616,-.024],[.62,-.015],
      [.62,.015],[.617,.024],[.606,.0275],[0,.0275]],rock,0xe8e0cd,48)
    shade(x,.186,z,1.53,1.53)
    shade(x,.187,z,.91,.91)
    for(const dir of [-1,1]){
      const tx=x+.339*dir, tz=z+.119*dir
      turned(tx,.928,tz,[[.03,0],[.084,.003],[.086,.009],[.062,.013],[0,.008]],rock,0xe6d4b8,20)
      turned(tx,.936,tz,[[.03,0],[.039,.006],[.047,.061],[.044,.067],[.039,.066],[.033,.026]],rock,0xf3e8d7,20)
      if(!lod){
        const handle=template('cup-handle',()=>new T.TorusGeometry(.021,.0045,6,12,Math.PI))
        place(handle,rock,0xf3e8d7,tx+dir*.042,.971,tz,0,0,-dir*Math.PI/2)
      }
      pin(tx,.99,tz,.039,.003,rock,0x583922,0,0,.039,20)
      shade(tx,.931,tz,.28,.28)
      chair(x+dir,z,dir)
    }
  }
  function chair(x,z,dir){
    for(const side of [-1,1]){
      const cz=z+side*.223
      pin(x-.202*dir,.364,cz,.018,.375,wood,teak,0,-dir*.109,.024)
      pin(x+.212*dir,.653,cz,.019,.959,wood,teak,0,-dir*.045,.024)
      block(x,.496,cz,.414,.074,.04,wood,teak,.007)
      pin(x-.184*dir,.498,cz+side*.021,.011,.006,metal,brass,Math.PI/2)
      pin(x+.206*dir,.498,cz+side*.021,.011,.006,metal,brass,Math.PI/2)
      block(x+.007*dir,.78,z+side*.25,.493,.048,.068,wood,teak,.012)
      pin(x-.18*dir,.642,z+side*.264,.014,.253,metal,0x6b5944,0,0,.012)
      pin(x-.18*dir,.539,z+side*.255,.019,.033,wood,teak,Math.PI/2)
      for(const dx of [-.22,.19])shade(x+dx*dir,.184,cz,.25,.26)
    }
    block(x,.543,z,.478,.044,.495,wood,teak,.012)
    block(x-.02*dir,.613,z,.493,.107,.47,fabric,0xede5d4,.037)
    for(const h of [.797,.949,1.101])block(x+.222*dir,h,z,.051,.065,.51,wood,teak,.012)
    block(x+.158*dir,.885,z,.109,.399,.41,fabric,0xddd5c1,.043,0,0,-.12*dir)
    shade(x,.185,z,1.05,.99)
  }

  function bench(x,z){
    for(const s of [-1,1]){
      const tx=x+.943*s
      // Tapered cast-steel frames seat flush against the lower support.
      for(const side of [-1,1]){
        block(tx,.335,z+side*.172,.084,.337,.051,metal,charcoal,.006,0,-side*.218)
        block(tx,.173,z+side*.211,.124,.025,.121,metal,0x4d4b3e,.005)
        shade(tx,.169,z+side*.211,.53,.59)
      }
      block(tx,.488,z,.099,.052,.566,metal,charcoal,.005)
      shade(tx,.168,z,.79,1.09)
    }
    block(x,.459,z,1.94,.058,.069,metal,0x413d34,.007)
    const slats=[0xa76f46,0xb87f50,0xb27a4e,0xad754b,0xb57745]
    for(let i=0;i<5;i++){
      const cz=z+(i-2)*.12
      block(x,.552,cz,2.64,.077,.109,wood,slats[i],.011)
      for(const side of [-1,1])pin(x+.943*side,.591,cz,.009,.003,metal,0x584837,0,0,.009,8)
    }
    shade(x,.166,z,3.65,1.46)
  }

  function pergola(x0,z0){
    for(const z of [15.4-z0,18.57-z0]){
      for(const x of [-17.8-x0,-14-x0,-10.2-x0]){
        block(x,1.6,z,.18,2.91,.18,metal,charcoal,.009)
        block(x,.184,z,.275,.046,.274,metal,0x45473e,.007)
        block(x,.239,z,.211,.093,.211,metal,charcoal,.007)
        block(x,2.947,z,.315,.065,.212,metal,charcoal,.007)
        for(const side of [-1,1])pin(x,2.868,z+side*.092,.024,.013,metal,brass,Math.PI/2)
      }
      block(-14-x0,3.08,z,8.3,.23,.18,wood,teak,.009)
    }
    for(let i=0;i<22;i++){
      const x=-18.12-x0+i*.388
      block(x,3.27,17-z0,.16,.21,3.9,wood,[0xa66c42,0x996642,0x9e693e,0xa5734e][i%4],.006)
      for(const z of [15.4-z0,18.57-z0])block(x,3.198,z,.18,.035,.212,metal,charcoal,0)
    }
  }

  function lounger(x,z,side,index){
    const angle=-side*.405
    for(const dx of [-.334,.334]){
      for(const dz of [-.77,.77]){
        block(x+dx,.254,z+dz,.061,.184,.069,wood,teak,.007)
        block(x+dx,.18,z+dz,.064,.025,.073,metal,charcoal,.006)
        shade(x+dx,.171,z+dz,.39,.4)
      }
      block(x+dx,.369,z,.071,.094,1.91,wood,teak,.008)
      block(x+dx,.538,z+side*.592,.049,.042,.67,wood,teak,.006,0,angle)
      pin(x+dx,.475,z+side*.748,.014,.28,metal,charcoal,-side*.256)
      pin(x+dx*1.095,.385,z+side*.273,.022,.018,metal,brass,0,Math.PI/2)
    }
    block(x,.407,z,.79,.056,1.914,wood,0xa67347,.012)
    block(x,.495,z-side*.35,.774,.119,1.19,fabric,0xede6d5,.036)
    block(x,.632,z+side*.565,.774,.124,.748,fabric,0xede6d5,.036,0,angle)
    for(const dx of [-.386,.386]){
      block(x+dx,.51,z-side*.35,.007,.007,1.118,fabric,0xc5b794,0)
      block(x+dx,.65,z+side*.556,.007,.007,.66,fabric,0xc5b794,0,0,angle)
    }
    block(x,.812,z+side*.716,.57,.123,.257,fabric,0xffffff,.056,0,angle)
    pieces.at(-1).accent=true
    if(index%3===1){
      // Rolled towel, bound with two woven cotton bands.
      const tz=z-side*.61
      pin(x,.63,tz,.082,.424,fabric,0xf9efdc,0,Math.PI/2,.082,18)
      for(const dx of [-.145,.145])pin(x+dx,.63,tz,.083,.021,fabric,0x818973,0,Math.PI/2,.083,18)
      shade(x,.557,tz,.64,.4)
    }
    shade(x,.172,z,1.61,3.03)
  }

  function parasol(x,z){
    turned(x,.164,z,[[0,0],[.249,0],[.249,.075],[.231,.091],[.085,.091],[.064,.118],[.064,.201]],rock,0xbcb1a1)
    pin(x,1.58,z,.037,2.4,wood,teak,0,0,.037,18)
    pin(x,2.13,z,.074,.115,metal,brass)
    pin(x,2.777,z,.075,.142,metal,brass)
    const panels=10
    const canopy=template('canopy'+lod,()=>{
      const positions=[],uv=[],indices=[]
      const rows=[7,4,2][lod], steps=panels*[6,3,2][lod]
      // Triangular canvas gores bow down between the ribs. Two surfaces
      // let the underside retain a distinct finish and a correct normal.
      for(let row=0;row<=rows;row++){
        const t=Math.min(1,(row+.16)/(rows-.84)), edge=row===rows
        for(let i=0;i<=steps;i++){
          const a=i/steps*tau, bow=Math.pow(Math.sin(a*panels*.5),2)
          const r=t*(1.335-.046*bow*t)
          const y=-.49*t-.065*bow*t*t-(edge ? .049 : 0)
          positions.push(Math.cos(a)*r,y,Math.sin(a)*r)
          uv.push(t,1.335*t*a)
          if(i&&row){
            const v=row*(steps+1)+i
            indices.push(v-steps-2,v-steps-1,v,v-steps-2,v,v-1)
          }
        }
      }
      const g=new T.BufferGeometry()
      g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
      g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
      g.setIndex(indices)
      g.computeVertexNormals()
      return g
    })
    const lining=template('canopy-in'+lod,()=>{
      const inner=canopy.clone(), index=inner.index.array
      for(let i=0;i<index.length;i+=3){
        const a=index[i]
        index[i]=index[i+2]
        index[i+2]=a
      }
      inner.computeVertexNormals()
      return inner
    })
    place(canopy,fabric,0xf3ead5,x,2.8,z)
    place(lining,fabric,0xe0d2b3,x,2.795,z)
    if(lod!==2)for(let i=0;i<panels;i++){
      const a=i/panels*tau
      block(x+.656*Math.cos(a),2.534,z+.656*Math.sin(a),1.407,.019,.016,wood,0x9a7348,0,-a,0,-.349)
      block(x+.312*Math.cos(a),2.323,z+.312*Math.sin(a),.728,.017,.015,metal,0x604e38,0,-a,0,.56)
    }
    shade(x,.173,z,3.4,3.4)
    shade(x,.176,z,1.18,1.18)
  }

  function merge(){
    let count=0, triangles=0
    for(const {geo} of pieces){count+=geo.attributes.position.count;triangles+=geo.index.count}
    const positions=new Float32Array(count*3), normals=new Float32Array(count*3)
    const uv=new Float32Array(count*2), colors=new Uint8Array(count*3)
    const accents=new Uint8Array(count), masks=new Uint8Array(count*4)
    const indices=count>65535 ? new Uint32Array(triangles) : new Uint16Array(triangles)
    const point=new T.Vector3()
    let offset=0, cursor=0
    for(const {geo,matrix,tint,finish,accent} of pieces){
      const attrs=geo.attributes, [sx,sy]=scale[finish]
      const uShift=.45*Math.sin(matrix.elements[14]*9+matrix.elements[13])
      const vShift=.47*Math.cos(matrix.elements[12]*7+matrix.elements[13])
      for(let i=0;i<attrs.position.count;i++){
        const j=offset+i
        point.fromBufferAttribute(attrs.position,i).applyMatrix4(matrix).toArray(positions,3*j)
        point.fromBufferAttribute(attrs.normal,i).transformDirection(matrix).toArray(normals,3*j)
        uv[j*2]=uShift+attrs.uv.getX(i)/sx
        uv[j*2+1]=vShift+attrs.uv.getY(i)/sy
        colors[j*3]=Math.round(tint.r*255)
        colors[j*3+1]=Math.round(tint.g*255)
        colors[j*3+2]=Math.round(tint.b*255)
        masks[j*4+finish]=255
        accents[j]=accent?1:0
      }
      for(const index of geo.index.array)indices[cursor++]=offset+index
      offset+=attrs.position.count
    }
    const geometry=new T.BufferGeometry()
    geometry.setIndex(new T.BufferAttribute(indices,1))
    geometry.setAttribute('position',new T.BufferAttribute(positions,3))
    geometry.setAttribute('normal',new T.BufferAttribute(normals,3))
    geometry.setAttribute('color',new T.BufferAttribute(colors,3,true))
    geometry.setAttribute('uv',new T.BufferAttribute(uv,2))
    geometry.setAttribute('finishMask',new T.BufferAttribute(masks,4,true))
    geometry.setAttribute('accent',new T.BufferAttribute(accents,1))
    return geometry
  }

  // Bake one local prototype per design, never a copy of every slat per
  // item. A 180° turn places the loungers on the opposite side of the pool.
  // Their cushions, contact patches and accessory IDs follow the same pose.
  function add(key,x,z,build,side=1,tint){
    if(!batches.has(key)){
      const levels=[]
      patches=[]
      let result
      for(lod=0;lod<=2;lod++){
        pieces=[]
        result=build()
        levels.push(merge())
      }
      batches.set(key,{levels,patches,result,items:[]})
    }
    const batch=batches.get(key)
    for(const [dx,y,dz,w,d] of batch.patches)contact(x+side*dx,y,z+side*dz,w,d)
    batch.items.push({x,z,side,tint,id:getId()})
    return batch.result
  }
  function finish(){
    const material=finishes(), meshes=[]
    for(const [name,batch] of batches){
      const regions=sectors(batch.items,({x,z})=>name.startsWith('Vaso')?'east':sectorAt(x,z))
      for(const [sector,items] of regions){
        const levels=batch.levels.map(prototypeGeometry)
        const mesh=new T.InstancedMesh(levels[0],material,items.length)
        mesh.name=name
        mesh.userData.accessories=items.map(o=>o.id)
        mesh.castShadow=mesh.receiveShadow=true
        items.forEach(({x,z,side,tint},index)=>{
          mesh.setMatrixAt(index,new T.Matrix4().makeRotationY(side<0?Math.PI:0).setPosition(x,0,z))
          if(tint)mesh.setColorAt(index,new T.Color(tint))
        })
        const pot=name.startsWith('Vaso')
        detail.register(mesh,sector,levels,pot?80:275,pot?26:88)
        meshes.push(mesh)
      }
    }
    return {material,meshes}
  }
  return {
    pot:(x,z,y,d,h)=>add('Vaso '+d,x,z,()=>pot(0,0,y,d,h)),
    deck:(x,z)=>add('Deck',x,z,()=>deck(0,0)),
    table:(x,z)=>add('Mesa e cadeiras',x,z,()=>table(0,0)),
    pergola:()=>add('Pergolado',-14,17,()=>pergola(-14,17)),
    bench:(x,z)=>add('Banco',x,z,()=>bench(0,0)),
    lounger:(x,z,side,index)=>add(index%3===1?'Espreguiçadeira com toalha':'Espreguiçadeira',
      x,z,()=>lounger(0,0,1,index),side,cushions[index%4]),
    parasol:(x,z)=>add('Ombrelone',x,z,()=>parasol(0,0)),
    finish
  }
}
