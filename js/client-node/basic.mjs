#!node 

const cell411 = (await import('cell411-mjs')).default;
const pp = cell411.pp;
const Parse=cell411.Parse;
global.parseUsername="dev1";
global.parseFlavor="empty";
Parse.initialize('empty','empty','empty');
Parse.serverURL="http://localhost:1338/empty";
user = await cell411.parseLogin();
