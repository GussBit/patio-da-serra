import * as T from 'three'
import { courtyardProbe } from './glazing.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

// Metres above the asphalt. Positive Z is the nose. One indexed shell is
// shared by every vehicle, including its trim, glazing and running gear.
const {sin,cos,PI,abs,sqrt,exp,max,min}=Math
const {lerp,smoothstep}=T.MathUtils
const tau=2*PI, axle=1.42, hub=.377
const asphalt=.164
const paint=[0xffffff,.2,.39,1], glass=[0x162226,.115,.42,2]
const gloss=[0x171c20,.21,.35], cladding=[0x292d30,.54,.08]
const tyre=[0x1c1d20,.79,.015], shade=[0x0c0d10,.83,0]
const alloy=[0xc8c9c8,.21,.68,5], titanium=[0x75787c,.29,.57,5], rotor=[0x59585a,.42,.67]
const tail=[0xaa1216,.245,.1,4], led=[0xe6f3ff,.17,.24,3]
const plate=[0xdadbd8,.33,.16], lens=[0x64737b,.16,.38]
const sides=[-1,1]

function bodywork(level=0,ultra=false){
  const close=ultra&&level===0, wheels=[]
  const positions=[],indices=[],colors=[],surfaces=[]
  const c=new T.Color()
  function vertex(p,finish){
    const [color,roughness,metalness,channel=0]=finish
    c.set(color)
    positions.push(...p)
    colors.push(c.r,c.g,c.b)
    surfaces.push(roughness,metalness,channel)
  }
  function grid(columns,rows,sample,finish,fixedX=false,fixedY=false){
    // Retain every crease of the shoulder and tyre profiles. Thin the
    // continuous parametric spans, not the discrete profile rows.
    if(level){
      if(columns>=6&&!fixedX)columns=Math.max(4,Math.ceil(columns/(level===1?2:4)))
      if(rows>4&&!fixedY)rows=Math.ceil(rows/(level===1?2:3))
    }
    if(close){
      if(columns>=8&&!fixedX)columns+=Math.ceil(columns/2)
      if(rows>4&&!fixedY)rows+=Math.ceil(rows/2)
    }
    let i=positions.length/3
    for(let y=0;y<=rows;y++)for(let x=0;x<=columns;x++,i++){
      vertex(sample(x/columns,y/rows),finish)
      if(x&&y)indices.push(i-columns-2,i-columns-1,i, i-columns-2,i,i-1)
    }
  }
  function append(geometry,finish){
    const first=positions.length/3,p=geometry.attributes.position
    for(let i=0;i<p.count;i++)vertex([p.getX(i),p.getY(i),p.getZ(i)],finish)
    for(const j of geometry.index.array)indices.push(first+j)
    geometry.dispose()
  }
  function block(x,y,z,w,h,d,r,finish,angle=0){
    if(level){
      append(new T.BoxGeometry(w,h,d).rotateY(angle).translate(x,y,z),finish)
      return
    }
    const box=new RoundedBoxGeometry(w,h,d,1,r)
    append(mergeVertices(box.rotateY(angle).translate(x,y,z)),finish)
    box.dispose()
  }
  function line(points,r,finish,segments=points.length*2){
    if(level===2&&r<.01)return
    const path=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)))
    append(new T.TubeGeometry(path,Math.ceil(segments/(level+1)),r,close?8:5-level,false),finish)
  }
  const along=(n,point)=>Array.from({length:n+1},(_,i)=>point(i/n))
  const tip=2.104, base=.242
  const archRadius=.437
  function belt(z){
    return 1.17-.059*z-.041*z*z/5-.055*smoothstep(z,1.62,tip)
  }
  function flank(z,y){
    const arch=Math.hypot(abs(z)-axle,y-hub)
    const flare=.033*exp(-((arch-.48)**2)/.018)
    const crease=.009*exp(-((belt(z)-.089-y)**2)/.00115)
    return .909+.041*sin(PI*(y-.24)/.88)+flare+crease
      -.038*smoothstep(abs(z),1.71,tip)-.043*(1-smoothstep(y,.2,.46))
  }
  // Interleave arc samples with straight sections. The lower edge itself
  // follows the wheel opening, so the tyres sit inside the fenders.
  function arch(z,t,r){
    const a=lerp(-PI/12,PI*13/12,t)
    const b=min(PI,max(0,a))
    return [z-r*cos(b),a<0||a>PI ? lerp(hub,base,min(1,abs(b-a)*12/PI)) : hub+r*sin(b)]
  }
  const steps=level===2?[0,.59,.9,1]:level?[0,.17,.45,.72,.86,.94,1]:[0,.072,.17,.29,.45,.59,.72,.8,.86,.9,.94,1]
  const stations=[[-tip,base],[-1.99,base]]
  const arcCount=close?42:[28,14,7][level]
  for(const z of [-axle,axle]){
    for(let j=0;j<=arcCount;j++)stations.push(arch(z,j/arcCount,archRadius))
    if(z<0)for(let i=-5;i<=5;i+=level===0?1:5)stations.push([i*.163,base])
  }
  stations.push([1.99,base],[tip,base])
  for(const side of sides){
    const wall=(z,y,lift=0)=>[side*(flank(z,y)+lift),y,z]
    // Sharp shoulder break, then convex flanks growing over both wheel arches.
    grid(stations.length-1,steps.length-1,(u,v)=>{
      const [z,y0]=stations[Math.round(u*(stations.length-1))]
      return wall(z,lerp(y0,belt(z),steps[Math.round(v*(steps.length-1))]))
    },paint,true,true)
    const archEdge=(z,t,r,lift)=>wall(...arch(z,t,r),lift)
    for(const z of [-axle,axle]){
      const lip=[[archRadius-.012,.008],[archRadius+.006,.021],[archRadius+.046,.023],[archRadius+.063,.003]]
      grid(28,3,(u,v)=>archEdge(z,u,...lip[Math.round(v*3)]),cladding)
      grid(28,1,(u,v)=>{
        const p=archEdge(z,u,archRadius-.012,.008)
        p[0]=lerp(p[0],side*.58,v)
        return p
      },shade)
    }
    for(const [a,b] of [[-tip,-1.866],[-.976,.976],[1.866,tip]]){
      grid(12,3,(u,v)=>wall(lerp(a,b,u),base+.132*v,.019),cladding)
      grid(12,1,(u,v)=>wall(lerp(a,b,u),base+.026+.032*v,.024),titanium)
    }
    for(const s of sides){
      grid(4,3,(u,v)=>wall(s*(tip+.009*sin(PI*u/2)),base+.132*v,.019*(1-u)),cladding)
    }
    for(const [z,start] of [[.913,.365],[-.166,.365],[-1.365,.816]]){
      line(along(9,t=>wall(z+(.056-.058*t)*t,lerp(start,belt(z),t),.003)),.0043,cladding,14)
    }
    for(const z of [.022,-1.048]){
      const y=belt(z)-.136
      block(side*(flank(z,y)+.009),y,z,.017,.042,.191,.008,gloss)
      block(side*(flank(z,y)+.018),y+.003,z,.018,.024,.162,.008,alloy)
    }
  }
  // Rounded front and rear return panels, including the lower diffuser.
  const endZ=x=>tip+.239*Math.pow(max(0,1-abs(x)**3.5),.45)
  function end(s,x,y,offset=0){
    return [x*flank(s*tip,y),y,s*(endZ(x)+offset)]
  }
  for(const s of sides){
    const h=belt(s*tip)
    grid(40,steps.length-1,(u,v)=>end(s,2*u-1,lerp(base,h,steps[Math.round(v*(steps.length-1))])),paint,false,true)
    grid(40,3,(u,v)=>end(s,2*u-1,lerp(base,.374,v),.009),cladding)
    grid(18,1,(u,v)=>end(s,u*1.16-.58,.26+.063*v,.018),titanium)
    grid(16,1,(u,v)=>end(s,u*.544-.272,.515+.13*v,.043),gloss)
    grid(16,1,(u,v)=>end(s,u*.49-.245,.529+.102*v,.046),plate)
    for(const x of [-.208,.208]){
      grid(6,1,(u,v)=>end(s,x+cos(tau*u)*.008*v,.58+sin(tau*u)*.008*v,.048),titanium)
    }
  }
  // The front and rear screens use the same four edge functions as the
  // pillars, roof and bonnets. No separate cuboid is needed for the cabin.
  const frontZ=t=>1.143-.779*t+.018*sin(PI*t)
  const backZ=t=>-2.031+.362*t-.026*sin(PI*t)
  const roofHeight=z=>1.711-.057*((z+.66)**2)
  const glassWidth=(z,t)=>lerp(flank(z,belt(z)),.724-.017*(z+.62)**2,t)+.025*sin(t*PI)
  const cabin=(s,z,t,lift=0)=>[s*(glassWidth(z,t)+lift),lerp(belt(z),roofHeight(z),t),z]
  function screen(s,x,t,lift=0){
    const z=s>0?frontZ(t):backZ(t)
    const [w,y]=cabin(x,z,t)
    return [w,y+(.068-.028*t)*(1-x*x)+lift,z+s*(1-x*x)*(.077-.04*t)]
  }
  function bonnet(s,x,t){
    const a=screen(s,x,0)
    const b=end(s,x,belt(s*tip))
    const z=lerp(a[2],b[2],t)
    const corner=lerp(s>0?frontZ(0):backZ(0),s*tip,t)
    const h=belt(corner)
    const curve=(1-x*x)*(.068*(1-t)+.018*sin(t*PI))
    const ridge=s>0?.023*exp(-((abs(x)-.708-.07*t)**2)/.004)*sin(t*PI):0
    return [x*flank(corner,h),h+curve+ridge,z]
  }
  for(const s of sides){
    grid(36,9,(u,v)=>bonnet(s,2*u-1,v),paint)
    grid(20,10,(u,v)=>screen(s,u*2-1,v),gloss)
    grid(20,8,(u,v)=>screen(s,u*1.85-.925,lerp(.077,.93,v),.007),glass)
    {
      const side=s
      const panel=(t,offset=0)=>z=>cabin(side,z,t,offset)
      grid(30,10,(u,t)=>panel(t)(lerp(backZ(t),frontZ(t),u)),gloss)
      grid(30,2,(u,v)=>{
        const t=.029*v
        return panel(t,.006)(lerp(backZ(t),frontZ(t),u))
      },alloy)
      for(let i=0;i<3;i++){
        grid(14,10,(u,v)=>{
          const t=lerp(.057,.918,v)
          const rear=backZ(t)+.118+.08*t
          const from=[rear,-1.252,-.174][i]
          const to=[-1.292,-.278,frontZ(t)-.092][i]
          return panel(t,.005)(lerp(from,to,u))
        },glass)
      }
      grid(2,10,(u,v)=>panel(v,.011)(backZ(v)+u*.105),paint)
      grid(2,10,(u,v)=>panel(v,.011)(frontZ(v)-u*.076),paint)
    }
  }
  // Roof crown, panoramic insert, aluminium rails and rear aero lip.
  function roof(x,t,height=0){
    const z=lerp(backZ(1),frontZ(1),t)
    const w=glassWidth(z,1)
    const y=roofHeight(z)+.04*(1-x*x)
    return [x*w,y+height,z+(2*t-1)*.037*(1-x*x)]
  }
  grid(18,14,(u,v)=>roof(u*2-1,v),paint)
  grid(14,11,(u,v)=>roof(u*1.52-.76,lerp(.175,.95,v),.005),glass)
  for(const s of sides){
    line(along(10,t=>roof(.852*s,.06+t*.911,.007+.046*Math.pow(sin(PI*t),.42))),.017,alloy,23)
    line(along(12,t=>{
      const p=bonnet(1,s*(.875-.061*t),t);p[1]+=.003;return p
    }),.0041,cladding,16)
  }
  block(0,1.679,-1.723,1.431,.056,.239,.026,gloss)
  block(0,1.685,-1.74,1.44,.052,.246,.025,paint)
  block(0,1.663,-1.856,.592,.019,.017,.007,tail)
  if(close){
    // Flush antenna, panoramic seal and wipers follow the compound glass.
    grid(14,7,(u,v)=>roof(.068*cos(tau*u)*(1-v),.107+.057*sin(tau*u)*(1-v)+.029*v,.075*v),paint)
    line(along(14,t=>roof(1.52*t-.76,.51,.008)),.008,gloss)
    for(const s of sides){
      line(along(12,t=>screen(1,s*(.055+.78*t),.114+.051*t,.017)),.011,cladding)
      line(along(6,t=>screen(1,s*(.24+.29*t),.035+.107*t,.019)),.009,gloss)
      line(along(14,t=>roof(s*.76,.175+.775*t,.006)),.005,gloss)
    }
    line(along(16,t=>screen(-1,.87*t-.45,.22+.09*t,.018)),.01,gloss)
  }
  // Mirrors with a separate dark lower shell and indicator.
  for(const s of sides){
    line([[s*.84,1.125,.863],[s*.94,1.18,.882],[s*1.03,1.182,.886]],.03,gloss,6)
    block(s*1.033,1.221,.881,.227,.116,.116,.052,gloss,s*.26)
    block(s*1.033,1.244,.884,.229,.084,.125,.041,paint,s*.26)
    block(s*1.033,1.218,.94,.183,.011,.012,.005,led,s*.26)
  }
  // Radiator, lower intake, lamp masks, pixel projectors and light pipes.
  const grille=(u,v,d)=>end(1,(u*2-1)*(.438+.047*v),.423+.414*v,d)
  grid(20,4,(u,v)=>grille(u,v,.013),titanium)
  grid(20,4,(u,v)=>grille(.014+.972*u,.03+.937*v,.016),shade)
  for(let j=0;j<7;j++){
    grid(16,1,(u,v)=>grille(.02+.96*u,.083+.13*j+.038*v,.033),cladding)
    grid(16,1,(u,v)=>grille(.02+.96*u,.121+.13*j+.012*v,.033-v*.014),titanium)
  }
  if(close){
    // Recess the vanes behind, rather than over, the chrome grille.
    for(let i=1;i<=16;i++){
      grid(2,4,(u,v)=>grille(i/17+.009*(u-.5),.03+.927*v,.017+.011*sin(u*PI)),gloss)
    }
    for(const s of sides){
      for(let i=0;i<3;i++){
        grid(12,2,(u,v)=>end(1,s*(.589+i*.108+.034*v*cos(tau*u)),.873+.009*i+.018*v*sin(tau*u),.03-.004*v),led)
      }
      grid(12,1,(u,v)=>end(-1,s*(.57+.225*u),.281+.074*v,.022),gloss)
      grid(12,1,(u,v)=>end(-1,s*(.57+.225*u),.275+.008*v,.023),alloy)
    }
  }
  grid(24,1,(u,v)=>end(1,u*1.22-.61,.849+.093*v,.014),gloss)
  for(const s of sides){
    grid(10,2,(u,v)=>end(1,s*(.489+.418*u),.818+.034*u+.13*v,.016),gloss)
    grid(10,1,(u,v)=>end(1,s*(.511+.37*u),.917+.027*u+.023*v,.024),led)
    for(let i=0;i<3;i++){
      grid(3,1,(u,v)=>end(1,s*(.546+i*.108+.085*u),.85+.009*i+.044*v,.023),lens)
      grid(3,1,(u,v)=>end(1,s*(.559+i*.108+.06*u),.861+.009*i+.019*v,.025),led)
    }
    grid(7,2,(u,v)=>end(1,s*(.625+.18*u+.095*v),.43+.306*v,.012),gloss)
    grid(5,1,(u,v)=>end(1,s*(.658+.105*u+.087*v),.457+.258*v,.015),shade)
    for(let i=0;i<4;i++){
      grid(5,1,(u,v)=>end(1,s*(.646+.135*u+.016*i),.476+.058*i+.007*v,.03-v*.011),titanium)
    }
    grid(5,1,(u,v)=>end(1,s*(.651+.142*u),.39+.022*v,.018),alloy)
    grid(15,1,(u,v)=>end(-1,s*(.56+.41*u),.966+.146*v+.041*u,.013),gloss)
    grid(15,1,(u,v)=>end(-1,s*(.564+.397*u),1.039+.037*v+.044*u,.021),tail)
    grid(5,1,(u,v)=>end(-1,s*(.654+.291*u),1.012+.014*u+.019*v,.024),tail)
    grid(4,1,(u,v)=>end(-1,s*(.57+.24*u),.404+.044*v,.013),tail)
    line(along(8,t=>end(-1,s*(.58+.024*t),.407+t*.852,.005)),.004,gloss,10)
  }
  grid(18,1,(u,v)=>end(-1,u*1.2-.6,1.026+.072*v,.011),gloss)
  grid(18,1,(u,v)=>end(-1,u*1.2-.6,1.043+.024*v,.017),tail)
  grid(6,1,(u,v)=>end(-1,u*.32-.16,.851+.019*v,.019),titanium)
  grid(18,2,(u,v)=>end(-1,u*1.09-.545,.685+.049*v,.014+.017*v),paint)
  grid(19,1,(u,v)=>end(-1,u*1.08-.54,.682+.009*v,.014),titanium)

  // Four independent wheel wells. Revolve a rounded, grooved tyre section
  // about the X axis and keep the brakes behind the machined split spokes.
  function wheel(s,z){
    function polar(x,r,a){
      return [s*x,hub+r*cos(a),z+r*sin(a)]
    }
    function lathe(section,finish,n=32){
      grid(n,section.length-1,(u,v)=>{
        const [x,r]=section[Math.round(v*(section.length-1))]
        return polar(x,r,tau*u)
      },finish,false,true)
    }
    if(close){
      // The caliper stays on the suspension, outside the spinning range.
      grid(5,2,(u,v)=>polar(.899+.006*sin(PI*v),.127+.07*v,1.1+.73*u),[0x873e2a,.37,.32])
    }
    const first=positions.length/3
    lathe([[.697,.243],[.689,.312],[.699,.355],[.727,.377],[.903,.377],[.932,.36],[.946,.327],[.946,.27],[.928,.248]],tyre,40)
    lathe([[.945,.268],[.949,.257],[.949,.235],[.939,.23]],alloy,40)
    lathe([[.942,.226],[.74,.226],[.738,0]],gloss)
    lathe([[.863,.206],[.872,.191],[.872,.049]],rotor)
    lathe([[.939,.081],[.953,.065],[.957,0]],titanium,20)
    lathe([[.958,.044],[.962,.038],[.962,0]],gloss,16)
    if(close){
      lathe([[.945,.319],[.949,.317],[.949,.31],[.945,.308]],cladding)
      lathe([[.871,.19],[.877,.187],[.877,.178],[.871,.177]],titanium)
      for(let i=0;i<36;i++){
        const a=tau*i/36
        // Angled grooves on the tread shoulders and perforated brake discs.
        for(const side of sides){
          grid(2,2,(u,v)=>polar(.816+side*(.012+.072*v),.3776,a+.047*v+.019*u),shade)
        }
        const [x,y,b]=polar(.874,i%2?.146:.164,a)
        grid(6,1,(u,v)=>[x,y+.006*v*cos(tau*u),b+.006*v*sin(tau*u)],shade)
      }
    }
    for(let i=0;i<5;i++){
      const a=tau*i/5
      if(level===2){
        grid(1,1,(u,v)=>polar(.95,lerp(.045,.243,v),a+.28*(u-.5)),alloy)
        continue
      }
      const [x,y,b]=polar(.955,.055,a)
      grid(6,1,(u,v)=>[x+s*v*.005,y+.009*(1-v)*cos(tau*u),b+.009*(1-v)*sin(tau*u)],alloy)
      for(const split of sides){
        function face(u,v,dx){
          const t=lerp(.061,.236,v)
          const angle=a+split*(.1+.178*v)+.11*v
          const width=(.016+.005*(1-v))/t
          return polar(.945-.021*sin(v*PI)+dx,t,angle+(u*2-1)*width)
        }
        grid(1,4,(u,v)=>face(u,v,0),alloy)
        grid(1,4,(u,v)=>face(1,v,-.037*u),titanium)
        grid(1,4,(u,v)=>face(0,v,-.037*u),titanium)
      }
    }
    if(ultra)wheels.push([first,positions.length/3,z])
  }
  for(const side of sides)for(const z of [-axle,axle])wheel(side,z)
  // Dark underbody is also visible through the gaps above the tyres.
  grid(1,1,(u,v)=>[(u*2-1)*.69,.257,4.41*(v-.5)],shade)
  for(const side of sides)grid(1,1,(u,v)=>[side*.638,.252+.63*v,(u*2-1)*1.925],shade)
  const geo=new T.BufferGeometry()
  geo.setIndex(indices)
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geo.setAttribute('finish',new T.Float32BufferAttribute(surfaces,3))
  if(ultra){
    const centers=new Float32Array(positions.length/3)
    for(const [first,last,z] of wheels)centers.fill(z,first,last)
    geo.setAttribute('wheelCenter',new T.BufferAttribute(centers,1))
  }
  geo.computeVertexNormals()
  return geo
}

