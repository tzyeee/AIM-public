'use strict'
// Protocol wall clock is BCD in UTC+8. Never use server timezone, parse a
// hexadecimal byte as a decimal date, or replace old history with upload time.
exports.decodeDeviceTime = (hex, dateOnly = false) => {
  const parts=String(hex||'').trim().split(/\s+/)
  if(parts.length!==(dateOnly?3:6)||parts.some(v=>!/^[\da-f]{2}$/i.test(v)))throw Error('INVALID_DEVICE_TIME_HEX')
  const bytes=parts.map(v=>parseInt(v,16))
  if(bytes.some(v=>(v&15)>9||(v>>4)>9))throw Error('INVALID_DEVICE_TIME_BCD')
  const [yy,mo,dd,hh=0,mm=0,ss=0]=bytes.map(v=>(v>>4)*10+(v&15))
  const utc=Date.UTC(2000+yy,mo-1,dd,hh,mm,ss),d=new Date(utc)
  if(yy<20||mo<1||mo>12||dd<1||dd>31||hh>23||mm>59||ss>59||d.getUTCMonth()!==mo-1||d.getUTCDate()!==dd)throw Error('INVALID_DEVICE_TIME_CALENDAR')
  return utc-8*3600000
}