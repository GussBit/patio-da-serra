// Rebuild with npm run architecture. No DOM, WebGL or headless renderer needed.
import {mkdir,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {MeshoptEncoder as codec,MeshoptDecoder as decoder} from 'meshoptimizer'
import {regionGeometry} from '../architectureSource.js'
import {houses} from '../catalog.js'

await Promise.all([codec.ready,decoder.ready])
const dir=new URL('../public/architecture/',import.meta.url)
await mkdir(dir,{recursive:true})
const compression='EXT_meshopt_compression'
const extensions=[compression,'KHR_mesh_quantization']
const align=n=>(n+3)&~3

// A storey is one opaque primitive with custom shader attributes. The compressed
// streams are tied to glTF accessors, including IDs and window emissivity, so a
// standard GLTFLoader can consume the same file as other glTF assets.
function encode(name,geometry){
  const bufferViews=[],accessors=[],chunks=[],attributes={}
  let payloadBytes=0,decodedBytes=0
  const {position,normal,color,uv,lamp,glass,finishId,storey}=geometry.attributes
  const order=Uint32Array.from(geometry.index.array)
  const [remap,count]=codec.reorderMesh(order,true,true)
  if(count>=65535)throw new Error(name+' needs 32-bit indices')
  const xyz=new Float32Array(count*3),normals=new Float32Array(count*4)
  const rgb=new Uint8Array(count*4),surface=new Float32Array(count*4),tags=new Int8Array(count*4)
  for(let i=0;i<remap.length;i++){
    const j=remap[i]
    if(j===0xffffffff)continue
    for(let k=0;k<3;k++){
      xyz[j*3+k]=position.getComponent(i,k)
      normals[j*4+k]=normal.getComponent(i,k)
      rgb[j*4+k]=Math.min(255,Math.round(color.getComponent(i,k)*255))
    }
    surface[j*4]=uv.getX(i)
    surface[j*4+1]=uv.getY(i)
    surface[j*4+2]=lamp.getX(i)
    surface[j*4+3]=glass.getX(i)
    tags[j*4]=finishId.getX(i)
    tags[j*4+1]=storey.getX(i)
  }
  function stream(source,stride,filter,indices=false){
    const n=source.byteLength/stride,mode=indices?'TRIANGLES':'ATTRIBUTES'
    const encoded=codec.encodeGltfBuffer(source,n,stride,mode)
    const ext={buffer:0,byteOffset:payloadBytes,byteLength:encoded.byteLength,byteStride:stride,count:n,mode,filter}
    const view=bufferViews.push({buffer:1,byteOffset:decodedBytes,byteLength:source.byteLength,
      target:indices?34963:34962,byteStride:indices?undefined:stride,extensions:{[compression]:ext}})-1
    chunks.push(encoded,Buffer.alloc(align(encoded.byteLength)-encoded.byteLength))
    payloadBytes+=align(encoded.byteLength)
    decodedBytes+=align(source.byteLength)
    return view
  }
  function attr(key,bufferView,type,componentType,options={}){
    attributes[key]=accessors.push({bufferView,type,componentType,count,...options})-1
  }
  const pos=stream(codec.encodeFilterExp(xyz,count,12,18,'SharedComponent'),12,'EXPONENTIAL')
  // glTF min/max must describe the data AFTER decompression. Use 18 bits
  // on this small local domain to keep the mullions within 0.13 mm.
  decoder.decodeGltfBuffer(new Uint8Array(xyz.buffer),count,12,chunks[0],'ATTRIBUTES','EXPONENTIAL')
  const min=[Infinity,Infinity,Infinity],max=min.map(v=>-v)
  for(let i=0;i<xyz.length;i++){
    const k=i%3
    min[k]=Math.min(min[k],xyz[i]);max[k]=Math.max(max[k],xyz[i])
  }
  attr('POSITION',pos,'VEC3',5126,{min,max})
  attr('NORMAL',stream(codec.encodeFilterOct(normals,count,4,8),4,'OCTAHEDRAL'),'VEC3',5120,{normalized:true})
  attr('COLOR_0',stream(rgb,4),'VEC3',5121,{normalized:true})
  const channels=stream(codec.encodeFilterExp(surface,count,16,18,'SharedComponent'),16,'EXPONENTIAL')
  attr('TEXCOORD_0',channels,'VEC2',5126)
  attr('_LAMP',channels,'SCALAR',5126,{byteOffset:8})
  attr('_GLASS',channels,'SCALAR',5126,{byteOffset:12})
  attr('_TAGS',stream(new Uint8Array(tags.buffer),4),'VEC2',5120)
  const iv=stream(new Uint8Array(Uint16Array.from(order).buffer),2,undefined,true)
  const indices=accessors.push({bufferView:iv,type:'SCALAR',componentType:5123,count:order.length})-1
  const json=Buffer.from(JSON.stringify({
    asset:{version:'2.0',generator:'Patio da Serra / architecture'},
    extensionsUsed:extensions,extensionsRequired:extensions,
    buffers:[{byteLength:payloadBytes},{byteLength:decodedBytes,extensions:{[compression]:{fallback:true}}}],
    bufferViews,accessors,meshes:[{name,primitives:[{attributes,indices}]}],
    nodes:[{name,mesh:0}],scenes:[{nodes:[0]}],scene:0
  }))
  const length=28+align(json.length)+payloadBytes
  const header=new Uint32Array([0x46546c67,2,length,align(json.length),0x4e4f534a])
  const bin=new Uint32Array([payloadBytes,0x004e4942])
  const glb=Buffer.concat([Buffer.from(header.buffer),json,Buffer.alloc(align(json.length)-json.length,32),
    Buffer.from(bin.buffer),...chunks])
  return {glb,min,max,decodedBytes}
}

const regions={}
const keys=[...Array.from({length:6},(_,i)=>'tower-'+(i+1)),'tower-roof',
  ...Object.keys(houses).flatMap(id=>[id+'-0',id+'-1'])]
const totals=[0,1,2].map(()=>({triangles:0,transferBytes:0,decodedBytes:0}))
for(const key of keys){
  const lods=[]
  const bounds={min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]}
  for(const lod of [0,1,2]){
    const geometry=regionGeometry(key,lod)
    const {glb,min,max,decodedBytes}=encode(key,geometry)
    // 2 cm cover the second glazing skin, quantization and cut boundaries.
    for(let k=0;k<3;k++){
      bounds.min[k]=Math.min(bounds.min[k],Math.floor(1000*(min[k]-.02))/1000)
      bounds.max[k]=Math.max(bounds.max[k],Math.ceil(1000*(max[k]+.02))/1000)
    }
    const name=key+'-lod'+lod+'.glb'
    const rev=createHash('sha256').update(glb).digest('hex').slice(0,12)
    const triangles=geometry.index.count/3
    await writeFile(new URL(name,dir),glb)
    lods.push({url:name+'?v='+rev,bytes:glb.length,decodedBytes,triangles,priority:lod===2?1:lod===1?2:3})
    totals[lod].triangles+=triangles
    totals[lod].transferBytes+=glb.length
    totals[lod].decodedBytes+=decodedBytes
  }
  regions[key]={bounds,lods}
}
const manifest={version:1,codec:compression,material:'facade',regions}
await writeFile(new URL('../architectureManifest.json',import.meta.url),JSON.stringify(manifest,null,2)+'\n')
console.table(totals)
