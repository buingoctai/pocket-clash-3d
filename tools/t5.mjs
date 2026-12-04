import {DRILLS,setupDrill,emptyBalls,rackBalls} from '../src/training.js';
import {World,applyShot,runUntilStill} from '../src/physics.js';
for(let i=0;i<500;i++){const b=rackBalls();const on=b.filter(x=>x.state==='play'&&x.id).map(x=>x.id);if(on.length!==15||new Set(on).size!==15)console.log('BAD rack');}
const tests={'2.1':[[0,.5,.4],[0,.6,.3],[0,.4,.3]],'2.2':[[0,.6,-.4],[0,.7,-.45],[0,.5,-.4]]};
for(const d of DRILLS.filter(d=>tests[d.id])) for(const [ang,p,b] of tests[d.id]){const balls=emptyBalls();setupDrill(balls,d);const w=new World(balls);w.resetLog();const shot={angle:ang,power:p,a:0,b,elev:0};applyShot(w,shot);runUntilStill(w,25);const r=d.check({log:w.log,balls,shot});console.log(d.id,p,b,r.done,r.msg,balls[0].x.toFixed(2))}
const d=DRILLS.find(x=>x.id==='3.2');let n=0;const P=Math.PI;
for(let a=-3;a<=3;a+=.5)for(const el of [35,40,45,50,60])for(const p of [.5,.6,.7,.8,.9,1]){const balls=emptyBalls();setupDrill(balls,d);const w=new World(balls);w.resetLog();const shot={angle:a*P/180,power:p,a:0,b:0,elev:el};applyShot(w,shot);runUntilStill(w,25);const r=d.check({log:w.log,balls,shot});if(r.done){n++;if(n<6)console.log('jump ok',a,el,p)}}
console.log('jump solutions',n)
