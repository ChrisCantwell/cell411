const {test} = require("node:test");
const assert = require("node:assert/strict");
const {execFileSync} = require("child_process");

const images = require("../cloud/lib/images.cjs");

function jpeg(width, height) {
  return execFileSync("python3", ["-c", `
from PIL import Image
from io import BytesIO
import sys
image = Image.new("RGB", (${width}, ${height}), "blue")
buf = BytesIO()
image.save(buf, format="JPEG", quality=95)
sys.stdout.buffer.write(buf.getvalue())
`]);
}

test("a large photo is stored under the cap and a fake is refused", async () => {
  const big = jpeg(2000, 1000);
  assert.ok(big.length > 1000);
  const small = await images.resizeImage(big, 1280);
  assert.ok(small.length <= images.TARGET_BYTES);
  assert.equal(small[0], 0xff);
  assert.equal(small[1], 0xd8);
  await assert.rejects(images.resizeImage(Buffer.from("not a picture"), 1280), /could not be saved/);
  await assert.rejects(images.resizeImage(Buffer.alloc(images.RAW_MAX_BYTES + 1), 1280), /could not be saved/);
});

test("only our own stored photos can be deleted from a profile URL", () => {
  const owned = "a".repeat(32) + "_avatar.jpg";
  const chat = "b".repeat(32) + "_chat_room_1.jpeg";
  const cell = "d".repeat(32) + "_cell.jpg";
  assert.equal(images.fileNameFromUrl(`https://mail.getcell411.com/parse/files/cell411-live/${owned}`), owned);
  assert.equal(images.fileNameFromUrl(`https://mail.getcell411.com/parse/files/cell411-live/${chat}`), chat);
  assert.equal(images.fileNameFromUrl(`https://mail.getcell411.com/parse/files/cell411-live/${cell}`), cell);
  assert.equal(images.fileNameFromUrl("https://example.com/secret.jpg"), null);
  assert.equal(images.fileNameFromUrl(`https://mail.getcell411.com/parse/files/cell411-live/${'c'.repeat(32)}_notes.txt`), null);
  assert.equal(images.fileNameFromUrl("javascript:alert(1)"), null);
});

test("an uploaded photo is replaced with a jpeg before it is stored", async () => {
  const original = jpeg(900, 400);
  const file = {
    _name: "chat.jpg",
    async getData() { return original.toString("base64"); },
    name() { return this._name; },
    type() { return "image/jpeg"; },
  };
  await images.prepareUpload({file});
  assert.equal(file._source.type, "image/jpeg");
  assert.ok(Buffer.from(file._data, "base64").length <= images.TARGET_BYTES);
});

test('private alert images contain bounded JPEG bytes, never an input URL or unchecked payload', async () => {
  const source = jpeg(2400,1600);
  const result = await images.prepareAlertImage(source.toString('base64'));
  const bytes = Buffer.from(result,'base64');
  assert.equal(bytes[0],255); assert.equal(bytes[1],216); assert(bytes.length<=images.TARGET_BYTES);
  for (const invalid of ['https://example.com/pic.jpg','data:image/jpeg;base64,AA==','bad@input','AAAA', '', {}, Buffer.alloc(2)])
    await assert.rejects(images.prepareAlertImage(invalid));
});

test('nonmaster callers cannot bypass alert photo validation or make audience/ACL public', () => {
  for(const field of ['imageData','imageExpiresAt','imageExpired','owner','audience','ACL'])
    assert.throws(()=>images.guardAlertImage({object:{existed:()=>true,dirty:key=>key===field}}),/immutable/);
  assert.throws(()=>images.guardAlertImage({object:{existed:()=>false}}),/sendAlert/);
  assert.doesNotThrow(()=>images.guardAlertImage({master:true}));
  assert.doesNotThrow(()=>images.guardAlertImage({object:{existed:()=>true,dirty:()=>false}}));
});

test('alert expiry physically removes inline bytes and preserves an expiration marker', async () => {
  const oldParse=global.Parse;
  let saved=0;
  const fields={imageData:'jpeg',imageExpiresAt:new Date(0)};
  const row={unset:key=>delete fields[key],set:(key,v)=>fields[key]=v,async save(_,options){assert.equal(options.useMasterKey,true);saved++;}};
  class Schema {
    async get(){return {fields:{imageData:{type:'String'},imageExpiresAt:{type:'Date'},imageExpired:{type:'Boolean'},headline:{type:'String'}}};}
  }
  class Query {
    constructor(name){assert.equal(name,'Alert');}
    lessThan(key,date){assert.equal(key,'imageExpiresAt');assert(date instanceof Date);return this;}
    exists(key){assert.equal(key,'imageData');return this;}
    limit(n){assert.equal(n,50);return this;}
    async find(options){assert.equal(options.useMasterKey,true);return [row];}
  }
  try {
    global.Parse={Schema,Query};
    assert.equal(await images.sweepExpiredAlertImages(),1);
    assert.equal(fields.imageData,undefined);assert.equal(fields.imageExpired,true);assert.equal(saved,1);
  } finally {global.Parse=oldParse;}
});
