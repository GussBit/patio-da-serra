import { Box3, Frustum, Matrix4, Vector3 } from 'three'
import { plans } from './plans.js'

// Cell interiors are metres in plan coordinates. Only disconnected furniture
// batches are culled. Slabs, stair treads, walls, jambs, glass and railings
// always remain eligible. Treat *every* glazed opening as a traversable edge.
function graph(id) {
  const {origin,windows}=plans[id], house=id==='C01'
  const shift=new Vector3(...origin), cells=new Map(), edges=[]
  const bounds=(x,y,z,a,b,c)=>new Box3(new Vector3(x,y,z),new Vector3(a,b,c)).translate(shift).expandByScalar(.21)
  const cell=(key,...extents)=>cells.set(key,bounds(...extents))
  const portal=(a,b,...extent)=>edges.push({a,b,box:bounds(...extent)})
  if(house) {
    cell('sala',-4.9,0,-4,4.9,3.16,4)
    cell('hall',-4.9,3.15,-4,-1.35,6.25,4)
    cell('suite',-1.35,3.15,0,4.9,6.25,4)
    cell('quarto',-1.35,3.15,-4,4.9,6.25,0)
    portal('sala','hall',-4.9,2.94,-2.8,-3,3.2,2.26)
    portal('suite','hall',-1.35,3.15,2.22,-1.35,5.55,3.38)
    portal('quarto','hall',-1.35,3.15,-2.02,-1.35,5.55,-.88)
    portal('sala','fora',-.6,0,4,1.65,2.72,4)
    portal('sala','fora',.15,0,-4,1.45,2.36,-4)
  } else {
    cell('sala',0,0,-1,10,3.1,6)
    cell('hall',4.25,0,-6,5.75,3.1,-1)
    cell('suite',5.75,0,-6,10,3.1,-1)
    cell('quarto',0,0,-6,4.25,3.1,-1)
    cell('varanda',0,0,6,10,3.1,8)
    portal('sala','hall',4.25,0,-1,5.75,3.1,-1)
    portal('hall','fora',4.4,0,-6,5.6,2.36,-6)
    portal('suite','hall',5.75,0,-3.05,5.75,2.4,-1.85)
    portal('quarto','hall',4.25,0,-3.05,4.25,2.4,-1.85)
    portal('sala','varanda',4,0,6,6.3,2.84,6)
    portal('varanda','fora',0,0,7.9,10,3.2,8.1)
  }
  for(const [x,z,x2,z2,l] of windows) {
    const inside=house ? l ? z>0?'suite':'quarto' : 'sala' : z<0 ? 'suite':'sala'
    const outside=!house && z===6 ? 'varanda':'fora'
    portal(inside,outside,Math.min(x,x2),3.15*l,Math.min(z,z2),Math.max(x,x2),3.15*l+3.1,Math.max(z,z2))
  }
  // Keep both end cells eligible on thresholds. This deliberately overestimates
  // visibility by not clipping the frustum again at a window or a second door.
  const reachable=new Set()
  return (frustum,eye)=>{
    reachable.clear()
    for(const [key,box] of cells) if(box.containsPoint(eye)) reachable.add(key)
    if(!reachable.size) return null
    for(const edge of edges) edge.open=frustum.intersectsBox(edge.box)
    let before
    do {
      before=reachable.size
      for(const {a,b,open} of edges) if(open) {
        if(reachable.has(a)) reachable.add(b)
        if(reachable.has(b)) reachable.add(a)
      }
    } while(before!==reachable.size)
    return reachable
  }
}

function levelFor(pixels,previous) {
  const near=previous===0 ? 258:345, far=previous===2 ? 104:78
  return pixels>=near ? 0 : pixels>=far ? 1 : 2
}

export function createCells(id) {
  const zones=[],floors=[]
  const test=graph(id), frustum=new Frustum(),projection=new Matrix4()
  const origin=new Vector3(...plans[id].origin)
  let inside=false,level=0
  const floorActive=i=>inside||id==='502'||level>=i
  function add(node,key,variants,index) {
    node.userData.roomCell=key
    zones.push({node,key,variants,index,lod:1,main:true})
  }
  function prepare(entries) {
    entries[0].group.parent.updateMatrixWorld(true)
    for(const [i,{group}] of entries.entries()) {
      floors.push({node:group,box:new Box3().setFromObject(group).expandByScalar(.11),index:i,main:true})
    }
    for(const zone of zones) {
      zone.box=new Box3().setFromObject(zone.node).expandByScalar(.1)
      zone.center=zone.box.getCenter(new Vector3())
    }
  }
  function setView(which,eyeLevel) {
    level=which
    inside=eyeLevel
  }
  function show(zone,on,lod) {
    zone.node.visible=on
    if(on) for(let i=0;i<3;i++) zone.variants[i].visible=i===lod
  }
  function update(camera,height,occlusion,room,profile) {
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    const eye=camera.position
    const lods=[0,0,0]
    let occluded=0,culled=0,visible=0
    for(const floor of floors) {
      floor.main=floorActive(floor.index)&&frustum.intersectsBox(floor.box)
      if(!floor.main&&floorActive(floor.index)) culled++
      // The divider between 501 and 502 has no openings. The eye never
      // crosses X=0 or exits past the balcony's front edge on this route.
      if(floor.main&&id==='502'&&floor.index===1&&inside&&occlusion&&
        eye.x>origin.x+.2 && eye.z<origin.z+7.85) {
        floor.main=false
        occluded++
      }
      floor.node.visible=floor.main
    }
    const reachable=inside&&occlusion ? test(frustum,eye) : null
    const screenScale=height*camera.projectionMatrix.elements[5]*.5
    for(const zone of zones) {
      if(!floors[zone.index].main) continue
      let main=frustum.intersectsBox(zone.box)
      if(!main) culled++
      else if(reachable&&!reachable.has(zone.key)) {
        main=false
        occluded++
      }
      if(main) {
        // Size of a representative 1.55 m furnishing on this image plane.
        const depth=camera.isOrthographicCamera?1:Math.max(.1,-zone.center.clone().applyMatrix4(camera.matrixWorldInverse).z)
        const pixels=1.55*screenScale/depth
        const selected=inside&&zone.key===(room==='cozinha'?'sala':room)
        zone.lod=selected ? 0 : levelFor(pixels*(profile==='economy'?.78:1),zone.lod)
        lods[zone.lod]++
        visible++
      }
      zone.main=main
      show(zone,main,zone.lod)
    }
    // Crossing an exterior threshold, standing on the balcony or in the
    // garden, and all cut views keep the entire exterior as a candidate.
    const exterior=!reachable || reachable.has('fora') || reachable.has('varanda')
      || eye.z>=origin.z+(id==='C01'?3.7:5.7)
    return {occluded,frustum:culled,visible,lods,exterior}
  }
  // The shadow pass is independent of the optical frustum. Render a stable
  // caster LOD through the sun's own frustum even for hidden rooms.
  function beforeShadow() {
    for(const floor of floors) floor.node.visible=floorActive(floor.index)
    for(const zone of zones) show(zone,true,1)
  }
  function afterShadow() {
    for(const floor of floors) floor.node.visible=floor.main
    for(const zone of zones) show(zone,zone.main,zone.lod)
  }
  return {add,prepare,setView,update,beforeShadow,afterShadow}
}
