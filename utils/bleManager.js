import { callCloud, isCloudAuthError } from './cloudCall.js'
import { initializeAccountSession, refreshAccountSession } from './accountSession.js'

import { buildSetAutoMonitoring, stopManualHrMeasure } from './bleShared.js'
import { repairHrMinutes } from './hrBackfill.js'
import { createHistoryUploadQueue } from './historyUploadQueue.js'
import { createHistoryRequestPlan } from './historyRequestPlan.js'
import { createLiveUploadQueue } from './liveUploadQueue.js'

import { SERVICE, TX, RX, frame, clockFrame, dateKey, deviceTime, parseHistory, parseRealtime, parseSportRealtime, NotificationDecoder, decodeBcd, BLE_DECODER_VERSION } from './bleProtocol.js'
import { setBleWriter, setBleConnectedChecker, setSharedDeviceId } from './bleShared.js'
import { setUserId as setHistoryUser, syncSleep, syncStepSegments, retryPendingSportRecords } from './cloudHistorySync.js'
import { setUserId as setQueryUser, invalidateStepCache } from './cloudQuery.js'
import { setUserId as setSportUser, push as pushSport, flushNow as flushSport, setSessionStartAt, setSessionSportMode, retryOnBoot } from './sportLive.js'
import { setUserId as setSportHistoryUser, syncSportHistoryPage } from './cloudSportHistorySync.js'
import { setUserId as setErrorUser, reportError } from './errorReport.js'

const state = { connected:false, connecting:false, ready:false, deviceId:'', mac:'', name:'', sport:false, syncing:false }
let sportWatch=null, operationSerial=0
const nextOperationId=prefix=>`${prefix}-${Date.now()}-${++operationSerial}`
const opcode=cmd=>'0x'+Number(cmd).toString(16).padStart(2,'0').toUpperCase()
let initialized=false, epoch=0, desired=false, paused=false, writer=Promise.resolve(), syncTask=null
const HISTORY_JOBS=[['每日步数',0x51],['睡眠分期',0x53],['睡眠活动',0x6B],['运动历史',0x5C],['离线步数',0x52],['历史心率',0x54]]
let historyPlan=createHistoryRequestPlan(HISTORY_JOBS.map(job=>job[1]))
const HISTORY_COMMANDS=new Set([0x51,0x52,0x53,0x54,0x6B,0x5C])
let activePage=null, controlWaiter=null, poll=null, reconnectTimer=null, logId=''
let sportStartTask=null, sportStopWaiter=null, sportFallbackTask=null
let appForeground=true, screenAwake=false, activeHistoryUpload=null
const SPORT_PRIMARY_GRACE_MS=5000, SPORT_ZERO_STEP_GRACE_MS=5000
let ctx={ uid:'anonymous', pid:'', mac:'', token:'' }, stepBase=null, sportBase=null
let stepBuckets=new Map(), hrBuckets=new Map(), receiver=new NotificationDecoder(), endTimer=null, notifyId=RX
let disconnectTask=null
const liveQueues=new Map()
// Keep uni API access in this runtime-aware module and inject only the three
// storage operations the durable queues need. Never depend on globalThis.uni.
const uploadStorage={
  getStorageSync:key=>uni.getStorageSync(key),
  setStorageSync:(key,value)=>uni.setStorageSync(key,value),
  removeStorageSync:key=>uni.removeStorageSync(key)
}
const api=(name,args={})=>new Promise((resolve,reject)=>{
  let done=false;const timer=setTimeout(()=>{if(!done){done=true;reject(new Error(`${name}_TIMEOUT`))}},15000)
  const finish=(fn,value)=>{if(done)return;done=true;clearTimeout(timer);fn(value)}
  try { uni[name]({...args,success:r=>finish(resolve,r),fail:e=>finish(reject,e)}) } catch(e) {finish(reject,e)}
})
const delay=ms=>new Promise(r=>setTimeout(r,ms))
const normalizeMac=v=>String(v||'').replace(/[^a-fA-F0-9]/g,'').toUpperCase().match(/.{2}/g)?.join(':')||''
const snapshot=()=>({...ctx})
const validCtx=c=>c.uid&&c.uid!=='anonymous'&&c.pid&&c.mac
const sameCtx=c=>c.uid===ctx.uid&&c.pid===ctx.pid&&c.mac===ctx.mac
const cloud=async(name,data,options)=>{ const res=await callCloud(name,data,options);const r=res.result||{};if(r.code!==0){const e=new Error(`${name}: ${r.msg||r.code}`);e.code=r.code;e.reason=r.reason;throw e}return r }
function updateSyncScreen() {
  const next=appForeground&&state.connected&&state.syncing
  if(next===screenAwake||typeof uni.setKeepScreenOn!=='function')return
  screenAwake=next
  try{uni.setKeepScreenOn({keepScreenOn:next,fail:()=>{screenAwake=false}})}catch(e){screenAwake=false}
}
function publish(){updateSyncScreen();uni.$emit('ble-state',{...state})}
export const getBleState=()=>({...state})

export function setAppForeground(value) {
  appForeground=value===true;updateSyncScreen()
  if(!appForeground){
    // Preserve complete records already received in the active page before
    // WeChat can suspend JS. A later full-page replay is idempotent in cloud.
    const upload=activeHistoryUpload,page=activePage
    if(upload&&page&&upload.queue.size<4&&upload.cmd===page.cmd&&page.records.length&&page.hiddenCheckpointCount!==page.records.length){
      page.hiddenCheckpointCount=page.records.length
      try{upload.queue.enqueue(page.records.slice()).catch(e=>reportError('ble.history.checkpoint',e))}catch(e){reportError('ble.history.checkpoint',e)}
    }
    flushLive().catch(e=>reportError('ble.flush',e))
    return
  }
  // Timers may have stopped while the OS suspended the mini program. Expire
  // the old page from wall time before scheduling a fresh serialized pass.
  if(activePage&&(Date.now()-activePage.startedAt>=120000||Date.now()-(activePage.lastHistoryAt||activePage.startedAt)>=20000)){
    const page=activePage;activePage=null;receiver=new NotificationDecoder();page.reject(Error('HISTORY_SUSPENDED_RESUME'))
    const previous=syncTask||Promise.resolve()
    previous.catch(()=>{}).then(()=>{if(state.ready&&!paused&&!state.sport)syncHistory().catch(e=>reportError('ble.resume',e))})
  } else if(state.ready&&!syncTask&&!paused&&!state.sport) syncHistory().catch(e=>reportError('ble.resume',e))
}

