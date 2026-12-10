'use strict'
const crypto = require('crypto')
const db = uniCloud.database()
const dbCmd = db.command

const USERS = 'users'
const SESSIONS = 'sessions'

const PWD_RE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[A-Za-z\d.@]{8,16}$/
const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/

const TOKEN_TTL = 60 * 24 * 3600 * 1000

function hashPwd(pwd, salt) {
  return crypto.createHash('sha256').update(pwd + salt).digest('hex')
}
function makeSalt() {
  return crypto.randomBytes(16).toString('hex')
}
function makeToken() {
  return crypto.randomBytes(32).toString('hex')
}
function passwordMatches(password, user) {
  if (!user || user.deletedAt || !user.salt || typeof user.passwordHash !== 'string') return false
  const actual = crypto.createHash('sha256').update(hashPwd(password, user.salt)).digest()
  const expected = crypto.createHash('sha256').update(user.passwordHash).digest()
  return crypto.timingSafeEqual(actual, expected)
}

// A username is an account, regardless of the phone or WeChat installation.
// Old deployments could create duplicates between the username check and add.
async function findLoginAccount(username, password) {
  const result = await db.collection(USERS).where({ username }).limit(51).get()
  const rows = (result.data || []).filter(row => !row.deletedAt)
  if (!rows.length) return { code: 1001, msg: '用户不存在' }
  if (rows.length > 50) return { code: 409, msg: '账号存在重复记录，请核查 users 表，勿重新注册' }
  const matching = rows.filter(row => passwordMatches(password, row))
  if (!matching.length) return { code: 1002, msg: '用户名或密码错误' }
  if (matching.length !== rows.length) return { code: 409, msg: '同一用户名存在不同凭据的重复账号，请核查，勿解绑手环或重新注册' }
  const ids = matching.map(row => row._id)
  const bindings = await db.collection('devices').where({ userId: dbCmd.in(ids) }).limit(100).get()
  const macs = new Set([...matching.map(row => row.boundDeviceMac), ...(bindings.data || []).map(row => row.firmwareMac)]
    .filter(Boolean).map(value => String(value).replace(/[:-]/g, '').toUpperCase()))
  if (macs.size > 1) return { code: 409, msg: '重复账号关联了不同手环，请核查账号归属，历史数据已保留' }
  const hasDevice = id => (bindings.data || []).some(row => row.userId === id)
  matching.sort((a, b) => Number(hasDevice(b._id)) - Number(hasDevice(a._id)) ||
    Number(!!b.activeProfileId) - Number(!!a.activeProfileId) ||
    Number(!!b.boundDeviceMac) - Number(!!a.boundDeviceMac) ||
    (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || String(a._id).localeCompare(String(b._id)))
  return { code: 0, user: matching[0], verifiedAccountIds: ids }
}

async function accountData(user) {
  const devices = await db.collection('devices').where({ userId: user._id }).limit(2).get()
  const boundMac = (devices.data || []).length === 1 ? devices.data[0].firmwareMac : user.boundDeviceMac
  let profileId = user.activeProfileId || ((devices.data || [])[0] || {}).activeProfileId || ''
  let profile = null
  if (profileId) {
    const result = await db.collection('profiles').where({ _id: profileId, userId: user._id }).limit(1).get()
    const row = (result.data || [])[0]
    if (row && !row.isDeleted) {
      profile = {}
      for (const key of ['name', 'birthDate', 'gender', 'height', 'weight', 'hrRest', 'vo2max']) {
        if (row[key] !== undefined) profile[key] = row[key]
      }
    }
  }
  if (!profile) {
    const active = await db.collection('profiles').where({ userId: user._id, isActive: true, isDeleted: dbCmd.neq(true) }).orderBy('updatedAt', 'desc').limit(1).get()
    const row = (active.data || [])[0]
    if (row) {
      profileId = row._id
      profile = {}
      for (const key of ['name', 'birthDate', 'gender', 'height', 'weight', 'hrRest', 'vo2max']) if (row[key] !== undefined) profile[key] = row[key]
    }
  }
  if (profile && profileId !== user.activeProfileId) {
    const expected = user.activeProfileId === undefined ? dbCmd.exists(false) : user.activeProfileId
    await db.collection(USERS).where({_id:user._id,activeProfileId:expected}).update({activeProfileId:profileId})
  }
  return { userId: user._id, username: user.username, nickname: user.nickname || '',
    boundDeviceMac: boundMac || '', activeProfileId: profile ? profileId : '', profile }
}
function validatePassword(pwd) {
  if (!pwd) return '请输入密码'
  if (pwd.length < 8) return '密码至少 8 位'
  if (pwd.length > 16) return '密码最多 16 位'
  if (!PWD_RE.test(pwd)) return '密码需含大写、小写、数字，特殊字符仅支持 . 和 @'
  return ''
}

async function verifyToken(token) {
  if (!token) return null
  const r = await db.collection(SESSIONS)
    .where({ token, expireAt: dbCmd.gt(Date.now()), revoked: dbCmd.neq(true) })
    .limit(1).get()
  if (!r.data.length) return null
  const s = r.data[0]
  // 异步刷新活跃时间，不阻塞
  db.collection(SESSIONS).doc(s._id).update({ lastActiveAt: Date.now() }).catch(() => {})
  return s
}

exports.main = async (event) => {
  const action = event.action
  try {
    if (action === 'register') return await register(event)
    if (action === 'login') return await login(event)
    if (action === 'verify') return await verify(event)
    if (action === 'updateNickname') return await updateNickname(event)
    if (action === 'cancelAccount') return await cancelAccount(event)
    if (action === 'logout') return await logout(event)
    return { code: -1, msg: '未知 action: ' + action }
  } catch (e) {
    console.error('[userAuth]', action, e)
    return { code: -1, msg: e.message || String(e) }
  }
}

async function register(event) {
  const username = String(event.username || '').trim()
  const password = String(event.password || '')

  if (!USERNAME_RE.test(username)) return { code: -1, msg: '用户名需 3-20 位字母、数字或下划线' }
  const pErr = validatePassword(password)
  if (pErr) return { code: -1, msg: pErr }

  const ex = await db.collection(USERS).where({ username }).limit(1).get()
  if (ex.data.length) return { code: 1003, msg: '用户名已存在' }

  let accountId = 'acct_' + crypto.createHash('sha256').update(username).digest('hex').slice(0, 32)
  for (let generation = 0; ; generation++) {
    if (generation >= 8) return { code: 409, msg: '账号历史状态需要核查，请联系管理员恢复' }
    const found = await db.collection(USERS).doc(accountId).get()
    const old = (found.data || [])[0]
    if (!old) break
    if (old.username === username && !old.deletedAt) return { code: 1003, msg: '用户名已存在' }
    // A cancelled/renamed account keeps its old ID and data. Re-registering
    // the released username must create a DIFFERENT identity, even in a race.
    accountId = 'acct_' + crypto.createHash('sha256').update(JSON.stringify([username, accountId, old.salt || '', old.createdAt || 0])).digest('hex').slice(0, 32)
  }
  // Detect administrative hard deletion of a v13 user before an available
  // username can accidentally reclaim that user's device or health records.
  const references = await Promise.all(['devices','profiles','sessions','hr_minute','hr_raw_0x54','sleep_raw','sleep_minute',
    'sleep_sessions','step_daily','step_minute','step_segment','sport_records','sport_live','sport_gps_point','vo2max_tests']
    .map(name => db.collection(name).where({ userId: accountId }).limit(1).get()))
  if (references.some(result => (result.data || []).length)) {
    const current = await db.collection(USERS).doc(accountId).get()
    if ((current.data || []).some(row => row.username === username && !row.deletedAt)) return { code: 1003, msg: '用户名已存在' }
    return { code: 409, msg: '原账号记录已删除但绑定或历史仍存在，请先恢复原账号，勿重新注册' }
  }

  const salt = makeSalt()
  // Deterministic ID makes simultaneous registration of the SAME username
  // atomic even before the optional database username index is installed.
  try { await db.collection(USERS).add({
    _id: accountId,
    username,
    passwordHash: hashPwd(password, salt),
    salt,
    nickname: '',
    role: 'user',
    createdAt: Date.now(),
    lastLoginAt: Date.now(),
    boundDeviceMac: '',
    activeProfileId: ''
  }) } catch (e) {
    const existing = await db.collection(USERS).where({ username }).limit(1).get()
    if ((existing.data || []).length) return { code: 1003, msg: '用户名已存在' }
    throw e
  }
  return { code: 0, data: { userId: accountId } }
}

async function login(event) {
  const username = String(event.username || '').trim()
  const password = String(event.password || '')
  const deviceModel = String(event.deviceModel || '')
  const platform = String(event.platform || '')

  if (!USERNAME_RE.test(username)) return { code: 1002, msg: '用户名或密码错误' }
  const pErr = validatePassword(password)
  if (pErr) return { code: 1002, msg: '用户名或密码错误' }

  const account = await findLoginAccount(username, password)
  if (account.code !== 0) return account
  const u = account.user

  const token = makeToken()
  const now = Date.now()
  const expireAt = now + TOKEN_TTL
  await db.collection(SESSIONS).add({
    userId: u._id,
    verifiedAccountIds: account.verifiedAccountIds,
    token,
    deviceModel,
    platform,
    createdAt: now,
    lastActiveAt: now,
    expireAt,
    revoked: false
  })
  await db.collection(USERS).doc(u._id).update({ lastLoginAt: now })

  return {
    code: 0,
    data: {
      ...await accountData(u),
      token,
    }
  }
}

async function verify(event) {
  const s = await verifyToken(event.token)
  if (!s) return { code: 401, msg: '登录已失效' }
  const r = await db.collection(USERS).doc(s.userId).get()
  if (!r.data || !r.data.length || r.data[0].deletedAt) return { code: 401, msg: '用户不存在' }
  const u = r.data[0]
  const accounts = await db.collection(USERS).where({ username: u.username }).limit(2).get()
  if ((accounts.data || []).filter(row => !row.deletedAt).length > 1 && !Array.isArray(s.verifiedAccountIds)) {
    return { code: 401, msg: '账号存在旧版重复记录，请用原用户名和密码重新登录确认归属' }
  }
  return {
    code: 0,
    data: await accountData(u)
  }
}

async function updateNickname(event) {
  const s = await verifyToken(event.token)
  if (!s || s.userId !== event.userId) return { code: 401, msg: '登录已失效' }
  const nickname = String(event.nickname || '').trim()
  if (!nickname) return { code: -1, msg: '昵称不能为空' }
  if (/^\d{11}$/.test(nickname)) return { code: -1, msg: '昵称不能是完整手机号' }
  await db.collection(USERS).doc(event.userId).update({ nickname })
  return { code: 0 }
}

async function logout(event) {
  const token = event.token
  if (!token) return { code: 0 }
  await db.collection(SESSIONS).where({ token }).update({ revoked: true })
  return { code: 0 }
}

async function cancelAccount(event) {
  const s = await verifyToken(event.token)
  if (!s || s.userId !== event.userId) return { code: 401, msg: '登录已失效' }

  const userId = event.userId

  // 1. 撤销所有会话
  await db.collection(SESSIONS).where({ userId }).update({ revoked: true })

  // 2. 账号软删除
  const u = await db.collection(USERS).doc(userId).get()
  const boundMac = u.data && u.data[0] ? u.data[0].boundDeviceMac : ''

  // 3. 解绑手环（释放 firmwareMac 唯一索引）
  if (boundMac) {
    await db.collection('devices').where({ userId, firmwareMac: boundMac }).remove()
  }

  // 4. 账号标记注销（物理删除慎重，保留审计）
  await db.collection(USERS).doc(userId).update({
    deletedAt: Date.now(),
    username: `deleted_${userId}_${Date.now()}`,  // 释放 username 唯一索引
    boundDeviceMac: '',
    activeProfileId: ''
  })

  // 5. 档案软删除
  await db.collection('profiles').where({ userId }).update({ isDeleted: true, isActive: false })

  return { code: 0 }
}