// Material channels are per vertex, body colour per instance. Standard
// shaders retain the site's environment, exposure, shadow and fade passes.
function finishes(dusk){
  const material=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide})
  material.customProgramCacheKey=()=>'suv-finish'
  material.onBeforeCompile=shader=>{
    shader.uniforms.uAutoDusk=dusk
    shader.uniforms.uAutoProbe=courtyardProbe
    shader.vertexShader='attribute vec3 paintColor,finish; varying vec3 vAuto; varying vec2 vProbe;\n'+shader.vertexShader
      .replace('#include <color_vertex>',`
        #include <color_vertex>
        vAuto=finish;
        // Sample the courtyard panorama nearest to this parking space.
        vProbe=step(vec2(15.,-3.5),instanceMatrix[3].xz);
        if(abs(finish.z-1.)<.5)vColor.rgb*=paintColor;
      `)
    shader.fragmentShader='varying vec3 vAuto; varying vec2 vProbe; uniform float uAutoDusk;uniform sampler2D uAutoProbe;\n'+shader.fragmentShader
      .replace('#include <roughnessmap_fragment>','float roughnessFactor=vAuto.x;')
      .replace('#include <metalnessmap_fragment>','float metalnessFactor=vAuto.y;')
      .replace('#include <emissivemap_fragment>',`
        #include <emissivemap_fragment>
        if(vAuto.z>2.5 && vAuto.z<4.5){
          totalEmissiveRadiance+=vAuto.z<3.5?
            #ifdef PHYSICAL
              vec3(.84,.925,1.)*(.22+uAutoDusk*4.58):vec3(1.,.034,.018)*(.076+uAutoDusk*2.724);
            #else
              vec3(.84,.925,1.)*(.22+uAutoDusk*1.56):vec3(1.,.034,.018)*(.076+uAutoDusk*.71);
            #endif
        }else if(vAuto.z>.5){
          vec3 eye=normalize(vViewPosition);
          vec3 ray=inverseTransformDirection(reflect(-eye,normal),viewMatrix);
          float fresnel=pow(1.-clamp(dot(normal,eye),0.,1.),3.);
          vec2 pano=vec2(atan(ray.x,ray.z)*.15915494,asin(clamp(ray.y,-1.,1.))*.31830989)+.5;
          float mip=2.25;
          #ifdef PHYSICAL
            // The windshield resolves more of the courtyard than satin paint.
            if(abs(vAuto.z-2.)<.5)mip=.9;
          #endif
          vec3 surroundings=textureLod(uAutoProbe,(clamp(pano,.012,.988)+vProbe)*.5,mip).rgb;
          float gold=sin(3.14159*sqrt(uAutoDusk));
          vec3 tint=mix(vec3(.76,.9,1.),vec3(.95,.62,.34),gold);
          float strength=vAuto.z>4.5?.092:(vAuto.z>1.5?.149:.032);
          #ifdef PHYSICAL
            if(abs(vAuto.z-2.)<.5){
              strength=.19+.2*fresnel;
              tint=mix(tint,vec3(.24,.43,.83),uAutoDusk);
            }
          #endif
          totalEmissiveRadiance+=surroundings*tint*(strength+.24*fresnel)*(1.-.934*uAutoDusk);
        }
      `)
  }
  return material
}

