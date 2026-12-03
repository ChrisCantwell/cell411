import {execFileSync} from "node:child_process";
import { DEFAULTS, signUp, saveUser, saveProfileImage, listCells, ensureChatRoom, uploadChatImage, sendChatMessage, listChatMessages, deleteAccount } from "./cell411-client.mjs";

const config = DEFAULTS;
const password = crypto.randomUUID();
const stamp = crypto.randomUUID().slice(0, 8);
const jpeg = execFileSync("python3", ["-c", `
from PIL import Image
from io import BytesIO
import sys
image = Image.new("RGB", (64, 40), "green")
buf = BytesIO()
image.save(buf, format="JPEG", quality=90)
sys.stdout.buffer.write(buf.getvalue())
`]);
const user = await signUp(config, { email: `image-${stamp}@example.com`, password });

try {
  await saveUser(config, user, { profile: { firstName: "Image", lastName: stamp } });
  const avatar = await saveProfileImage(config, user, jpeg.toString("base64"));
  if (!/^https?:\/\//.test(avatar)) throw new Error("profile photo was not stored");
  const friends = (await listCells(config, user)).find((cell) => cell.name === "Friends");
  if (!friends) throw new Error("no Friends cell");
  const room = await ensureChatRoom(config, user, "PrivateCell", friends.objectId);
  const image = await uploadChatImage(config, user, jpeg);
  await sendChatMessage(config, user, room.roomId, "photo", image);
  const messages = await listChatMessages(config, user, room.roomId);
  const sent = messages.find((message) => message.text === "photo");
  if (!sent || !/^https?:\/\//.test(sent.imageURL)) throw new Error("chat photo was not stored");
  console.log(JSON.stringify({ avatar: true, chatImage: true, bytes: jpeg.length }));
} finally {
  await deleteAccount(config, user).catch(() => {});
}
