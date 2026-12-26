import * as THREE from 'three'
import { architecturalMaterial } from './facade.js'
import { houses as houseSites } from './catalog.js'
import { regionGeometry } from './architectureSource.js'
import { streamArchitecture } from './architectureLOD.js'

export function createBuildings() {
  const group = new THREE.Group()
  const tower = new THREE.Group()
  const houses = {}
  const dusk = { value: 0 }
  const sunBearing = { value: new THREE.Vector3(0,1,0) }
  const material = architecturalMaterial(dusk,sunBearing)
  const regions = new Map()
  // The same light base is used at first paint and for static ray proxies.
  // It remains resident while finer visual meshes stream independently.
  function initialMesh(key) {
    const mesh = new THREE.Mesh(regionGeometry(key,2),material)
    mesh.castShadow = mesh.receiveShadow = true
    regions.set(key,mesh)
    return mesh
  }
  tower.position.set(-15, 0, -8)
  tower.name = 'Torre'
  group.add(tower)
  for (let floor = 1; floor <= 6; floor++) {
    const mesh = initialMesh('tower-'+floor)
    mesh.position.y = .18 + (floor - 1) * 3.35
    mesh.userData = { kind: 'tower', floor }
    mesh.name = 'Pavimento ' + floor
    tower.add(mesh)
  }
  const roof = initialMesh('tower-roof')
  roof.position.y = .18 + 6 * 3.35
  roof.userData = { kind: 'tower', floor: 6 }
  roof.name = 'Cobertura'
  tower.add(roof)

  for (const [id, [x, z]] of Object.entries(houseSites)) {
    const house = new THREE.Group()
    house.position.set(x, 0, z)
    house.userData = { kind: 'house', id }
    house.name = id
    for (let level = 0; level < 2; level++) {
      const mesh = initialMesh(id+'-'+level)
      mesh.position.y = .18 + level * 3.15
      mesh.userData = { kind: 'house', id }
      mesh.name = level ? 'Pavimento superior' : 'Térreo'
      house.add(mesh)
    }
    houses[id] = house
    group.add(house)
  }
  function update(night,hour,azimuth=0) {
    dusk.value=night
    const warmth=THREE.MathUtils.smoothstep(hour,15.6,18.3)*(1-night)
    sunBearing.value.set(Math.sin(azimuth),Math.cos(azimuth),warmth)
  }
  function setCut(floor) {
    for (const mesh of tower.children) mesh.visible = !floor || mesh.userData.floor < floor
  }
  const updateLOD = streamArchitecture(regions)
  return { group, tower, houses, dusk, sunBearing, update, setCut, updateLOD }
}
