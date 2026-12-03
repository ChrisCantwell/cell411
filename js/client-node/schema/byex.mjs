import cell411 from 'cell411-mjs';

console.log({cell411});
const parseConfig=cell411.parseConfig;
console.log({parseConfig});
const parseLogin=cell411.parseLogin;
global.parseFlavor="empty";
global.parseUsername="dev1@copblock.app";
const user = await parseLogin();
