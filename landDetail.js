import * as T from 'three'

// Compact sectors on either side of the road. A sector is an ownership key,
// never a clip box; bounds below include crowns, cushions and canopy overhangs.
export const sectorAt=(x,z)=>(x<0?'west':'east')+(z<1?'-north':'-south')
export function sectors(items, sector) {
  const buckets=new Map()
  for(const item of items){
    const key=sector(item)
    if(!buckets.has(key))buckets.set(key,[])
    buckets.get(key).push(item)
  }
  return buckets
}

// A sector owns its per-instance fade and IDs. Vertex/index buffers of the
// same species are shared across sectors instead of copying them for each.
export function prototypeGeometry(source){
  const local=new T.BufferGeometry()
  local.setIndex(source.index)
  for(const [name,attr] of Object.entries(source.attributes))local.setAttribute(name,attr)
  return local
}

function compactMap(source){
  const canvas=document.createElement('canvas')
  canvas.width=source.image.width/2
  canvas.height=source.image.height/2
  const ctx=canvas.getContext('2d')
  ctx.drawImage(source.image,0,0,canvas.width,canvas.height)
  const map=new T.CanvasTexture(canvas)
  map.colorSpace=source.colorSpace
  map.anisotropy=Math.min(source.anisotropy,2)
  return map
}

function chooseLevel(px,near,far,previous){
  if(px>=near*(previous<0?1:previous===0?.85:1.15))return 0
  if(px>=far*(previous<0?1:previous<=1?.85:1.15))return 1
  return 2
}

export function createLandDetail(){
  const groups=[], atlases=new Map()
  let compact
  const transform=new T.Matrix4(),box=new T.Box3(),span=new T.Vector3()
  function register(mesh,sector,levels,near=300,far=90,meters){
    mesh.userData.sector=sector
    if(!levels)return
    if(mesh.userData.plants&&!atlases.has(mesh.material)){
      atlases.set(mesh.material,{full:mesh.material.map})
    }
    const local=new T.Box3()
    for(const geometry of levels){
      if(!geometry.boundingBox)geometry.computeBoundingBox()
      local.union(geometry.boundingBox)
    }
    // Three and the hierarchical culler must see the same bounds even when
    // the level changes just after the visibility pass. These are in the
    // untransformed landscape's coordinates. The instance matrices are static.
    mesh.boundingBox=new T.Box3()
    let extent=0
    for(let i=0;i<mesh.count;i++){
      mesh.getMatrixAt(i,transform)
      box.copy(local).applyMatrix4(transform)
      mesh.boundingBox.union(box)
      box.getSize(span)
      extent=Math.max(extent,span.x,span.y,span.z)
    }
    mesh.boundingBox.expandByScalar(.035)
    mesh.boundingSphere=mesh.boundingBox.getBoundingSphere(new T.Sphere())
    const center=mesh.boundingSphere.center
    const radius=mesh.boundingBox.getSize(new T.Vector3()).multiplyScalar(.5)
    groups.push({mesh,levels,near,far,center,radius,size:meters||extent,lod:-1})
  }

  function prepare(camera,cssHeight,quality,view,renderer,visible=()=>true){
    const stats={lods:[0,0,0],visible:0,frustum:0,occluded:0,changed:false}
    const name=quality?.name??quality
    const scale=quality?.bias??(name==='economy'?.55:name==='high'?1.2:1)
    const small=name==='economy'
    if(small!==compact){
      compact=small
      for(const [material,maps] of atlases){
        const next=small?(maps.small??=compactMap(maps.full)):maps.full
        if(material.map===next)continue
        material.map.dispose()
        material.map=next
        for(const {mesh} of groups)if(mesh.material===material&&mesh.sightCopies){
          for(const copy of mesh.sightCopies)copy.material.map=next
        }
        renderer.shadowMap.needsUpdate=true
      }
    }
    const priority=view.mode==='amenity'?'west-south':view.mode==='unit'&&view.id.startsWith('C')?
      (view.id<'C03'?'east-south':'east-north'):null
    const projection=cssHeight*.5*Math.abs(camera.projectionMatrix.elements[5])*scale
    const m=camera.matrixWorldInverse.elements
    for(const batch of groups){
      const {mesh,levels,near,far,center:c,radius:r,lod}=batch
      const shown=visible(mesh)
      if(!shown){
        stats.frustum++
        // The light may still see this batch. Never hide off-screen casters.
        if(lod!==-1)continue
      }
      // Estimate the near side of the batch along the optical axis. Screen
      // size is in CSS pixels, independent of framebuffer DPR or lens effects.
      const depth=-(m[2]*c.x+m[6]*c.y+m[10]*c.z+m[14])
      const radius=Math.abs(m[2]*r.x)+Math.abs(m[6]*r.y)+Math.abs(m[10]*r.z)
      const px=batch.size*projection/(camera.isOrthographicCamera?1:Math.max(camera.near,depth-radius))
      const focus=priority===mesh.userData.sector?1.18:1
      const next=shown?chooseLevel(px*focus,near,far,lod):2
      if(shown){
        stats.visible++
        stats.lods[next]++
      }
      if(next===lod)continue
      const dest=levels[next]
      if(mesh.geometry!==dest){
        // The selection and sight passes attach their own instanced attributes
        // after construction. Never reorder instances or copy an outdated fade.
        for(const [name,attr] of Object.entries(mesh.geometry.attributes)){
          if(attr.isInstancedBufferAttribute)dest.setAttribute(name,attr)
        }
        mesh.geometry=dest
        mesh.sightGeometry?.(dest)
        if(mesh.castShadow)renderer.shadowMap.needsUpdate=true
        stats.changed=true
      }
      batch.lod=next
    }
    return stats
  }
  return {register,prepare}
}
