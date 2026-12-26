// Lazy chunk. The aerial model and the UI do not need to load a decoder.
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)

export async function decodeRegion(bytes,descriptor,slot){
  if(bytes.byteLength!==descriptor.bytes)throw new Error('Tamanho divergente do manifesto')
  const {scene}=await loader.parseAsync(bytes,'')
  const {geometry,material}=scene.children[0]
  material.dispose()
  if(geometry.index.count!==descriptor.triangles*3)throw new Error('LOD incorreto')
  const {position,_tags,_lamp,_glass}=geometry.attributes
  // glTF maps custom semantics to lower case. Rebind without unpacking or
  // copying any of the vertex streams. Reuse one padding byte for residence.
  const tags=_tags.data
  for(let i=2;i<tags.array.length;i+=tags.stride)tags.array[i]=slot
  geometry.setAttribute('finishId',new T.InterleavedBufferAttribute(tags,1,0))
  geometry.setAttribute('storey',new T.InterleavedBufferAttribute(tags,1,1))
  geometry.setAttribute('residence',new T.InterleavedBufferAttribute(tags,1,2))
  geometry.setAttribute('lamp',_lamp)
  geometry.setAttribute('glass',_glass)
  geometry.deleteAttribute('_tags')
  geometry.deleteAttribute('_lamp')
  geometry.deleteAttribute('_glass')
  if(!position.count)throw new Error('Região vazia')
  return geometry
}