function cancelPending(reason) {
  checkpointHistory()
  const err=new Error(reason)
  if(activePage){activePage.reject(err);activePage=null}
  if(controlWaiter){controlWaiter.reject(err);controlWaiter=null}
  if(sportStopWaiter){const w=sportStopWaiter;sportStopWaiter=null;w.reject(err)}
  sportFallbackTask=null
  activeHistoryUpload=null;historyPlan.clear();historyPlan=createHistoryRequestPlan(HISTORY_JOBS.map(job=>job[1]));syncTask=null
  receiver=new NotificationDecoder();if(endTimer){clearTimeout(endTimer);endTimer=null}
}
export function refreshBleContext() {
  const u=uni.getStorageSync('userInfo')||{}
  const next={uid:u._id||u.userId||'anonymous',pid:u.activeProfileId||'',mac:normalizeMac(u.boundDeviceMac),token:uni.getStorageSync('authToken')||''}
  const changed=!sameCtx(next)
  if(changed) {
    try{checkpointLive()}catch(e){reportError('ble.live.checkpoint',e)}
    for(const key of ['live_hr','live_hr_ts','live_steps','live_steps_date','live_calories','live_distance'])uni.removeStorageSync(key)
    stopSportWatch();state.lastDailyHrAt=0;state.lastSportHrAt=0;state.sportSample=null
    state.sportActive=false;state.sport=false;state.startingSport=false;state.sportFallback09=false;state.sportModeConfirmed=false;state.sportSessionToken=''

    const saved=uni.getStorageSync('sport_active_session')
    if(saved&&(saved.userId!==next.uid||saved.profileId!==next.pid||saved.firmwareMac!==next.mac)){
      for(const k of ['sport_active_session','sport_ui_state','live_sport_sample','vo2max_manual_override','live_steps','live_steps_date','live_calories','live_distance','live_hr','live_hr_ts','step_daily_history'])uni.removeStorageSync(k)
    }
    const identityChanged=ctx.uid!==next.uid || (state.mac && next.mac!==state.mac)
    epoch++;historyPlan.clear();cancelPending('CONTEXT_CHANGED');stepBuckets.clear();hrBuckets.clear();stepBase=null;sportBase=null
    invalidateStepCache()
    if(identityChanged&&state.deviceId)disconnectBle().catch(e=>reportError('ble.context.disconnect',e))
  }
  ctx=next
  setHistoryUser(ctx.uid);setQueryUser(ctx.uid);setSportUser(ctx.uid);setSportHistoryUser(ctx.uid);setErrorUser(ctx.uid)
  if (validCtx(ctx)) retryPendingSportRecords().catch(e=>reportError('sport.retry',e))
  if(changed&&state.ready&&validCtx(ctx))syncHistory().catch(e=>reportError('ble.sync',e))
}
export function initializeBle() {
  if(initialized)return
  initialized=true
  initializeAccountSession()
  for(const key of ['ble_last_failure_v4','ble_calibration_v2'])uni.removeStorageSync(key)
  refreshBleContext();retryOnBoot()
  setBleWriter(send);setBleConnectedChecker(()=>state.connected&&state.ready)
  uni.onBLECharacteristicValueChange(onValue)
  uni.onBLEConnectionStateChange(res=>{
    if(res.deviceId!==state.deviceId||res.connected)return
    flushLive().catch(e=>reportError('ble.flush',e));epoch++;cancelPending('DISCONNECTED')
    stopSportWatch();state.connected=false;state.ready=false;state.connecting=false;state.syncing=false;state.sport=false;state.sportActive=false;state.startingSport=false;state.sportFallback09=false;state.sportModeConfirmed=false
    if(poll){clearInterval(poll);poll=null}
    uni.setStorageSync('bleConnected',false);setSharedDeviceId('');publish();uni.$emit('ble-connection-lost',{})
    if(desired&&!reconnectTimer){const id=state.deviceId;reconnectTimer=setTimeout(()=>{reconnectTimer=null;if(desired)connectBle({deviceId:id,name:state.name},{allowNewBinding:false}).catch(e=>reportError('ble.reconnect',e))},4000)}
  })
  uni.$on('user-context-changed',refreshBleContext)
  uni.$on('user-logout',()=>{disconnectBle().catch(e=>reportError('ble.logout',e));ctx={uid:'anonymous',pid:'',mac:'',token:''}})
  uni.$on('force-stop-all-sync',()=>disconnectBle().catch(e=>reportError('ble.stop',e)))
  uni.$on('ble-need-kick',()=>{if(state.ready)send(frame(0x09,[1,1]),1,{background:true}).catch(e=>reportError('ble.realtime',e))})
  uni.$on('ble-force-stop-background-sync',()=>{paused=true})
  uni.$on('ble-resume-background-sync',()=>{if(state.startingSport||state.sportActive)return;paused=false;syncHistory().catch(e=>reportError('ble.sync',e))})
  uni.$on('sport-started',activateSportSession)
  uni.$on('sport-stopped',()=>{stopSportWatch();state.sport=false;state.sportActive=false;state.sportFallback09=false;state.sportSessionToken='';paused=false;flushLive().catch(e=>reportError('ble.flush',e));syncHistory().catch(e=>reportError('ble.sport.end',e))})
  const requests={
    'request-step-history-sync':[[0x51,0x52],false], 'request-hr-history-sync':[[0x54],false],
    'request-sleep-history-sync':[[0x53,0x6B],false], 'step-need-total-pull':[[0x51],false],
    'step-need-full-backfill':[[0x51,0x52],true], 'start-full-history-step-sync':[[0x51,0x52],true],
    'hr-need-full-backfill':[[0x54],true], 'start-full-history-hr-sync':[[0x54],true],
    'sleep-need-full-backfill':[[0x53,0x6B],true]
  }
  for(const [event,[commands,force]] of Object.entries(requests))uni.$on(event,()=>syncHistory({commands,force}).catch(e=>reportError('ble.sync',e)))
  uni.$on('flush-hr09',()=>flushLive().catch(e=>reportError('ble.flush',e)))
  uni.onAppHide(()=>{flushLive().catch(e=>reportError('ble.flush',e));flushSport().catch(e=>reportError('sport.flush',e))})
}
export async function ensureBluetooth() {
  initializeBle()
  try{return await api('openBluetoothAdapter',{mode:'central'})}catch(e){reportError('ble.adapter',e);throw e}
}
export async function scanDevices(handler) {
  await ensureBluetooth()
  uni.onBluetoothDeviceFound(handler)
  await api('startBluetoothDevicesDiscovery',{allowDuplicatesKey:false})
}
export function stopScan(handler) {
  if(handler)uni.offBluetoothDeviceFound(handler)
  uni.stopBluetoothDevicesDiscovery({fail:()=>{}})
}
export function send(buffer,retry=1,{background=false,sportSessionToken=null,beforeWrite=null,isCurrent=null}={}) {
  const a=new Uint8Array(buffer), mine=epoch, id=state.deviceId
  const task=async()=>{
    if(mine!==epoch||!state.connected||!id)throw new Error('BLE_NOT_CONNECTED')
    if(sportSessionToken!=null&&(!state.sportActive||state.sportSessionToken!==sportSessionToken||state.sportPaused))return false
    if(background&&(paused||state.sportActive||state.startingSport)){
      return false
    }
    // Stream switches must not interrupt an already-sent history page. Do not
    // wait for a page whose request is still behind this write in the queue.
    if(!HISTORY_COMMANDS.has(a[0]) && activePage?.requestSent) await activePage.done
    if(mine!==epoch||!state.connected)throw new Error('STALE_BLE_COMMAND')
    if(isCurrent&&!isCurrent())throw new Error('STALE_CONTROL_COMMAND')
    if(background&&(paused||state.sportActive||state.startingSport))return false
    if(activePage?.cmd===a[0])activePage.requestSent=true
    if(a[0]===0x19){state.sportCommand=a[1];state.sportCommandAt=Date.now();if(a[1]===4){state.sportActive=false;state.sport=false}if(a[1]===2)state.sportPaused=true;if(a[1]===3){state.sportPaused=false;state.sportResumedAt=Date.now();state.fallbackLast=stepBase?{steps:stepBase.steps,calories:Number(uni.getStorageSync('live_calories'))||0,distance:Number(uni.getStorageSync('live_distance'))||0,day:stepBase.day}:null;}if(a[1]===1){state.sportPrimaryStartSent=true;state.sportActive=false;state.sport=false;state.sportSample=null;state.sportPaused=false;sportBase=null;state.sportStartedAt=Date.now();state.last18At=0;state.sportMaxStepCounter=0}}
    if(a[0]===0x18)throw new Error('0x18_IS_NOTIFICATION_START_WITH_0x19')
    if(a.length!==16 || a.slice(0,15).reduce((n,v)=>n+v,0)%256!==a[15])throw new Error('INVALID_OUTGOING_CHECKSUM')

    if(beforeWrite)beforeWrite()
    for(let i=0;;i++){
      if(mine!==epoch)throw new Error('STALE_BLE_COMMAND')
      if(isCurrent&&!isCurrent())throw new Error('STALE_CONTROL_COMMAND')
      try{await api('writeBLECharacteristicValue',{deviceId:id,serviceId:SERVICE,characteristicId:TX,value:buffer});break}catch(e){if(i>=retry)throw e;await delay(150)}
    }
    await delay(100)
    return true
  }
  const p=writer.then(task);writer=p.catch(()=>{});return p
}
function control(cmd,buffer,timeout=7000) {
  if(controlWaiter)return Promise.reject(new Error('CONTROL_BUSY'))
  return new Promise((resolve,reject)=>{
    let timer
    const clear=()=>{clearTimeout(timer);clearTimeout(queueTimer)}
    const waiter={cmd,sent:false,resolve:a=>{clear();resolve(a)},reject:e=>{clear();reject(e)}}
    // Response time begins at the physical write. Queue waiting has a separate
    // deadline, and an expired queued command is never transmitted later.
    const fail=label=>{if(controlWaiter===waiter){controlWaiter=null;waiter.reject(Error(`${label}_${cmd.toString(16)}`))}}
    const queueTimer=setTimeout(()=>fail('CONTROL_QUEUE_TIMEOUT'),150000)
    controlWaiter=waiter
    send(buffer,1,{isCurrent:()=>controlWaiter===waiter,
      beforeWrite:()=>{clearTimeout(queueTimer);waiter.sent=true;timer=setTimeout(()=>fail('CONTROL_TIMEOUT'),timeout)}})
      .catch(e=>{if(controlWaiter===waiter){controlWaiter=null;waiter.reject(e)}})
  })
}
function activateSportSession(info={}) {
  state.sport=true;paused=true
  if(!state.sportSessionToken)state.sportSessionToken=nextOperationId('exercise')
  if(typeof info.isSportMode==='boolean')state.sportModeConfirmed=info.isSportMode
  else if(state.sportModeConfirmed==null||(!state.sportActive&&!state.startingSport))state.sportModeConfirmed=true
  // A later page event must not erase counters received immediately after ACK.
  if (!state.sportActive) {
    state.sportActive=true;state.sportTrackingAt=Date.now();state.lastSportHrAt=0;state.lastSportStepsAt=0;state.last18StepProgressAt=0

    state.lastSportCounter=0;state.fallbackSteps=0;state.fallbackCalories=0;state.fallbackDistance=0
    state.dailySessionSteps=0;state.dailySessionCalories=0;state.dailySessionDistance=0
    state.fallbackLast=stepBase?{steps:stepBase.steps,calories:Number(uni.getStorageSync('live_calories'))||0,distance:Number(uni.getStorageSync('live_distance'))||0,day:stepBase.day}:null
    startSportWatch()
  }
  setSessionSportMode(state.sportModeConfirmed===true)
}

