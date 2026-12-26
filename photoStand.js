import * as T from 'three'
import {bezier,openingMotion} from './motion.js'

const {curve,photos:photoEntry}=openingMotion
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const width=44.28,maxDepth=23,photoSurface=.055,capacity=5,seam=.105
const tips=[[18,0],[9,0],[0,0],[10,14],[0,20],[-10,15],[-15,0],[0,-20]]

// The strip lies on XZ. UV +V is local -Z, so the images always face the
// sky, independent of camera pitch. Crop only the two ends during a swipe.
function print(mesh,texture,start,end,photoDepth,left,right,lift,mirror){
  const photoWidth=end-start
  const u0=mirror?(end-left)/photoWidth:(left-start)/photoWidth
  const u1=mirror?(end-right)/photoWidth:(right-start)/photoWidth
  const uv=mesh.geometry.attributes.uv
  uv.setXY(0,u0,1).setXY(1,u1,1).setXY(2,u0,0).setXY(3,u1,0)
  uv.needsUpdate=true
  mesh.scale.set(right-left,photoDepth,1)
  mesh.position.set((left+right-width)/2,photoSurface+lift,0)
  mesh.material.map=texture
  mesh.name='photo:'+texture.name
  mesh.visible=true
}

export function createPhotoStand(scene,refresh){
  const group=new T.Group()
  group.name='photoStand'
  group.visible=false
  scene.add(group)
  // One extra slot is needed only when a new image enters during a drag.
  const slots=Array.from({length:capacity+1},()=>{
    const mesh=new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicMaterial({toneMapped:false}))
    mesh.rotation.x=-Math.PI/2
    mesh.visible=false
    group.add(mesh)
    return mesh
  })

  const thumbnails=new Map()
  let recent=[]
  let keys=[],ratios=[],starts=[],position=0,columns,detail,request,layout
  let hovered=null,liftFrame=0,introElapsed=Infinity
  const firstPrint=new Map()
  const lifts=new Map()
  function hover(key){
    if(key===hovered)return
    hovered=key
    cancelAnimationFrame(liftFrame)
    if(reduced.matches){
      lifts.clear()
      paint(position)
      return
    }
    const from=new Map(lifts)
    if(key&&!from.has(key))from.set(key,0)
    const start=performance.now()
    function update(now){
      const t=T.MathUtils.clamp((now-start)/210,0,1)
      const eased=1-Math.pow(1-t,3)
      for(const [id,value] of from){
        const height=T.MathUtils.lerp(value,id===key?.73:0,eased)
        if(height>.001)lifts.set(id,height)
        else lifts.delete(id)
      }
      paint(position)
      if(t<1)liftFrame=requestAnimationFrame(update)
    }
    liftFrame=requestAnimationFrame(update)
  }
  let mirrored=false
  function setAlbum(photos,n,mirror=false){
    mirrored=mirror
    const nextKeys=photos.map(([key])=>key)
    if(keys[0]!==nextKeys[0]){
      recent=nextKeys
      for(const [id,map] of thumbnails)if(!nextKeys.includes(id)){
        map?.dispose()
        thumbnails.delete(id)
      }
      for(const slot of slots)if(!nextKeys.includes(slot.material.map?.name)){
        slot.visible=false
        slot.material.map=null
      }
    }
    keys=nextKeys
    ratios=photos.map(([, ,ratio=16/9])=>ratio)
    let offset=0
    starts=ratios.map(ratio=>{
      const start=offset
      offset+=ratio+seam
      return start
    })
    columns=Math.min(capacity,n,keys.length)
    return columns
  }
  function extent(first,count){
    const last=first+count-1
    return starts[last]+ratios[last]-starts[first]
  }
  function minimumFraction(count){
    count=Math.min(count,keys.length)
    let minimum=1
    for(let i=0;i<=keys.length-count;i++){
      const depth=Math.min(maxDepth,width/extent(i,count))
      const narrowest=Math.min(...ratios.slice(i,i+count))
      minimum=Math.min(minimum,narrowest*depth/width)
    }
    return minimum
  }
  function photoLayout(x){
    x=T.MathUtils.clamp(x,0,keys.length-columns)
    const i=Math.floor(x),next=Math.ceil(x),t=x-i
    const start=T.MathUtils.lerp(starts[i],starts[next],t)
    const span=T.MathUtils.lerp(extent(i,columns),extent(next,columns),t)
    const depth=Math.min(maxDepth,width/span)
    const occupied=span*depth, inset=(width-occupied)/2
    return {inset,occupied,depth,rects:ratios.map((ratio,j)=>{
      const size=ratio*depth
      return {index:j,left:inset+(starts[j]-start)*depth,width:size}
    })}
  }
  function paint(x){
    position=x
    layout=photoLayout(x)
    const {inset,occupied,depth,rects}=layout
    let count=0
    for(const rect of rects){
      const start=rect.left,end=start+rect.width
      const left=Math.max(inset,start),right=Math.min(inset+occupied,end)
      if(left>=right-.000001)continue
      const key=keys[rect.index]
      const texture=detail?.name===key?detail:thumbnails.get(key)
      if(texture){
        const mesh=slots[count++]
        let alpha=1
        if(Number.isFinite(introElapsed)){
          if(!firstPrint.has(key))firstPrint.set(key,introElapsed)
          const start=Math.max(firstPrint.get(key),photoEntry.start+(count-1)*photoEntry.step)
          alpha=bezier(curve,T.MathUtils.clamp((introElapsed-start)/photoEntry.duration,0,1))
        }
        print(mesh,texture,start,end,depth,left,right,(lifts.get(key)||0)-(1-alpha)*.8,mirrored)
        mesh.material.opacity=alpha
        mesh.material.transparent=alpha<1
        mesh.material.depthWrite=alpha===1
        mesh.visible=alpha>0
      }
    }
    for(;count<slots.length;count++)slots[count].visible=false
    if(group.visible)refresh()
    return {width,rects,inset,occupied}
  }

  // Thumbnails may load during the intro. Only the selected photograph
  // receives a full-size texture, released on exit or a change of photo.
  function load(key,url,full=false){
    if(full){
      if(request===key)return
      request=key
      detail?.dispose()
      detail=null
      paint(position)
      if(!key)return
    }else{
      if(thumbnails.has(key))return
      thumbnails.set(key,null)
    }
    const img=new Image()
    img.decoding='async'
    img.onload=()=>{
      if(full?request!==key:!recent.includes(key))return
      const texture=new T.Texture(img)
      texture.name=key
      texture.colorSpace=T.SRGBColorSpace
      texture.anisotropy=4
      texture.needsUpdate=true
      if(full)detail=texture
      else thumbnails.set(key,texture)
      if(keys.includes(key))paint(position)
    }
    img.onerror=()=>{
      if(!full)thumbnails.delete(key)
      else if(request===key)request=null
    }
    img.src=url
  }

  // Project the same world-space plane into CSS, including the homogeneous
  // divide. Inverting it gives a drag distance in photos at any orbit angle.
  const m=new T.Matrix4(),inverse=new T.Matrix4(),point=new T.Vector3()
  const ends=[new T.Vector3(),new T.Vector3()],buttonMatrix=new T.Matrix4()
  // The DOM only carries hit regions. A fixed basis keeps the same
  // homography and inverse coordinates without relayout on every orbit.
  const cssWidth=640
  function placeArrows(arrows,w,h,occupied){
    const [left,right]=ends
    const angle=Math.atan2(right.y-left.y,right.x-left.x)
    const tx=Math.cos(angle),ty=Math.sin(angle)
    point.set(cssWidth/2,0,0).applyMatrix4(m)
    const outside=Math.sign((point.y-left.y)*tx-(point.x-left.x)*ty)
    for(let i=0;i<2;i++){
      const button=arrows[i],tip=ends[i],sign=i?1:-1
      point.set(cssWidth*(i-sign*.11),cssWidth*layout.depth/(2*width),0).applyMatrix4(m)
      let placed=false
      for(const [along,out] of tips){
        const x=tip.x+sign*tx*along-outside*ty*out
        const y=tip.y+sign*ty*along+outside*tx*out
        if(x<17||y<17||x>w-17||y>h-17)continue
        if(Math.hypot(x-point.x,y-point.y)<26)continue
        if(occupied.some(r=>x>r.left-18&&x<r.right+18&&y>r.top-18&&y<r.bottom+18))continue
        // Cancel the parent homography at the endpoint so the button remains
        // circular. Only the SVG itself follows the tangent of the strip.
        buttonMatrix.makeTranslation(x-16,y-16,0).premultiply(inverse)
        buttonMatrix.multiplyScalar(1/buttonMatrix.elements[15])
        button.style.setProperty('--position','matrix3d('+buttonMatrix.elements.join(',')+')')
        button.style.setProperty('--heading',angle+'rad')
        button.glassCenter={x,y}
        placed=true
        break
      }
      button.classList.toggle('obscured',!placed)
    }
  }
  function project(el,camera,w,h,arrows,occupied=[]){
    el.classList.toggle('physical',group.visible)
    if(!group.visible||el.hidden)return
    group.updateWorldMatrix(true,false)
    m.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(group.matrixWorld)
    for(let i=0;i<2;i++){
      const p=ends[i].set(layout.inset+i*layout.occupied-width/2,photoSurface,0).applyMatrix4(m)
      p.set((1+p.x)*w/2,(1-p.y)*h/2,0)
    }
    const photoDepth=layout.depth
    const cssHeight=cssWidth*photoDepth/layout.occupied
    m.multiply(inverse.set(
      layout.occupied/cssWidth,0,0,layout.inset-width/2,
      0,0,0,photoSurface,
      0,photoDepth/cssHeight,0,-photoDepth/2,
      0,0,0,1
    )).premultiply(inverse.set(
      w/2,0,0,w/2,
      0,-h/2,0,h/2,
      0,0,1,0,
      0,0,0,1
    ))
    const a=m.elements
    m.multiplyScalar(1/a[15])
    a[2]=a[6]=a[14]=0
    a[10]=1
    inverse.copy(m).invert()
    el.style.width=cssWidth+'px'
    el.style.height=cssHeight+'px'
    el.style.transform='matrix3d('+a.join(',')+')'
    if(arrows)placeArrows(arrows,w,h,occupied)
  }
  function slideX(e){
    return point.set(e.clientX,e.clientY,0).applyMatrix4(inverse).x*columns/cssWidth
  }
  function frame(index,first){
    const target=photoLayout(first),r=target.rects[index]
    return {x:r.left+r.width/2-width/2,width:r.width,depth:target.depth}
  }
  function visibleRects(){
    const {inset,occupied,rects}=layout
    return rects.flatMap(r=>{
      const left=Math.max(inset,r.left),right=Math.min(inset+occupied,r.left+r.width)
      return right>left?[{left:left-width/2,right:right-width/2}]:[]
    })
  }
  function setIntroElapsed(elapsed){
    const next=elapsed>=photoEntry.settle?Infinity:elapsed
    if(next===introElapsed)return
    if(next===Infinity||introElapsed===Infinity)firstPrint.clear()
    introElapsed=next
    if(layout)paint(position)
  }
  return {group,project,load,paint,slideX,setAlbum,frame,visibleRects,minimumFraction,hover,setIntroElapsed,
    get depth(){return layout?.depth??0}}

}
