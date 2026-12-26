import * as T from 'three'

const MAX_FADE = .8
const FOCUS_FADE = .92
// Height, in world metres, of the frame at the orbit pivot. At 28 degrees
// the fade starts 68 m from the target and reaches full strength at 40 m.
const START_HEIGHT=34, FULL_HEIGHT=20, RELEASE_HEIGHT=36

// Each pass reuses the existing lighting and selection chunks. The regular
// draw skips only fading objects, so the façade behind them remains in the
// color and selection buffers. The shadow map has no blending, so only its
// depth pass uses a stable sub-texel pattern, softened by shadow filtering.
function fadeShader(material,mode,prior,key){
  material.customProgramCacheKey=()=>key+'-sight-'+mode
  material.onBeforeCompile=(shader,renderer)=>{
    prior(shader,renderer)
    shader.vertexShader='attribute float sightFade; varying float vSightFade;\n'+
      shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n vSightFade = sightFade;')
    const fade={
      normal:'if(vSightFade > 0.) discard;',
      contact:'diffuseColor.a *= 1. - vSightFade;',
      veil:'if(vSightFade <= 0.) discard; diffuseColor.a = 1. - vSightFade;',
      shadow:'if(vSightFade > 0. && vSightFade > fract(52.982 * fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))) discard;'
    }[mode]
    shader.fragmentShader='varying float vSightFade;\n'+shader.fragmentShader.replace(
      '#include <alphatest_fragment>','#include <alphatest_fragment>\n'+fade)
    if(mode==='veil'){
      // Keep the optical and selection attachments below the translucent surface intact.
      shader.fragmentShader=shader.fragmentShader.replace(/(patioMask|patioOptics)\s*=\s*[^;]*;/g,'$1=vec4(0.);')
      shader.vertexShader=shader.vertexShader.replace('#include <logdepthbuf_vertex>',
        '#include <logdepthbuf_vertex>\nif(sightFade<=0.)gl_Position=vec4(2.,2.,2.,1.);')
    }
  }
}

function prepare(material) {
  const prior=material.onBeforeCompile.bind(material)
  const key=material.customProgramCacheKey()
  if(material.transparent){
    fadeShader(material,'contact',prior,key)
    return {}
  }
  // A depth-only pass keeps the nearest leaf before compositing once.
  // Otherwise the many overlapping leaves of one tree become opaque.
  const veil=material.clone(), front=material.clone()
  for(const layer of [veil,front]){
    layer.transparent=true
    layer.forceSinglePass=true
    fadeShader(layer,'veil',prior,key)
  }
  front.colorWrite=false
  veil.depthWrite=false
  veil.depthFunc=T.EqualDepth
  fadeShader(material,'normal',prior,key)
  const shadow=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking})
  fadeShader(shadow,'shadow',shadow.onBeforeCompile.bind(shadow),shadow.customProgramCacheKey())
  return {veil,front,shadow}
}

