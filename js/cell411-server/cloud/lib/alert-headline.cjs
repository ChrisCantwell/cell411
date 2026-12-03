const MAX_HEADLINE=80;
function normalizeHeadline(value){
 if(value==null)return undefined; // Older clients and historical alerts have no headline.
 if(typeof value!=="string")throw Error("headline must be text");
 const headline=value.trim();
 if(!headline || headline.length>MAX_HEADLINE || /[\p{Cc}\u2028\u2029]/u.test(headline))throw Error("headline must be one line, 1–80 characters");
 return headline;
}
module.exports={normalizeHeadline,MAX_HEADLINE};
