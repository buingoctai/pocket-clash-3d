import {newMatchState,evaluateShot,applyResult} from '../src/rules.js';
const st=newMatchState();const before=Array.from({length:16},(_,i)=>({id:i,state:'play'}));
let r=evaluateShot([{type:'first',ball:1},{type:'pocket',id:3}],st,before);console.log(r);applyResult(st,r);console.log(st);
r=evaluateShot([{type:'first',ball:3},{type:'pocket',id:3}],st,before);console.log(r.foul,r.assign,r.switchTurn);