// Wrap the assembled shader so lighting, object masks and both sight
// layers survive a profile change. Rubber and trim receive no paint coat.
function lacquer(base,roll){
  const coat=new T.MeshPhysicalMaterial()
  T.MeshStandardMaterial.prototype.copy.call(coat,base)
  coat.defines.PHYSICAL=''
  coat.clearcoat=.94
  coat.clearcoatRoughness=.127
  coat.customProgramCacheKey=()=>base.customProgramCacheKey()+(roll?'-rolling-coat':'-coat')
  coat.onBeforeCompile=(shader,renderer)=>{
    base.onBeforeCompile(shader,renderer)
    shader.fragmentShader=shader.fragmentShader.replace('#include <lights_physical_fragment>',`
      #include <lights_physical_fragment>
      #ifdef USE_CLEARCOAT
        material.clearcoat*=1.-step(.5,abs(vAuto.z-1.));
      #endif
    `)
    if(!roll)return
    shader.uniforms.wheelPhase=roll
    shader.vertexShader='attribute float wheelCenter;uniform vec2 wheelPhase;\n'+shader.vertexShader
      .replace('#include <beginnormal_vertex>',`
        #include <beginnormal_vertex>
        mat2 spin=mat2(wheelPhase,vec2(-wheelPhase.y,wheelPhase.x));
        if(wheelCenter!=0.)objectNormal.yz=spin*objectNormal.yz;
      `)
      .replace('#include <begin_vertex>',`
        #include <begin_vertex>
        if(wheelCenter!=0.){
          vec2 center=vec2(${hub},wheelCenter);
          transformed.yz=center+spin*(transformed.yz-center);
        }
      `)
  }
  return coat
}

