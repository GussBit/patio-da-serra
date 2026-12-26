import { LineCurve3, MathUtils, QuadraticBezierCurve3, Vector3 } from 'three'

const at=(x,z)=>new Vector3(x,0,z)
const line=(a,b)=>new LineCurve3(a,b)
const turn=(a,through,b)=>new QuadraticBezierCurve3(a,through,b)
const entry=at(.35,26.8),north=at(.35,-15.2),east=at(3.3,-19.15)
const west=at(-4.1,-19.15),south=at(-1.43,-15.25),exit=at(-1.43,26.8)
const route=[
  {curve:line(entry,north),speed:2.8,stop:true},
  {curve:turn(north,at(.35,-19.15),east),speed:1.55,stop:true},
  {curve:line(east,west),speed:1.15,reverse:true,stop:true},
  {curve:turn(west,at(-1.43,-19.15),south),speed:1.55},
  {curve:line(south,exit),speed:2.8},
]
let length=0
for(const segment of route){
  segment.start=length
  segment.duration=segment.curve.getLength()/segment.speed
  length+=segment.duration+(segment.stop ? .55 : 0)
}
const colors=[0xf4f1e7,0x516580,0x505451,0x9c6759,0xbfc5c2]
const interval=3.8

export function createTraffic(move,gate,visibleEnd){
  const position=new Vector3(),direction=new Vector3()
  let elapsed=0,last=null,cycle=-1
  return function update(now,running){
    if(!running){last=null;return}
    if(last!==null)elapsed+=Math.min((now-last)/1000,.12)
    last=now
    const nextCycle=Math.floor(elapsed/(length+interval))
    const time=elapsed%(length+interval)
    const color=nextCycle===cycle?null:colors[nextCycle%colors.length]
    cycle=nextCycle
    const segment=route.findLast(({start})=>time>=start)
    const t=MathUtils.clamp((time-segment.start)/segment.duration,0,1)
    // Ease the start and end of each low-speed maneuver without changing its path.
    const progress=segment.stop ? MathUtils.smoothstep(t,0,1) : t
    segment.curve.getPointAt(progress,position)
    segment.curve.getTangentAt(progress,direction)
    if(segment.reverse)direction.negate()
    // Keep the entire SUV and its contact shadow inside the plinth. The
    // barrier still reacts to the approach before the vehicle fades in.
    const opacity=time<length?1-MathUtils.smoothstep(position.z,visibleEnd-1.7,visibleEnd):0
    const open=1-MathUtils.smoothstep(Math.abs(position.z-20),3.4,6.2)
    move(position.x,position.z,Math.atan2(direction.x,direction.z),opacity,color)
    gate(open)
  }
}
