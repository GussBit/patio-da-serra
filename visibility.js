import {Box3,Frustum,Matrix4,Vector3,Ray} from 'three'

// Solid cores from architectureSource, inset relative to the opaque backing
// geometry. Glass, parapets, trees, ground, terrace and cut floors never block.
function core(mesh){
  const house=mesh.userData.kind==='house'
  if(!mesh.userData.kind||mesh.name==='Cobertura')return
  const x=house?4.59:9.85,z=house?3.78:5.85
  return new Box3(new Vector3(-x,.09,-z),new Vector3(x,house?2.78:2.92,z))
}
// The shadow of a convex opaque block extruded away from the eye is convex.
// Require a segment hit strictly before *each* corner, on the same block.
const ray=new Ray(),p=new Vector3(),hit=new Vector3()
export function behind(eye,box,solid){
  if(solid.intersectsBox(box)||solid.containsPoint(eye))return false
  ray.origin.copy(eye)
  for(let i=0;i<8;i++){
    p.set(i&1?box.min.x:box.max.x,i&2?box.min.y:box.max.y,i&4?box.min.z:box.max.z)
    ray.direction.subVectors(p,eye).normalize()
    if(!ray.intersectBox(solid,hit)||eye.distanceToSquared(hit)+.01>=eye.distanceToSquared(p))return false
  }
  return true
}

export function createVisibility(buildings,land,renderer,camera,rooms){
  const frustum=new Frustum(),vp=new Matrix4(),records=[],regions=new Map(),solids=[]
  // Three r180 tests the MAIN camera's layers in WebGLShadowMap. Layer 2
  // stays excluded while constructing the main list, then participates in
  // Three's *light* frustum. No per-frame shadow pass just for orbit.
  const original=renderer.shadowMap.render
  renderer.shadowMap.render=function(lights,world,eye){
    if(eye!==camera||!this.needsUpdate)return original.apply(this,arguments)
    const old=eye.layers.mask,interior=rooms()
    try{
      eye.layers.enable(2)
      interior?.beforeShadow()
      return original.apply(this,arguments)
    }finally{
      interior?.afterShadow()
      eye.layers.mask=old
    }
  }
  function register(mesh,key,mobile){
    if(!mesh.isMesh)return
    const base=mesh.isInstancedMesh?mesh:mesh.geometry
    if(!base.boundingBox)base.computeBoundingBox()
    if(base.boundingBox.isEmpty())return
    const local=base.boundingBox.clone().expandByScalar(mobile?.04:.16)
    const block=mobile&&core(mesh)
    const row={mesh,matrix:mobile?mesh.matrixWorld.clone():null,local,box:local.clone().applyMatrix4(mesh.matrixWorld),block,solid:new Box3()}
    let region=regions.get(key)
    if(!region)regions.set(key,region={members:[],bounds:new Box3(),mobile})
    records.push(row)
    region.members.push(row);region.bounds.union(row.box)
  }
  buildings.group.updateMatrixWorld(true)
  land.group.updateMatrixWorld(true)
  for(const block of buildings.group.children)block.traverse(mesh=>register(mesh,block,true))
  land.group.traverse(mesh=>register(mesh,mesh.userData.sector??mesh.parent,false))
  const visible=mesh=>mesh.layers.isEnabled(0)&&mesh.visible&&mesh.parent.visible
  const previous=new Matrix4()
  let lastResult,lastOcclusion,lastExterior
  function prepare(occlusion,exterior=true,conserve=false){
    vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    buildings.group.updateMatrixWorld()
    // Reuse the decision only if camera, rigid poses, source visibility,
    // portal visibility and culling policy are unchanged. A mouse drag
    // always invalidates in the same frame.
    if(conserve){
      let changed=!previous.equals(vp)||lastOcclusion!==occlusion||lastExterior!==exterior
      for(const row of records){
        const showing=row.mesh.visible&&row.mesh.parent.visible
        if(row.showing!==showing){row.showing=showing;changed=true}
        if(row.matrix&&!row.matrix.equals(row.mesh.matrixWorld)){
          row.matrix.copy(row.mesh.matrixWorld);changed=true
        }
      }
      if(lastResult&&!changed)return lastResult
      previous.copy(vp);lastOcclusion=occlusion;lastExterior=exterior
    }else lastOcclusion=null
    frustum.setFromProjectionMatrix(vp)
    solids.length=0
    for(const region of regions.values()){
      if(!region.mobile)continue
      region.bounds.makeEmpty()
      for(const row of region.members){
        const {mesh,block,box,local}=row
        box.copy(local).applyMatrix4(mesh.matrixWorld)
        region.bounds.union(box)
        if(occlusion&&block&&mesh.visible&&mesh.parent.visible)
          if(row.solid.copy(block).applyMatrix4(mesh.matrixWorld).distanceToPoint(camera.position)>camera.near)
            solids.push(row.solid)
      }
    }
    let frustumCount=0,occluded=0,visibleCount=0
    for(const region of regions.values()){
      const outside=!frustum.intersectsBox(region.bounds)
      for(const {box,mesh} of region.members){
        if(!mesh.visible||!mesh.parent.visible)continue
        if(!exterior){mesh.layers.set(2);occluded++}
        else if(outside||!frustum.intersectsBox(box)){
          mesh.layers.set(2);frustumCount++
        }else if(occlusion&&solids.some(s=>behind(camera.position,box,s))){
          mesh.layers.set(2);occluded++
        }else{
          mesh.layers.set(0);visibleCount++
        }
      }
    }
    lastResult={visible:visibleCount,frustum:frustumCount,occluded}
    return lastResult
  }
  return {prepare,visible}
}
