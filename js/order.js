(function () {
function moveItem(items, sourceId, targetId, after=false) {
  const source=items.findIndex(item=>item.id===sourceId),target=items.findIndex(item=>item.id===targetId);
  if(source<0||target<0||source===target)return items;
  const result=[...items], [moving]=result.splice(source,1);
  const destination=result.findIndex(item=>item.id===targetId)+(after?1:0);
  result.splice(destination,0,moving);
  return result;
}
globalThis.BardoOrder={moveItem};
})();
