import { WebGLRenderTarget } from 'three'

// A context's antialias setting is permanent. Keep the canvas single-sample
// and resolve only passes that actually rasterise scene geometry to it.
// This also works after switching profiles, without creating a new context.
export function createDirectSurface(renderer){
  const gl=renderer.getContext()
  const samples=Math.min(4,renderer.capabilities.maxSamples)
  const screen=new WebGLRenderTarget(1,1,{colorSpace:renderer.outputColorSpace})
  // Three's display-target path applies the same tone mapping and sRGB
  // transfer as the default framebuffer. The attachment is ordinary RGBA8.
  screen.isXRRenderTarget=true
  let fb,colour,depth,failed=false
  function release(){
    if(!fb)return
    gl.deleteFramebuffer(fb)
    gl.deleteRenderbuffer(colour)
    gl.deleteRenderbuffer(depth)
    fb=colour=depth=null
  }
  renderer.domElement.addEventListener('webglcontextlost',()=>{
    fb=colour=depth=null
    failed=false
  })
  function attach(format,point,w,h){
    const rb=gl.createRenderbuffer()
    gl.bindRenderbuffer(gl.RENDERBUFFER,rb)
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER,samples,format,w,h)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,point,gl.RENDERBUFFER,rb)
    return rb
  }
  function prepare(w,h){
    release()
    screen.setSize(w,h)
    fb=gl.createFramebuffer()
    if(!fb){failed=true;return}
    gl.bindFramebuffer(gl.FRAMEBUFFER,fb)
    colour=attach(gl.RGBA8,gl.COLOR_ATTACHMENT0,w,h)
    depth=attach(gl.DEPTH_COMPONENT24,gl.DEPTH_ATTACHMENT,w,h)
    failed=gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE
    gl.bindRenderbuffer(gl.RENDERBUFFER,null)
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
    if(failed)release()
    else renderer.setRenderTargetFramebuffer(screen,fb)
  }
  function draw(scene,camera){
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight
    if(!failed&&samples>1&&(!fb||screen.width!==w||screen.height!==h))prepare(w,h)
    if(!fb)return renderer.render(scene,camera)
    renderer.setRenderTarget(screen)
    renderer.render(scene,camera)
    renderer.setRenderTarget(null)
    // No intermediate texture or second fullscreen shader. Restore the read
    // binding so the next Three pass, screenshot or framebuffer copy is safe.
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,fb)
    gl.blitFramebuffer(0,0,w,h,0,0,w,h,gl.COLOR_BUFFER_BIT,gl.NEAREST)
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER,[gl.COLOR_ATTACHMENT0,gl.DEPTH_ATTACHMENT])
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null)
  }
  return {draw,release}
}
