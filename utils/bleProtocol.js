export const BLE_DECODER_VERSION = 'AIM-20261127-RELIABILITY-v16'
// Main streams plus framing for captured auxiliary tails. Device time is UTC+8.
export const SERVICE = '0000FFF0-0000-1000-8000-00805F9B34FB'
export const TX = '0000FFF6-0000-1000-8000-00805F9B34FB'
export const RX = '0000FFF7-0000-1000-8000-00805F9B34FB'
export const FRAME_LENGTH = { 0x51: 27, 0x52: 25, 0x53: 130, 0x54: 24, 0x6B: 130, 0x5C: 26 }
// Captured Nov26 history notifications. These are records without a control
// checksum, including unsolicited tails from a previous reader. Delimit them
// without starting another read or assigning them to the active main stream.
export const AUX_HISTORY_LENGTH = { 0x56: 15, 0x62: 11, 0x63: 123, 0x66: 10 }
const END_ONLY = new Set([0x55, 0x65])
const historyLength = cmd => FRAME_LENGTH[cmd] || AUX_HISTORY_LENGTH[cmd]
const knownControl = cmd => [0x01,0x13,0x14,0x19,0x22,0x27,0x28,0x2A,0x2B].includes(cmd)||cmd>=0x80
export const bcd = n => ((Math.floor(n / 10) << 4) | n % 10)
export const decodeBcd = n => {
  if (!Number.isInteger(n) || n < 0 || n > 255 || (n & 15) > 9 || (n >> 4) > 9) throw new Error('INVALID_BCD')
  return (n >> 4) * 10 + (n & 15)
}
export function deviceTime(bytes, offset, dateOnly = false) {
  const a = Array.from(bytes.slice(offset, offset + (dateOnly ? 3 : 6)), decodeBcd)
  const [yy, mo, dd, hh = 0, mm = 0, ss = 0] = a
  if (a.length !== (dateOnly ? 3 : 6) || mo < 1 || mo > 12 || dd < 1 || dd > 31 || hh > 23 || mm > 59 || ss > 59) throw new Error('INVALID_DEVICE_TIME')
  const utc = Date.UTC(2000 + yy, mo - 1, dd, hh, mm, ss)
  const check = new Date(utc)
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== dd) throw new Error('INVALID_DEVICE_DATE')
  return utc - 8 * 3600000
}
export function dateKey(ts) {
  const d = new Date(ts + 8 * 3600000)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2,'0')}-${String(d.getUTCDate()).padStart(2,'0')}`
}
export function frame(cmd, payload = []) {
  const a = new Uint8Array(16); a[0] = cmd; a.set(payload.slice(0, 14), 1)
  a[15] = a.slice(0, 15).reduce((s, v) => s + v, 0) & 255
  return a.buffer
}
export function clockFrame(now = Date.now()) {
  const d = new Date(now + 8 * 3600000)
  return frame(0x01, [d.getUTCFullYear() % 100,d.getUTCMonth()+1,d.getUTCDate(),d.getUTCHours(),d.getUTCMinutes(),d.getUTCSeconds()].map(bcd))
}
export const uint16 = (a, i) => new DataView(a.buffer, a.byteOffset, a.byteLength).getUint16(i, true)
export const uint32 = (a, i) => new DataView(a.buffer, a.byteOffset, a.byteLength).getUint32(i, true)
export const float32 = (a, i) => new DataView(a.buffer, a.byteOffset, a.byteLength).getFloat32(i, true)
const sum8 = a => a.reduce((sum, value) => sum + value, 0) & 255
export function parseRealtime(a) {
  if (a[0] !== 0x09 || ![31,32].includes(a.length)) throw new Error('INVALID_REALTIME_LENGTH')
  return { steps:uint32(a,1), calories:uint32(a,5)/100, distance:uint32(a,9)/100,
    hr:a[21], temperature:uint16(a,22)/10, spo2:a[24] }
}
export function parseSportRealtime(a) {
  if (a[0] !== 0x18 || ![20,21].includes(a.length) || a[1] === 255) throw new Error('INVALID_SPORT_DATA_LENGTH')
  if (a.length === 20 && sum8(a.slice(0,19)) !== a[19]) throw new Error('INVALID_SPORT_DATA_CHECKSUM')
  if (a.length === 21 && !a.slice(18,21).every(v=>v===0)) throw new Error('INVALID_SPORT_DATA_PADDING')
  const calories=float32(a,6),distance=float32(a,14)
  if (!Number.isFinite(calories) || !Number.isFinite(distance) || calories<0 || distance<0) throw new Error('INVALID_SPORT_FRAME')
  return {hr:a[1],steps:uint32(a,2),calories,elapsed:uint32(a,10),distance,
    variant:a.length===21?'documented-21-no-crc':'device-20-sum8'}
}
export function parseHistory(cmd, a, options = {}) {
  if (a.length !== FRAME_LENGTH[cmd] && !(cmd === 0x5C && [25,30].includes(a.length)) && !(cmd === 0x6B && a.length === 131)) throw new Error('INVALID_HISTORY_LENGTH')
  if (cmd === 0x6B && a.length === 131 && sum8(a.slice(0,130)) !== a[130]) throw new Error('INVALID_SLEEP_DETAIL_CHECKSUM')
  if (cmd === 0x51) return { id:a[1], dateKey:dateKey(deviceTime(a,2,true)), deviceDateHex:toHex(a.slice(2,5)),decoderVersion:BLE_DECODER_VERSION,steps:uint32(a,5), exerciseSec:uint32(a,9), distanceKm:uint32(a,13)/100, caloriesKcal:uint32(a,17)/100 }
  const startTs = deviceTime(a,3)
  const id = uint16(a,1)
  const base = { startTs, dataId1:a[1], dataId2:a[2], id,deviceTimeHex:toHex(a.slice(3,9)),decoderVersion:BLE_DECODER_VERSION }
  if (cmd === 0x52) return { ...base, minutes:Array.from(a.slice(15,25)), block_total_steps:uint16(a,9), block_calories_kcal:uint16(a,11)/100, block_distance_km:uint16(a,13)/100 }
  if (cmd === 0x54) return { ...base, hrs:Array.from(a.slice(9,24)) }
  if (cmd === 0x53 || cmd === 0x6B) {
    if (a[9] > 120) throw new Error('INVALID_SLEEP_LENGTH')
    const sleepBase={...base,protocolCmd:cmd,validLength:a[9],rawFrameHex:toHex(a),recordBytes:a.length,
      checksumMode:cmd===0x6B&&a.length===131?'sum8-verified':'none',
      checksumByte:cmd===0x6B&&a.length===131?a[130]:null}
    if (cmd === 0x53) return { ...sleepBase, source:'history', qualities:Array.from(a.slice(10,10+a[9])) }
    const unpack = values => Array.from(values).flatMap(v => [v >> 4,v & 15]).slice(0,a[9])
    return { ...sleepBase, source:'detail', sleepLevels:unpack(a.slice(10,70)), activityData:unpack(a.slice(70,130)) }
  }
  return { ...base, recordTs:startTs, exerciseType:a[9], hr:a[10], durationSec:uint16(a,11), steps:uint16(a,13), speedMin:a[15], speedSec:a[16], calories:float32(a,17), distance:float32(a,21),
    mets:options.sportMetsRequested===true&&a.length===26?a[25]/10:null,
    metsEvidence:options.sportMetsRequested===true&&a.length===26?'request-DD=1':'unconfirmed',
    firmwareTail:a.length===26?a[25]:null,
    recordBytes:a.length,opaqueTailHex:a.length===30?toHex(a.slice(25)):null,rawFrameHex:toHex(a) }
}

// Keep the documented25 and observed26/30-byte history variants separate.
// Nov20 DD=1 returns five30-byte records. Bytes25..29 have no confirmed
// definition; do not reinterpret them as MET or discard them as a control.
function historyFrameLength(cmd, a, settle) {
  if (AUX_HISTORY_LENGTH[cmd]) return AUX_HISTORY_LENGTH[cmd]
  if (cmd === 0x6B) {
    // The Nov20 device sends exactly130 bytes (10 header +60 stages +60
    // activities). A firmware variant can append a separate sum8 byte.
    // Wait at byte130 until the next header or the fragment grace establishes
    // the boundary; byte129 ALWAYS remains the last two activity minutes.
    if(a.length<130)return 130
    if(a.length>131&&validBoundary(a.slice(131))&&sum8(a.slice(0,130))===a[130])return 131
    if(a.length>130&&validBoundary(a.slice(130)))return 130
    if(a.length>131&&validBoundary(a.slice(131)))return 131
    if(settle&&a.length===130)return 130
    if(settle&&a.length===131)return 131
    if(settle&&a.length>131&&a.slice(131).every(v=>v===0))return 131
    return 0
  }
  if (cmd !== 0x5C) return FRAME_LENGTH[cmd]
  // A following history header is stronger evidence than an incidental09 byte
  // inside its BCD date. Preserve the already observed26-byte variant first.
  for(const size of [26,25,30])if(a.length>size&&historyLength(a[size])&&validBoundary(a.slice(size)))return size
  for(const size of [26,25,30])if(a.length>size&&validBoundary(a.slice(size)))return size
  return settle&&[25,26,30].includes(a.length)?a.length:0
}
export function notificationFrameLength(a, settle = false) {
  if(!a.length)return 0
  // The actual JCV8B sends 32 bytes, including a nonzero last byte (0x30).
  // A documented 31-byte variant is accepted only at a verified next boundary
  // or after the fragment grace period. Never discard an arbitrary extra byte.
  if(a[0]===0x09)return (a.length===31&&settle)||validBoundary(a.slice(31))?31:32
  if(a[0]!==0x18)return 16
  if(a.length<2)return 20
  if(a[1]===255)return 16
  // 0xAA is also a legitimate heart rate (170 bpm). Only a complete short warning
  // with its level, zero padding and checksum is the inactivity notification.
  if(a[1]===170&&a.length>=16&&[1,2].includes(a[2])&&a.slice(3,15).every(v=>v===0)&&a.slice(0,15).reduce((s,v)=>s+v,0)%256===a[15])return 16
  // All 125 actual data notifications in the Nov18 trace are 20 bytes with
  // sum(first 19) at byte 19. Retain the documented 21-byte variant separately.
  if(a.length>=20 && sum8(a.slice(0,19))===a[19])return 20
  if(a.length>=21 && (a.length===21||validBoundary(a.slice(21))))return 21
  return a.length===20&&!settle?21:20
}

function validBoundary(a) {
  if(!a.length)return false
  if(END_ONLY.has(a[0]))return a.length>=2&&a[1]===255
  if(historyLength(a[0])) {
    if(a.length===2&&a[1]===255)return true
    if(a.length>=16&&a[1]===255&&a.slice(2,16).every(v=>v===0))return true
    if(a.length<9)return false
    try{deviceTime(a,a[0]===0x51?2:3,a[0]===0x51);return true}catch(e){return false}
  }
  if(a[0]===0x09)return a.length>=31
  if(a[0]===0x18)return (a.length>=20&&sum8(a.slice(0,19))===a[19]) ||
    (a.length>=21&&a[1]!==255&&a.slice(18,21).every(v=>v===0))
  return knownControl(a[0]) && a.length>=16 && sum8(a.slice(0,15))===a[15]
}


// A notification is a transport fragment, not a complete protocol packet.
// Keep a single buffer for controls, live samples and history records. In particular,
// XX FF 00 <date> is record 255, not the two-byte XX FF end marker.
export class NotificationDecoder {
  constructor() { this.pending = new Uint8Array(0) }
  push(bytes, settleEnd = false) {
    const m = new Uint8Array(this.pending.length + bytes.length)
    m.set(this.pending); m.set(bytes, this.pending.length)
    let i = 0
    const out = []
    while (i < m.length) {
      const cmd = m[i], rest = m.length - i
      // Transport padding is skipped only between already delimited packets.
      // The last byte of a 32-byte 09 frame is consumed as part of that frame.
      if (cmd === 0) { while(i<m.length&&m[i]===0)i++;continue }
      if (END_ONLY.has(cmd)) {
        if(rest<2)break
        if(m[i+1]!==255)throw protocolError('UNSUPPORTED_HISTORY_LAYOUT',{cmd,offset:i,bufferHex:toHex(m)})
        out.push({kind:'end',cmd});i+=2;continue
      }
      if (historyLength(cmd)) {
        if (rest < 2) break
        if (m[i + 1] === 255) {
          if (rest === 2) {
            if (!settleEnd) break
            out.push({ kind: 'end', cmd }); i += 2; continue
          }
          // A real record has a six-byte valid BCD timestamp (date only for 51).
          // Wait for the header before distinguishing it from a coalesced end marker.
          if (rest < 9) {
            const next=m[i+2]
            if(rest>=4&&m[i+3]===255&&(historyLength(next)||END_ONLY.has(next))){out.push({kind:'end',cmd});i+=2;continue}
            break
          }
          let recordHeader = false
          try { recordHeader=deviceTime(m, i + (cmd === 0x51 ? 2 : 3), cmd === 0x51)>=Date.UTC(2019,11,31,16) } catch (e) {}
          if (!recordHeader) {
            const next=m[i+2]
            const padded=next===0 && m.slice(i+2,Math.min(i+16,m.length)).every(v=>v===0)
            const follower=m.slice(i+2),followerSize=notificationFrameLength(follower)
            if(knownControl(next)&&follower.length<16)break
            const validControl=followerSize===16 && follower.length>=16 && follower.slice(0,15).reduce((n,v)=>n+v,0)%256===follower[15]
            const knownNext=next===0x09||next===0x18||!!historyLength(next)||END_ONLY.has(next)||validControl
            if(padded||knownNext){out.push({kind:'end',cmd});i+=2;continue}
            const e=protocolError('HISTORY_HEADER_INVALID',{cmd,offset:i,remaining:rest,expectedLength:historyLength(cmd),bufferHex:toHex(m)})
            e.decodedPackets=out;throw e
          }
        }
        const size = historyFrameLength(cmd, m.slice(i), settleEnd)
        if (!size || rest < size) break
        const one = m.slice(i, i + size)
        try {if(AUX_HISTORY_LENGTH[cmd])deviceTime(one,3);else parseHistory(cmd, one)} catch(cause) {const e=protocolError(cause.message,{cmd,offset:i,remaining:rest,expectedLength:size,frameHex:toHex(one),bufferHex:toHex(m)});e.decodedPackets=out;throw e}
        out.push({ kind: AUX_HISTORY_LENGTH[cmd]?'auxiliary':'history', cmd, bytes: one }); i += size; continue
      }
      const size = notificationFrameLength(m.slice(i),settleEnd)
      if (rest < size) break
      const one = m.slice(i, i + size)
      const checked = cmd !== 0x09 && (cmd !== 0x18 || size !== 21)
      const checkIndex = cmd===0x18&&size===20?19:15
      if (checked && sum8(one.slice(0,checkIndex)) !== one[checkIndex]) {
        const e=protocolError('CONTROL_CRC_MISMATCH_' + cmd.toString(16),{cmd,offset:i,remaining:rest,expectedLength:size,checksumExpected:sum8(one.slice(0,checkIndex)),checksumActual:one[checkIndex],frameHex:toHex(one),bufferHex:toHex(m)})
        e.decodedPackets=out;throw e
      }
      out.push({ kind: 'live', cmd, bytes: one }); i += size
    }
    this.pending = m.slice(i)
    if (this.pending.length > 8192) throw new Error('NOTIFICATION_BUFFER_LIMIT')
    return out
  }
}

const toHex = a => Array.from(a,b=>b.toString(16).padStart(2,'0')).join(' ')
function protocolError(message, details) {const e=new Error(message);e.protocol=details;return e}
export function responseRule(cmd) {
  if(AUX_HISTORY_LENGTH[cmd])return {kind:'auxiliary-history',recordBytes:AUX_HISTORY_LENGTH[cmd],checksum:'none',timestampOffset:3,endMarker:[cmd,255],evidence:'Nov26 wire capture; not scheduled by main history sync'}
  if(END_ONLY.has(cmd))return {kind:'history-terminal-only',recordBytes:2,checksum:'none',endMarker:[cmd,255],nonemptyLayout:'unconfirmed'}
  if(cmd===0x19)return {kind:'exercise-control',recordBytes:16,checksum:'sum8',startResponse:'19 AA date[2..7]',stopResponse:'19 AA mode date[3..8]; 18 FF also accepted',queryResponse:'19 state mode date[3..8]'}
  if(cmd===0x5C)return {kind:'history',recordBytes:26,observedVariants:[25,26,30],checksum:'none',firmwareTailOffset:25,firmwareTailMeaning:'30-byte variant bytes25..29 opaque; MET only confirmed26-byte DD=1',documentedVariant:{recordBytes:25,checksum:'none'},timestampOffset:3,endMarker:[cmd,255]}
  if(cmd===0x6B)return {kind:'history',recordBytes:130,checksum:'none-observed-130',supportedVariants:[{recordBytes:130,checksum:'none'},{recordBytes:131,checksum:'sum8-first-130',checksumOffset:130}],timestampOffset:3,validLengthOffset:9,layout:'header[0..9], stage nibbles[10..69], activity nibbles[70..129]; optional checksum[130]',endMarker:[cmd,255]}
  if(FRAME_LENGTH[cmd])return {kind:'history',recordBytes:FRAME_LENGTH[cmd],checksum:'none',timestampOffset:cmd===0x51?2:3,validLengthOffset:[0x53,0x6B].includes(cmd)?9:undefined,layout:cmd===0x54?'header[0..8], HR[9..23]':cmd===0x52?'header[0..8], totals[9..14], minutes[15..24]':cmd===0x51?'date[2..4], totals[5..20], reserved[21..26]':undefined,endMarker:[cmd,255],sleepAlias:cmd===0x53?[0x54,255]:undefined}
  if(cmd===0x18)return {kind:'sport',recordBytes:20,checksum:'sum8-first-19',documentedVariant:{recordBytes:21,checksum:'none'},shortStatusBytes:16,shortStatusChecksum:'sum8'}
  if(cmd===0x09)return {kind:'realtime',recordBytes:32,checksum:'none',documentedVariantBytes:31,hrOffset:21,temperatureOffset:22}
  return {kind:'control',recordBytes:16,checksum:'sum8'}
}
// Legacy consumers must explicitly settle a terminal marker; an XX FF fragment can
// also be the start of a perfectly valid record whose little-endian ID is 255.
export class HistoryDecoder {
  constructor(cmd){this.cmd=cmd;this.stream=new NotificationDecoder();this.records=[];this.ended=false}
  get pending(){return this.stream.pending}
  push(bytes,settleEnd=false){
    if(this.ended)throw new Error('HISTORY_ALREADY_ENDED')
    for(const p of this.stream.push(bytes,settleEnd)){
      if(p.cmd!==this.cmd && !(this.cmd===0x53&&p.kind==='end'&&p.cmd===0x54))throw new Error('HISTORY_FRAME_MISMATCH')
      if(p.kind==='history')this.records.push(p.bytes)
      else if(p.kind==='end')this.ended=true
      else throw new Error('HISTORY_FRAME_MISMATCH')
    }
    return this.ended
  }
}