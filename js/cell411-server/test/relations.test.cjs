const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
function load(listDirectChatRooms){
 let handler,queries=0;
 const seen=[];
 class Query{
  constructor(){this.calls=[];}
  equalTo(key,value){this.calls.push(['equalTo',key,value]);return this;}
  containedIn(){return this;} containedBy(key){this.calls.push(['containedBy',key]);return this;}
  static or(...children){const query=new Query();query.children=children;return query;}
 }
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../cloud/relations.cjs'),'utf8'),{
  Parse:{Query,Cloud:{define(name,fn){handler=fn;}}},
  listDirectChatRooms,
  findFully:async(query)=>{queries++;seen.push(query);return [];},console:{log(){}}
 });
 return {run:handler,count:()=>queries,seen};
}
test('relations uses authenticated request user without detached SDK fetch',async()=>{
 const {run,count}=load();let fetches=0;
 const user={id:'test-user',get:()=>new Date(1000),relation:()=>({query:()=>({})}),fetch(){fetches++;throw new Error('detached user fetch');}};
 const result=await run({user,params:{}});
 assert.equal(fetches,0);assert.ok(count()>0);assert.equal(result.dates['test-user'],1000);
 assert.ok(result.rels['_User:ownerOf:PrivateCell:objectId:test-user']);
});
test('alert membership matches an audience pointer instead of a one-id subset',async()=>{
 const {run,seen}=load();
 const user={id:'test-user',get:()=>new Date(1000),relation:()=>({query:()=>({})})};
 await run({user,params:{}});
 const alerts=seen.find(query=>query.children&&query.children.some(child=>child.calls.some(call=>call[1]==='audience')));
 assert.ok(alerts);
 assert.equal(alerts.children.some(child=>child.calls.some(call=>call[0]==='containedBy')),false);
 assert.ok(alerts.children.some(child=>child.calls.some(call=>call[0]==='equalTo'&&call[1]==='audience'&&call[2]===user)));
 assert.ok(alerts.children.some(child=>child.calls.some(call=>call[0]==='equalTo'&&call[1]==='owner'&&call[2]===user)));
});
test('relations rejects anonymous requests before any query',async()=>{
 const {run,count}=load();await assert.rejects(run({params:{}}),/logged in/);assert.equal(count(),0);
});

test('relations includes only caller-authorized direct rooms in the existing room relation',async()=>{
 const room={id:'dm',get:()=>new Date(2000)};let caller;
 const {run}=load(async user=>{caller=user.id;return [room];});
 const user={id:'test-user',get:()=>new Date(1000),relation:()=>({query:()=>({})})};
 const result=await run({user,params:{}});
 assert.equal(caller,'test-user');assert.deepEqual(Array.from(result.rels['_User:connectedTo:ChatRoom:objectId:test-user']),['dm']);
 assert.equal(result.objs.dm,room);
});
