import assert from 'node:assert/strict'
import {createSolarClock,defaultSolarSite,solarSteps} from '../solarClock.js'

// node qa/solar-path.mjs
// On Dec 26 in São Paulo the azimuth swings by ~167° in fifteen minutes.
// The trail must advance through that turn and retrace it on a reverse drag.
const clock=createSolarClock(defaultSolarSite,new Date('2026-12-26T15:00:00Z'))
const sweep=[6,9,12,12.25,13.5,15,17,18.5]
const forward=sweep.map(clock.sample)
assert.ok(Math.abs(forward[3].azimuth-forward[2].azimuth)>150)
const backward=[...sweep].reverse().map(clock.sample).reverse()
for(const [i,s] of forward.entries()){
  if(i)assert.ok(s.progress>forward[i-1].progress)
  assert.equal(s.progress,backward[i].progress)
  assert.equal(s.path,backward[i].path)
}

// Verify that the interpolated point on the strip and the physical light
// agree for different seasons and a rotated site.
let worst=0
for(const north of [0,127]){
  clock.setSite({...defaultSolarSite,north})
  for(let month=1;month<=12;month++){
    const previous=clock.sample(12).path
    clock.setDate({year:2026,month,day:21})
    const {path}=clock.sample(5)
    assert.notEqual(path,previous)
    assert.equal(clock.sample(5).progress,0)
    assert.equal(clock.sample(22).progress,1)
    let last=0
    for(let minute=300;minute<=1320;minute+=5){
      const s=clock.sample(minute/60)
      assert.equal(s.path,path)
      assert.ok(s.progress>=last)
      last=s.progress
      if(s.altitude<=0)continue
      const t=s.progress*solarSteps,i=Math.floor(t)
      const at=k=>path[i*3+k]*(1-t+i)+path[i*3+k+3]*(t-i)
      const x=at(0),y=at(1),z=at(2),a=s.altitude*Math.PI/180,b=s.sceneAzimuth
      const dot=Math.cos(a)*(x*Math.sin(b)+z*Math.cos(b))+Math.sin(a)*y
      const error=Math.acos(Math.min(1,dot/Math.hypot(x,y,z)))*180/Math.PI
      assert.ok(error<.01,`desvio de ${error}° no mês ${month}, minuto ${minute}`)
      worst=Math.max(worst,error)
    }
  }
}
console.log('Trajetória, sentido, rotação e calendário OK. Desvio máximo em graus',worst.toFixed(4))
