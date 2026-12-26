import * as T from 'three'
import manifest from './architectureManifest.json' with { type:'json' }
import { regionGeometry } from './architectureSource.js'
import { unitFor } from './catalog.js'
import { residency } from './residency.js'

const center=new T.Vector3()

function request(row,level,selected,invalidate){
  const {base,key,meta}=row
  const slot=base.attributes.residence?.getX(0)??0
  const asset=meta.lods[level]
  const lease=residency.acquire('architecture/'+asset.url,async signal=>{
    try{
      const [buffer,{decodeRegion}]=await Promise.all([
        fetch(import.meta.env.BASE_URL+'architecture/'+asset.url,{signal}).then(response=>{
          if(!response.ok)throw new Error('HTTP '+response.status)
          return response.arrayBuffer()
        }),
        import('./architectureLoader.js')
      ])
      signal.throwIfAborted()
      return await decodeRegion(buffer,asset,slot)
    }catch(error){
      signal.throwIfAborted()
      // The model is procedural at source. A missing file or unavailable
      // WebAssembly decoder can still be recovered region by region.
      console.warn('Usando geometria local de '+key,error)
      const geometry=regionGeometry(key,level)
      const ids=new Uint8Array(geometry.attributes.position.count).fill(slot)
      geometry.setAttribute('residence',new T.BufferAttribute(ids,1))
      return geometry
    }
  },{
    priority:selected?1:asset.priority,
    bytes:geometry=>{
      const buffers=new Set([geometry.index.array.buffer])
      for(const attr of Object.values(geometry.attributes))buffers.add(attr.array.buffer)
      let bytes=0
      for(const buffer of buffers)bytes+=buffer.byteLength
      return bytes
    },
    dispose:geometry=>geometry.dispose()
  })
  const pending=row.pending={lease,level}
  lease.promise.then(geometry=>{
    if(row.pending!==pending)return
    pending.geometry=geometry
    invalidate()
  }).catch(error=>{
    if(row.pending!==pending)return
    lease.release()
    row.pending=null
    if(error.name!=='AbortError')console.warn('Falha ao preparar '+key,error)
  })
}

// Pixel thresholds are per architectural module, not the whole lot. A
// 20-m floor seen as a thin band should not force every railing into LOD0.
// Projection matrix accounts for FOV, zoom and orthographic framing alike.
export function moduleLOD(px,last){
  if(px>=300*(last===0 ? .86 : 1.14))return 0
  if(px>=90*(last<2 ? .86 : 1.14))return 1
  return 2
}

export function streamArchitecture(regions){
  const rows=Array.from(regions,([key,mesh])=>{
    const base=mesh.geometry
    const meta=manifest.regions[key]
    const {min,max}=meta.bounds
    const box=new T.Box3(new T.Vector3(...min),new T.Vector3(...max))
    base.boundingBox=box
    base.boundingSphere=box.getBoundingSphere(new T.Sphere())
    return {key,mesh,base,meta,level:2,desired:2,lease:null,pending:null,lastVisible:0}
  })
  function update(camera,height,view,invalidate,{bias=1,visible=()=>true,interior=false}={}){
    const lods=[0,0,0],now=performance.now()
    const focal=.5*height*camera.projectionMatrix.elements[5]
    const floor=view.mode==='unit'?unitFor(view.id)?.floor:view.mode==='tower'?view.floor:0
    const focusedHouse=view.mode==='unit'&&!floor
    const focusedTower=view.mode==='tower'||!!floor
    let changed=false,pending=0,uploads=0,ready=0
    for(const row of rows){
      const {mesh,base}=row
      const {id,kind}=mesh.userData
      const house=kind==='house'
      const selected=house?view.mode==='unit'&&view.id===id:mesh.userData.floor===floor
      const shown=mesh.visible&&visible(mesh)
      if(shown)row.lastVisible=now
      let level=2
      if(selected)level=0 // anticipate the destination before it enters the frame
      else if(shown){
        center.copy(base.boundingSphere.center).applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse)
        const depth=camera.isOrthographicCamera?1:Math.max(camera.near,-center.z)
        const moduleHeight=house?3.15:3.35
        // The faded context has lower priority than the selected building.
        // A nearby but unrelated house should not compete with apartment 502.
        const context=house?focusedTower||(focusedHouse&&view.id!==id):focusedHouse
        const pixels=moduleHeight*focal*bias/depth
        level=context||view.mode==='isolated'?2:moduleLOD(pixels,row.desired)
        // A fifth-floor cut never needs the upper roof or a fully detailed
        // second residence. Keep the adjacent floors ready for the return.
        if(interior)level=Math.max(level,1)
        if(view.mode==='tower'&&!floor&&!house)level=Math.min(1,level)
      }else if(now-row.lastVisible<1200)level=row.level
      row.desired=level
      if(row.pending&&row.pending.level!==level){
        row.pending.lease.release()
        row.pending=null
      }
      if(level!==row.level){
        if(level!==2&&!row.pending)request(row,level,selected,invalidate)
        if(level===2||row.pending?.geometry){
          // Keep source geometry until destination data is ready. Pace new
          // GPU uploads across frames, even on a fully warm HTTP cache.
          if(level===2||uploads<1){
            const previous=row.lease
            mesh.geometry=level===2?base:row.pending.geometry
            mesh.geometry.boundingBox=base.boundingBox
            mesh.geometry.boundingSphere=base.boundingSphere
            row.lease=row.pending?.lease??null
            row.pending=null
            row.level=level
            previous?.release()
            changed=true
            if(level!==2)uploads++
          }else invalidate()
        }
      }
      if(row.pending)pending++
      if(row.pending?.geometry)ready++
      if(shown)lods[row.level]++
    }
    return {lods,pending,ready,changed}
  }
  update.dispose=()=>{
    for(const row of rows){
      row.pending?.lease.release()
      row.pending=null
      row.lease?.release()
      row.lease=null
      row.base.dispose()
    }
  }
  return update
}
