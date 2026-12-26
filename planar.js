import * as T from 'three'
import {weather} from './weather.js'

// The pool and asphalt differ by 28 mm. Share one reflection pass, clipping
// just above the paving, and keep the normal environment for open sky.
const level=.164
const receivers=[
  [-2.65,-20.4,1.45,21.98],[-25.9,-20.95,26.9,-17.35],[.35,-2.35,27.05,1.35],
].map(([x,z,u,v])=>new T.Box3(new T.Vector3(x,.15,z),new T.Vector3(u,.18,v)))

// Only visit these extra receivers in rain. The top faces of the paths
// and pool surround can reuse the road reflection and its clip plane.
const paths=[
  [-26.8,-17.1,-2.5,1.8],[-24.8,1.,-2.5,19.45],
  [1.4,15.9,28.4,17.7],[14.2,-17.8,15.8,14.8],
  [-26.4,-21,27.3,-17.3],[1.4,-2.4,27.6,1.4]
].map(([x,z,u,v])=>new T.Box3(new T.Vector3(x,.13,z),new T.Vector3(u,.23,v)))

function poolShader(material,reflection){
  const compile=material.onBeforeCompile
  const previousKey=material.customProgramCacheKey
  const key=previousKey.call(material)
  material.customProgramCacheKey=()=>key+'-water-planar'
  material.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer)
    Object.assign(shader.uniforms,{
      poolView:reflection.map,poolProjection:reflection.matrix,poolStrength:reflection.strength
    })
    shader.fragmentShader=`
      uniform sampler2D poolView;
      uniform mat4 poolProjection;
      uniform float poolStrength;
    `+shader.fragmentShader.replace('#include <opaque_fragment>',`
      if(poolStrength>0.0){
        vec3 pointOnWater=cameraPosition-vViewPosition*mat3(viewMatrix);
        vec4 projected=poolProjection*vec4(pointOnWater,1.);
        vec2 ripple=(normal*mat3(viewMatrix)).xz;
        vec2 uvMirror=projected.xy/max(projected.w,0.001)+ripple*vec2(.016,.028);
        vec2 inset=min(uvMirror,1.-uvMirror);
        float edge=smoothstep(0.,.018,min(inset.x,inset.y));
        float grazing=1.-saturate(dot(normal,normalize(vViewPosition)));
        float reflectivity=.32+.61*pow(grazing,3.);
        vec4 reflected=textureLod(poolView,uvMirror,.22+roughnessFactor*5.);
        // Transparent clear colour and premultiplied samples let the
        // environment fill gaps between trees and soften their silhouettes.
        float weight=edge*poolStrength*reflectivity;
        outgoingLight=outgoingLight*(1.-weight*reflected.a)+weight*reflected.rgb;
      }
      #include <opaque_fragment>
    `)
  }
  material.needsUpdate=true
  return ()=>{
    material.onBeforeCompile=compile
    material.customProgramCacheKey=previousKey
    material.needsUpdate=true
  }
}

