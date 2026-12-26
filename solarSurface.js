import {
  BufferAttribute, BufferGeometry, CanvasTexture, Color, DynamicDrawUsage, Group,
  Mesh, MeshBasicMaterial, SRGBColorSpace, Vector3,
} from 'three'
import {createPerimeterDisplay} from './perimeterDisplay.js'

const atlasWidth=512,atlasHeight=256
const monthTile=index=>[index%8*52,Math.floor(index/8)*28,52,28]
const iconTile=index=>[index*48,58,40,40]
const inkTile=[201,59,32,32], glowTile=[240,57,40,40], ringTile=[284,57,40,40]
const displayTile=[0,107,312,128]
const corner=[[-1,1],[-1,-1],[1,1],[1,-1]]
const indices=[0,2,1,2,3,1]

export function createSolarSurface(scene,labels,buttons){
  const atlas=document.createElement('canvas')
  atlas.width=atlasWidth
  atlas.height=atlasHeight
  const ctx=atlas.getContext('2d')
  const texture=new CanvasTexture(atlas)
  texture.colorSpace=SRGBColorSpace
  texture.anisotropy=4
  const max=112,geometry=new BufferGeometry()
  const position=new BufferAttribute(new Float32Array(max*12),3).setUsage(DynamicDrawUsage)
  const uv=new BufferAttribute(new Float32Array(max*8),2).setUsage(DynamicDrawUsage)
  const colors=new BufferAttribute(new Float32Array(max*12),3).setUsage(DynamicDrawUsage)
  geometry.setAttribute('position',position)
  geometry.setAttribute('uv',uv)
  geometry.setAttribute('color',colors)
  geometry.setIndex(Array.from({length:max},(_,i)=>indices.map(index=>i*4+index)).flat())
  const material=new MeshBasicMaterial({map:texture,vertexColors:true,transparent:true,depthWrite:false,toneMapped:false})
  const mesh=new Mesh(geometry,material)
  mesh.name='Date ruler and seasonal display'
  mesh.layers.set(5)
  mesh.frustumCulled=false
  mesh.visible=false
  const group=new Group()
  scene.world.add(group)
  group.add(mesh)
  const display=createPerimeterDisplay(group,texture,displayTile,[atlasWidth,atlasHeight],'Date display on the ground')

  const icons={}
  for(const [index,[key,button]] of Object.entries(buttons).entries()){
    const tile=iconTile(index)
    const svg=button.querySelector('svg').outerHTML.replaceAll('currentColor','#fff')
    const img=new Image()
    img.onload=()=>{
      ctx.drawImage(img,tile[0],tile[1],tile[2],tile[3])
      texture.needsUpdate=true
      scene.refresh()
    }
    img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
    icons[key]=tile
  }

  function lettering(){
    ctx.fillStyle='#fff'
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    ctx.font='650 20px "DM Sans Variable",system-ui,sans-serif'
    labels.forEach((label,index)=>{
      const [x,y,w,h]=monthTile(index)
      ctx.clearRect(x,y,w,h)
      ctx.fillText(label,x+w/2,y+h/2)
    })
    key=''
    texture.needsUpdate=true
  }
  const [ix,iy,iw,ih]=inkTile
  ctx.fillStyle='#fff'
  ctx.beginPath()
  ctx.roundRect(ix,iy,iw,ih,10)
  ctx.fill()
  const [gx,gy,gw,gh]=glowTile
  const lens=ctx.createRadialGradient(gx+gw/2,gy+gh/2,0,gx+gw/2,gy+gh/2,gw/2)
  for(const [offset,opacity] of [[0,.32],[.33,.21],[.65,.075],[.86,.015],[1,0]])lens.addColorStop(offset,'rgba(255,255,255,'+opacity+')')
  ctx.fillStyle=lens
  ctx.fillRect(gx,gy,gw,gh)
  const [rx,ry,rw,rh]=ringTile
  ctx.lineWidth=2
  ctx.strokeStyle='#fff'
  ctx.beginPath()
  ctx.arc(rx+rw/2,ry+rh/2,rw/2-2,0,Math.PI*2)
  ctx.stroke()

  let key='',count=0,projection=null
  const ray=new Vector3(),ink=new Color(),gray=new Color(),hot=new Color(),cool=new Color(),tint=new Color()
  lettering()
  document.fonts.ready.then(()=>{lettering();scene.refresh()})

  function drawDisplay(date,season){
    const content=date+season
    if(content===key)return
    key=content
    const [x,y,w,h]=displayTile
    ctx.clearRect(x,y,w,h)
    ctx.fillStyle='#fff'
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    ctx.font='620 75px "DM Sans Variable",system-ui,sans-serif'
    ctx.fillText(date,x+w/2,y+44,w-6)
    ctx.globalAlpha=.70
    ctx.font='650 26px "DM Sans Variable",system-ui,sans-serif'
    ctx.fillText(season.toUpperCase(),x+w/2,y+104)
    ctx.globalAlpha=1
    texture.needsUpdate=true
  }
  function frame(camera,width,height){
    projection={camera,width,height}
    camera.layers.enable(5)
  }
  function start(){
    count=0
    const dark=document.documentElement.classList.contains('dark')
    const warmth=(parseFloat(document.documentElement.style.getPropertyValue('--active-warmth'))||0)/100
    ink.set(dark?'#dedfdb':'#444a46')
    gray.set(dark?'#929595':'#858680')
    hot.set('#e2c958').lerp(cool.set('#71b7ff'),warmth)
  }
  function quad(tile,x,y,depth,w,h,color,angle=0){
    if(!projection||!Number.isFinite(depth)||count>=max)return
    const {camera,width,height}=projection
    const {elements}=camera.projectionMatrix
    const z=-elements[10]+elements[14]/depth
    const cos=Math.cos(angle),sin=Math.sin(angle)
    const [left,top,tw,th]=tile
    corner.forEach(([dx,dy],i)=>{
      const u=dx*w/2,v=dy*h/2
      const px=x+u*cos-v*sin,py=y+u*sin+v*cos
      ray.set(px/width*2-1,1-py/height*2,z).unproject(camera)
      const slot=count*4+i
      position.setXYZ(slot,ray.x,ray.y,ray.z)
      uv.setXY(slot,(left+(dx+1)*tw/2)/atlasWidth,1-(top+(dy+1)*th/2)/atlasHeight)
      colors.setXYZ(slot,color.r,color.g,color.b)
    })
    count++
  }
  function finish(opacity){
    for(const attribute of [position,uv,colors]){
      attribute.clearUpdateRanges()
      attribute.addUpdateRange(0,count*4*attribute.itemSize)
      attribute.needsUpdate=true
    }
    geometry.setDrawRange(0,count*6)
    material.opacity=opacity
    mesh.visible=!!count&&opacity>0
  }

  return {
    group,frame,start,finish,
    tick(x,y,depth,w,h,angle,bias){quad(inkTile,x,y,depth,w,h,tint.copy(gray).lerp(hot,bias),angle)},
    week(x,y,depth,h,angle){quad(inkTile,x,y,depth,1,h,gray,angle)},
    month(index,x,y,depth,size){quad(monthTile(index),x,y,depth,size*2.6,size*1.4,ink)},
    light(x,y,depth,w,h,angle){quad(glowTile,x,y,depth,w,h,hot,angle)},
    season(key,x,y,depth,size,selected,hover){
      if(selected||hover)quad(ringTile,x,y,depth,size+9,size+9,hot)
      const glyph=size*(hover?1.14:1)
      quad(icons[key],x,y,depth,glyph,glyph,ink)
    },
    display(date,season,travel,opacity){
      drawDisplay(date,season)
      display.ink(ink)
      display.position(travel,.69,16.2,20.2,opacity*.62)
    },
    hideDisplay:display.hide,
    hide(){mesh.visible=false;display.hide()},
  }
}
