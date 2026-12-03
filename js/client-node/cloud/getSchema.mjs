console.log=console.trace;
import cell411 from 'cell411-mjs';
import 'cell411-mjs';
import ppgp from 'pg-promise';
import pgpm from 'pg-monitor';
import 'fs';
const pp = cell411.pp;

function readJson(name) {
  const text = fs.readFileSync(configDir+"/config-parse.json");
  return JSON.parse(text);
};
const configDir=cell411.configDir;
const pgp_cred=await readJson(configDir+'/pg_admin.json');
const initOptions={};
const pgp=ppgp(initOptions);
pgpm.attach(initOptions);
const db=pgp(pgp_cred);
const Parse=cell411.Parse;
const Schema=Parse.Schema;
const parseConfig=cell411.parseConfig;
import initializeParse from 'cell411-mjs';
//Parse.initialize('empty','empty','empty');
const schema=await Parse.Schema.all();
//console.log(schema.serverURL);
