import { AdditiveBlending, CanvasTexture, Color, Group, MathUtils, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, SRGBColorSpace, Vector3 } from 'three'

const {clamp,degToRad}=MathUtils
const above=new Vector3(0,0,1)
const ray=new Vector3(),forward=new Vector3(),turn=new Quaternion(),sunVector=new Vector3()

function ledSpillTexture(){
  const canvas=document.createElement('canvas')
  const size=128
  canvas.width=canvas.height=size
  const ctx=canvas.getContext('2d')
  const image=ctx.createImageData(size,size)
  for(let y=0;y<size;y++){
    for(let x=0;x<size;x++){
      const r=Math.hypot((x+.5)*2/size-1,(y+.5)*2/size-1)
      const radiusSquared=r*r
      // Project two Gaussian density lobes along the view ray. For a
      // constant source the Beer–Lambert response is 1 - exp(-opticalDepth).
      const opticalDepth=.78*Math.exp(-15*radiusSquared)+.36*Math.exp(-3.7*radiusSquared)
      const scatter=-Math.expm1(-opticalDepth)
      const edge=1-MathUtils.smoothstep(r,.67,1)
      const i=(y*size+x)*4
      image.data[i]=image.data[i+1]=image.data[i+2]=255
      image.data[i+3]=Math.round(255*scatter*edge)
    }
  }
  ctx.putImageData(image,0,0)
  return new CanvasTexture(canvas)
}