const rigs=new WeakMap()
function setGeometry(mesh,next){
  if(mesh.geometry===next)return
  for(const [name,attribute] of Object.entries(mesh.geometry.attributes)){
    if(attribute.isInstancedBufferAttribute)next.setAttribute(name,attribute)
  }
  mesh.geometry=next
  mesh.sightGeometry?.(next)
}

export function configureSUVs(group,config,camera){
  const ultra=config.name==='ultra'
  let shell
  group.traverse(mesh=>{
    const rig=rigs.get(mesh)
    if(!rig)return
    rig.camera=camera
    if(rig.ultra===ultra)return
    rig.ultra=ultra
    if(ultra&&!rig.close){
      // One high-detail vertex stream, independent instance paints and IDs.
      shell??=bodywork(0,true)
      rig.close=new T.BufferGeometry().setIndex(shell.index)
      for(const [name,attr] of Object.entries(shell.attributes))rig.close.setAttribute(name,attr)
      rig.layers=[mesh,...(mesh.sightCopies||[])].map(layer=>({
        layer,standard:layer.material,physical:lacquer(layer.material,rig.roll)
      }))
    }
    for(const {layer,standard,physical} of rig.layers){
      const next=ultra?physical:standard
      next.opacity=layer.material.opacity
      layer.material=next
    }
    const old=rig.levels[0]
    rig.levels[0]=ultra?rig.close:rig.original
    if(rig.roll||mesh.geometry===old)setGeometry(mesh,rig.levels[0])
    rig.lod=0
  })
}

