import {createBall,World,applyShot,runUntilStill} from '../src/physics.js';
function mk(){return Array.from({length:16},(_,i)=>{const b=createBall(i,0,0);if(i)b.state='off';return b})}
for (const [name,bb] of [['stun',0],['follow',0.4],['draw',-0.4]]){
 const balls=mk(); balls[0].x=-0.8; balls[1].state='play'; balls[1].x=-0.2; balls[1].z=0;
 const w=new World(balls); applyShot(w,{angle:0,power:0.5,a:0,b:bb,elev:0});
 const t=runUntilStill(w); console.log(name,'t',t.toFixed(1),'cue',balls[0].x.toFixed(3),balls[0].z.toFixed(3),'obj',balls[1].x.toFixed(3));
}
{const balls=mk(); balls[0].x=-0.8;balls[0].z=0.2; const w=new World(balls); applyShot(w,{angle:-0.1,power:0.6,a:0.5,b:0,elev:0}); const t=runUntilStill(w);console.log('english t',t.toFixed(1),balls[0].x.toFixed(2),balls[0].z.toFixed(2),w.log.filter(e=>e.type=='cushion').length);}
{const balls=mk(); balls[0].x=-0.8; balls[0].z=0; balls[1].state='play'; balls[1].x=-0.68;
 const w=new World(balls); applyShot(w,{angle:0,power:0.9,a:0,b:0,elev:45});let maxy=0;
 for(let i=0;i<2000;i++){w.step();maxy=Math.max(maxy,balls[0].y)} console.log('jump maxy',maxy.toFixed(3),balls[0].x.toFixed(2),'first',w.log.find(e=>e.type=='first'));}
