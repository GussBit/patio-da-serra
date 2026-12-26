import {CanvasTexture,SRGBColorSpace} from 'three'
import {createPerimeterDisplay} from './perimeterDisplay.js'

export function createClockDisplay(scene,group){
  const canvas=document.createElement('canvas')
  canvas.width=384
  canvas.height=144
  const ctx=canvas.getContext('2d'),texture=new CanvasTexture(canvas)
  texture.colorSpace=SRGBColorSpace
  texture.anisotropy=4
  const display=createPerimeterDisplay(group,texture,[0,0,canvas.width,canvas.height],
    [canvas.width,canvas.height],'Hour display on the ground')
  let prior=''
  document.fonts.ready.then(()=>{prior='';scene.refresh()})
  return {
    position(hour,travel,reveal){
      if(hour!==prior){
        prior=hour
        ctx.clearRect(0,0,canvas.width,canvas.height)
        ctx.fillStyle='#fff'
        ctx.textAlign='center'
        ctx.textBaseline='middle'
        ctx.font='620 124px "DM Sans Variable",system-ui,sans-serif'
        ctx.fillText(hour,canvas.width/2,canvas.height/2,canvas.width-8)
        texture.needsUpdate=true
      }
      display.ink(document.documentElement.classList.contains('dark')?'#dfe5ef':'#344054')
      display.position(travel,.55,17.2,19.2,reveal*.62)
    },
    hide:display.hide,
  }
}
