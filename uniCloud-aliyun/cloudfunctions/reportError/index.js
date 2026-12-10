'use strict'
const db = uniCloud.database()
const crypto = require('crypto')
const dbCmd = db.command
const coll = db.collection('error_log')

exports.main = async (event) => {
  const logs = Array.isArray(event && event.logs) ? event.logs : []
  if (!logs.length) return { code: 0, added: 0, skipped: 0 }
  if(logs.length>20)return {code:400,msg:'maximum 20 error logs per batch'}
  try {
    const now=Date.now(),rows=new Map(),groups=new Map()
    for(const l of logs){
      if(!l||typeof l!=='object')continue
      const userId=String(l.userId||'anonymous').slice(0,100),tag=String(l.tag||'unknown').slice(0,100)
      const ts=Number.isSafeInteger(Number(l.ts))&&Number(l.ts)>0?Number(l.ts):now
      const message=String(l.message||'').slice(0,500)
      const id=crypto.createHash('sha256').update(JSON.stringify([userId,tag,l.logId||[l.deviceMac||'',ts,message]])).digest('hex').slice(0,32)
      let extra=l.extra&&typeof l.extra==='object'?l.extra:{}
      if(JSON.stringify(extra).length>16000)extra={truncated:true,clientVersion:String(extra.clientVersion||'').slice(0,100)}
      rows.set(id,{_id:id,userId,deviceMac:String(l.deviceMac||'').slice(0,100),tag,message,
        stack:String(l.stack||'').slice(0,2000),extra,ts,createdAt:now})
    }
    const ids=[...rows.keys()]
    const existing=ids.length?await coll.where({_id:dbCmd.in(ids)}).limit(20).get():{data:[]}
    const stored=new Set((existing.data||[]).map(row=>row._id)),accepted=[]
    let skipped=logs.length-rows.size
    for(const row of rows.values()){
      if(stored.has(row._id)){skipped++;continue}
      const group=JSON.stringify([row.userId,row.tag])
      if(!groups.has(group)){
        const recent=await coll.where({userId:row.userId,tag:row.tag,createdAt:dbCmd.gt(now-60000)}).count()
        groups.set(group,Number(recent.total)||0)
      }
      const count=groups.get(group)
      if(count>=20){skipped++;continue}
      groups.set(group,count+1);accepted.push(row)
    }
    if(accepted.length)try{await coll.add(accepted)}catch(e){
      // A timeout/retry or partial bulk insert must not duplicate the same log.
      for(const row of accepted){
        const saved=await coll.doc(row._id).get()
        if(!(saved.data||[]).length)try{await coll.add(row)}catch(error){
          const raced=await coll.doc(row._id).get()
          if(!(raced.data||[]).length)throw error
        }
      }
    }
    return {code:0,added:accepted.length,skipped}
  } catch (e) {
    return { code: 1, msg: e.message || String(e), added: 0 }
  }
}