export function createSUVs(cars,contact,detail){
  const dusk={value:0},geo=bodywork()
  const mesh=new T.InstancedMesh(geo,finishes(dusk),cars.length)
  mesh.name='SUV'
  mesh.castShadow=mesh.receiveShadow=true
  mesh.userData.accessories=cars.map(car=>car.id)
  const paintColor=new Float32Array(cars.length*3)
  cars.forEach(({x,z,angle,color,id},i)=>{
    mesh.setMatrixAt(i,new T.Matrix4().makeRotationY(angle).setPosition(x,asphalt,z))
    new T.Color(color).toArray(paintColor,3*i)
    if(!contact)return
    contact(id,x,z,angle?6:2.95,angle?2.95:6)
    for(const side of sides)for(const end of sides){
      const dx=.817*side,dz=axle*end
      contact(id,x+dx*cos(angle)+dz*sin(angle),z+dz*cos(angle)-dx*sin(angle),.72,.72)
    }
  })
  geo.setAttribute('paintColor',new T.InstancedBufferAttribute(paintColor,3))
  const levels=detail?[geo,bodywork(1),bodywork(2)]:[geo]
  rigs.set(mesh,{levels,original:geo,ultra:false})
  detail?.register(mesh,'roads',levels,325,110,4.73)
  return {mesh,update:night=>{dusk.value=night}}
}

