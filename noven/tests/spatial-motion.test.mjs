import assert from 'node:assert/strict'
import test from 'node:test'
import {computeNearestMorphPairs} from '../src/frontend/motion/spatial-motion.ts'

const box=(id,entityKey,cx,cy=0)=>({id,entityKey,cx,cy})
test('identity wins even if a new tile is closer, and a shell is taken once',()=>{
  const original=[box('a','novel',0),box('b','draft',42),box('c','draft',52)]
  const target=[box('d','new',1),box('e','novel',50),box('f','draft',33),box('g','orphan',44)]
  assert.deepEqual(computeNearestMorphPairs(original,target),[
    {nextId:'e',prevId:'a',shared:true},
    {nextId:'f',prevId:'b',shared:true},
    {nextId:'d',prevId:'c',shared:false}
  ])
  assert.deepEqual(computeNearestMorphPairs([], target),[])
  assert.deepEqual(computeNearestMorphPairs(original,[]),[])
})
test('the nearest available centre is used in both dimensions with stable ties',()=>{
  const a=box('a','novel',2,1)
  const b=box('b','draft',1,2)
  const c=box('c','next',1,1)
  assert.deepEqual(computeNearestMorphPairs([a,b],[c]),[{nextId:'c',prevId:'a',shared:false}])
  assert.deepEqual(computeNearestMorphPairs([a,b],[{...c,cy:6}]),[{nextId:'c',prevId:'b',shared:false}])
})
