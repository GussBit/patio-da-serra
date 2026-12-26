import * as T from 'three'
import {plans} from './plans.js'

// Two-dimensional plan laid on the cut, generated once from the same data
// as the sheets. No dependency on the old furniture / indoor scene.
export function createFloorDrawing(leftPlan){
  const sheet=document.createElement('canvas')
  sheet.width=1600
  sheet.height=1120
  const ctx=sheet.getContext('2d')
  ctx.scale(80,80)
  ctx.translate(10,6)
  ctx.fillStyle='#edeade'
  ctx.fillRect(-10,-6,20,14)
  ctx.fillStyle='#d6cfb9'
  ctx.fillRect(-10,6,20,2)
  for(const id of [leftPlan,'502']){
    const {furniture,windows,walls}=plans[id]
    ctx.lineWidth=.028
    ctx.strokeStyle='#a39983'
    ctx.fillStyle='#d6d0bf'
    for(const [x,z,w,h] of furniture){
      ctx.beginPath()
      ctx.roundRect(x-w/2,z-h/2,w,h,.065)
      ctx.fill()
      ctx.stroke()
    }
    for(const [lines,color,width] of [[walls,'#494f41',.14],[windows,'#719390',.065]]){
      ctx.lineCap='square'
      ctx.strokeStyle=color
      ctx.lineWidth=width
      ctx.beginPath()
      for(const [x,z,a,b] of lines){ctx.moveTo(x,z);ctx.lineTo(a,b)}
      ctx.stroke()
    }
  }
  const map=new T.CanvasTexture(sheet)
  map.colorSpace=T.SRGBColorSpace
  map.anisotropy=4
  const floor=new T.Mesh(new T.PlaneGeometry(20,14),new T.MeshBasicMaterial({map,toneMapped:false}))
  floor.name='Planta em corte'
  floor.rotation.x=-Math.PI/2
  floor.position.set(-15,0,-7)
  return floor
}
