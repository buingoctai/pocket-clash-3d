import {createBall,World,applyShot,runUntilStill} from '../src/physics.js';
import {newMatchState,evaluateShot,applyResult} from '../src/rules.js';
import {chooseShot,chooseCuePlacement} from '../src/ai.js';
import {rackBalls} from '../src/training.js';
for (const lvl of ['easy','medium','hard']){
  let wins=[0,0,0], shots=0, fouls=0, pots=0, t0=Date.now();
  for(let g=0;g<6;g++){
    const balls=rackBalls(); const st=newMatchState(); const w=new World(balls);
    let n=0;
    while(st.winner===null&&n++<120){
      if(st.ballInHand){const p=chooseCuePlacement(balls,st);balls[0].state='play';balls[0].x=p.x;balls[0].z=p.z;balls[0].vx=balls[0].vz=0;balls[0].y=0.028575;}
      const before=balls.map(b=>({...b}));
      const s=chooseShot(balls,st,lvl);
      w.resetLog();applyShot(w,s);runUntilStill(w,30);
      const r=evaluateShot(w.log,st,before);shots++;if(r.foul)fouls++;pots+=r.pottedIds.length;
      if(r.respot8){balls[8].state='play';balls[8].x=0.635;balls[8].z=0;balls[8].vx=balls[8].vz=0;}
      applyResult(st,r);
      if(balls[0].state!=='play'){balls[0].state='off'}
    }
    wins[st.winner??2]++;
  }
  console.log(lvl,'wins',wins,'shots',shots,'fouls',fouls,'pots',pots,'ms',Date.now()-t0);
}
