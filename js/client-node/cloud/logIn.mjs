#!node

import { cell411 } from 'cell411-mjs';
const Parse=cell411.Parse;
const findFully=cell411.findFully;
const mod = await import('cell411-mjs');
const db  = cell411.db;
console.log(db);

async function loadUsers() {
  const query = new Parse.Query("_User");
  query.endsWith("username","@copblock.app");
  const users = await findFully(query);
  const names = [];
  for(var i=0;i<users.length;i++){
    const user=users[i];
    const username=user.get("username");
    const password="asdf";
   
    console.log("Logging In as "+username);
    const res = await Parse.Cloud.run("logIn",{username,password}, "asdf");
    console.log(res);
  };
};

async function main() {
  await cell411.initializeParse();
  const users=await loadUsers();
}
main()
