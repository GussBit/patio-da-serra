import {InstancedMesh,Vector3} from 'three'

// Picking runs once on click. Use the rendered meshes (including the drawer's
// actual transform), independently of the stable hit areas used for hover.
const alphaMaps=new WeakMap()
function solid(hit){
  const mesh=hit.object,attrs=mesh.geometry.attributes
  const fade=attrs.sightFade
  if(fade?.getX(hit.instanceId??hit.face.a)>0)return false
  const {map,alphaTest}=mesh.material
  if(!alphaTest||!map?.image?.getContext||!hit.uv)return true
  // Respect the transparent parts of the foliage atlas.
  const {width,height}=map.image
  if(!alphaMaps.has(map)){
    const ctx=map.image.getContext('2d')
    alphaMaps.set(map,ctx.getImageData(0,0,width,height).data)
  }
  const uv=map.transformUv(hit.uv.clone())
  const x=Math.floor(uv.x*(width-1)),y=Math.floor(uv.y*(height-1))
  return alphaMaps.get(map)[4*(x+width*y)+3]>=alphaTest*255
}

export function lensHit(ray,camera,buildings,land,pointMode){
  const hits=[]
  const local=new Vector3()
  const collect=mesh=>{
    if(!mesh.isMesh||!mesh.material.visible||!mesh.material.colorWrite)return
    if(mesh.material.transparent&&mesh.name!=='Espelho de água')return
    // Plant batches opt out of the hover ray. Include them only for a
    // deliberate point pick, and ignore shadow/veil duplicates.
    if(mesh.userData.plants&&mesh.isInstancedMesh)
      InstancedMesh.prototype.raycast.call(mesh,ray,hits)
    else mesh.raycast(ray,hits)
  }
  buildings.group.traverseVisible(collect)
  if(pointMode)land.group.traverseVisible(collect)
  hits.sort((a,b)=>a.distance-b.distance)
  return hits.find(hit=>{
    const depth=-local.copy(hit.point).applyMatrix4(camera.matrixWorldInverse).z
    return depth>=camera.near&&depth<=camera.far&&solid(hit)
  })
}
