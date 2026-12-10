import { callCloud } from './cloudCall.js'
// Speech is optional UI work; neither synthesis nor playback owns a BLE lock.
const CACHE_KEY = 'tts_audio_cache_v1';
const CACHE_MAX = 80;

let _currentAudio = null;
let _speakChain = Promise.resolve();
let _generation = 0;
const _jobs = new Set();

function loadCache() {
  try { return uni.getStorageSync(CACHE_KEY) || {}; } catch (e) { return {}; }
}
function saveCache(cache) {
  try {
    const keys = Object.keys(cache);
    if (keys.length > CACHE_MAX) {
      keys.sort((a, b) => (cache[a].ts || 0) - (cache[b].ts || 0));
      const drop = keys.slice(0, keys.length - CACHE_MAX);
      for (const k of drop) delete cache[k];
    }
    uni.setStorageSync(CACHE_KEY, cache);
  } catch (e) {}
}
function hashKey(text, voice) {
  let h = 0;
  const s = (voice || '') + '|' + text;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return 'k_' + Math.abs(h);
}

export function stopVoice() {
  _generation++;
  for (const job of _jobs) job.cancel();
  _jobs.clear();
  if (_currentAudio) _currentAudio.finish(false);
  _speakChain = Promise.resolve();
}

function playUrl(url, generation) {
  return new Promise((resolve) => {
    if(generation!==_generation)return resolve(false);
    if(_currentAudio)_currentAudio.finish(false);
    let ctx,done=false,timer;
    const audio={finish(ok){
      if(done)return;
      done=true;clearTimeout(timer);
      if(_currentAudio===audio)_currentAudio=null;
      try{ctx?.stop();}catch(e){}
      try{ctx?.destroy();}catch(e){}
      resolve(ok);
    }};
    try {
      ctx=uni.createInnerAudioContext();
      ctx.src=url;ctx.autoplay=false;ctx.obeyMuteSwitch=false;
      uni.setInnerAudioOption?.({obeyMuteSwitch:false,mixWithOther:true,fail:()=>{}});
      ctx.onEnded(()=>audio.finish(true));
      ctx.onError(()=>audio.finish(false));
      ctx.onStop?.(()=>audio.finish(false));
      _currentAudio=audio;
      timer=setTimeout(()=>audio.finish(false),60000);
      ctx.play();
    }catch(e){audio.finish(false);}
  });
}

async function synthesize(text, voice) {
  const res = await callCloud('aliyunTTS', {text,voice}, {timeoutMs:12000});
  const r = (res && res.result) || {};
  if (r.code !== 0) throw new Error(r.msg || 'tts failed');
  if (!r.url) throw new Error('tts no url');
  return { url: r.url, fileID: r.fileID };
}

export function speak(text, opts = {}) {
  if (!text) return Promise.resolve(false);
  if (_jobs.size >= 20) return Promise.resolve(false);
  const voice = opts.voice || 'xiaoyun';
  const generation=_generation;
  let cancel;
  const cancelled=new Promise(resolve=>{cancel=()=>resolve(false);});
  const job={cancel};_jobs.add(job);
  const run=async()=>{
    if(generation!==_generation)return false;
    const key = hashKey(text, voice);
    const cache = loadCache();
    const hit = cache[key];

    if (hit && hit.url && (Date.now() - hit.ts) < 50 * 60 * 1000) {
      const ok = await playUrl(hit.url,generation);
      if (ok) return true;
      if(generation!==_generation)return false;
      delete cache[key];
      saveCache(cache);
    }

    try {
      const { url, fileID } = await synthesize(text, voice);
      if(generation!==_generation)return false;
      cache[key] = { url, fileID, ts: Date.now() };
      saveCache(cache);
      return await playUrl(url,generation);
    } catch (e) {
      if(generation!==_generation)return false;
      console.error('[Voice] synth failed', e);
      // TTS 云函数失败时，至少显示文字，避免用户完全无反馈
      try {
        uni.showToast({ title: text, icon: 'none', duration: 1800 });
      } catch (_) {}
      return false;
    }
  };
  const result=_speakChain.then(()=>Promise.race([run(),cancelled])).catch(()=>false).finally(()=>_jobs.delete(job));
  _speakChain=result;
  return result;
}

export function clearVoiceCache() {
  try { uni.removeStorageSync(CACHE_KEY); } catch (e) {}
}