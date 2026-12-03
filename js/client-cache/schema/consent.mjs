#!node
import { pp, findFully } from 'cell411-utils';
async function main() {
  var cell411=await import('cell411-mjs');
  var user=await parseLogin();
  var schemas = await new Parse.Schema("_User");
  var schema=await schemas.get();
//  if(schema.className === "_User"){
//    console.log(pp(schema));
//    if(schemas.fields["lastConstent"])==null){
//      schemas.addField("lastConsent","Date");
//    };
//    sch
//    await schemas.update();
//    return;
//  }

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
