import {Mesh,MeshBasicMaterial,PlaneGeometry} from 'three'
import {siteCorners} from './siteEdges.js'
const wrap=index=>(index%4+4)%4
const quarter=Math.PI/2

export function perimeterAnchor(travel,fraction,offset){
  const edge=Math.floor(travel),t=travel-edge
  const [ax,az]=siteCorners[wrap(edge)],[bx,bz]=siteCorners[wrap(edge+1)]
  const [cx,cz]=siteCorners[wrap(edge+2)]
  const firstLength=Math.hypot(bx-ax,bz-az)
  const nextLength=Math.hypot(cx-bx,cz-bz)
  const lead=firstLength*(1-fraction),arc=offset*quarter,tail=nextLength*fraction
  const distance=t*(lead+arc+tail)
  let x,z,angle
  // Travel along the outgoing edge, round its outside corner, then
  // follow the next edge. The display's local X is the path tangent.
  if(distance<lead){
    const u=fraction+distance/firstLength
    x=ax+(bx-ax)*u
    z=az+(bz-az)*u
    angle=edge*quarter
  }else if(distance<lead+arc){
    x=bx
    z=bz
    angle=edge*quarter+(distance-lead)/offset
  }else{
    const u=(distance-lead-arc)/nextLength
    x=bx+(cx-bx)*u
    z=bz+(cz-bz)*u
    angle=(edge+1)*quarter
  }
  return {x:x+Math.sin(angle)*offset,z:z+Math.cos(angle)*offset,angle}
}

export function createPerimeterDisplay(root,texture,tile,atlasSize,name){
  const [x,y,w,h]=tile,[textureWidth,textureHeight]=atlasSize
  const geometry=new PlaneGeometry(1,h/w)
  const uv=geometry.attributes.uv
  for(let i=0;i<uv.count;i++){
    uv.setXY(i,(x+w*uv.getX(i))/textureWidth,1-(y+h*(1-uv.getY(i)))/textureHeight)
  }
  const material=new MeshBasicMaterial({
    map:texture,transparent:true,depthWrite:false,toneMapped:false,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
  })
  const face=new Mesh(geometry,material)
  face.rotation.order='YXZ'
  face.rotation.x=-quarter
  face.name=name
  face.layers.set(5)
  face.visible=false
  root.add(face)

  return {
    position(travel,fraction,offset,width,opacity){
      const {x,z,angle}=perimeterAnchor(travel,fraction,offset)
      face.position.set(x,-.927,z)
      face.rotation.y=angle
      face.scale.set(width,width,1)
      material.opacity=opacity
      face.visible=opacity>0
    },
    ink(color){material.color.set(color)},
    hide(){face.visible=false},
  }
}