// Render front depth and veil only for instances that actually fade. The
// opaque mesh and its shadow retain their original order and all picking IDs.
// Compact matrices, paints and IDs only on membership changes. Animation
// frames otherwise update just one byte of coverage per fading instance.
function compactLayer(layer,fade){
  const {batch,copies}=layer
  if(!batch.isInstancedMesh||batch.count<2){
    batch.sightGeometry=geometry=>{for(const copy of copies)copy.geometry=geometry}
    return
  }
  const [front,veil]=copies
  // Three caches a sphere on first draw. Pin it to the complete sector
  // before changing the set of fading instances between orbit frames.
  if(!batch.boundingBox)batch.computeBoundingBox()
  for(const copy of copies){
    copy.boundingBox=batch.boundingBox
    copy.boundingSphere=batch.boundingBox.getBoundingSphere(new T.Sphere())
  }
  const ids=batch.userData.plants?'plants':'accessories'
  const slots=new Uint32Array(batch.count)
  const fields=[[batch.instanceMatrix,front.instanceMatrix]]
  veil.instanceMatrix=front.instanceMatrix
  if(batch.instanceColor){
    fields.push([batch.instanceColor,front.instanceColor])
    veil.instanceColor=front.instanceColor
  }
  const attrs={sightFade:fade.clone()}
  for(const [name,attr] of Object.entries(batch.geometry.attributes)){
    if(attr.isInstancedBufferAttribute&&attr!==fade){
      attrs[name]=attr.clone()
      fields.push([attr,attrs[name]])
    }
  }
  const levels=new WeakMap()
  batch.sightGeometry=source=>{
    let geo=levels.get(source)
    if(!geo){
      geo=new T.BufferGeometry()
      geo.setIndex(source.index)
      for(const [name,attr] of Object.entries(source.attributes))geo.setAttribute(name,attrs[name]||attr)
      levels.set(source,geo)
    }
    front.geometry=veil.geometry=geo
  }
  batch.sightGeometry(batch.geometry)
  layer.pack=()=>{
    if(layer.rebuild){
      let count=0
      for(let i=0;i<batch.count;i++){
        if(!fade.array[i])continue
        slots[count]=i
        for(const [from,to] of fields)to.copyAt(count,from,i)
        front.userData[ids][count]=veil.userData[ids][count]=batch.userData[ids][i]
        count++
      }
      for(const [,to] of fields)to.needsUpdate=true
      front.count=veil.count=count
      layer.rebuild=false
    }
    for(let i=0;i<front.count;i++)attrs.sightFade.array[i]=fade.array[slots[i]]
    attrs.sightFade.needsUpdate=true
  }
}

// Build one world-space bound per plant or accessory. Its geometry can be
// distributed across several batches, e.g. chair legs, upholstery and AO.
function collect(group,focusOnly) {
  const layers=[]
  const records=new Map(), materials=new Map(), counts=new Map()
  const matrix=new T.Matrix4(), bounds=new T.Box3(), point=new T.Vector3()
  group.updateWorldMatrix(true,true)
  group.traverse(mesh=>{
    if(mesh.isMesh)counts.set(mesh.geometry,(counts.get(mesh.geometry)||0)+1)
  })
  group.traverse(mesh=>{
    if(!mesh.isMesh)return
    const plant=mesh.userData.plants
    const ids=plant||mesh.userData.accessories||mesh.geometry.attributes.accessory?.array
    if(!ids||!ids.some(Boolean))return
    // A shared unit box may also belong to a floor or a wall. Only this
    // batch owns its fade attribute, and ID zero is always fully opaque.
    if(counts.get(mesh.geometry)>1)mesh.geometry=mesh.geometry.clone()
    const geo=mesh.geometry, mat=mesh.material
    const Attribute=mesh.isInstancedMesh?T.InstancedBufferAttribute:T.BufferAttribute
    const fade=new Attribute(new Uint8Array(ids.length),1,true).setUsage(T.DynamicDrawUsage)
    geo.setAttribute('sightFade',fade)
    if(!materials.has(mat))materials.set(mat,prepare(mat))
    const {shadow,veil,front}=materials.get(mat)
    let layer
    if(veil){
      // Use Three's regular early-depth pass until a batch actually fades.
      // The custom depth variant is retained, not rebuilt at each crossing.
      layer={batch:mesh,shadow,originalDepth:mesh.customDepthMaterial,active:0,copies:[front,veil].map((material,index)=>{
        const copy=mesh.clone(false)
        copy.visible=copy.castShadow=false
        copy.material=material
        if(mat.emissive)copy.onBeforeRender=()=>{material.emissiveIntensity=mat.emissiveIntensity}
        copy.renderOrder=5+index
        return copy
      })}
      mesh.sightCopies=layer.copies
      compactLayer(layer,fade)
      layers.push(layer)
    }
    if(mesh.isInstancedMesh)geo.computeBoundingBox()
    for(let i=0;i<ids.length;){
      const first=i, key=plant?-ids[i]:ids[i]
      while(i<ids.length&&ids[first]===ids[i])i++
      if(!key)continue
      if(!records.has(key))records.set(key,{box:new T.Box3(),parts:[],progress:0,blocked:false,amount:0,
        focusOnly:focusOnly?.has(key),focus:0})
      const item=records.get(key)
      item.parts.push({fade,first,end:i,layer})
      if(mat.transparent)continue
      if(plant)item.kind=mesh.name.split(' ')[0]
      if(mesh.isInstancedMesh){
        for(let j=first;j<i;j++){
          mesh.getMatrixAt(j,matrix)
          matrix.premultiply(mesh.matrixWorld)
          item.box.union(bounds.copy(geo.boundingBox).applyMatrix4(matrix))
        }
      }else{
        for(let j=first;j<i;j++){
          item.box.expandByPoint(point.fromBufferAttribute(geo.attributes.position,j).applyMatrix4(mesh.matrixWorld))
        }
      }
    }
  })
  for(const {batch,copies} of layers)batch.parent.add(...copies)
  return [...records.values()].filter(item=>!item.box.isEmpty()).map(item=>{
    const size=item.box.getSize(new T.Vector3()), center=item.box.getCenter(new T.Vector3())
    const h=size.y, palm=item.kind==='palm', broad=item.kind?.startsWith('broad')
    // Low planters and seats usually touch only the sill. Preserve a trace
    // of their shape, with the strongest fade reserved for taller blockers.
    item.maxFade=T.MathUtils.lerp(.67,FOCUS_FADE,T.MathUtils.smoothstep(h,.65,1.65))
    item.volumes=[]
    const volume=(x,y,z,w,r,d)=>item.volumes.push({center:new T.Vector3(x,y,z),w,r,d})
    if(palm||broad){
      // The air beneath a crown is not an obstacle. Test the stem separately.
      const base=item.box.min.y, radius=(palm?.29:.32)*h
      volume(center.x,base+h*(palm?.81:.67),center.z,radius,h*(palm?.19:.34),radius)
      volume(center.x,base+h*.36,center.z,h*.038,h*.36,h*.038)
    }else volume(center.x,center.y,center.z,size.x/2,h/2,size.z/2)
    return item
  })
}

