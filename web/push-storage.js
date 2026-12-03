// Same-origin service-worker state; no message bodies are stored.
globalThis.Cell411PushStorage = {
  async access(mode, action) {
    const db = await new Promise((resolve,reject)=>{
      const req = indexedDB.open("cell411-browser-push",1);
      req.onupgradeneeded = ()=>req.result.createObjectStore("state");
      req.onsuccess = ()=>resolve(req.result); req.onerror = ()=>reject(req.error);
    });
    try { return await new Promise((resolve,reject)=>{
      const tx=db.transaction("state",mode), store=tx.objectStore("state");
      let result;
      action(store,value=>{result=value;});
      tx.oncomplete=()=>resolve(result); tx.onerror=()=>reject(tx.error); tx.onabort=()=>reject(tx.error);
    }); } finally {db.close();}
  },
  get() {return this.access("readonly",(s,done)=>{const r=s.get("binding");r.onsuccess=()=>done(r.result);});},
  begin(userId) {return this.access("readwrite",(s,done)=>{
    const r=s.get("generation");r.onsuccess=()=>{const next=Math.max(Date.now(),(r.result||0)+1);s.put(next,"generation");s.put(userId || "","generationUser");done(next);};
  });},
  set(binding,generation) {return this.access("readwrite",(s,done)=>{
    const r=s.get("generation");r.onsuccess=()=>{
      if(r.result!==generation){done(false);return;}
      s.put({...binding,generation},"binding");done(true);
    };
  });},
  isCurrent(generation) {return this.access("readonly",(s,done)=>{
    const r=s.get("generation");r.onsuccess=()=>done(r.result===generation);
  });},
  clearGeneration(generation) {return this.access("readwrite",s=>{
    const r=s.get("binding");r.onsuccess=()=>{if(r.result?.generation===generation)s.delete("binding");};
  });},
  clear(expectedUserId) {return this.access("readwrite",(s,done)=>{
    const owner=s.get("generationUser");owner.onsuccess=()=>{
      if(expectedUserId && owner.result && owner.result!==expectedUserId){done(null);return;}
      const r=s.get("generation");r.onsuccess=()=>{
        const next=Math.max(Date.now(),(r.result||0)+1);
        s.put(next,"generation");s.delete("binding");s.delete("seen");done(next);
      };
    };
  });},
  claim(key) {return this.access("readwrite",(s,done)=>{
    const r=s.get("seen");r.onsuccess=()=>{
      const seen=r.result||[];
      if(seen.includes(key)){done(false);return;}
      s.put([...seen,key].slice(-128),"seen");done(true);
    };
  });}
};