export function setExercisePaused(value) {
  state.sportPaused=value===true
  if(!state.sportPaused){
    state.sportResumedAt=Date.now()
    state.fallbackLast=stepBase&&stepBase.day===dateKey(Date.now())&&Date.now()-(stepBase.at||0)<=5000?
      {steps:stepBase.steps,calories:stepBase.calories||0,distance:stepBase.distance||0,day:stepBase.day}:null
  }
}

// Daily realtime is a fallback transport during a workout, never a prerequisite
// for starting19/18. Ignore leftover09 packets until this transition is requested.
async function enableSportFallback(reason) {
  if(!state.ready||!state.connected||!state.sportActive||state.sportPaused)return false
  if(state.sportFallback09)return true
  if(sportFallbackTask)return sportFallbackTask
  const mine=epoch,token=state.sportSessionToken
  const task=(async()=>{
    state.sportFallback09=true;state.sportFallbackReason=reason;state.sportFallbackRequestedAt=Date.now()
    state.lastDailyHrAt=0
    // Use the last actual counter observed before this session when available.
    // With no baseline, the first09 establishes it instead of adding a day total.
    state.fallbackLast=state.sportDailyBaseline?{...state.sportDailyBaseline}:null

    try{
      const sent=await send(frame(0x09,[1,1]),1,{sportSessionToken:token})
      if(!sent)return false
      if(mine!==epoch||!state.sportActive||token!==state.sportSessionToken)return false

      publish();return true
    }catch(e){
      if(mine===epoch&&token===state.sportSessionToken)state.sportFallback09=false
      throw e
    }
  })()
  sportFallbackTask=task
  try{return await task}finally{if(sportFallbackTask===task)sportFallbackTask=null}
}

// Both exercise pages use this transaction. A zero counter is never a reason
// to restart the device session or fabricate steps.
export function startExerciseMode({sportCode=0,sportName='',cancelled=()=>false}={}) {
  if (sportStartTask) return Promise.reject(new Error('SPORT_START_BUSY'))
  if (!Number.isInteger(sportCode)||sportCode<0||sportCode>17) return Promise.reject(new Error('INVALID_SPORT_MODE'))
  if (!state.ready||!state.connected||!validCtx(ctx)) return Promise.reject(new Error('SPORT_CONTEXT_NOT_READY'))
  if (state.sportActive) return Promise.reject(new Error('SPORT_ALREADY_ACTIVE'))
  const mine=epoch,c=snapshot(),wasPaused=paused,id=nextOperationId('sport-start')
  state.sportSessionToken=id
  state.startingSport=true;state.sportPreparedAt=Date.now();paused=true
  state.sportModeConfirmed=false;state.sportFallback09=false;state.sportPrimaryStartSent=false
  state.sportResumedAt=0;state.sportPaused=false
  state.sportFallbackReason='';state.lastDailyHrAt=0;state.sportCode=sportCode
  state.sportDailyBaseline=stepBase&&stepBase.day===dateKey(Date.now())&&Date.now()-(stepBase.at||0)<=5000?
    {steps:stepBase.steps,calories:stepBase.calories||0,distance:stepBase.distance||0,day:stepBase.day}:null
  const assertActive=()=>{
    if(mine!==epoch||!sameCtx(c)||!state.ready||!state.connected||cancelled())throw new Error('SPORT_START_CANCELLED')
  }
  const task=(async()=>{

    // Drain complete packets before switching; do not discard a split response.
    if(activePage)await activePage.done
    await writer
    assertActive()
    await stopManualHrMeasure({onlyIfOwned:true})

    assertActive()
    // History draining may have delivered a newer idle09 counter. Capture it
    // immediately before disabling that stream, not before the drain began.
    state.sportDailyBaseline=stepBase&&stepBase.day===dateKey(Date.now())&&Date.now()-(stepBase.at||0)<=5000?
      {steps:stepBase.steps,calories:stepBase.calories||0,distance:stepBase.distance||0,day:stepBase.day,at:stepBase.at}:null

    // Suspend the idle daily stream so exercise really starts with19/18 alone.
    await send(frame(0x09,[0]))
    assertActive()
    const stopped=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{
        if(sportStopWaiter?.id!==id)return
        sportStopWaiter=null;reject(new Error('SPORT_RESET_ACK_TIMEOUT'))
      },3000)
      sportStopWaiter={id,resolve:a=>{clearTimeout(timer);resolve(a)},reject:e=>{clearTimeout(timer);reject(e)}}
    })
    try{await Promise.all([send(frame(0x19,[4])),stopped])}
    catch(e){
      if(e.message!=='SPORT_RESET_ACK_TIMEOUT')throw e
      assertActive();
    }
    await delay(500)
    assertActive()
    state.sportCode=sportCode
    const reply=await control(0x19,frame(0x19,[1,sportCode,0,0]),5000)
    assertActive()
    if(reply[1]!==1)throw new Error('SPORT_START_NOT_ACKNOWLEDGED')
    activateSportSession()

    return {ok:true,isSportMode:true,transport:'0x18',devStartTs:state.sportStartedAt,sportCode}
  })()
  sportStartTask=task.catch(async e=>{

    // A real device-mode rejection/timeout may still allow daily realtime.
    // Cancellation, logout, identity changes and disconnect must never start it.
    let mayFallback=true
    try{assertActive()}catch(abort){mayFallback=false;e=abort}
    if(mayFallback){
      state.sportStartedAt=Date.now();setSessionStartAt(state.sportStartedAt)
      state.last18At=0;state.lastSportHrAt=0;state.sportSample=null
      activateSportSession({isSportMode:false})
      try{
        if(await enableSportFallback(e.message||'primary-start-failed')){
          assertActive()
          return {ok:true,isSportMode:state.sportModeConfirmed===true,transport:state.sportModeConfirmed?'0x18':'0x09-fallback',reason:e.message,devStartTs:state.sportStartedAt,sportCode}
        }
      }catch(fallbackError){e=fallbackError}
    }
    if(mine===epoch){
      if(sportStopWaiter){const w=sportStopWaiter;sportStopWaiter=null;w.reject(e)}
      if(state.connected&&state.sportCommand===1)await send(frame(0x19,[4])).catch(()=>{})
      stopSportWatch();state.sport=false;state.sportActive=false;state.sportFallback09=false;paused=wasPaused
    }
    throw e
  }).finally(()=>{
    sportStartTask=null
    if(mine===epoch){state.startingSport=false;publish()}
  })
  return sportStartTask
}

