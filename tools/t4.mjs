import {rackBalls,DRILLS,setupDrill,emptyBalls} from '../src/training.js';
import {World,applyShot,runUntilStill,cloneBalls} from '../src/physics.js';
for(let i=0;i<500;i++){const b=rackBalls();const on=b.filter(x=>x.state==='play'&&x.id).map(x=>x.id).sort((a,c)=>a-c);
 if(on.join()!=='1,2,3,4,5,6,7,8,9,10,11,12,13,14,15'||b.find(x=>x.id===8).x<0)console.log('BAD',on.join());}
for(const d of DRILLS.filter(d=>!d.free)){
  let found=null,tries=0;
  const balls=emptyBalls();setupDrill(balls,d);const base=cloneBalls(balls);
  outer: for(let a=0;a<360;a+=1.5)for(const p of [0.25,0.4,0.55,0.7,0.85,1])for(const [ha,hb] of [[0,0],[0,.45],[0,-.45],[.4,0],[-.4,0]])for(const el of (d.id==='3.2'?[0,40,50,60]:[0])){
    tries++;
    const w=new World(cloneBalls(base));w.resetLog();const shot={angle:a*Math.PI/180,power:p,a:ha,b:hb,elev:el};
    applyShot(w,shot);runUntilStill(w,25);
    const r=d.check({log:w.log,balls:w.balls,shot});
    if(r.done){found=shot;break outer}
  }
  console.log(d.id,found?JSON.stringify(found):'NOT SOLVED',tries);
}
