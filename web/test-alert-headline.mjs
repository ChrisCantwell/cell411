import {test} from 'node:test';
import assert from 'node:assert/strict';
import {alertHeadline,normalizeAlertHeadline} from './cell411-client.mjs';
test('headline is a short separate field; legacy titles never copy a long note',()=>{
 assert.equal(normalizeAlertHeadline('  Help on bridge  '),'Help on bridge');
 assert.equal(alertHeadline({headline:'Help on bridge',problemType:'BrokenCar'}),'Help on bridge');
 assert.equal(alertHeadline({problemType:'BrokenCar',note:'Long note '.repeat(500)}),'Car Broken');
 assert.equal(normalizeAlertHeadline(undefined),undefined);
});
test('new headline validation rejects multiline, control, blank and overlong values',()=>{
 for(const input of [' ', 'a'.repeat(81), 'a\nb', 'a\u2028b','a\u0000b',42])assert.throws(()=>normalizeAlertHeadline(input));
 assert.equal(normalizeAlertHeadline('a'.repeat(80)).length,80);
});
