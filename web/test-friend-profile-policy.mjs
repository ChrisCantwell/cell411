import {test} from 'node:test';
import assert from 'node:assert/strict';
import {friendProfileFromGraph, directChatTargetsFromGraph} from './cell411-client.mjs';
const session={objectId:'me'};
const graph={rels:{'_User:friends:_User:objectId:me':['friend'],'_User:connectedTo:ChatRoom:objectId:me':['dm','forged']},objs:{
  friend:{firstName:'<Friend>',lastName:'Person',avatar:'https://example.invalid/avatar.jpg',email:'private',mobileNumber:'private',location:{latitude:1,longitude:2},bloodType:'private',sessionToken:'must-not-project'},
  stranger:{firstName:'Other',email:'hidden'},
  dm:{entityClass:'_User',entityId:'friend:me',participantIds:['me','friend']},
  forged:{entityClass:'_User',entityId:'friend:stranger',participantIds:['friend','stranger']},
}};
test('friend profile is a safe projection, never a full private user object',()=>{
 assert.deepEqual(friendProfileFromGraph(graph,session,'friend'),{objectId:'friend',firstName:'<Friend>',lastName:'Person',avatar:'https://example.invalid/avatar.jpg'});
});
test('nonfriends, self and unauthenticated viewers receive no friend profile',()=>{
 assert.equal(friendProfileFromGraph(graph,session,'stranger'),null);
 assert.equal(friendProfileFromGraph(graph,session,'me'),null);
 assert.equal(friendProfileFromGraph(graph,{},'friend'),null);
});
test('untrusted image schemes do not reach the view',()=>{
 const g=structuredClone(graph);g.objs.friend.avatar='javascript:alert(1)';
 assert.equal(friendProfileFromGraph(g,session,'friend').avatar,'');
});
test('direct conversation targets require current friendship and exact participant identity',()=>{
 assert.deepEqual(directChatTargetsFromGraph(graph,session),[{entityClass:'_User',entityId:'friend',roomId:'dm',label:'<Friend> Person'}]);
 const g=structuredClone(graph);g.rels['_User:friends:_User:objectId:me']=[];
 assert.deepEqual(directChatTargetsFromGraph(g,session),[]);
});
