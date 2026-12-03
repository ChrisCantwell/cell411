const childProcess = require("child_process");
const Buffer = require("node:buffer");
// ----- This is the aws shit.
const AWS = require('aws-sdk');
const AWScred = JSON.parse(fs.readFileSync(process.env.HOME+"/.parse/aws.cred.json"));
const S3Options = {
  params: { Bucket: "cell411" },
  accessKeyId:AWScred.aws.accessKey,
  secretAccessKey:AWScred.aws.secretKey
};
const S3Client = new AWS.S3(S3Options);
function createFile(shortName,fileName,mimeType) {
  return new Promise((resolve,reject)=>{
    console.log({shortName,fileName});
    const params = {
      Key: shortName,
      ContentType: mimeType,
      ACL: "public-read",
    };
    params.Body= fs.readFileSync(fileName);
    S3Client.upload(params, (err,res) => {
      if(err!=null) {
        reject(err);
      } else {
        resolve(res);
      }
    });
  });
};
