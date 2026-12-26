import * as T from 'three'
import { houses, unitFor } from './catalog.js'

const vector = (x,y,z)=>new T.Vector3(x,y,z)
const bound = (x,y,z,w,h,d)=>new T.Box3(vector(x-w/2,y,z-d/2),vector(x+w/2,y+h,z+d/2))
const tower = bound(-15,.18,-7,20.48,20.4,14.3)
const houseBoxes = Object.entries(houses).map(([id,[x,z]])=>({id,box:bound(x,.18,z,10,6.55,8.48)}))
const solids = [{id:'tower',box:tower},...houseBoxes]

// Volumes for the sight lines through the landscape. A particular apartment
// spans only its half of a storey. The pin envelopes below stay unchanged.
const focusVolumes=new Map([['tower',tower.clone()]])
focusVolumes.get('tower').max.y=23.7
for(const {id,box} of houseBoxes){
  const envelope=box.clone()
  envelope.max.y=9.1
  focusVolumes.set('unit:'+id,envelope)
}
for(let floor=1;floor<=6;floor++){
  const y=.18+(floor-1)*3.35
  focusVolumes.set('floor:'+floor,bound(-15,y,-7,20.48,3.35,14.3))
  focusVolumes.set('unit:'+floor+'01',bound(-20.12,y,-7,10.24,3.35,14.3))
  focusVolumes.set('unit:'+floor+'02',bound(-9.88,y,-7,10.24,3.35,14.3))
}
export const buildingVolume=action=>focusVolumes.get(action)
const ray=new T.Ray(), hit=vector(), delta=vector()
export function unitPoint(id) {
  const u=unitFor(id)
  if(u.floor) return [u.side===1?-20:-10,.18+(u.floor-.5)*3.35,-7]
  const [x,z]=houses[id]
  return [x,3.5,z]
}

// These envelopes are only used for labels and camera framing.
function closest(sight) {
  let distance=Infinity, object=null
  for(const {id,box} of solids) {
    if(!sight.intersectBox(box,delta))continue
    const depth=sight.origin.distanceToSquared(delta)
    if(depth<distance) {
      distance=depth
      object=id
      hit.copy(delta)
    }
  }
  return object
}
export function visiblePoint(camera,point,id) {
  ray.origin.copy(camera.position)
  ray.direction.subVectors(point,ray.origin).normalize()
  const unit=unitFor(id)
  if(!unit) {
    return !closest(ray) || hit.distanceToSquared(ray.origin)>=point.distanceToSquared(ray.origin)-.02
  }
  const owner=unit.floor?'tower':id
  // Attach the label to the camera-facing wall of this unit. A roof or
  // another residence between that wall and the eye takes precedence.
  const solid=unit.floor?tower:solids.find(s=>s.id===id).box
  const center=point.clone()
  const span=solid.getSize(delta).multiplyScalar(.5)
  const middle=solid.getCenter(hit)
  const dir=camera.position.clone().sub(center)
  const reach=(component,origin,extent,offset)=>
    Math.abs(component)<1e-6?Infinity:(origin+Math.sign(component)*extent-offset)/component
  const t=Math.min(reach(dir.x,middle.x,span.x,center.x),reach(dir.z,middle.z,span.z,center.z))
  if(t>=1||t<0){
    if(unit.floor&&unit.floor!==6)return false
    point.y=solid.max.y
  }else{
    point.x+=dir.x*t
    point.z+=dir.z*t
    if(unit.floor && (point.x< -15)!==(unit.side===1))return false
    if(!unit.floor)point.y=5.1
  }
  ray.direction.subVectors(point,ray.origin).normalize()
  return closest(ray)===owner && hit.distanceTo(point)<.25
}