export function createMenuSurface(root,element,refresh){
  const group=new Group()
  group.name='siteNavigation'
  root.add(group)
  const canvas=document.createElement('canvas')
  const plate=new Mesh(new PlaneGeometry(),new MeshBasicMaterial({
    alphaTest:.02,transparent:true,depthWrite:false,toneMapped:false
  }))
  plate.visible=false
  plate.name='navigationPlate'
  group.add(plate)
  // Draw the light spill in its own plane so it can extend beyond the
  // button texture while the buildings still occlude it.
  const emission=new Mesh(new PlaneGeometry(),new MeshBasicMaterial({
    map:ledSpillTexture(),color:0xefd3a6,blending:AdditiveBlending,
    opacity:0,transparent:true,depthWrite:false,toneMapped:false
  }))
  emission.name='navigationLED'
  emission.visible=false
  emission.renderOrder=-1
  group.add(emission)
  const offset=new Vector3()
  const map=document.createElement('canvas')
  map.width=256
  map.height=64
  const brush=map.getContext('2d')
  brush.scale(128,32)
  const shade=brush.createRadialGradient(1,1,0,1,1,1)
  shade.addColorStop(0,'#202a3755')
  shade.addColorStop(.28,'#202a3743')
  shade.addColorStop(.55,'#202a371f')
  shade.addColorStop(.8,'#202a3706')
  shade.addColorStop(1,'#202a3700')
  brush.fillStyle=shade
  brush.fillRect(0,0,2,2)
  const shadowMap=new CanvasTexture(map)
  shadowMap.colorSpace=SRGBColorSpace
  const shadow=new Mesh(new PlaneGeometry(),new MeshBasicMaterial({
    map:shadowMap,opacity:.65,transparent:true,depthWrite:false,toneMapped:false,
    polygonOffset:true,polygonOffsetFactor:-2,
  }))
  shadow.name='navigationShadow'
  shadow.rotation.order='YXZ'
  shadow.rotation.x=-Math.PI/2
  group.add(shadow)
  const sun=root.children.find(node=>node.isDirectionalLight)
  const dayTint=new Color(),nightTint=new Color()
  let lastKey='',sprites=new Map(),activeLens=null,emissionWeight=0

  function sprite(button,ink){
    const key=button.dataset.action+' '+ink
    if(sprites.has(key))return sprites.get(key)
    const svg=button.querySelector('svg').outerHTML.replaceAll('currentColor',ink)
    const pic=new Image()
    pic.onload=()=>{lastKey='';refresh()}
    sprites.set(key,pic)
    pic.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
    return pic
  }

  const opaque=matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)')
  opaque.addEventListener('change',refresh)
  let previousLayout,theme,colors
  const html=document.documentElement
  function paint(layout){
    const {w,h,buttons}=layout
    const warmth=(parseFloat(html.style.getPropertyValue('--active-warmth'))||0)/100
    const selected=element.querySelector('button.active')?.dataset.action
    const palette=html.className+' '+opaque.matches
    const key=palette+' '+selected+' '+warmth
    if(layout===previousLayout&&key===lastKey)return
    // The interpolated warmth is an inline value. Avoid resolving CSS and
    // flushing layout on every projection and every step of the clock.
    if(layout!==previousLayout||palette!==theme){
      const style=getComputedStyle(element)
      colors={}
      for(const name of ['active-day-top','active-day-base','active-night-top','active-night-base','glass-menu','active-ink','glass-icon'])
        colors[name]=style.getPropertyValue('--'+name).trim()
      const buttonStyle=getComputedStyle(buttons[0].button)
      layout.compact=buttonStyle.fontSize==='0px'
      layout.font=buttonStyle.fontWeight+' '+buttonStyle.fontSize+' '+buttonStyle.fontFamily
      layout.gap=layout.compact?0:parseFloat(buttonStyle.columnGap)
      layout.iconSize=parseFloat(getComputedStyle(buttons[0].button.querySelector('svg')).width)
      theme=palette
      previousLayout=layout
    }
    const {compact,iconSize,gap}=layout
    const activeColor=part=>dayTint.set(colors['active-day-'+part]).lerp(nightTint.set(colors['active-night-'+part]),warmth).getStyle()
    lastKey=key
    activeLens=null
    emissionWeight=opaque.matches?0:warmth
    // WebGL allocates immutable storage on the first upload. A smaller
    // sub-image would leave the old labels behind, a larger one won't fit.
    if(!plate.material.map||canvas.width!==w*2||canvas.height!==h*2){
      const previous=plate.material.map
      canvas.width=w*2
      canvas.height=h*2
      const texture=new CanvasTexture(canvas)
      texture.colorSpace=SRGBColorSpace
      texture.anisotropy=4
      plate.material.map=texture
      if(!previous)plate.material.needsUpdate=true
      previous?.dispose()
    }
    const ctx=canvas.getContext('2d')
    ctx.setTransform(2,0,0,2,0,0)
    ctx.clearRect(0,0,w,h)
    // This texture sits behind occluders. Composite one translucent background,
    // then paint the active item and the foreground at full opacity.
    const capsule=(x,y,width,height,fill)=>{
      ctx.fillStyle=fill
      ctx.beginPath()
      ctx.roundRect(x,y,width,height,height/2)
      ctx.fill()
    }
    capsule(0,0,w,h,colors['glass-menu'])
    ctx.font=layout.font
    ctx.textBaseline='middle'
    const cy=h/2
    for(const {button,bw,bh,x} of buttons){
      const active=button.classList.contains('active')
      const ink=active?colors['active-ink']:colors['glass-icon']
      if(active){
        const y=cy-bh/2
        const fill=activeColor('base')
        capsule(x,y,bw,bh,fill)
        ctx.save()
        ctx.clip()
        ctx.translate(x+bw/2,y+bh*.44)
        ctx.scale(bw*.76,bh*.9)
        const lens=ctx.createRadialGradient(0,0,0,0,0,1)
        lens.addColorStop(0,activeColor('top'))
        lens.addColorStop(.45,dayTint.setStyle(activeColor('top')).lerp(nightTint.setStyle(fill),.64).getStyle())
        lens.addColorStop(1,fill)
        ctx.fillStyle=lens
        ctx.fillRect(-1,-1,2,2)
        ctx.restore()
        activeLens={x:x+bw/2,y:y+bh*.44,width:bw,height:bh}
      }
      const pic=sprite(button,ink),label=button.textContent.trim()
      const textWidth=compact?0:ctx.measureText(label).width
      const ix=x+(bw-iconSize-gap-textWidth)/2
      if(pic.complete&&pic.naturalWidth)ctx.drawImage(pic,ix,cy-iconSize/2,iconSize,iconSize)
      if(!compact){
        ctx.fillStyle=ink
        ctx.fillText(label,ix+iconSize+gap,cy)
      }
    }
    plate.material.map.needsUpdate=true
  }
  function position(camera,width,height,{x,y,angle,depth},layout,raised,reveal){
    const {w,h}=layout
    group.visible=true
    plate.visible=!raised&&reveal>0
    plate.material.opacity=reveal
    paint(layout)
    const metric=2*depth*Math.tan(degToRad(camera.fov)/2)/height
    ray.set(x/width*2-1,1-y/height*2,.5).unproject(camera).sub(camera.position)
    forward.set(0,0,-1).applyQuaternion(camera.quaternion)
    plate.position.copy(camera.position).addScaledVector(ray,depth/Math.max(.0001,ray.dot(forward)))
    plate.quaternion.copy(camera.quaternion).multiply(turn.setFromAxisAngle(above,-angle))
    plate.scale.set(metric*w,metric*h,1)
    emission.visible=!!activeLens&&plate.visible&&emissionWeight>0
    if(emission.visible){
      emission.quaternion.copy(plate.quaternion)
      emission.position.copy(plate.position).add(offset.set(
        (activeLens.x-w/2)*metric,(h/2-activeLens.y)*metric,-.004
      ).applyQuaternion(plate.quaternion))
      emission.scale.set(metric*(activeLens.width+96),metric*(activeLens.height+100),1)
      emission.material.opacity=.67*emissionWeight*reveal
    }
    // Project a soft footprint along the current sun direction.
    // Constrain its centre to the terrain where a distant shadow can be seen.
    const floor=.22
    sunVector.copy(sun?.position??forward)
    const fall=clamp((plate.position.y-floor)/Math.max(sunVector.y,1),0,2.6)
    shadow.position.set(clamp(plate.position.x-sunVector.x*fall,-26.5,26.5),floor,
      clamp(plate.position.z-sunVector.z*fall,-19.2,19.2))
    shadow.rotation.y=camera.rotation.y-angle
    shadow.scale.set(clamp(metric*w*1.34,5,18),clamp(metric*h*3.4,2.8,6),1)
    shadow.material.opacity=reveal*(document.documentElement.classList.contains('dark')?.35:.66)
  }
  return {group,plate,shadow,position,hide:()=>{group.visible=false}}
}