export function createPlanar(scene,renderer,land,buildings){
  const mirror=new T.PerspectiveCamera(),forward=new T.Vector3()
  mirror.name='Reflexo da implantação'
  mirror.userData.planar=true
  // The main frustum and the reflected frustum see different objects.
  mirror.layers.enable(2)
  const vp=new T.Matrix4(),frustum=new T.Frustum()
  const waterline=[new T.Plane(new T.Vector3(0,1,0),-level-.012)]
  const reflected={map:{value:null},matrix:{value:new T.Matrix4()},strength:{value:0}}
  const background=new T.Color(),hidden=[]
  const poolBox=new T.Box3(),worldBox=new T.Box3(),candidates=[]
  const point=new T.Vector4(),rect=new T.Box2()
  let target,unhook,enabled=false,mobile=false,busy=false
  let last=-Infinity,lastHour,wasMoving=false,wasWet=false

  // A reflected object can only be seen through water or a wet road.
  // Project its cached bounds from the virtual eye onto the horizontal
  // plane. Reject only when that footprint misses every receiver.
  function cull(mesh){
    if(!mesh.isMesh||!mesh.frustumCulled||mesh.children.length)return
    const local=(mesh.isInstancedMesh?mesh:mesh.geometry).boundingBox
    if(!local||local.isEmpty())return
    const {min,max}=worldBox.copy(local).applyMatrix4(mesh.matrixWorld)
    if(max.y>level){
      const eye=mirror.position,h=level-eye.y
      const a=h/(max.y-eye.y),b=h/Math.max(h,min.y-eye.y)
      const x0=eye.x+(min.x-eye.x)*(min.x<eye.x?b:a)
      const z0=eye.z+(min.z-eye.z)*(min.z<eye.z?b:a)
      const x1=eye.x+(max.x-eye.x)*(max.x<eye.x?a:b)
      const z1=eye.z+(max.z-eye.z)*(max.z<eye.z?a:b)
      // Allow room for ripple distortion, mip footprints and slight
      // differences in the height of the pool and the central lane.
      for(const r of candidates){
        if(x0<r.max.x+1&&z0<r.max.z+1&&x1>r.min.x-1&&z1>r.min.z-1)return
      }
    }
    hidden.push(mesh)
    mesh.visible=false
  }

  function hide(){
    reflected.strength.value=0
    reflected.map.value=null
    if(land.roadReflection){
      land.roadReflection.strength.value=0
      land.roadReflection.map.value=null
    }
    last=-Infinity
  }

  function configure(config){
    mobile=!!config.mobile
    enabled=config.name==='ultra'&&config.planar!==false
    hide()
    if(enabled){
      if(!unhook&&land.water)unhook=poolShader(land.water,reflected)
    }else{
      unhook?.()
      unhook=null
      target?.dispose()
      target=null
    }
  }

  function aim(camera){
    mirror.position.copy(camera.position)
    mirror.position.y=2*level-camera.position.y
    forward.set(0,0,-1).applyQuaternion(camera.quaternion)
    forward.y*=-1
    mirror.up.set(0,1,0).applyQuaternion(camera.quaternion)
    mirror.up.y*=-1
    mirror.lookAt(forward.add(mirror.position))
    mirror.updateMatrixWorld()
    mirror.near=camera.near
    mirror.far=camera.far
    const projection=mirror.projectionMatrix.copy(camera.projectionMatrix)
    const e=projection.elements
    // Reflection reverses the horizontal axis, including the sheet offset.
    e[8]*=-1
    reflected.matrix.value.set(
      .5,0,0,.5, 0,.5,0,.5, 0,0,.5,.5, 0,0,0,1
    ).multiply(projection).multiply(mirror.matrixWorldInverse)

    mirror.projectionMatrixInverse.copy(projection).invert()
  }

  // Keep the full projection and texel pitch, but rasterise only the part
  // that can be sampled by the pool or roadway. All 8 corners matter at
  // shallow angles. If a box spans the eye plane the entire pass is safer.
  function crop(w,h){
    target.scissorTest=false
    rect.makeEmpty()
    for(const {min,max} of candidates){
      for(let i=0;i<8;i++){
        point.set(i&1?max.x:min.x,i&2?max.y:min.y,i&4?max.z:min.z,1)
          .applyMatrix4(reflected.matrix.value)
        if(point.w<=.001)return
        point.multiplyScalar(1/point.w)
        rect.expandByPoint(point)
      }
    }
    // Cover the complete ±(.016, .028) ripple and bilinear taps through
    // mip 3 (maximum roughness .53 × 5). Leave one extra texel footprint.
    const dx=Math.ceil(w*.016)+16,dy=Math.ceil(h*.028)+16
    const x=Math.max(0,Math.floor(rect.min.x*w)-dx)
    const y=Math.max(0,Math.floor(rect.min.y*h)-dy)
    const right=Math.min(w,Math.ceil(rect.max.x*w)+dx)
    const top=Math.min(h,Math.ceil(rect.max.y*h)+dy)
    if(x>=right||y>=top)return
    target.scissor.set(x,y,right-x,top-y)
    target.scissorTest=true
  }

  function update(camera,now,hour,{skip,moving,pass}={}){
    if(!enabled||busy)return
    if(skip||camera.position.y<=level+.08)return hide()
    const {surface,roadReflection}=land
    vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    frustum.setFromProjectionMatrix(vp)
    candidates.length=0
    if(surface?.visible&&frustum.intersectsBox(poolBox.setFromObject(surface)))candidates.push(poolBox)
    if(roadReflection)for(const r of receivers)if(frustum.intersectsBox(r))candidates.push(r)
    const wet=weather.rain.value>0
    if(wet&&roadReflection)for(const r of paths)if(frustum.intersectsBox(r))candidates.push(r)
    if(!candidates.length)return hide()
    if(wet!==wasWet){last=-Infinity;wasWet=wet}
    // Reuse the previous world-space projection between updates. Capture
    // the last frame of every gesture and any discrete clock change.
    if(moving && now-last<(mobile?65:46))return
    if(!moving&&!wasMoving&&hour===lastHour&&!renderer.shadowMap.needsUpdate&&
        now-last<(mobile?165:96))return
    aim(camera)
    const {width,height}=renderer.domElement
    const ratio=Math.min(.5,(mobile?640:1152)/Math.max(width,height))
    const w=Math.max(1,Math.round(width*ratio)),h=Math.max(1,Math.round(height*ratio))
    if(!target){
      target=new T.WebGLRenderTarget(w,h,{
        type:renderer.extensions.has('EXT_color_buffer_float')?T.HalfFloatType:T.UnsignedByteType,
        generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter
      })
      target.texture.name='Reflexo da piscina e do asfalto'
    }else target.setSize(w,h)
    crop(w,h)

    const current=renderer.getRenderTarget(),shadows=renderer.shadowMap
    const pending=shadows.needsUpdate,auto=shadows.autoUpdate,planes=renderer.clippingPlanes
    const alpha=renderer.getClearAlpha()
    renderer.getClearColor(background)
    busy=true
    try{
      // Detach both samplers before binding their texture for writing.
      hide()
      for(const child of scene.children){
        if(!child.visible||child.isLight||child===land.group||child===buildings.group)continue
        hidden.push(child)
        child.visible=false
      }
      if(surface?.visible){hidden.push(surface);surface.visible=false}
      land.group.traverseVisible(cull)
      buildings.group.traverseVisible(cull)
      // The extra clipping plane also keeps Three's program cache distinct
      // from the main linear MRT pass that writes selection + focus IDs.
      renderer.clippingPlanes=waterline
      shadows.autoUpdate=shadows.needsUpdate=false
      renderer.setClearColor(0x000000,0)
      renderer.setRenderTarget(target)
      renderer.state.buffers.depth.setMask(true)
      if(!renderer.autoClear)renderer.clear()
      pass?.('reflection')
      renderer.render(scene,mirror)
    }finally{
      pass?.('post')
      renderer.setRenderTarget(current)
      renderer.setClearColor(background,alpha)
      renderer.clippingPlanes=planes
      shadows.needsUpdate=pending
      shadows.autoUpdate=auto
      for(const item of hidden)item.visible=true
      hidden.length=0
      busy=false
    }
    reflected.map.value=target.texture
    reflected.strength.value=1
    if(roadReflection){
      roadReflection.matrix.value.copy(reflected.matrix.value)
      roadReflection.map.value=target.texture
      roadReflection.strength.value=1
    }
    last=now
    wasMoving=moving
    lastHour=hour
  }

  return {configure,update,hide,dispose:()=>configure({})}
}
