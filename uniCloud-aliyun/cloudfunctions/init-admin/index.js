'use strict'
const db = uniCloud.database()
exports.main = async () => {
  if (!process.env.AIM_ADMIN_USERNAME || !process.env.AIM_ADMIN_PASSWORD) throw new Error('Configure AIM_ADMIN_USERNAME and AIM_ADMIN_PASSWORD')
  const collection = db.collection('users')
  const { data } = await collection.where({ username: process.env.AIM_ADMIN_USERNAME }).get()
  if (data.length > 0) {
    return { code: 0, message: '超级管理员已存在' }
  }
  const result = await collection.add({
    username: process.env.AIM_ADMIN_USERNAME,
    password: process.env.AIM_ADMIN_PASSWORD,
    role: 'super_admin',
    nickname: '超级管理员',
    avatar: '',
    create_time: new Date().toISOString(),
    last_login_time: ''
  })
  return { code: 0, message: '超级管理员创建成功', id: result.id }
}