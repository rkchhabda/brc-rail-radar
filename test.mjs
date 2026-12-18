import test from 'node:test'
import assert from 'node:assert/strict'
import {services,state,clock,istSeconds} from './motion.mjs'
for(const [name,i,time,x,status] of [['DN motion',0,900,.5,'Running'],['through pass',0,1800,1,'Passing'],['UP arrival',1,1770,1,'Halted'],['UP dwell',1,1800,1,'Halted'],['UP departure',1,1830,1,'Halted'],['next run',0,86400,0,'Passing']]){
 test(name,()=>assert.deepEqual(state(services[i],time),{x,status}))
}
test('IST midnight',()=>{const ms=Date.parse('2026-01-01T18:30:00Z');assert.equal(istSeconds(ms)%86400,0);assert.match(clock(ms),/2 Jan 2026|02 Jan 2026/)})

