// X and Z are metres relative to the building centre, +Z faces the gardens.
// Walls and openings use endpoints. Furniture uses its centre and dimensions.
const apartment = {
  origin: [-15, .18 + 4 * 3.35, -8],
  bounds: [0, -6, 10, 8],
  rooms: [
    {key: 'sala', label: 'Sala', level: 0, x: 5.1, z: 1.65, look: [1, .86]},
    {key: 'cozinha', label: 'Cozinha', level: 0, x: 3.75, z: 2.75, look: [-1, -.17]},
    {key: 'quarto', label: 'Quarto', level: 0, x: 3.38, z: -2.45, look: [-1, -1]},
    {key: 'suite', label: 'Suíte', level: 0, x: 6.62, z: -2.45, look: [1, -1]},
    {key: 'varanda', label: 'Varanda', level: 0, x: 5.2, z: 7.76, look: [-.34, 1]},
  ],
  walls: [
    [0,-6,0,8], [10,-6,10,-4.5], [10,-2.2,10,2.5], [10,5.1,10,8],
    [0,-6,4.4,-6], [5.6,-6,10,-6],
    [4.25,-6,4.25,-3.05], [4.25,-1.85,4.25,-1],
    [5.75,-6,5.75,-3.05], [5.75,-1.85,5.75,-1],
    [0,-1,4.25,-1], [5.75,-1,8,-1], [9,-1,10,-1],
    [0,1.2,2.6,1.2], [2.6,-1,2.6,-.5], [2.6,.55,2.6,1.2],
    [7.4,-1,7.4,1.2], [7.4,1.2,10,1.2],
    [0,6,.45,6], [9.55,6,10,6],
  ].map(segment => [...segment, 0]),
  windows: [
    [10,-4.5,10,-2.2], [10,2.5,10,5.1], [.45,6,4,6], [6.3,6,9.55,6],
  ].map(segment => [...segment, 0]),
  furniture: [
    [2,-4.61,1.8,2.12], [8,-4.61,1.8,2.12], [1.76,-1.37,3,.52],
    [6.2,-4.78,.52,2.2], [1.2,0,.9,1.55], [9.3,0,.9,1.55],
    [2.15,1.61,3.95,.68], [.51,2.85,.68,1.8], [2.32,4.54,2.35,1],
    [8.94,3.59,1.07,3.2], [7.38,3.87,1.02,1.7], [6.82,2.1,.85,.85],
    [1.58,7.05,.9,.9], [8.7,7,.95,.9],
  ].map(rect => [...rect, 0]),
}

const house = {
  origin: [8, .18, 6],
  bounds: [-4.8, -4, 4.8, 9],
  rooms: [
    {key:'sala', label:'Sala', level:0, x:.5, z:-.34, look:[.83, 1]},
    {key:'cozinha', label:'Cozinha', level:0, x:.54, z:-2.2, look:[1, -.2]},
    {key:'jardim', label:'Jardim', level:0, x:.5, z:8.11, look:[.26, -1]},
    {key:'suite', label:'Suíte', level:1, x:.69, z:2.8, look:[1, -.55]},
    {key:'quarto', label:'Quarto', level:1, x:-.03, z:-1.45, look:[1, -.24]},
  ],
  walls: [
    [-4.8,-4,.15,-4,0], [1.45,-4,4.8,-4,0],
    [-4.8,-4,-4.8,4,0], [-4.8,4,-3.05,4,0],
    [-3.05,.85,-3.05,1.45,0], [-3.05,2.4,-3.05,4,0], [-4.8,.85,-3.05,.85,0],
    [4.8,-4,4.8,-3,0], [4.8,-1,4.8,.55,0], [4.8,3.25,4.8,4,0], [4.8,4,4.45,4,0],
    [-4.8,-4,-4.8,4,1], [-4.8,-4,.75,-4,1], [3.85,-4,4.8,-4,1],
    [4.8,-4,4.8,4,1], [-4.8,4,.55,4,1], [4.05,4,4.8,4,1],
    [-1.35,-4,-1.35,-2.02,1], [-1.35,-.88,-1.35,2.22,1], [-1.35,3.38,-1.35,4,1],
    [-1.35,0,4.8,0,1], [-1.35,1.6,-.86,1.6,1], [.17,1.6,1,1.6,1], [1,0,1,1.6,1],
    [-3.05,-4,-3.05,-2.3,1], [-3.05,-2.3,-2.72,-2.3,1], [-1.74,-2.3,-1.35,-2.3,1],
  ],
  windows: [
    [-3.05,4,-.6,4,0], [1.65,4,4.45,4,0], [4.8,-3,4.8,-1,0], [4.8,.55,4.8,3.25,0],
    [.75,-4,3.85,-4,1], [.55,4,4.05,4,1],
  ],
  furniture: [
    [3.02,-3.52,3.24,.7,0], [2.92,-1.48,2.2,.88,0],
    [-1.45,1.53,1,2.28,0], [3.83,1.6,1.08,3.2,0], [2.26,1.9,1.03,1.68,0],
    [2.62,1.39,1.8,2.12,1], [2.62,-1.39,1.8,2.12,1],
    [4.35,-1.75,.62,2.9,1], [4.35,1.75,.62,2.9,1],
    ...[0,1].flatMap(level => Array.from({length:18}, (_,i) => [-3.86,-2.52 + .27*i,1.47,.24,level])),
  ],
}

const mirrorLine = ([x1,z1,x2,z2,level]) => [-x1,z1,-x2,z2,level]
const mirrored = {
  ...apartment,
  bounds: [-10, -6, 0, 8],
  rooms: apartment.rooms.map(room => ({...room, x:-room.x, look:[-room.look[0],room.look[1]]})),
  walls: apartment.walls.map(mirrorLine),
  windows: apartment.windows.map(mirrorLine),
  furniture: apartment.furniture.map(([x,...rest]) => [-x,...rest]),
}

export const plans = {
  '502': apartment,
  '501': mirrored,
  office: {
    ...mirrored,
    rooms: mirrored.rooms.map(room => room.key === 'quarto'
      ? {...room, key:'office', label:'Home office'} : room),
    // The rear room has a desk and chair in place of the second bed.
    furniture: [[-2,-5.25,2.35,.72,0], [-2,-4.43,.57,.57,0], ...mirrored.furniture.slice(1)],
  },
  C01: house,
}

// Label and hit-test centres are independent of the camera's entry points.
const apartmentCenters = {
  sala:[7.52,3.62], cozinha:[2.03,3.5], quarto:[2.12,-3.55],
  office:[2.12,-3.55], suite:[7.86,-3.55], varanda:[5,6.9],
}
const houseCenters = {
  sala:[1.7,1.85], cozinha:[2.83,-2.25], jardim:[0,6.32],
  suite:[2.65,2.17], quarto:[2.35,-2.05],
}
export function roomCenter(planId,room) {
  const key = typeof room === 'string' ? room : room.key
  if(planId==='C01') return houseCenters[key]
  const [x,z] = apartmentCenters[key]
  return [planId==='502' ? x : -x, z]
}