export async function connectBle(device,{replaceBinding=false,allowNewBinding=true}={}) {
  initializeBle();if(state.connecting)throw new Error('BLE_CONNECTING')
  if(state.ready&&state.deviceId===device.deviceId)return getBleState()
  await disconnectBle();await ensureBluetooth();refreshBleContext()
  if(ctx.uid==='anonymous'||!ctx.token)throw new Error('请先登录')

  desired=true;state.connecting=true;state.deviceId=device.deviceId;state.name=device.name||'JCV8B';publish()
  const owner=ctx.uid,connectEpoch=epoch
  const assertConnecting=()=>{if(connectEpoch!==epoch||owner!==ctx.uid||state.deviceId!==device.deviceId){const e=Error('BLE_CONNECT_CANCELLED');e.noReport=true;throw e}}
  try{
    await api('createBLEConnection',{deviceId:state.deviceId,timeout:12000});assertConnecting();state.connected=true
    const services=await api('getBLEDeviceServices',{deviceId:state.deviceId})
    assertConnecting()
    if(!services.services.some(s=>s.uuid.toUpperCase()===SERVICE))throw new Error('未找到手环服务 FFF0')
    const chars=await api('getBLEDeviceCharacteristics',{deviceId:state.deviceId,serviceId:SERVICE})
    assertConnecting()
    const rx=chars.characteristics.find(c=>c.uuid.toUpperCase()===RX&&(c.properties.notify||c.properties.indicate))
    const tx=chars.characteristics.find(c=>c.uuid.toUpperCase()===TX&&(c.properties.write||c.properties.writeNoResponse))
    if(!rx||!tx)throw new Error('未找到 FFF6/FFF7 读写特征')

    const platform=String(uni.getSystemInfoSync().platform||'').toLowerCase()
    if(platform==='android'&&typeof uni.setBLEMTU==='function'){
      try{await api('setBLEMTU',{deviceId:state.deviceId,mtu:247})}catch(e){}
    }
    assertConnecting()
    notifyId=rx.uuid
    await api('notifyBLECharacteristicValueChange',{deviceId:state.deviceId,serviceId:SERVICE,characteristicId:notifyId,state:true})
    assertConnecting()

    const macPacket=await control(0x22,frame(0x22))
    assertConnecting()
    const mac=Array.from(macPacket.slice(1,7),b=>b.toString(16).padStart(2,'0')).join(':').toUpperCase()
    if(mac==='00:00:00:00:00:00'||owner!==ctx.uid)throw new Error('设备身份无效或账号已切换')
    const bound=await cloud('deviceBind',{action:'getBound',userId:ctx.uid,token:ctx.token})
    assertConnecting()
    const old=normalizeMac(bound.data?.firmwareMac)
    if(!allowNewBinding&&old!==mac)throw new Error('手环绑定已变化，请刷新账号状态后手动配对')
    if(old&&old!==mac&&!replaceBinding)throw new Error('账号已绑定其他手环，请确认更换后再连接')
    await cloud('deviceBind',{action:'bind',userId:ctx.uid,token:ctx.token,firmwareMac:mac,displayName:state.name,forceRebind:replaceBinding})
    assertConnecting()
    const u=uni.getStorageSync('userInfo')||{};u.boundDeviceMac=mac;uni.setStorageSync('userInfo',u)

    state.mac=mac;ctx.mac=mac;uni.setStorageSync('firmwareMac',mac)
    uni.setStorageSync(`ble_device_${ctx.uid}_${mac}`,{deviceId:state.deviceId,name:state.name})
    uni.setStorageSync('device_info_cache',{macAddress:mac,name:state.name})
    // Preserve existing 0x01 BCD format, but require the device acknowledgement.
    const clockPacket=clockFrame()
    await control(0x01,clockPacket)
    assertConnecting()

    state.ready=true;state.connecting=false;setSharedDeviceId(state.deviceId);uni.setStorageSync('bleConnected',true)
    await send(frame(0x09,[1,1]));await send(buildSetAutoMonitoring({intervalMin:1,dataType:1}));state.autoHrRequestedAt=Date.now();await send(frame(0x2B,[1]));await send(frame(0x13));await send(frame(0x27))
    const info=uni.getSystemInfoSync()
    const logContext=snapshot(),logEpoch=epoch
    cloud('connectionLog',{action:'logConnect',userId:ctx.uid,token:ctx.token,firmwareMac:mac,profileId:ctx.pid,platform:info.platform,deviceModel:info.model},{timeoutMs:10000}).then(log=>{
      if(logEpoch===epoch&&sameCtx(logContext))logId=log.data?.logId||''
      else if(log.data?.logId)cloud('connectionLog',{action:'logDisconnect',logId:log.data.logId,userId:logContext.uid,token:logContext.token},{timeoutMs:10000}).catch(e=>reportError('ble.log',e))
    }).catch(e=>reportError('ble.log',e))
    poll=setInterval(()=>{
      // Reconcile a remote phone's unbind as well as foreground refreshes.
      refreshAccountSession().catch(e=>reportError('ble.account.refresh',e)).then(()=>{
        if(!state.ready||!validCtx(ctx))return
        flushLive().catch(e=>reportError('ble.flush',e))
        if(!paused&&!state.sport)syncHistory().catch(e=>reportError('ble.sync',e))
      })
    },5*60000)
    publish();uni.$emit('ble-connected',{deviceId:state.deviceId,name:state.name,firmwareMac:mac});uni.$emit('user-context-changed')
    syncHistory().catch(e=>reportError('ble.sync',e));return getBleState()
  }catch(e){
    if(connectEpoch!==epoch)throw e
    desired=false;await disconnectBle();reportError('ble.connect',e);uni.$emit('ble-connect-failed',e);throw e
  }
}
export async function resumeBoundDevice() {
  initializeBle();refreshBleContext()
  if(!ctx.mac||!ctx.token||state.connected||state.connecting)return
  const cached=uni.getStorageSync(`ble_device_${ctx.uid}_${ctx.mac}`)
  if(cached?.deviceId)return connectBle(cached,{allowNewBinding:false})
}
export function disconnectBle() {
  if(disconnectTask)return disconnectTask
  try{checkpointLive()}catch(e){reportError('ble.live.checkpoint',e)}
  stopSportWatch();desired=false;epoch++;cancelPending('DISCONNECTED')
  if(reconnectTimer){clearTimeout(reconnectTimer);reconnectTimer=null}
  if(poll){clearInterval(poll);poll=null}
  const id=state.deviceId,c=snapshot(),oldLog=logId,mine=epoch;logId=''
  state.connected=false;state.ready=false;state.connecting=false;state.syncing=false;state.sport=false;state.sportActive=false;state.startingSport=false;state.sportSample=null;state.sportFallback09=false;state.sportModeConfirmed=false;state.deviceId='';state.mac='';paused=false
  stepBuckets.clear();hrBuckets.clear();stepBase=null;sportBase=null;receiver=new NotificationDecoder();if(endTimer){clearTimeout(endTimer);endTimer=null}
  setSharedDeviceId('');uni.setStorageSync('bleConnected',false);publish()
  // Close the physical link independently of optional cloud uploads/logging.
  disconnectTask=(async()=>{
    if(id)await api('closeBLEConnection',{deviceId:id}).catch(()=>{})
    if(mine===epoch&&!state.connected)writer=Promise.resolve()
  })().finally(()=>{disconnectTask=null})
  if(validCtx(c))liveQueues.get(liveQueueKey(c))?.flush().catch(e=>reportError('ble.flush',e))
  flushSport().catch(e=>reportError('sport.flush',e))
  if(oldLog)cloud('connectionLog',{action:'logDisconnect',logId:oldLog,userId:c.uid,token:c.token},{timeoutMs:10000}).catch(e=>reportError('ble.log',e))
  return disconnectTask
}
function addSteps(ts,n,source){if(n<=0)return;const minute=Math.floor(ts/60000)*60000;const key=`${minute}_${source}`;const b=stepBuckets.get(key)||{ts:minute,steps:0,source,firstStepTs:ts};b.steps+=n;b.firstStepTs=Math.min(b.firstStepTs||ts,ts);stepBuckets.set(key,b)}
function addHr(ts,hr,source){if(hr<1||hr>250)return;const minute=Math.floor(ts/60000)*60000;const b=hrBuckets.get(minute)||{ts:minute,samples:[]};b.samples.push({v:hr,sec:Math.floor(ts/1000)%60,src:source,decoderVersion:BLE_DECODER_VERSION});hrBuckets.set(minute,b)}
const liveQueueKey=c=>`ble_live_pending_v16_${c.uid}_${c.pid}_${c.mac}`
function checkpointLive() {
  const c=snapshot();if(!validCtx(c))return null
  const key=liveQueueKey(c)
  if(!liveQueues.has(key))liveQueues.set(key,createLiveUploadQueue({key,storage:uploadStorage,
    isCurrent:()=>sameCtx(c)&&!!uni.getStorageSync('authToken'),
    uploadSteps:records=>cloud('stepSync',{action:'syncRealtimeMinuteBatch',payload:{userId:c.uid,firmwareMac:c.mac,profileId:c.pid,records}}),
    uploadHr:docs=>cloud('fillHrMinuteFrom09',{userId:c.uid,firmwareMac:c.mac,profileId:c.pid,docs})}))
  const queue=liveQueues.get(key)
  queue.checkpoint([...stepBuckets.values()], [...hrBuckets.values()])
  const currentMinute=Math.floor(Date.now()/60000)*60000
  for(const [id,b]of stepBuckets)if(b.ts<currentMinute)stepBuckets.delete(id)
  for(const [id,b]of hrBuckets)if(b.ts<currentMinute)hrBuckets.delete(id)
  return queue
}
function checkpointHistory() {
  const upload=activeHistoryUpload,page=activePage
  if(!upload||!page||upload.cmd!==page.cmd||!page.records.length||page.hiddenCheckpointCount===page.records.length)return
  try{
    upload.queue.enqueue(page.records.slice()).catch(e=>reportError('ble.history.checkpoint',e))
    page.hiddenCheckpointCount=page.records.length
  }catch(e){reportError('ble.history.checkpoint',e)}
}
export function flushLive() {
  try{
    const queue=checkpointLive()
    if(!queue)return Promise.resolve()
    return queue.flush().then(()=>{
      invalidateStepCache();uni.$emit('hr-sync-done',{reason:'live-flush'});uni.$emit('step-data-refreshed',{reason:'live-flush'})
    })
  }catch(e){return Promise.reject(e)}
}
function dispatchPackets(packets) {
  for(const packet of packets) {
    if(packet.kind==='history') {
      if(activePage && packet.cmd===activePage.cmd) {activePage.records.push(packet.bytes);activePage.lastHistoryAt=Date.now();armHistoryPageIdle(activePage);

      }
    } else if(packet.kind==='auxiliary') {
      // Delimited unsolicited histories cannot acknowledge a control or be
      // uploaded under whichever main request currently owns the radio.
      continue
    } else if(packet.kind==='end') {
      // The supplied sleep protocol also documents 54 FF as the 53 end marker.
      if(activePage && (packet.cmd===activePage.cmd || (activePage.cmd===0x53&&packet.cmd===0x54))) {
        const p=activePage;activePage=null;p.records.terminal=true;p.resolve(p.records)
      }
    } else {
      const one=packet.bytes
      if(packet.cmd>=0x80) {
        const original=packet.cmd===0xA6?0x19:packet.cmd===0xA4?0x09:packet.cmd&0x7F
        const error=new Error('DEVICE_REJECTED_'+opcode(original))

        if(controlWaiter?.sent&&controlWaiter.cmd===original){const w=controlWaiter;controlWaiter=null;w.reject(error)}
        if(original===0x19&&sportStopWaiter){const w=sportStopWaiter;sportStopWaiter=null;w.reject(error)}
        if(activePage?.cmd===original){const p=activePage;activePage=null;p.reject(error)}
        continue
      }

      // A late stop/status reply has a mode byte before its date. It cannot
      // acknowledge a new start, whose date begins directly at byte2.
      if(packet.cmd===0x19&&state.sportCommand===1&&one[2]<=17){
        let statusLayout=false;try{deviceTime(one,3);statusLayout=true}catch(e){}
        if(statusLayout){continue}
      }
      if(controlWaiter?.sent && packet.cmd===controlWaiter.cmd) {const w=controlWaiter;controlWaiter=null;w.resolve(one)}
      handleControl(one)
    }
  }
}
function receiveFailure(e) {
  // A bad following packet must not discard already decoded complete records.
  if(e.decodedPackets?.length)dispatchPackets(e.decodedPackets)

  receiver=new NotificationDecoder()
  if(activePage){const p=activePage;activePage=null;p.reject(e)}
  reportError('ble.dispatch',e)
}
function onValue(res) {
  if(res.deviceId!==state.deviceId){return}
  if(String(res.characteristicId).toUpperCase()!==notifyId.toUpperCase()){return}
  const a=new Uint8Array(res.value);
  if(endTimer){clearTimeout(endTimer);endTimer=null}
  try {
    dispatchPackets(receiver.push(a));
    // 09 arrives every second while history is being read. It must not keep a
    // completed history page alive forever or prevent the mode02 request.
    // Wait for a continuation before treating a two-byte XX FF as terminal.
    // This also handles a transport split immediately after record ID's low FF byte.
    if(receiver.pending.length){endTimer=setTimeout(()=>{
      endTimer=null
      try{dispatchPackets(receiver.push(new Uint8Array(0),true))}catch(e){receiveFailure(e)}
    },350)}
  }catch(e){receiveFailure(e)}
}
function handleControl(a) {
  const cmd=a[0],now=Date.now()
  if(cmd===0x09){
    if(!state.ready)return
    const sample=parseRealtime(a),{steps,hr}=sample,cal=sample.calories,dist=sample.distance

    if(stepBase&&stepBase.day===dateKey(now)&&steps>=stepBase.steps)addSteps(now,steps-stepBase.steps,'0x09')
    stepBase={day:dateKey(now),steps,at:now,calories:cal,distance:dist}
    uni.setStorageSync('live_steps',steps);uni.setStorageSync('live_steps_date',dateKey(now));uni.setStorageSync('live_calories',cal);uni.setStorageSync('live_distance',dist)
    if (hr>0&&hr<=250) { state.lastDailyHr=hr;state.lastDailyHrAt=now }
    // Keep a fresh exercise HR while 09 reports no measurement; otherwise clear
    // an expired value rather than displaying cached temperature-era samples.
    if(now-(state.lastSportHrAt||0)>5000){uni.setStorageSync('live_hr',hr>0&&hr<=250?hr:0);uni.setStorageSync('live_hr_ts',now)}
    addHr(now,hr,'0x09');uni.$emit('ble-realtime',{source:'realtime-0x09',hr,steps,calories:cal,distance:dist,ts:now})
    if(state.sportActive&&!state.sportPaused&&state.sportFallback09){

      emitSportSample({hr,steps,calories:cal,distance:dist},'0x09',now)
    }
  }else if(cmd===0x19){
    const action=state.sportCommand
    if(action===4){

      if(sportStopWaiter){const w=sportStopWaiter;sportStopWaiter=null;w.resolve(a);}
      return
    }
    if(action===1){

      if(a[1]===1){
        state.sport=true;state.sportModeConfirmed=true
        let reported=0
        try{reported=deviceTime(a,2)}catch(e){}
        const trusted=reported>0&&Math.abs(reported-now)<=120000
        const t=trusted?reported:now

        state.sportStartedAt=t;setSessionStartAt(t);setSessionSportMode(true)
        if(state.startingSport)activateSportSession()
        uni.$emit('sport-start-ok',{devStartTs:t,reportedDeviceStartTs:reported,clockTrusted:trusted})
      }else {state.sportPrimaryStartSent=false;uni.$emit('sport-start-failed',{reason:'device_busy'})}
    }
    else if(action===5){let startTs=0;try{startTs=deviceTime(a,3)}catch(e){}uni.$emit('sport-status-ok',{status:a[1],mode:a[2],startTs})}
  }else if(cmd===0x18){
    if(a[1]===255){
      if(sportStopWaiter){const w=sportStopWaiter;sportStopWaiter=null;w.resolve(a);return}
      if(!state.sportActive){return}
      if(!state.sportModeConfirmed&&!state.sportPrimaryStartSent){return}
      stopSportWatch();state.sportActive=false;state.sport=false;flushLive().catch(e=>reportError('ble.flush',e));uni.$emit('sport-auto-stopped',{reason:a[2],source:'0x18'});return
    }
    if(a[1]===170&&a.length===16){uni.$emit('sport-inactive-warning',{level:a[2]});return}
    if(!state.sport||state.sportPaused||(!state.sportModeConfirmed&&!state.sportPrimaryStartSent)){return}
    const {hr,steps,calories,elapsed,distance}=parseSportRealtime(a)

    if(!state.sportModeConfirmed){state.sportModeConfirmed=true;setSessionSportMode(true);publish()}
    if(sportBase!==null&&steps>=sportBase)addSteps(now,steps-sportBase,'0x18')
    else if(sportBase===null&&elapsed<30)addSteps(now,steps,'0x18')
    state.last18At=now;state.sportMaxStepCounter=Math.max(state.sportMaxStepCounter||0,steps)

    sportBase=steps;addHr(now,hr,'0x18');if(hr>0&&hr<=250){uni.setStorageSync('live_hr',hr);uni.setStorageSync('live_hr_ts',now)}
    emitSportSample({hr,steps,calories,distance,elapsed},'0x18',now)
  }else if(cmd===0x2B){
    state.autoHrReadAt=now

  }else if(cmd===0x13||cmd===0x27){
    const partial=cmd===0x13?{batteryLevel:a[1],chargingState:a[2]}:{firmwareVersion:Array.from(a.slice(1,5),decodeBcd).join('.')}
    const cached=uni.getStorageSync('device_info_cache')||{};uni.setStorageSync('device_info_cache',{...cached,...partial})
    if(ctx.mac)cloud('deviceBind',{action:'updateInfo',userId:ctx.uid,token:ctx.token,firmwareMac:ctx.mac,profileId:ctx.pid,partial}).catch(e=>reportError('ble.info',e))
  }
  if((stepBuckets.size||hrBuckets.size)&&now-(state.lastFlush||0)>60000){state.lastFlush=now;flushLive().catch(e=>reportError('ble.flush',e))}
}
// Merge field by field: zero HR on 18 is missing, zero steps is a valid counter.
// 09 counters are daily totals: only positive increments DURING the session count.
function emitSportSample(raw,source,now) {
  if(!state.sportActive||state.sportPaused)return
  const s18=source==='0x18'
  let hr=0,steps=state.fallbackSteps||0,calories=state.fallbackCalories||0,distance=state.fallbackDistance||0
  if(s18) {
    if(raw.hr>0&&raw.hr<=250){state.lastSportHr=raw.hr;state.lastSportHrAt=now;hr=raw.hr}
    if(Number(raw.steps)>(state.lastSportCounter||0))state.last18StepProgressAt=now
    state.lastSportCounter=raw.steps
    steps=Math.max(steps,Number(raw.steps)||0)
    calories=Math.max(calories,Number(raw.calories)||0)
    distance=Math.max(distance,Number(raw.distance)||0)
    state.lastSportStepsAt=now
    state.fallbackSteps=steps;state.fallbackCalories=calories;state.fallbackDistance=distance
  } else {
    const prev=state.fallbackLast
    if(prev&&prev.day===dateKey(now)) {
      for(const [key,field,out] of [['steps','dailySessionSteps','fallbackSteps'],['calories','dailySessionCalories','fallbackCalories'],['distance','dailySessionDistance','fallbackDistance']]) {
        state[field]=(state[field]||0)+Math.max(0,raw[key]-prev[key])
        state[out]=Math.max(state[out]||0,state[field])
      }
    }
    state.fallbackLast={...raw,day:dateKey(now)}
    steps=state.fallbackSteps||0;calories=state.fallbackCalories||0;distance=state.fallbackDistance||0
    if(now-(state.lastSportHrAt||0)>5000&&raw.hr>0&&raw.hr<=250)hr=raw.hr
  }
  if(!hr&&now-(state.lastSportHrAt||0)<=5000)hr=state.lastSportHr||0
  if(!hr&&state.sportFallback09&&state.lastDailyHrAt>=state.sportFallbackRequestedAt&&now-state.lastDailyHrAt<5000)hr=state.lastDailyHr||0
  const hrSource=hr?(now-(state.lastSportHrAt||0)<=5000?'0x18':'0x09'):''
  const stepsSource=(state.dailySessionSteps||0)>(state.lastSportCounter||0)?'0x09':now-(state.lastSportStepsAt||0)<=5000?'0x18':'0x09'
  // Avoid duplicate stats every time 09 arrives while a valid 18 frame is fresh.
  if(!s18&&hrSource!=='0x09'&&stepsSource!=='0x09')return
  const elapsed=s18?raw.elapsed:Math.max(0,Math.floor((now-(state.sportStartedAt||now))/1000))
  const sourceName=hrSource==='0x09'||stepsSource==='0x09'?'0x09-fallback':'0x18'
  const sample={hr,steps,calories,distance,elapsed,source:sourceName,hrSource,stepsSource}
  pushSport(sample)
  uni.setStorageSync('live_sport_sample',{...sample,ts:now,mac:ctx.mac,profileId:ctx.pid})
  const event={source:sourceName==='0x18'?'sport':'sport-fallback',hr,sportSteps:steps,sportCalories:calories,sportDistance:distance,sportElapsed:elapsed,hrSource,stepsSource,isSportMode:state.sportModeConfirmed===true,ts:now,sessionStartedAt:state.sportStartedAt}
  state.sportSample=event
  uni.$emit('ble-realtime',event)
}
function armHistoryPageIdle(p) {
  if(p.idleTimer)clearTimeout(p.idleTimer)
  // This firmware sends 50 BLE bundles (350 records for 52), without XX FF
  // between full pages. Only an aligned complete page can request mode 02.
  p.idleTimer=setTimeout(()=>{
    if(activePage!==p)return
    if(receiver.pending.length){armHistoryPageIdle(p);return}
    if(p.cmd===0x51||p.records.length<50)return
    activePage=null;p.records.terminal=false

    p.resolve(p.records)
  },1500)
}
function readPage(cmd,mode,startTs=0) {
  const promise = new Promise((resolve,reject)=>{
    const timer=setInterval(()=>{
      if(activePage?.cmd!==cmd)return
      const now=Date.now(),expired=now-activePage.startedAt>=120000
      if(expired||now-(activePage.lastHistoryAt||activePage.startedAt)>=20000){
        const p=activePage;activePage=null;receiver=new NotificationDecoder()
        p.reject(new Error(`${expired?'HISTORY_PAGE_DEADLINE':'HISTORY_TIMEOUT'}_${cmd.toString(16)}`))
      }
    },1000)
    activePage={cmd,startedAt:Date.now(),records:[],resolve:r=>{clearInterval(timer);clearTimeout(pageState.idleTimer);resolve(r)},reject:e=>{clearInterval(timer);clearTimeout(pageState.idleTimer);e.partialRecords=pageState.records;reject(e)}}
    const pageState=activePage
    let payload=[mode,0,0,0,0,0,0,0,0,0]
    if(mode===0&&startTs>0){const a=new Uint8Array(clockFrame(startTs));payload=[mode,0,0,...a.slice(1,7),0]}
    if(cmd===0x5C)payload[9]=1

    send(frame(cmd,payload)).catch(e=>{if(activePage===pageState){const p=activePage;activePage=null;p.reject(e)}})
  })
  if(activePage?.cmd===cmd)activePage.done=promise.then(()=>{},()=>{})
  return promise
}
async function saveHistory(cmd,packets,c,audit={rejected:0}) {
  const rows=[],acceptedPackets=[]
  for(const a of packets){
    try{const r=parseHistory(cmd,a,{sportMetsRequested:cmd===0x5C});if(r.startTs&&(r.startTs<Date.UTC(2020,0,1)||r.startTs>Date.now()+86400000)||r.dateKey&&(r.dateKey<'2020-01-01'||r.dateKey>dateKey(Date.now()+86400000))){audit.rejected++;continue}rows.push(r);acceptedPackets.push(a)}catch(e){reportError('ble.history.invalid',e,{cmd,hex:Array.from(a).map(v=>v.toString(16).padStart(2,'0')).join(' ')});throw e}
  }

    if(!rows.length)return 0
  if(cmd===0x51)await cloud('stepSync',{action:'syncDailyTotalBatch',payload:{userId:c.uid,firmwareMac:c.mac,profileId:c.pid,records:rows.map(r=>({...r,exerciseMinutes:Math.round(r.exerciseSec/60)}))}})
  else if(cmd===0x52)await syncStepSegments(rows)
  else if(cmd===0x53||cmd===0x6B)await syncSleep(rows)
  else if(cmd===0x54){
    let aggregated=true
    const docs=rows.map((r,index)=>({deviceTimeHex:Array.from(acceptedPackets[index].slice(3,9),b=>b.toString(16).padStart(2,'0')).join(' '),decoderVersion:BLE_DECODER_VERSION,receivedAt:Date.now(),userId:c.uid,firmwareMac:c.mac,profileId:c.pid,ts:r.startTs,dateKey:dateKey(r.startTs),dataId:r.id,arrayDynamicHR:r.hrs,intervalSec:5,source:'0x54'}))
    // Firmware pages can exceed the cloud function's 100-record input limit.
    for(let i=0;i<docs.length;i+=50){
      for(let attempt=0;;attempt++){
        try{
          const r=await cloud('hrRaw54Sync',{docs:docs.slice(i,i+50),query:{userId:c.uid,firmwareMac:c.mac,profileId:c.pid},aggregateMinutes:true})
          if(r.errors||r.skippedTs)throw new Error('HR_RAW_PARTIAL_WRITE')
          if(r.minutesAggregated!==true)aggregated=false
          break
        }catch(e){
          if(attempt>=2||!sameCtx(c)||!/network|网络|timeout|超时|request:fail|ERR_|CONCURRENT_WRITE_RETRY/i.test(e.message||e.errMsg||''))throw e

          await delay(300*(attempt+1))
        }
      }
    }
    const lo=Math.min(...rows.map(r=>r.startTs)),hi=Math.max(...rows.map(r=>r.startTs))+75000
    // Capture ALL raw device pages first. A slow minute-aggregation cloud
    // function must never prevent mode02 or starve older sleep/HR records.
    if(!aggregated&&audit.hrRanges)audit.hrRanges.push({startTs:lo,endTs:hi})

  }else if(cmd===0x5C){const r=await syncSportHistoryPage(rows);if(r.code!==0||r.failed)throw new Error(r.msg||'SPORT_HISTORY_PARTIAL_WRITE')}

  invalidateStepCache();return rows.length
}
export function syncHistory({force=false,commands=null}={}) {
  if(!validCtx(ctx))return Promise.resolve()
  historyPlan.request(commands===null?HISTORY_JOBS.map(job=>job[1]):commands,force)
  if(syncTask)return syncTask
  if(!state.ready||paused||state.sport||state.startingSport)return Promise.resolve()
  const plan=historyPlan,planned=plan.take()
  if(!planned.size)return Promise.resolve()
  const jobs=HISTORY_JOBS.filter(job=>planned.has(job[1]))
  const mine=epoch,c=snapshot();state.syncing=true;publish()
  const task=(async()=>{
    const hrRanges=[],cloudCursors=new Map()
    if(jobs.some(([,cmd])=>!planned.get(cmd)&&!Number(uni.getStorageSync(`ble_cursor_v6_${c.uid}_${c.pid}_${c.mac}_${cmd}`)))){
      try{
        const saved=await cloud('getHistoryCursors',{userId:c.uid,profileId:c.pid,firmwareMac:c.mac})
        if(mine===epoch&&sameCtx(c))for(const row of Array.isArray(saved.data)?saved.data:[]){
          const cmd=Number(row.source),ts=Number(row.lastTs)
          if(HISTORY_COMMANDS.has(cmd)&&Number.isSafeInteger(ts)&&ts>0&&ts<=Date.now()+86400000)cloudCursors.set(cmd,ts)
        }
      }catch(e){if(isCloudAuthError(e))throw e;reportError('ble.history.cursor',e)}
    }
    for(let i=0;i<jobs.length;i++){
      if(mine!==epoch||paused||state.sport||!state.ready)break
      const [name,cmd]=jobs[i];const cursorKey=`ble_cursor_v6_${c.uid}_${c.pid}_${c.mac}_${cmd}`
      const cursor=planned.get(cmd)?0:Math.max(Number(uni.getStorageSync(cursorKey))||0,cloudCursors.get(cmd)||0);let newest=cursor
      const audit={rejected:0,hrRanges};let total=0,reason='done',endFlag=false;const begin=Date.now(),seen=new Set(),receivedIds=new Set()
      let uploads=null
      uni.$emit('sync-progress',{current:i,total:jobs.length,name})
      try{
        uploads=createHistoryUploadQueue({key:`ble_pending_v13_${c.uid}_${c.pid}_${c.mac}_${cmd}`,storage:uploadStorage,
          isCurrent:()=>mine===epoch&&sameCtx(c),
          upload:async packets=>{
            const count=await saveHistory(cmd,packets,c,audit);total+=count
            uni.$emit(cmd===0x51?'step-total-sync-done':cmd===0x52?'step-full-history-sync-done':cmd===0x54?'hr-sync-done':cmd===0x53||cmd===0x6B?'sleep-sync-done':'sport-history-sync-done',{total,reason:'page-uploaded'})
            return count
          }})
        activeHistoryUpload={cmd,queue:uploads}
        for(let pass=0;pass<2;pass++){
          seen.clear()
        for(let page=0;page<500;page++){
          if(mine!==epoch||paused||state.sport)throw new Error('SYNC_INTERRUPTED')
          await uploads.capacity()
          if(mine!==epoch||paused||state.sport||!sameCtx(c))throw new Error('SYNC_INTERRUPTED')
          const packets=await readPage(cmd,page===0?0:2,page===0&&cursor&&pass===0?cursor-86400000:0)
          if(mine!==epoch||!sameCtx(c))throw new Error('CONTEXT_CHANGED')
          if(!packets.length)break
          const fingerprint=packets.map(a=>Array.from(a).join(',')).join('|')
          if(seen.has(fingerprint))throw new Error('DEVICE_REPEATED_PAGE')
          seen.add(fingerprint);uploads.enqueue(packets)
          for(const a of packets)receivedIds.add(parseHistory(cmd,a).id)
          if(cmd!==0x51)for(const a of packets)newest=Math.max(newest,parseHistory(cmd,a).startTs)
          // Sleep 53 and6B may have different record IDs. A short nonempty
          // response alone does not prove there is no next device page.
          if(cmd===0x51){break}
          if(page===499)throw new Error('HISTORY_PAGE_LIMIT')
          await delay(150)
        }
          const ids=[...receivedIds].sort((a,b)=>a-b),missing=[]
          if([0x54,0x53,0x6B].includes(cmd)&&ids.length)for(let id=ids[0];id<=ids[ids.length-1];id++)if(!receivedIds.has(id))missing.push(id)
          if(!missing.length||pass===1)break

        }
        await uploads.drain()
        if(mine!==epoch||!sameCtx(c))throw new Error('CONTEXT_CHANGED')
        endFlag=true;if(audit.rejected)reason='HISTORY_UNTRUSTED_TIMESTAMPS_'+audit.rejected
        if([0x54,0x53,0x6B].includes(cmd)&&receivedIds.size){
          const ids=[...receivedIds].sort((a,b)=>a-b),missing=[]
          for(let id=ids[0];id<=ids[ids.length-1];id++)if(!receivedIds.has(id))missing.push(id)
          if(missing.length){reason='HISTORY_MISSING_IDS_'+missing.length;}
        }
        if (reason==='done' && newest && cmd!==0x51) uni.setStorageSync(cursorKey,newest)
        uni.$emit(cmd===0x54?'hr-sync-done':cmd===0x52?'step-full-history-sync-done':cmd===0x51?'step-total-sync-done':cmd===0x5C?'sport-history-sync-done':'sleep-sync-done',{total,reason:cmd===0x54?'full-history-done':'done'})
      }catch(e){
        reason=e.message
        if(e.partialRecords?.length&&mine===epoch&&sameCtx(c)){
          try{if(uploads){uploads.enqueue(e.partialRecords);await uploads.drain()}else total+=await saveHistory(cmd,e.partialRecords,c,audit);}
          catch(uploadError){reason+='; PARTIAL_UPLOAD_FAILED: '+uploadError.message}
        }
        if(uploads)try{await uploads.drain()}catch(uploadError){if(!reason.includes(uploadError.message))reason+='; UPLOAD_FAILED: '+uploadError.message}
        reportError('ble.history',e,{cmd,total});if(isCloudAuthError(e)){plan.clear();break}if(mine!==epoch||paused)break
      }finally{
        if(activeHistoryUpload?.queue===uploads)activeHistoryUpload=null
      }

      cloud('syncLogWrite',{userId:c.uid,firmwareMac:c.mac,profileId:c.pid,taskName:name,startTime:begin,endTime:Date.now(),status:reason==='done'?'success':'partial',recordsCount:total,endFlag,errorMessage:reason==='done'?'':reason,source:opcode(cmd),lastTs:newest},{timeoutMs:10000}).catch(e=>reportError('ble.sync.log',e))
      // A command failure must not starve the remaining independent histories.
      // The failed command keeps its cursor and will retry on the next sync.
    }
    for(const range of hrRanges){
      if(mine!==epoch||!sameCtx(c)||paused||state.sport)break
      try{await repairHrMinutes(c,range.startTs,range.endTs);uni.$emit('hr-sync-done',{reason:'history-minutes-aggregated'})}
      catch(e){reportError('hr.aggregate',e)}
    }

  })().finally(()=>{
    plan.finish()
    if(syncTask!==task)return
    if(state.ready&&!state.sport&&!state.startingSport&&!paused)send(frame(0x09,[1,1]),1,{background:true}).catch(e=>reportError('ble.realtime',e))
    syncTask=null;state.syncing=false;publish();uni.$emit('sync-progress',{current:0,total:0,name:''})
    if(historyPlan.pending&&state.ready&&!paused&&!state.sport&&!state.startingSport&&validCtx(ctx))syncHistory({commands:[]}).catch(e=>reportError('ble.sync',e))
  })
  syncTask=task
  return task
}