export function createOcclusion(land,renderer,reduced) {
  const items=collect(land.group,land.focusOnly)
  const dirtyLayers=new Set()
  const direction=new T.Vector3(), right=new T.Vector3(), up=new T.Vector3(), offset=new T.Vector3()
  const sight=new T.Ray(), envelope=new T.Box3(), radius3=new T.Vector3()
  const forward=new T.Vector3(), middle=new T.Vector3()
  // Continue the eye-to-obstacle ray *beyond* the canopy, stem or accessory.
  // If it enters the selected volume the object masks part of the façade.
  // The foreground below a high storey receives a lighter, local treatment.
  function obstruction(item,box,eye){
    let result=0
    for(const {center,w,r,d} of item.volumes){
      sight.direction.subVectors(center,eye)
      const depth=sight.direction.dot(forward)
      if(depth<=0)continue
      const dx=middle.x-center.x, dz=middle.z-center.z
      if(dx*sight.direction.x+dz*sight.direction.z<=0)continue
      sight.origin.copy(center)
      sight.direction.normalize()
      // Expand in projection: a pergola or tree near the eye can cover a
      // façade even when its centre projects outside the building.
      const scale=Math.min(3.5,1+Math.max(0,dx*forward.x+dz*forward.z)/depth)
      envelope.copy(box).expandByVector(radius3.set(w,r,d).multiplyScalar(scale))
      if(sight.intersectsBox(envelope))return item.maxFade
      if(item.focusOnly)continue
      // Keep side planting intact. Only soften the apron immediately in
      // front of the subject, with a gradual return across the courtyard.
      const gapX=Math.max(box.min.x-center.x,0,center.x-box.max.x)
      const gapZ=Math.max(box.min.z-center.z,0,center.z-box.max.z)
      const gap=Math.hypot(gapX,gapZ)
      if(gap>=12)continue
      envelope.min.y=-8-r
      if(sight.intersectsBox(envelope)){
        result=Math.max(result,.57*(1-T.MathUtils.smoothstep(gap,4,12)))
      }
    }
    return result
  }
  let last=0, changing=false, shadowPending=false, lastFadeShadow=-Infinity
  return (camera,target,now,box,focus=1)=>{
    const eye=camera.position, distance=target?eye.distanceTo(target):0
    const viewHeight=distance*2/camera.projectionMatrix.elements[5]
    const close=distance>.05&&viewHeight<RELEASE_HEIGHT
    const focused=target&&box&&focus>0
    if(!close&&!focused&&!changing&&!shadowPending)return false
    if(focused){
      camera.getWorldDirection(forward)
      box.getCenter(middle)
    }
    // Keep early detection narrow: increasing the zoom range should never
    // turn all the landscaping at the sides of a house transparent.
    const radius=Math.min(15,viewHeight)*.17
    const strength=close?T.MathUtils.clamp((START_HEIGHT-viewHeight)/(START_HEIGHT-FULL_HEIGHT),0,1):0
    if(close){
      direction.subVectors(target,eye).normalize()
      right.crossVectors(direction,camera.up)
      if(right.lengthSq()<1e-10)right.setFromMatrixColumn(camera.matrixWorld,0)
      right.normalize()
      up.crossVectors(right,direction)
    }
    const delta=last&&now-last<120?now-last:16
    last=now
    let pending=false, shadowDirty=false
    changing=false
    for(const item of items){
      // A slightly wider release angle and a short delay prevent flutter
      // when orbiting past the edge of the silhouette or reversing zoom.
      let hit=false
      if(!item.focusOnly&&close&&(item.blocked||strength>0)){
        for(const {center,w,r,d} of item.volumes){
          offset.subVectors(center,eye)
          const depth=offset.dot(direction)
          if(depth<0||depth>distance-.2)continue
          const cone=radius*depth/distance
          const dx=offset.dot(right)/(Math.hypot(right.x*w,right.z*d)+cone+.025)
          const dy=offset.dot(up)/(Math.hypot(up.x*w,up.y*r,up.z*d)+cone*.86+.025)
          if(dx*dx+dy*dy<(item.blocked?1.17:.87)){hit=true;break}
        }
      }
      if(hit){
        item.blocked=true
        item.release=now+85
      }else if(item.blocked){
        if(reduced||!close||now>=item.release)item.blocked=false
        else pending=true
      }
      const obstructionFade=focused?focus*obstruction(item,box,eye):0
      if(!reduced&&obstructionFade>=item.focus&&obstructionFade>0)item.hold=now+70
      if(reduced||!focused||!item.hold||now>=item.hold||obstructionFade>=item.focus)item.focus=obstructionFade
      else pending=true
      if(!item.blocked&&!item.progress&&!item.focus)continue
      const normalFade=item.blocked?MAX_FADE*T.MathUtils.smoothstep(strength,0,1):0
      const goal=Math.max(item.focus,normalFade)
      item.progress=reduced||Math.abs(goal-item.progress)<.002?goal:
        T.MathUtils.damp(item.progress,goal,goal>item.progress?29:23,delta/1000)
      if(item.progress!==goal)pending=true
      if(item.progress||item.blocked)changing=true
      const amount=Math.round(255*item.progress)
      if(amount===item.amount)continue
      const change=Number(amount>0)-Number(item.amount>0)
      item.amount=amount
      for(const {fade,first,end,layer} of item.parts){
        if(change&&layer){
          const previous=layer.active>0
          layer.active+=change
          layer.rebuild=true
          const active=layer.active>0
          if(previous!==active){
            for(const mesh of layer.copies)mesh.visible=active
            if(layer.batch.castShadow)layer.batch.customDepthMaterial=active?layer.shadow:layer.originalDepth
          }
        }
        if(layer?.batch.castShadow)shadowDirty=true
        if(layer?.pack)dirtyLayers.add(layer)
        fade.array.fill(amount,first,end)
        fade.needsUpdate=true
      }
    }
    for(const layer of dirtyLayers)if(layer.active)layer.pack()
    dirtyLayers.clear()
    // Hundreds of sub-percent alpha changes used to force the complete
    // 4096² solar pass in every single frame. Coalesce just these changes,
    // leaving camera cuts, moving geometry and the clock free to refresh.
    shadowPending ||= shadowDirty
    if(shadowPending&&(!pending||reduced||now-lastFadeShadow>=60||renderer.shadowMap.needsUpdate)){
      renderer.shadowMap.needsUpdate=true
      lastFadeShadow=now
      shadowPending=false
    }
    return pending
  }
}