export function createMovingSUV(){
  const {mesh,update}=createSUVs([{x:0,z:0,angle:0,color:0xffffff}])
  mesh.name='SUV em circulação'
  mesh.visible=mesh.castShadow=mesh.frustumCulled=false
  // Keep glass, bodywork and wheels depth-tested against one another. The
  // entry/exit fade only discards pixels near the end of the driveway.
  mesh.material.alphaHash=true
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  const matrix=new T.Matrix4(),paint=mesh.geometry.getAttribute('paintColor'),tint=new T.Color()
  const rig=rigs.get(mesh),roll=rig.roll={value:new T.Vector2(1,0)}
  mesh.geometry.computeBoundingBox()
  const vehicleLocalBounds=mesh.geometry.boundingBox.clone()
  const vehicleBounds=new T.Box3(),vehicleMatrix=new T.Matrix4()
  Object.assign(mesh.userData,{vehicleLocalBounds,vehicleBounds,vehicleMatrix})
  let rolling=false,phase=0
  return {mesh,update,move(x,z,angle,opacity,color){
    mesh.visible=opacity>.005
    mesh.material.opacity=opacity
    if(color!==null){
      tint.set(color)
      paint.setXYZ(0,tint.r,tint.g,tint.b)
      paint.needsUpdate=true
    }
    if(!mesh.visible){rolling=false;return}
    if(rig.ultra){
      const previous=matrix.elements
      if(rolling){
        const travel=(x-previous[12])*sin(angle)+(z-previous[14])*cos(angle)
        phase=(phase+travel/hub)%tau
        roll.value.set(cos(phase),sin(phase))
      }
      if(rig.camera){
        const c=rig.camera,m=c.matrixWorldInverse.elements
        const depth=c.isOrthographicCamera?1:max(c.near,-(m[2]*x+m[6]+m[10]*z+m[14]))
        const pixels=2.38*(globalThis.innerHeight||1080)*abs(c.projectionMatrix.elements[5])/depth
        const next=pixels>(rig.lod===0?210:275)?0:pixels>(rig.lod===2?95:74)?1:2
        if(next!==rig.lod){
          setGeometry(mesh,rig.levels[next]??=bodywork(next,true))
          rig.lod=next
        }
      }
    }
    rolling=rig.ultra
    mesh.setMatrixAt(0,matrix.makeRotationY(angle).setPosition(x,asphalt,z))
    vehicleMatrix.multiplyMatrices(mesh.matrixWorld,matrix)
    vehicleBounds.copy(vehicleLocalBounds).applyMatrix4(vehicleMatrix)
    mesh.instanceMatrix.needsUpdate=true
  }}
}