export async function rebuildCloudHr() {
  const c=snapshot();if(!validCtx(c))throw new Error('请先登录并选择佩戴者档案')
  return repairHrMinutes(c,Date.now()-14*86400000,Date.now())
}

function stopSportWatch(){if(sportWatch){clearInterval(sportWatch);sportWatch=null}}
function startSportWatch(){
  stopSportWatch();let lastStatusCheck=0,checkedZero=false
  sportWatch=setInterval(()=>{
    if(!state.ready||!state.sportActive||state.sportPaused)return
    const now=Date.now(),start=Math.max(state.sportTrackingAt||state.sportStartedAt||now,state.sportResumedAt||0)
    const reference=Math.max(state.last18At||0,start)
    if(now-start<SPORT_PRIMARY_GRACE_MS)return
    const countersEmpty=!(state.sportMaxStepCounter||state.dailySessionSteps)
    const hrMissing=now-Math.max(state.lastSportHrAt||0,start)>=SPORT_PRIMARY_GRACE_MS
    const transportMissing=now-reference>=SPORT_PRIMARY_GRACE_MS
    const stepStallMs=now-Math.max(state.last18StepProgressAt||0,start)
    const stepProbe=[0,9,12,13,15].includes(state.sportCode)&&stepStallMs>=SPORT_ZERO_STEP_GRACE_MS
    const reason=transportMissing?'18-stream-missing':hrMissing?'18-heart-rate-missing':stepProbe?(state.lastSportCounter>0?'18-step-counter-stalled':'18-step-counter-zero'):''
    if(reason&&!state.sportFallback09)enableSportFallback(reason).catch(e=>reportError('ble.sport.fallback',e))
    if(now-lastStatusCheck<15000)return
    lastStatusCheck=now

    const zeroCheck=countersEmpty&&!checkedZero&&now-state.sportStartedAt>=20000
    if(zeroCheck){checkedZero=true;}
    if(state.sportModeConfirmed&&(transportMissing||zeroCheck))send(frame(0x19,[5])).catch(e=>reportError('ble.sport.status',e))
  },1000)
}