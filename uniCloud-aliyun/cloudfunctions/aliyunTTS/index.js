'use strict';
const crypto = require('crypto');

// ============ 配置区（请替换为你新生成的密钥） ============
const ACCESS_KEY_ID = process.env.ALIYUN_ACCESS_KEY_ID;
const ACCESS_KEY_SECRET = process.env.ALIYUN_ACCESS_KEY_SECRET;
const APP_KEY = process.env.ALIYUN_APP_KEY;
const REGION = 'cn-shanghai';

let _token = null;
let _tokenExpireAt = 0;

function percentEncode(str) {
  return encodeURIComponent(str)
    .replace(/\+/g, '%20')
    .replace(/\*/g, '%2A')
    .replace(/%7E/g, '~');
}

function signRPC(params, method = 'POST') {
  const sortedKeys = Object.keys(params).sort();
  const canonicalized = sortedKeys
    .map(k => `${percentEncode(k)}=${percentEncode(params[k])}`)
    .join('&');
  const stringToSign = `${method}&${percentEncode('/')}&${percentEncode(canonicalized)}`;
  return crypto.createHmac('sha1', ACCESS_KEY_SECRET + '&')
    .update(stringToSign)
    .digest('base64');
}

async function getToken() {
  if (_token && Date.now() < _tokenExpireAt) return _token;

  const params = {
    AccessKeyId: ACCESS_KEY_ID,
    Action: 'CreateToken',
    Format: 'JSON',
    RegionId: REGION,
    SignatureMethod: 'HMAC-SHA1',
    SignatureNonce: String(Date.now()) + Math.random().toString(36).slice(2),
    SignatureVersion: '1.0',
    Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    Version: '2019-02-28'
  };
  params.Signature = signRPC(params, 'POST');

  const res = await uniCloud.httpclient.request(
    `https://nls-meta.${REGION}.aliyuncs.com/`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      data: params,
      dataType: 'json',
      timeout: 10000
    }
  );

  if (res.data && res.data.Token && res.data.Token.Id) {
    _token = res.data.Token.Id;
    _tokenExpireAt = res.data.Token.ExpireTime * 1000 - 5 * 60 * 1000;
    return _token;
  }
  throw new Error('Get token failed: ' + JSON.stringify(res.data));
}

function md5(str) {
  return crypto.createHash('md5').update(str).digest('hex');
}

async function synthesize(text, voice, format, rate, pitch) {
  const token = await getToken();
  const url = `https://nls-gateway-${REGION}.aliyuncs.com/stream/v1/tts`;

  const res = await uniCloud.httpclient.request(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-NLS-Token': token
    },
    data: {
      appkey: APP_KEY,
      text: text,
      token: token,
      format: format || 'mp3',
      voice: voice || 'xiaoyun',
      sample_rate: 16000,
      volume: 50,
      speech_rate: rate != null ? rate : 0,
      pitch_rate: pitch != null ? pitch : 0
    },
    dataType: 'buffer',
    timeout: 30000
  });

  const buf = res.data;
  if (!buf || buf.length < 100) {
    let msg = '';
    try { msg = Buffer.from(buf).toString('utf8'); } catch (e) {}
    throw new Error('TTS failed: ' + msg);
  }
  return buf;
}

exports.main = async (event) => {
  const text = String(event.text || '').trim();
  if (!text) return { code: 1, msg: 'empty text' };
  if (text.length > 300) return { code: 1, msg: 'text too long (max 300)' };

  const voice = String(event.voice || 'xiaoyun');
  const format = String(event.format || 'mp3');
  const rate = event.rate;
  const pitch = event.pitch;

  const cacheKey = md5(`${voice}|${rate}|${pitch}|${text}`);
  const cloudPath = `tts-cache/${cacheKey}.${format}`;

  let audioBuf;
  try {
    audioBuf = await synthesize(text, voice, format, rate, pitch);
  } catch (e) {
    return { code: 1, msg: e.message || String(e) };
  }

  try {
    const uploadRes = await uniCloud.uploadFile({
      cloudPath: cloudPath,
      fileContent: audioBuf
    });

    const urlRes = await uniCloud.getTempFileURL({
      fileList: [uploadRes.fileID]
    });
    const url = urlRes.fileList && urlRes.fileList[0] && urlRes.fileList[0].tempFileURL;
    if (!url) return { code: 1, msg: 'get url failed' };

    return {
      code: 0,
      fileID: uploadRes.fileID,
      url: url,
      text: text,
      voice: voice
    };
  } catch (e) {
    return { code: 1, msg: 'upload failed: ' + (e.message || String(e)) };
  }
};