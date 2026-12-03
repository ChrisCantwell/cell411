import { cell411 } from 'cell411-mjs';

Parse.initialize('empty','empty','empty');
Parse.serverURL="http://localhost:1338/empty";
var user;
const q = new Parse.Query("_User");
q.equalTo("username","dev1@copblock.app");
const u = await q.find();
console.log({u,q});
console.log(u);
u.set("password","asdf");
const mc={useMaster: true};
const n = u.save(null, mc);
