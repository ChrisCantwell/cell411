#!node
import { pp, findFully } from 'cell411-utils';
console.log(pp(process.env));
async function main() {
  var cell411=await import('cell411-mjs');
  var user=await parseLogin();
  const schema = await new Parse.Schema("_User");
  schema.deleteField("consented");
  schema.addField("lastConsent","Pointer",{targetClass: "UserConsent"});
  schema.update();

//  schema.addField("relatedId","String");
// schema.deleteField("relatedId");
// schema.addRelation("owner", "_User");
// schema.addField("owningClass", "String");
// schema.addField("relatedClass", "String");
// schema.addField("owningId", "String");
// schema.addField("relatedId", "String");
// await schema.save();
};
main()
