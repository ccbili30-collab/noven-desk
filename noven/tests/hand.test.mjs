import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hand } from '../src/frontend/motion/hand.ts'

test('a complete deal and return keep the original durations, curve and apex', () => {
  assert.equal(hand.settleMs, 140)
  for (const [clearance, draw, tuck] of [[98,250,230],[48,250,230],[0,170,160]]) {
    const state=hand.create()
    const spec={clearance,sideKick:clearance ? -16 : 0}
    assert.equal(hand.advance(state,16,false),false)
    hand.lift(state,spec)
    assert.ok(hand.advance(state,draw*0.25,false))
    const quarter=hand.pose(state, 4)
    if (clearance) {
      const p = 1 - Math.pow(0.75,3.2)
      const q = 1 - p
      const expected = -clearance*(3*q*q*p*1.65+3*q*p*p*1.05)-p*p*p*18
      assert.ok(Math.abs(quarter.dy-expected)<0.000001)
    }
    assert.equal(state.onTop,true)
    assert.equal(hand.advance(state,draw*.75-1,false),true)
    assert.equal(hand.advance(state,1,false),false)
    assert.deepEqual(hand.pose(state,4),{dx:0,dy:clearance?-18:-12,drot:-1.92,sc:1.032})
    hand.lower(state)
    assert.equal(hand.advance(state,tuck-1,false),true)
    assert.equal(hand.advance(state,1,false),false)
    assert.equal(state.onTop,false)
    assert.deepEqual(hand.pose(state,4),{dx:0,dy:0,drot:0,sc:1})
  }
})

test('reversal at any point changes direction without replacing the curve, pose or layer', () => {
  for (const clearance of [0,48,98]) for(const up of [true,false]) for (let step=1;step<160;step+=3) {
    const card=hand.create()
    const spec={clearance,sideKick:-16}
    hand.lift(card,spec)
    if (!up) {
      hand.advance(card,0,true)
      hand.lower(card)
    }
    hand.advance(card,step,false)
    const layer=card.onTop
    const before=hand.pose(card,-5)
    if(up) hand.lower(card)
    else hand.lift(card,{clearance:48,sideKick:16})
    assert.deepEqual(hand.pose(card,-5),before)
    assert.equal(card.onTop,layer)
    hand.advance(card,step/2,false)
    if(up)hand.lift(card,{clearance:0,sideKick:0})
    else hand.lower(card)
    hand.advance(card,step/2,false)
    assert.deepEqual(hand.pose(card,-5),before)
    assert.equal(card.onTop,layer)
    assert.equal(hand.advance(card,0,true),false)
    assert.equal(card.onTop,up)
  }
})
