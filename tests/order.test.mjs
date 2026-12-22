import test from 'node:test';
import assert from 'node:assert/strict';
await import('../js/order.js');
const {moveItem}=globalThis.BardoOrder;

test('arrastar uma música antes ou depois de outra preserva os demais itens',()=>{
  const items=['a','b','c','d'].map(id=>({id}));
  assert.deepEqual(moveItem(items,'d','b').map(item=>item.id),['a','d','b','c']);
  assert.deepEqual(moveItem(items,'a','c',true).map(item=>item.id),['b','c','a','d']);
  assert.deepEqual(items.map(item=>item.id),['a','b','c','d']);
});

test('soltar no mesmo item não altera a ordem',()=>{
  const items=[{id:'a'},{id:'b'}];
  assert.equal(moveItem(items,'a','a'),items);
});
