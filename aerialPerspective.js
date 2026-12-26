import {Color,Vector3,Vector4,MathUtils} from 'three'
import {atmosphere} from './atmosphere.js'

// Forward equivalent of the integrated air pass. Reuse the existing vertex
// transform (including instancing). Keep only transmittance in a varying.
// Do not tint the ID/depth attachments, alpha, or display-space outlines.
export function applyAerial(shader,material,group,kind){
  if(!material.toneMapped||kind==='photo'||material.isShadowMaterial)return
  const ordinary=material.isMeshStandardMaterial||material.isMeshLambertMaterial
  const glass=material.isShaderMaterial&&group==='residence'
  if(!ordinary&&!glass)return
  const anchor=glass?'gl_Position=projectionMatrix*viewMatrix*world;':'#include <project_vertex>'
  if(!shader.vertexShader.includes(anchor))return
  shader.vertexShader='uniform vec4 uAerialCurve; varying float vAerial;\n'+
    shader.vertexShader.replace(anchor,anchor+`
      vAerial=0.;
      if(uAerialCurve.y>0.){
        float hAir=${glass?'world.y':'dot(viewMatrix[1].xyz,mvPosition.xyz)+cameraPosition.y'};
        float rangeAir=max(0.,gl_Position.w-uAerialCurve.x);
        float backAir=min(1.,rangeAir/62.);
        float groundAir=exp2(-max(hAir,0.)*uAerialCurve.z);
        float opticalAir=(.046+.245*backAir*uAerialCurve.w)*(.38+.62*groundAir);
        vAerial=1.-exp2(-opticalAir*uAerialCurve.y*smoothstep(0.,7.,rangeAir));
      }
    `)
  shader.fragmentShader='uniform vec3 uAerialLight; varying float vAerial;\n'+
    shader.fragmentShader.replace('#include <tonemapping_fragment>',`
      gl_FragColor.rgb=mix(gl_FragColor.rgb,uAerialLight,vAerial);
      #include <tonemapping_fragment>
    `)
}

export function createAerial(scene,uniforms){
  const curve=new Vector4(0,0,0,0),colour=new Color()
  uniforms.uAerialCurve={value:curve}
  uniforms.uAerialLight={value:colour}
  const nightAir=new Color(.041,.068,.117)
  const sun=scene.getObjectByName('Sol'),direction=new Vector3(),eye=new Vector3()
  const enabled=new URLSearchParams(location.search).get('fog')!=='0'
  return (camera,night,off)=>{
    if(off||!enabled||!atmosphere.density){curve.y=0;return}
    // Measure optical travel inside the site, not from the distant camera.
    // The nearest corner changes continuously as the visitor orbits.
    const m=camera.matrixWorldInverse.elements
    const near=Math.max(0,-m[14]-30*Math.abs(m[2])-22*Math.abs(m[10]))
    direction.subVectors(sun.position,sun.target.position).normalize()
    const grazing=1-MathUtils.smoothstep(direction.y,.2,.69)
    const forward=Math.max(0,direction.dot(camera.getWorldDirection(eye)))
    const phase=(.18+.53*forward**3)*atmosphere.rays*.01*grazing*(1-night)
    colour.setRGB(.56,.675,.79).lerp(sun.color,grazing*.70).lerp(nightAir,night)
    curve.set(near,atmosphere.density*.01*(1+.22*night+phase),14/atmosphere.height,atmosphere.depth*.01)
  }
}
