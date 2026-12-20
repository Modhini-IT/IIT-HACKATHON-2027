(function (root) {
"use strict";
const base = typeof module === "undefined" ? root.Traffic : require("./engine.js");
const dt = base.DT;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const angle = a => Math.atan2(Math.sin(a), Math.cos(a));
const fields = {
  length:["Length m",1,15], width:["Width m",0.4,3.5], desired:["Speed km/h",3,130],
  a:["Acceleration m/s²",0.2,5], b:["Comfort braking m/s²",0.5,6], emergency:["Emergency m/s²",2,12],
  reaction:["Reaction s",0.2,3], gap:["Stopped gap m",0.2,5], side:["Side gap m",0.05,1],
  agility:["Lateral limit m/s",0.1,2], accept:["Merge gap s",0.2,5], aggression:["Aggressiveness",0,1],
  variation:["Variation %",0,30]
};
const fleet = [
 ["Bicycle",1.8,.6,18,.9,1.5,4,.9,.6,.14,.75,1,.4,15],
 ["Motorcycle",2,.8,53,2.4,2.5,7,.75,.6,.14,1.35,.8,.65,18],
 ["Auto-rickshaw",2.6,1.3,39,1.4,2,6,.9,.85,.2,1,1,.5,15],
 ["Hatchback",3.7,1.6,54,1.8,2.2,7,1.1,1.1,.22,.85,1.2,.5,12],
 ["Sedan",4.5,1.8,58,1.7,2.2,7,1.2,1.3,.25,.8,1.3,.45,12],
 ["SUV",4.8,1.9,58,1.6,2,7,1.2,1.4,.26,.8,1.4,.4,10],
 ["LCV",5.5,2,46,1.25,2,6,1.3,1.5,.28,.7,1.5,.4,12],
 ["Bus",12,2.5,40,.85,1.6,5,1.5,1.8,.3,.6,1.8,.35,8],
 ["Truck",10,2.5,38,.75,1.5,5,1.6,2,.32,.55,2,.3,10]
].map(([name,...values])=>({name,...Object.fromEntries(Object.keys(fields).map((k,i)=>[k,values[i]]))}));
const colors=["#b7db49","#58e0db","#ffbf46","#c4abff","#69adff","#ff89b4","#e88e62","#fbf6d8","#c1d1de"];
const mix=[3,45,18,12,8,4,4,4,2];
const names=["Mixed urban road","Signalised crossing","Peak hour","Roadside works","Mode comparison"];

function example(i=0) {
  const s=base.demo();
  Object.assign(s,{name:names[i],mode:"mixed",duration:240,obstacles:[],signals:[],routes:[],roads:[]});
  function road(id,from,to,width=7,endWidth=width,speed=50){
    s.roads.push({id,from,to,width,endWidth,lanes:2,speed,marks:true,bend:0,median:1,priority:0});
  }
  function input(id,roads,rate,extra={}){
    s.routes.push({id,roads,rate,truck:2,mix:[...mix],...extra});
  }
  if(i===1){
    const arms=["W","N","E","S"];
    for(const [j,n] of arms.entries()){
      road(n+" in",n,"J");
      road(n+" out","J",n);
      input(n+" through",[n+" in",arms[(j+2)%4]+" out"],j%2?420:620);
      input(n+" turn",[n+" in",arms[(j+1)%4]+" out"],110);
    }
    s.signals.push({node:"J",first:["W in","E in"],greenA:27,greenB:22,amber:3,offset:0});
  } else {
    s.nodes=s.nodes.slice(0,2);
    road("Eastbound","W","E",i===2?5.6:i===3?7:7,i===3?5.8:i===2?5.6:7,i===2?40:50);
    input("Eastbound flow",["Eastbound"],i===2?5600:i===4?3900:1800);
    if(i===0){
      road("Westbound","E","W");
      input("Westbound flow",["Westbound"],1550);
    }
    if(i===2){
      s.roads[0].endWidth=4.8;
      s.roads[0].speed=40;
      s.routes[0].rate=4800;
      s.routes[0].until=160;
      s.routes[0].mix=[1,62,13,6,5,2,5,3,3];
    }
    if(i===3){
      s.roads[0].bend=18;
      s.obstacles.push({road:"Eastbound",s:170,d:-1.7,length:16,width:2.4});
    }
    if(i===4){
      s.routes[0].mix=[2,52,16,8,6,3,5,5,3];
      s.roads[0].marks=true;
    }
  }
  return s;
}

function normalize(raw){
  const s=base.validate(structuredClone(raw));
  s.mode??="mixed";
  s.fleet??=structuredClone(fleet);
  s.obstacles??=[];
  function check(ok,msg){if(!ok)throw Error(msg)}
  function range(x,a,b){return Number.isFinite(x)&&x>=a&&x<=b}
  check(["mixed","lane"].includes(s.mode)&&Array.isArray(s.obstacles)&&Array.isArray(s.fleet)&&s.fleet.length===9,"Invalid mode or fleet");
  check(s.obstacles.length<=50,"At most 50 obstacles are supported");
  s.fleet.forEach((t,i)=>{
    check(t&&t.name===fleet[i].name && t.emergency>=t.b,"Check class order and emergency braking");
    for(const [key,[label,min,max]] of Object.entries(fields))check(range(t[key],min,max),label+" out of range");
  });
  for(const r of s.roads){
    r.width??=r.lanes*3.5;
    r.endWidth??=r.width;
    r.marks??=true;
    r.bend??=0;
    r.median??=1;
    r.priority??=0;
    const a=s.nodes.find(n=>n.id===r.from),b=s.nodes.find(n=>n.id===r.to);
    const length=Math.hypot(a.x-b.x,a.y-b.y);
    check(range(r.width,2,20)&&range(r.endWidth,2,20)&&range(r.median,0,6)&&range(r.priority,0,10)&&Math.abs(r.bend)<=length*.22&&Number.isFinite(r.bend),"Check width, median or bend (max 22% of chord)");
    check(typeof r.marks==="boolean","Markings must be true or false");
    check(!s.roads.some(o=>o!==r&&o.from===r.from&&o.to===r.to),"Duplicate direction. Use one wider carriageway.");
  }
  for(const route of s.routes){
    route.mix??=[0,0,0,0,100-route.truck,0,0,0,route.truck];
    check(Array.isArray(route.mix)&&route.mix.length===9&&route.mix.every(p=>range(p,0,100))&&Math.abs(route.mix.reduce((a,b)=>a+b,0)-100)<1e-6,"Composition must total 100%");
    check(route.until==null||range(route.until,0,7200),"Invalid demand cutoff");
  }
  for(const o of s.obstacles){
    check(o&&typeof o.road==="string"&&[o.s,o.d,o.length,o.width].every(Number.isFinite),"Invalid obstacle");
    check(o.length>=.5&&o.length<=20&&o.width>=.2&&o.width<=6,"Obstacle dimensions out of range");
  }
  return s;
}

function geometry(r,roads){
  const dx=r.b.x-r.a.x,dy=r.b.y-r.a.y;
  const chord=Math.hypot(dx,dy);
  const ux=dx/chord,uy=dy/chord;
  const opposite=roads.find(o=>o.from===r.to&&o.to===r.from);
  const bend=opposite&&opposite.id<r.id?-opposite.bend:r.bend;
  const median=opposite?Math.max(r.median,opposite.median):0;
  function raw(t,d){
    const w=r.width+(r.endWidth-r.width)*t;
    const slope=4*bend*(1-2*t)/chord;
    const h=Math.atan2(dy,dx)+Math.atan(slope);
    const offset=d-(opposite?(w+median)/2:0);
    return {x:r.a.x+dx*t-uy*4*bend*t*(1-t)-Math.sin(h)*offset,
      y:r.a.y+dy*t+ux*4*bend*t*(1-t)+Math.cos(h)*offset,h,w};
  }
  const steps=128, arc=[0];
  let p=raw(0,0);
  for(let i=1;i<=steps;i++){
    const q=raw(i/steps,0);
    arc.push(arc[i-1]+Math.hypot(q.x-p.x,q.y-p.y));
    p=q;
  }
  r.length=arc[steps];
  r.at=(s,d=0)=>{
    if(!bend)return raw(clamp(s/r.length,0,1),d);
    let lo=0,hi=steps;
    while(hi-lo>1){
      const m=(lo+hi)>>1;
      if(arc[m]<s)lo=m;
      else hi=m;
    }
    return raw((lo+clamp((s-arc[lo])/(arc[hi]-arc[lo]),0,1))/steps,d);
  };
  r.area=r.length*(r.width+r.endWidth)/2;
  r.trim=Math.min(14,r.length*.37);
  r.opposite=opposite?opposite.id:null;
}

/* Cubic Hermite-like connector between the trimmed ends of two roads. */
function joinPose(from,to,t,d=0){
  const a=from.at(from.length-from.trim,d), b=to.at(to.trim,d);
  t=clamp(t,0,1);
  const u=1-t;
  const k=Math.hypot(b.x-a.x,b.y-a.y)*.39;
  const c={x:a.x+k*Math.cos(a.h),y:a.y+k*Math.sin(a.h)};
  const e={x:b.x-k*Math.cos(b.h),y:b.y-k*Math.sin(b.h)};
  const axis=q=>u**3*a[q]+3*u*u*t*c[q]+3*u*t*t*e[q]+t**3*b[q];
  const tangent=q=>u*u*(c[q]-a[q])+2*u*t*(e[q]-c[q])+t*t*(b[q]-e[q]);
  return {x:axis("x"),y:axis("y"),h:Math.atan2(tangent("y"),tangent("x")),w:Math.min(a.w,b.w)};
}

function pose(v,s,d){
  const r=v.road,next=v.next;
  if(!next||s<r.length-r.trim)return r.at(s,d);
  return joinPose(r,next,(s-r.length+r.trim)/(r.trim+next.trim),d);
}

function box(p,length,width,pad=0){
  return {...p,l:length/2+pad,b:width/2+pad,c:Math.cos(p.h),sn:Math.sin(p.h)};
}
/* Separating-axis overlap test for two oriented rectangles. Touching edges do not count. */
function overlap(a,b){
  const x=a.x-b.x,y=a.y-b.y;
  const cos=Math.abs(a.c*b.c+a.sn*b.sn),sin=Math.abs(a.c*b.sn-a.sn*b.c);
  return Math.abs(x*a.c+y*a.sn)<a.l+b.l*cos+b.b*sin &&
    Math.abs(y*a.c-x*a.sn)<a.b+b.b*cos+b.l*sin &&
    Math.abs(x*b.c+y*b.sn)<b.l+a.l*cos+a.b*sin &&
    Math.abs(y*b.c-x*b.sn)<b.b+a.b*cos+a.l*sin;
}
class Grid {
  cells=new Map();
  put(v){
    const key=Math.floor(v.x/16)*100000+Math.floor(v.y/16);
    if(!this.cells.has(key))this.cells.set(key,[]);
    this.cells.get(key).push(v);
  }
  near(p,radius){
    const out=[];
    for(let i=Math.floor((p.x-radius)/16);i<=Math.floor((p.x+radius)/16);i++){
      for(let j=Math.floor((p.y-radius)/16);j<=Math.floor((p.y+radius)/16);j++){
        const cell=this.cells.get(i*100000+j);
        if(cell)out.push(...cell);
      }
    }
    return out;
  }
}
function limits(r,s,type){
  const half=type.length/2;
  const curve=Math.abs(r.bend)*type.length**2/Math.max(1,r.length)**2;
  return Math.min(r.at(s-half).w,r.at(s+half).w)/2-type.width/2-.07-curve;
}
function clearance(a,b){
  return (a.width+b.width)/2+Math.max(a.side??.12,b.side??.12)+.015*Math.min(a.speed??0,b.speed??0)+.2;
}

/*
 * Lateral gap selection. Candidates are the current offset, the centreline, both
 * usable edges and positions either side of nearby users. A candidate is rejected
 * when it overlaps a user's lateral corridor within the stopped gap (ahead or
 * behind) or when the lateral sweep crosses a corridor without a time gap.
 */
function gapOptions(v,neighbors,range,lane){
  const {type,road,s,d,speed}=v;
  const candidates=lane?[d]:[d,0,-Math.max(0,range-.2),Math.max(0,range-.2)];
  const local=[];
  for(const o of neighbors){
    if(v===o||o.road!==road)continue;
    const delta=o.s-s;
    if(delta<-32||delta>Math.max(32,speed*4+12))continue;
    const sep=clearance(type,{width:o.type.width,side:o.type.side??.12,speed:o.speed??0});
    const lon=Math.abs(delta)-(type.length+o.type.length)/2;
    local.push({o,delta,sep,lon});
    if(!lane&&delta>0)candidates.push(o.d-sep-.12,o.d+sep+.12);
  }
  let target=d,best=-Infinity;
  for(const pos of candidates){
    if(Math.abs(pos)>range+1e-6)continue;
    let room=Math.min(48,14+speed*2.4),safe=true;
    for(const {o,delta,sep,lon} of local){
      const ahead=delta>0,behind=delta<0;
      const overTarget=Math.abs(o.d-pos)<sep;
      const overCurrent=Math.abs(o.d-d)<sep;
      if(overTarget){
        if(ahead&&lon<type.gap){safe=false;break}
        if(ahead)room=Math.min(room,Math.max(0,lon));
        if(behind&&Math.abs(pos-d)>1e-9){
          /* Moving into the corridor of a follower: a moving follower needs the full
             time gap, a stopped one only a physical margin (the sweep guard arbitrates). */
          const closing=Math.max(0,(o.speed??0)-speed);
          const need=closing>.2?type.gap+closing*type.accept:.25;
          if(lon<need){safe=false;break}
        }
      }
      const crossing=!overCurrent&&o.d>=Math.min(d,pos)-sep&&o.d<=Math.max(d,pos)+sep;
      if(crossing){
        const closing=ahead?Math.max(0,speed-(o.speed??0)):Math.max(0,(o.speed??0)-speed);
        if(lon<type.gap+closing*type.accept){safe=false;break}
      }
    }
    if(!safe)continue;
    const value=room-Math.abs(pos-d)*(1.5-type.aggression)-Math.abs(pos)*.02;
    if(value>best){best=value;target=pos}
  }
  if(best===-Infinity)target=d;
  let front=Infinity,lead=0;
  for(const {o,delta,sep,lon} of local){
    if(delta<=0)continue;
    if(Math.abs(o.d-d)>=sep&&Math.abs(o.d-target)>=sep)continue;
    if(lon<front){front=Math.max(0,lon);lead=o.speed??0}
  }
  return {target,front,lead};
}

const MOVEMENT_CLEARANCE=3.2;

class Model extends base.Simulation {
  constructor(raw){
    super(normalize(raw));
    this.grid=new Grid();
    this.obstacles=[];
    this.events=[];
    this.arrivals=[];
    this.fallbacks=0;
    this.congested=0;
    this.lastClear=null;
    this.lastGreen=new Map();
    this.junctions=new Map();
    this.speedSum=0;
    this.speedSamples=0;
    this.latSum=0;
    this.latSqSum=0;
    this.latSamples=0;
    this.stats=this.scenario.fleet.map(t=>({name:t.name,entered:0,exits:0,travel:0,wait:0,delay:0,samples:0,speed:0,latSum:0,latSqSum:0,latSamples:0}));
    for(const r of this.roads.values()){
      geometry(r,this.scenario.roads);
      r.items=[];
      r.junction=this.scenario.roads.some(o=>o.from===r.to);
      r.last=null;
      r.lastGreen=null;
    }
    for(const stream of this.streams){
      stream.path=stream.roads.map(id=>this.roads.get(id));
      for(let i=1;i<stream.path.length;i++){
        const prev=stream.path[i-1],next=stream.path[i];
        if(prev.from===next.to||Math.abs(angle(prev.at(prev.length).h-next.at(0).h))>2.55)throw Error("Use a separate curved link for U-turns");
      }
    }
    this.buildJunctions();
    this.area=[...this.roads.values()].reduce((a,r)=>a+r.area,0);
    this.km=[...this.roads.values()].reduce((a,r)=>a+r.length,0)/1000;
    for(const obj of this.scenario.obstacles){
      const r=this.roads.get(obj.road);
      if(!r||![obj.s,obj.d,obj.length,obj.width].every(Number.isFinite)||obj.length<.5||obj.length>20||obj.width<.2||
        obj.s<obj.length/2||obj.s>r.length-obj.length/2||Math.abs(obj.d)>limits(r,obj.s,obj))throw Error("Obstacle must fit on its road");
      const p=r.at(obj.s,obj.d);
      const o={...p,...obj,road:r,type:{length:obj.length,width:obj.width,side:.12,speed:0},speed:0,body:box(p,obj.length,obj.width),kind:"Obstacle"};
      if(this.obstacles.some(a=>overlap(a.body,o.body)))throw Error("Obstacles overlap");
      this.obstacles.push(o);
    }
  }

  /*
   * Each junction node gets one movement record per incoming->outgoing road pair.
   * Movements are sampled once along their connector. Pairs whose centre lines come
   * within MOVEMENT_CLEARANCE conflict; crossing-point fractions let a vehicle enter
   * once the occupant has cleared the crossing point.
   */
  buildJunctions(){
    for(const node of this.nodes.keys()){
      const incoming=[...this.roads.values()].filter(r=>r.to===node);
      const outgoing=[...this.roads.values()].filter(r=>r.from===node);
      if(!incoming.length||!outgoing.length)continue;
      const movements=new Map();
      const samples=25;
      for(const from of incoming)for(const to of outgoing){
        const pts=[];
        const total=(from.length-from.trim)+to.trim;
        for(let i=0;i<samples;i++){
          const frac=i/(samples-1);
          const p=joinPose(from,to,frac,0);
          pts.push({x:p.x,y:p.y,frac});
        }
        const delta=angle(to.at(to.trim).h-from.at(from.length-from.trim).h);
        const straight=Math.abs(delta)<.2;
        movements.set(from.id+">"+to.id,{key:from.id+">"+to.id,from,to,pts,total,straight,turn:delta,conflicts:new Map(),sameOrigin:new Set(),sameDestination:new Set()});
      }
      const list=[...movements.values()];
      for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){
        const a=list[i],b=list[j];
        let best=Infinity,ai=0,bi=0,hit=false,aEnd=0,bEnd=0;
        const limit=MOVEMENT_CLEARANCE**2;
        for(let p=0;p<a.pts.length;p++)for(let q=0;q<b.pts.length;q++){
          const dx=a.pts[p].x-b.pts[q].x,dy=a.pts[p].y-b.pts[q].y;
          const dist=dx*dx+dy*dy;
          if(dist<best){best=dist;ai=p;bi=q}
          if(dist<limit){
            hit=true;aEnd=Math.max(aEnd,a.pts[p].frac);bEnd=Math.max(bEnd,b.pts[q].frac);
          }
        }
        const dist=Math.sqrt(best);
        if(hit){
          a.conflicts.set(b.key,{frac:a.pts[ai].frac,otherFrac:b.pts[bi].frac,endFrac:aEnd,otherEndFrac:bEnd,dist});
          b.conflicts.set(a.key,{frac:b.pts[bi].frac,otherFrac:a.pts[ai].frac,endFrac:bEnd,otherEndFrac:aEnd,dist});
        }
        if(a.from===b.from){a.sameOrigin.add(b.key);b.sameOrigin.add(a.key)}
        if(a.to===b.to){a.sameDestination.add(b.key);b.sameDestination.add(a.key)}
      }
      this.junctions.set(node,{node,incoming,outgoing,movements,occupants:new Set()});
    }
  }

  commitJunction(v,r,next,s){
    const junction=this.junctions.get(r.to);
    const movement=junction?.movements.get(r.id+">"+next.id);
    if(!movement)return;
    v.junctionMovement=movement;
    v.junctionNode=r.to;
    v.junctionD=v.d;
    v.junctionTravelled=Math.max(0,s-(r.length-r.trim));
    junction.occupants.add(v);
  }

  leaveJunction(v){
    const junction=this.junctions.get(v.junctionNode);
    if(junction)junction.occupants.delete(v);
    v.junctionMovement=undefined;
    v.junctionNode=undefined;
  }

  signalDecision(r,v){
    const aspect=this.signal(r);
    if(!aspect||aspect==="green")return "go";
    if(aspect==="red")return "stop";
    const line=r.length-r.trim;
    const dist=line-(v.s+v.type.length/2);
    if(dist<=0)return "go";
    const stopDist=v.speed*v.type.reaction+v.speed*v.speed/(2*Math.max(.5,v.type.b));
    return dist>=stopDist?"stop":"go";
  }

  /*
   * Admission to a junction. Returns {blocked, reason}. Signal aspects are handled
   * by signalDecision; this method covers downstream storage, movement conflicts and
   * unsignalised priority/gap acceptance.
   */
  entryStatus(v,r,next,near){
    const junction=this.junctions.get(r.to);
    if(!junction)return {blocked:false,reason:""};
    const key=r.id+">"+next.id;
    const movement=junction.movements.get(key);
    if(!movement)return {blocked:false,reason:""};
    const line=r.length-r.trim;
    const exitBlocked=near.some(o=>o!==v&&o.road===next&&
      o.s<next.trim+v.type.length+o.type.length/2+v.type.gap&&
      Math.abs(o.d-v.d)<(o.type.width+v.type.width)/2+Math.max(o.type.side??.12,v.type.side));
    if(exitBlocked)return {blocked:true,reason:"exit"};
    for(const other of junction.occupants){
      if(other===v||!this.vehicles.has(other.id))continue;
      const om=other.junctionMovement;
      if(!om)continue;
      const travelled=other.junctionTravelled??0;
      const rear=travelled-other.type.length/2;
      const connLen=om.from.trim+om.to.trim;
      const otherD=other.junctionD??other.d;
      const sideBySide=Math.abs(otherD-v.d)>=(other.type.width+v.type.width)/2+Math.max(other.type.side,v.type.side)+.1;
      if(om.key===key){
        if(sideBySide&&om.straight)continue;
        if(rear>=v.type.gap+.3)continue;
        return {blocked:true,reason:"follow"};
      }
      const sameDestination=movement.sameDestination.has(om.key);
      if(movement.sameOrigin.has(om.key)){
        /* Side-by-side is safe only when no turning path cuts across the other vehicle:
           a left-turning movement must start left of its companion, a right-turning one right. */
        const cuts=(movement.turn<-.2&&v.d>otherD+.05)||(movement.turn>.2&&v.d<otherD-.05)||
          (om.turn<-.2&&otherD>v.d+.05)||(om.turn>.2&&otherD<v.d-.05);
        if(sideBySide&&!cuts)continue;
        /* When a turning path cuts across the companion's lane, wait until that vehicle
           has cleared the junction instead of only the stop line. */
        if(rear>=(cuts?connLen:v.type.gap)+.3)continue;
        return {blocked:true,reason:"origin"};
      }
      if(sameDestination){
        if(rear>=connLen+v.type.gap+.3)continue;
        return {blocked:true,reason:"merge"};
      }
      const conflict=movement.conflicts.get(om.key);
      if(conflict){
        /* Release a conflicting movement once the occupant's rear has cleared the whole
           conflict zone (all connector samples within MOVEMENT_CLEARANCE of the entrant). */
        const self=om.conflicts.get(key);
        const point=(self?.endFrac??self?.frac??conflict.otherEndFrac??conflict.otherFrac??0)*connLen;
        if(rear>=point+v.type.gap+.35)continue;
        return {blocked:true,reason:"conflict"};
      }
    }
    if(!this.signal(r)){
      const egoDist=Math.max(0,line-v.s-v.type.length/2);
      const egoPriority=r.priority??0;
      for(const other of this.vehicles.values()){
        if(other===v||other.junctionMovement||!other.next||other.road.to!==r.to)continue;
        const otherKey=other.road.id+">"+other.next.id;
        const otherM=junction.movements.get(otherKey);
        if(!otherM)continue;
        if(!movement.conflicts.has(otherKey)&&!movement.sameDestination.has(otherKey))continue;
        const otherDist=Math.max(0,other.road.length-other.road.trim-other.s-other.type.length/2);
        if(otherDist>Math.max(35,other.speed*4+10))continue;
        const otherPriority=other.road.priority??0;
        let otherFirst;
        if(otherPriority!==egoPriority)otherFirst=otherPriority>egoPriority;
        else if(Math.abs(otherDist-egoDist)>.25)otherFirst=otherDist<egoDist;
        else otherFirst=other.id<v.id;
        if(!otherFirst)continue;
        const timeToLine=otherDist/Math.max(other.speed,2.5);
        if(timeToLine<v.type.accept+.8)return {blocked:true,reason:"yield"};
      }
    }
    return {blocked:false,reason:""};
  }

  spawn(stream){
    if(this.time<(stream.until??Infinity))stream.credit+=stream.rate*dt/3600;
    if(stream.credit>=1-1e-9){
      stream.credit--;
      const dice=stream.rng()*100;
      let sum=0;
      const kind=stream.mix.findIndex(weight=>(sum+=weight)>dice);
      const type={...this.scenario.fleet[Math.max(0,kind)]};
      for(const key of ["desired","a","reaction","agility","gap","side"])type[key]*=1+(2*stream.rng()-1)*type.variation/100;
      stream.pending.push({type,kind:Math.max(0,kind),preference:stream.rng()*2-1});
      this.generated++;
      this.arrivals.push({time:+this.time.toFixed(1),kind:Math.max(0,kind),route:stream.id});
    }
    const spec=stream.pending[stream.head];
    if(!spec)return;
    const {type,kind,preference}=spec;
    const road=stream.path[0],s=type.length/2+.05;
    const range=limits(road,s,type);
    if(range<0||s*2>road.length)return;
    const offsets=this.scenario.mode==="lane"?
      Array.from({length:road.lanes},(_,i)=>({d:road.width*((i+.5)/road.lanes-.5),lane:i})):
      [range*preference,...Array.from({length:17},(_,i)=>range*(i/8-1))].map(d=>({d,lane:null}));
    const near=this.grid.near(road.at(s),36);
    for(const {d,lane} of offsets){
      if(Math.abs(d)>range)continue;
      const p=road.at(s,d);
      const entry=box(p,type.length+type.gap,type.width+2*type.side+.4);
      if(near.some(o=>o!==undefined&&overlap(entry,o.body)))continue;
      const free=stream.path.reduce((t,r)=>t+r.length*3.6/Math.min(r.speed,type.desired),0)-
        type.length*3.6/Math.min(road.speed,type.desired)/2;
      const v={...p,id:this.nextId++,type,kind,road,next:stream.path[1],route:stream,index:0,lane,s,d,
        speed:0,lat:0,acc:0,wait:0,started:this.time+dt,trail:[],body:box(p,type.length,type.width),free};
      this.vehicles.set(v.id,v);
      this.grid.put(v);
      this.admitted++;
      this.stats[kind].entered++;
      stream.head++;
      if(stream.head===stream.pending.length){stream.head=0;stream.pending=[]}
      return;
    }
  }

  advance(v){
    const {road:r,type:t,next,s,d,speed}=v;
    const near=this.grid.near(v,Math.max(30,4*speed+16));
    const line=r.length-r.trim;
    const committed=!!(next&&s+t.length/2>line+1e-7);
    const approach=!!(next&&line-s<Math.max(28,speed*3.2));
    let range=limits(r,Math.min(r.length,s+Math.max(1,speed*1.6)),t);
    if(approach)range=Math.min(range,limits(next,next.trim,t));
    range=Math.max(0,range);
    const lane=this.scenario.mode==="lane";
    let {target,front,lead}=gapOptions(v,near,range,lane);
    if(lane)target=r.at(s).w*((v.lane+.5)/r.lanes-.5);
    let blocked=false;
    if(next&&!committed&&approach){
      const decision=this.signalDecision(r,v);
      const status=decision==="stop"?{blocked:true,reason:"signal"}:this.entryStatus(v,r,next,near);
      blocked=status.blocked;
      if(blocked&&line-s-t.length/2<front){
        front=Math.max(0,line-s-t.length/2);
        lead=0;
      }
    }
    if(!lane)target=clamp(target,-Math.max(0,range-.12),Math.max(0,range-.12));
    else target=clamp(target,-Math.max(0,range-.05),Math.max(0,range-.05));
    if(committed)target=d;
    const turn=next?Math.abs(angle(next.at(next.trim).h-r.at(r.length-r.trim).h)):0;
    const turnSpeed=turn>.5?25:turn>.25?40:130;
    const desired=Math.min(r.speed,t.desired,approach?turnSpeed:130)/3.6;
    const gap=t.gap+Math.max(0,speed*t.reaction+speed*(speed-lead)/(2*Math.sqrt(t.a*t.b)));
    const acc=clamp(t.a*(1-(speed/desired)**4-(gap/Math.max(.05,front))**2),-t.emergency,t.a);
    const speed2=Math.max(0,speed+acc*dt);
    let ds=(speed+speed2)*dt/2;
    if(blocked)ds=Math.min(ds,Math.max(0,line-s-t.length/2));
    if(!next&&s+ds>=r.length-t.length/2){
      this.finish(v);
      return;
    }
    const goal=clamp((target-d)*1.6,-t.agility,t.agility);
    const lateral=v.lat+clamp(goal-v.lat,-.18,.18);
    const dd=clamp(lateral*dt,-Math.abs(target-d),Math.abs(target-d));
    const s2=s+ds;
    const bound=committed?range:limits(r,s2,t);
    let accepted;
    for(const [step,hold] of [[dd,false],[0,false],[0,true]]){
      const d2=d+step;
      if(Math.abs(d2)>bound+.0001)continue;
      const p=pose(v,s2,d2);
      const maxYaw=Math.min(.22,Math.max(0,bound-Math.abs(d2))*1.8/t.length,t.side/t.length);
      const steering=clamp(Math.atan2(step,Math.max(ds,.35)),-maxYaw,maxYaw);
      const h=hold?v.h:v.h+clamp(angle(p.h+steering-v.h),-.095,.095);
      const yaw=Math.abs(angle(h-p.h));
      const spare=bound-Math.abs(d2);
      if(t.length*Math.sin(yaw)/2>spare+.055)continue;
      const body=box({...p,h},t.length,t.width);
      const radius=Math.hypot(t.length,t.width)/2;
      const pad=radius*Math.abs(angle(h-v.h))+.015;
      const sweep=box({x:(p.x+v.x)/2,y:(p.y+v.y)/2,h:v.h},t.length,t.width,pad);
      const dx=p.x-v.x,dy=p.y-v.y;
      sweep.l+=Math.abs(dx*sweep.c+dy*sweep.sn)/2;
      sweep.b+=Math.abs(dy*sweep.c-dx*sweep.sn)/2;
      if(near.some(o=>o!==v&&overlap(sweep,o.sweep||o.body)))continue;
      accepted={...p,h,body,sweep,d:d2,lat:step/dt};
      break;
    }
    if(!accepted){
      this.fallbacks++;
      v.fallbacks=(v.fallbacks||0)+1;
      v.speed=0;v.lat=0;v.acc=-speed/dt;
    }else{
      Object.assign(v,accepted);
      v.s=s2;
      v.speed=speed2;
      v.acc=(speed2-speed)/dt;
      if(next&&!committed&&s2+t.length/2>line)this.commitJunction(v,r,next,s2);
      else if(v.junctionMovement)v.junctionTravelled+=ds;
      if(next&&s2>=r.length+next.trim){
        this.cross(v);
        v.s-=r.length;
        v.road=next;
        v.index++;
        v.next=v.route.path[v.index+1];
      }
      if(v.junctionMovement&&v.junctionTravelled>v.junctionMovement.total+t.length/2+.25)this.leaveJunction(v);
    }
    if(v.speed<.5)v.wait+=dt;
    if(this.tick%4===0){v.trail.push([v.x,v.y]);if(v.trail.length>30)v.trail.shift()}
    const stat=this.stats[v.kind];
    const kmh=v.speed*3.6;
    stat.samples++;stat.speed+=kmh;
    stat.latSum+=v.d;stat.latSqSum+=v.d*v.d;stat.latSamples++;
    this.speedSum+=kmh;this.speedSamples++;
    this.latSum+=v.d;this.latSqSum+=v.d*v.d;this.latSamples++;
  }

  cross(v){
    const r=v.road;
    r.crossings++;
    const time=(this.tick+1)*dt;
    this.events.push({time,road:r.id,to:v.next?.id??null,vehicle:v.id,kind:v.type.name,
      aspect:this.signal(r)||null,headway:r.last==null?null:time-r.last,wait:v.wait});
    r.last=time;
  }

  finish(v){
    this.cross(v);
    if(v.junctionMovement)this.leaveJunction(v);
    this.vehicles.delete(v.id);
    this.completed++;
    const trip=(this.tick+1)*dt-v.started;
    const delay=Math.max(0,trip-v.free);
    this.travel+=trip;this.wait+=v.wait;this.delay+=delay;
    const stat=this.stats[v.kind];
    stat.exits++;stat.travel+=trip;stat.wait+=v.wait;stat.delay+=delay;
  }

  step(){
    if(this.finished||this.paused)return;
    this.grid.cells.clear();
    for(const o of this.obstacles)this.grid.put(o);
    for(const v of this.vehicles.values()){v.sweep=null;this.grid.put(v)}
    for(const v of [...this.vehicles.values()])this.advance(v);
    this.grid.cells.clear();
    for(const o of this.obstacles)this.grid.put(o);
    for(const v of this.vehicles.values())this.grid.put(v);
    for(const stream of this.streams)this.spawn(stream);
    this.tick++;
    for(const r of this.roads.values())r.items=[];
    for(const v of this.vehicles.values())v.road.items.push(v);
    const count=this.queue();
    if(count>=3)this.congested+=dt;
    for(const r of this.roads.values()){
      const green=this.signal(r)==="green";
      if(green&&!r.green&&r.items.some(v=>v.speed<.5))r.lastGreen=this.time;
      if(!green)r.lastGreen=null;
      if(r.lastGreen!=null&&!r.items.some(v=>v.speed<.5)){
        this.lastClear=this.time-r.lastGreen;
        r.lastGreen=null;
      }
      r.green=green;
    }
    this.maxQueue=Math.max(count,this.maxQueue);
    if(this.tick%10===0)this.history.push(this.metrics(count));
  }

  metrics(count=this.queue()){
    const m=super.metrics(count);
    let area=0,queueM=0,queueSum=0,queueRoads=0,headway=0,pairs=0,ttc=Infinity;
    const speeds=[0,0,0,0,0],lateral=[0,0,0,0,0];
    const activeBy=new Array(9).fill(0),stoppedBy=new Array(9).fill(0);
    for(const v of this.vehicles.values()){
      activeBy[v.kind]++;
      if(v.speed<.5)stoppedBy[v.kind]++;
      area+=v.type.length*v.type.width;
      speeds[Math.min(4,Math.floor(v.speed*.36))]++;
      lateral[clamp(Math.floor((v.d/Math.max(1,v.road.width)+.5)*5),0,4)]++;
    }
    for(const r of this.roads.values()){
      const sorted=[...r.items].sort((a,b)=>a.s-b.s);
      let start=null,end=null,prev=null,best=0;
      for(const v of sorted){
        if(v.speed>=.5)continue;
        const rear=v.s-v.type.length/2,front=v.s+v.type.length/2;
        if(start===null||rear-prev>14){start=rear;end=front}
        else end=front;
        prev=front;
        best=Math.max(best,end-start);
      }
      if(best>0){queueM=Math.max(queueM,best);queueSum+=best;queueRoads++}
      sorted.forEach((v,i)=>{
        for(let j=i+1;j<sorted.length;j++){
          const o=sorted[j];
          if(Math.abs(v.d-o.d)>(v.type.width+o.type.width)/2)continue;
          const delta=o.s-v.s;
          if(delta<=0)continue;
          headway+=delta;pairs++;
          if(v.speed>o.speed)ttc=Math.min(ttc,Math.max(0,delta-(v.type.length+o.type.length)/2)/(v.speed-o.speed));
          break;
        }
      });
    }
    const intervals=this.events.filter(e=>e.headway!=null);
    const classes=this.stats.map((t,i)=>({
      name:t.name,entered:t.entered,exits:t.exits,active:activeBy[i],stopped:stoppedBy[i],
      meanSpeed:t.samples?t.speed/t.samples:null,
      meanTravel:t.exits?t.travel/t.exits:null,
      meanWait:t.exits?t.wait/t.exits:null,
      meanDelay:t.exits?t.delay/t.exits:null,
      meanLateral:t.latSamples?t.latSum/t.latSamples:null,
      sdLateral:t.latSamples?Math.sqrt(Math.max(0,t.latSqSum/t.latSamples-(t.latSum/t.latSamples)**2)):null
    }));
    const latMean=this.latSamples?this.latSum/this.latSamples:null;
    const latSd=this.latSamples?Math.sqrt(Math.max(0,this.latSqSum/this.latSamples-latMean**2)):null;
    return {...m,volume:this.time?3600*this.admitted/this.time:null,
      demandRate:this.time?3600*this.generated/this.time:null,
      timeMeanSpeed:this.speedSamples?this.speedSum/this.speedSamples:null,
      density:this.km?m.active/this.km:null,
      occupancy:this.area?100*area/this.area:null,
      queueM,queueMean:queueRoads?queueSum/queueRoads:0,
      clearance:this.lastClear,congestion:this.congested,
      space:pairs?headway/pairs:null,ttc:Number.isFinite(ttc)?ttc:null,
      temporal:intervals.length?intervals.reduce((a,e)=>a+e.headway,0)/intervals.length:null,
      crossings:this.events.length-this.completed,exits:this.completed,
      guards:this.fallbacks,
      lateralMean:latMean,lateralSd:latSd,
      ...Object.fromEntries(speeds.map((x,i)=>["speedBin"+i,x])),
      ...Object.fromEntries(lateral.map((x,i)=>["lateralBin"+i,x])),
      classes};
  }
}
const api={Model,example,names,fleet,fields,colors,mix,normalize,geometry,joinPose,pose,box,overlap,limits,clearance,gapOptions,Grid,MOVEMENT_CLEARANCE};
if(typeof module!=="undefined")module.exports=api;
else root.Mixed=api;
})(globalThis);
