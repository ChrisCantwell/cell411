#!node
import cell411 from 'cell411-mjs';
const pp = cell411.pp;
const Parse=cell411.Parse;
import fs from 'fs';
var user;
//user = await cell411.parseLogin();
console.log(user);
//user = cell411.loginParse();
//console.log(user);


Parse.initialize('empty','empty','empty');
Parse.serverURL="http://localhost:1338/empty";
fs.mkdir("json",{recursive: true},(err)=>{
  console.log(err);
});
const schemas = await Parse.Schema.all();
for(var schema of schemas) {
  const name = "json/"+schema.className+".json";
  const text = pp(schema);
  fs.writeFileSync(name,text);
}
// schema.addField("audience",{type: "Array"});
// console.log({schema});
// console.log(JSON.stringify({schema},null,2));
