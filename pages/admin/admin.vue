<template>
  <!-- ==================== 页面容器 ==================== -->
  <view class="page">
    <!-- ==================== 头部区域 ==================== -->
    <view class="header">
      <text class="header-title">活动管理后台</text>
      <text class="header-desc">管理所有体力活动数据</text>
    </view>

    <!-- ==================== 数据概览卡片 ==================== -->
    <view class="overview">
      <!-- 每个卡片显示一项统计指标 -->
      <view class="card">
        <text class="card-value">{{ overview.totalRecords }}</text>
        <text class="card-label">总记录</text>
      </view>
      <view class="card">
        <text class="card-value">{{ overview.totalDuration }}</text>
        <text class="card-label">总时长(min)</text>
      </view>
      <view class="card">
        <text class="card-value">{{ overview.totalCalories }}</text>
        <text class="card-label">总卡路里</text>
      </view>
      <view class="card">
        <text class="card-value">{{ overview.totalDistance }}</text>
        <text class="card-label">总距离(km)</text>
      </view>
    </view>

    <!-- ==================== 筛选和操作栏 ==================== -->
    <view class="toolbar">
      <!-- 活动类型筛选下拉 -->
      <picker
        :range="typeLabels"
        :value="filterTypeIndex"
        @change="handleFilterTypeChange"
      >
        <view class="picker">
          <text>{{ typeLabels[filterTypeIndex] }}</text>
          <text class="arrow">▼</text>
        </view>
      </picker>
      <!-- 新增按钮 -->
      <view class="btn-add" @click="openAddDialog">
        <text class="btn-add-text">+ 新增</text>
      </view>
    </view>

    <!-- ==================== 数据列表 ==================== -->
    <view class="list">
      <!-- 空状态提示 -->
      <view v-if="list.length === 0" class="empty">
        <text class="empty-text">暂无数据</text>
        <text class="empty-hint">点击 + 新增 添加第一条记录</text>
      </view>
      <!-- 列表项 -->
      <view v-for="item in list" :key="item._id" class="list-item">
        <!-- 左侧颜色标识 -->
        <view
          class="type-indicator"
          :style="{ backgroundColor: typeColorMap[item.activity_type] }"
        />
        <!-- 中间信息 -->
        <view class="item-info">
          <text class="item-title">{{ typeNameMap[item.activity_type] }}</text>
          <text class="item-meta">
            {{ item.record_date }} | {{ item.duration }}min |
            {{ item.calories }}kcal
          </text>
        </view>
        <!-- 右侧操作 -->
        <view class="item-actions">
          <text class="action-edit" @click="openEditDialog(item)">编辑</text>
          <text class="action-delete" @click="handleDelete(item._id)">删除</text>
        </view>
      </view>
    </view>

    <!-- ==================== 分页 ==================== -->
    <view v-if="total > pageSize" class="pagination">
      <text
        class="page-btn"
        :class="{ disabled: page <= 1 }"
        @click="changePage(page - 1)"
      >上一页</text>
      <text class="page-current">{{ page }}/{{ totalPages }}</text>
      <text
        class="page-btn"
        :class="{ disabled: page >= totalPages }"
        @click="changePage(page + 1)"
      >下一页</text>
    </view>

    <!-- ==================== 弹窗：新增/编辑 ==================== -->
    <view v-if="dialogVisible" class="dialog-mask" @click="closeDialog">
      <view class="dialog" @click.stop>
        <!-- 弹窗标题 -->
        <text class="dialog-title">{{ isEdit ? '编辑记录' : '新增记录' }}</text>

        <!-- 活动类型选择 -->
        <view class="form-row">
          <text class="form-label">活动类型</text>
          <picker
            :range="typeNames"
            :value="form.typeIndex"
            @change="handleFormTypeChange"
          >
            <view class="form-picker">
              <text :class="{ placeholder: form.typeIndex === 0 }">
                {{ form.typeIndex === 0 ? '请选择' : typeNames[form.typeIndex] }}
              </text>
              <text class="arrow">▼</text>
            </view>
          </picker>
        </view>

        <!-- 时长 -->
        <view class="form-row">
          <text class="form-label">时长(分钟)</text>
          <input
            class="form-input"
            type="number"
            v-model="form.duration"
            placeholder="输入活动时长"
          />
        </view>

        <!-- 卡路里 -->
        <view class="form-row">
          <text class="form-label">卡路里</text>
          <input
            class="form-input"
            type="number"
            v-model="form.calories"
            placeholder="输入消耗卡路里"
          />
        </view>

        <!-- 距离 -->
        <view class="form-row">
          <text class="form-label">距离(km)</text>
          <input
            class="form-input"
            type="digit"
            v-model="form.distance"
            placeholder="输入距离"
          />
        </view>

        <!-- 平均心率 -->
        <view class="form-row">
          <text class="form-label">平均心率</text>
          <input
            class="form-input"
            type="number"
            v-model="form.heart_rate_avg"
            placeholder="输入平均心率"
          />
        </view>

        <!-- 步数 -->
        <view class="form-row">
          <text class="form-label">步数</text>
          <input
            class="form-input"
            type="number"
            v-model="form.steps"
            placeholder="输入步数"
          />
        </view>

        <!-- 记录日期 -->
        <view class="form-row">
          <text class="form-label">记录日期</text>
          <picker mode="date" :value="form.record_date" @change="handleFormDateChange">
            <view class="form-picker">
              <text>{{ form.record_date || '选择日期' }}</text>
              <text class="arrow">▼</text>
            </view>
          </picker>
        </view>

        <!-- 操作按钮 -->
        <view class="dialog-buttons">
          <view class="dialog-btn dialog-btn-cancel" @click="closeDialog">
            <text>取消</text>
          </view>
          <view class="dialog-btn dialog-btn-submit" @click="handleSubmit">
            <text>{{ isEdit ? '保存' : '添加' }}</text>
          </view>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'

// ==================== 常量映射 ====================
// 活动类型的数据库值与显示名映射
const typeValues = ['walk', 'run', 'cycle', 'swim', 'other']
const typeNames = ['步行', '跑步', '骑行', '游泳', '其他']
// 筛选器标签，第一项为"全部"
const typeLabels = ['全部类型', '步行', '跑步', '骑行', '游泳', '其他']
// 各类型对应的颜色
const typeColorMap = {
    walk: '#52c41a',
    run: '#f5222d',
    cycle: '#1890ff',
    swim: '#13c2c2',
    other: '#faad14'
}
// 类型值到名称的映射
const typeNameMap = {}
typeValues.forEach((val, i) => {
    typeNameMap[val] = typeNames[i]
})

// ==================== 页面状态 ====================
// 数据列表
const list = ref([])
// 总记录数
const total = ref(0)
// 当前页
const page = ref(1)
// 每页条数
const pageSize = ref(10)
// 总页数
const totalPages = computed(() => Math.ceil(total.value / pageSize.value) || 1)
// 筛选类型索引
const filterTypeIndex = ref(0)

// 数据概览
const overview = ref({
    totalRecords: 0,
    totalDuration: 0,
    totalCalories: 0,
    totalDistance: 0
})

// 弹窗状态
const dialogVisible = ref(false)
const isEdit = ref(false)
const editId = ref('')
// 表单数据
const form = ref({
    typeIndex: 0,
    duration: '',
    calories: '',
    distance: '',
    heart_rate_avg: '',
    steps: '',
    record_date: ''
})

// ==================== 云函数调用封装 ====================
const callFunction = async (action, params = {}) => {
    const res = await uniCloud.callFunction({
        name: 'activity-crud',
        data: {
            action,
            ...params
        }
    })
    const { result } = res
    if (result.code !== 0) {
        uni.showToast({ title: result.message || '操作失败', icon: 'none' })
    }
    return result
}

// ==================== 加载列表 ====================
const loadList = async () => {
    const params = {
        page: page.value,
        pageSize: pageSize.value
    }
    // 构建筛选条件
    if (filterTypeIndex.value > 0) {
        params.data = {
            activity_type: typeValues[filterTypeIndex.value - 1]
        }
    }
    const result = await callFunction('list', params)
    if (result.code === 0) {
        list.value = result.data.list
        total.value = result.data.total
    }
}

// ==================== 加载概览 ====================
const loadOverview = async () => {
    const result = await callFunction('stats')
    if (result.code === 0) {
        const data = result.data || []
        // 累加各类型统计
        let totalRecords = 0
        let totalDuration = 0
        let totalCalories = 0
        let totalDistance = 0.0
        data.forEach((item) => {
            totalRecords += item.record_count
            totalDuration += item.total_duration
            totalCalories += item.total_calories
            totalDistance += item.total_distance
        })
        overview.value = {
            totalRecords,
            totalDuration,
            totalCalories,
            totalDistance: Math.round(totalDistance * 100) / 100
        }
    }
}

// ==================== 筛选处理 ====================
const handleFilterTypeChange = (e) => {
    filterTypeIndex.value = e.detail.value
    page.value = 1
    loadList()
}

// ==================== 翻页 ====================
const changePage = (p) => {
    if (p < 1 || p > totalPages.value) return
    page.value = p
    loadList()
}

// ==================== 打开新增弹窗 ====================
const openAddDialog = () => {
    isEdit.value = false
    editId.value = ''
    // 重置表单
    form.value = {
        typeIndex: 0,
        duration: '',
        calories: '',
        distance: '',
        heart_rate_avg: '',
        steps: '',
        record_date: new Date().toISOString().split('T')[0]
    }
    dialogVisible.value = true
}

// ==================== 打开编辑弹窗 ====================
const openEditDialog = (item) => {
    isEdit.value = true
    editId.value = item._id
    // 查找活动类型索引
    const idx = typeValues.indexOf(item.activity_type)
    form.value = {
        typeIndex: idx >= 0 ? idx : 0,
        duration: String(item.duration || ''),
        calories: String(item.calories || ''),
        distance: String(item.distance || ''),
        heart_rate_avg: String(item.heart_rate_avg || ''),
        steps: String(item.steps || ''),
        record_date: item.record_date || ''
    }
    dialogVisible.value = true
}

// ==================== 关闭弹窗 ====================
const closeDialog = () => {
    dialogVisible.value = false
}

// ==================== 表单类型变更 ====================
const handleFormTypeChange = (e) => {
    form.value.typeIndex = e.detail.value
}

// ==================== 表单日期变更 ====================
const handleFormDateChange = (e) => {
    form.value.record_date = e.detail.value
}

// ==================== 提交表单 ====================
const handleSubmit = async () => {
    // 校验类型
    if (form.value.typeIndex === 0) {
        uni.showToast({ title: '请选择活动类型', icon: 'none' })
        return
    }
    // 校验时长
    const duration = parseInt(form.value.duration)
    if (!duration || duration < 1) {
        uni.showToast({ title: '请输入有效时长', icon: 'none' })
        return
    }
    // 构建提交数据
    const data = {
        activity_type: typeValues[form.value.typeIndex],
        duration: duration,
        calories: parseInt(form.value.calories) || 0,
        distance: parseFloat(form.value.distance) || 0,
        heart_rate_avg: parseInt(form.value.heart_rate_avg) || 0,
        steps: parseInt(form.value.steps) || 0,
        record_date: form.value.record_date
    }
    if (isEdit.value) {
        // 编辑模式
        const result = await callFunction('update', { id: editId.value, data })
        if (result.code === 0) {
            uni.showToast({ title: '更新成功', icon: 'success' })
        }
    } else {
        // 新增模式
        const result = await callFunction('add', { data })
        if (result.code === 0) {
            uni.showToast({ title: '添加成功', icon: 'success' })
        }
    }
    // 关闭弹窗，刷新
    closeDialog()
    loadList()
    loadOverview()
}

// ==================== 删除 ====================
const handleDelete = async (id) => {
    // 确认对话框
    const confirmResult = await new Promise((resolve) => {
        uni.showModal({
            title: '确认删除',
            content: '删除后无法恢复',
            success: (res) => {
                resolve(res.confirm)
            }
        })
    })
    if (!confirmResult) return
    // 执行删除
    const result = await callFunction('delete', { id })
    if (result.code === 0) {
        uni.showToast({ title: '已删除', icon: 'success' })
        loadList()
        loadOverview()
    }
}

// ==================== 页面加载 ====================
onMounted(() => {
    loadList()
    loadOverview()
})
</script>

<style scoped>
/* ==================== 基础样式 ==================== */
.page {
    min-height: 100vh;
    background-color: #f5f7fa;
    padding: 16px;
    box-sizing: border-box;
}

/* ==================== 头部 ==================== */
.header {
    margin-bottom: 20px;
}
.header-title {
    font-size: 24px;
    font-weight: 700;
    color: #1a1a2e;
    display: block;
}
.header-desc {
    font-size: 13px;
    color: #8c8c8c;
    margin-top: 4px;
    display: block;
}

/* ==================== 概览卡片 ==================== */
.overview {
    display: flex;
    gap: 10px;
    margin-bottom: 20px;
}
.card {
    flex: 1;
    background: #ffffff;
    border-radius: 12px;
    padding: 16px 10px;
    text-align: center;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.06);
}
.card-value {
    font-size: 22px;
    font-weight: 700;
    color: #1677ff;
    display: block;
}
.card-label {
    font-size: 11px;
    color: #8c8c8c;
    margin-top: 4px;
    display: block;
}

/* ==================== 工具栏 ==================== */
.toolbar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 14px;
}
.picker {
    background: #ffffff;
    border-radius: 8px;
    padding: 10px 14px;
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 14px;
    color: #333;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
}
.arrow {
    font-size: 10px;
    color: #bfbfbf;
}
.btn-add {
    background: #1677ff;
    border-radius: 8px;
    padding: 10px 18px;
}
.btn-add-text {
    font-size: 14px;
    color: #ffffff;
    font-weight: 500;
}

/* ==================== 列表 ==================== */
.list {
    background: #ffffff;
    border-radius: 12px;
    overflow: hidden;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.06);
}
.empty {
    padding: 60px 20px;
    text-align: center;
}
.empty-text {
    font-size: 15px;
    color: #8c8c8c;
    display: block;
}
.empty-hint {
    font-size: 12px;
    color: #bfbfbf;
    margin-top: 6px;
    display: block;
}
.list-item {
    display: flex;
    align-items: center;
    padding: 14px 16px;
    border-bottom: 1px solid #f0f0f0;
}
.list-item:last-child {
    border-bottom: none;
}
.type-indicator {
    width: 6px;
    height: 36px;
    border-radius: 3px;
    margin-right: 12px;
    flex-shrink: 0;
}
.item-info {
    flex: 1;
}
.item-title {
    font-size: 15px;
    font-weight: 600;
    color: #1a1a2e;
    display: block;
}
.item-meta {
    font-size: 12px;
    color: #8c8c8c;
    margin-top: 3px;
    display: block;
}
.item-actions {
    display: flex;
    gap: 14px;
    flex-shrink: 0;
}
.action-edit {
    font-size: 13px;
    color: #1677ff;
}
.action-delete {
    font-size: 13px;
    color: #f5222d;
}

/* ==================== 分页 ==================== */
.pagination {
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 16px;
    padding: 16px 0;
}
.page-btn {
    font-size: 13px;
    color: #1677ff;
    padding: 6px 12px;
    border-radius: 6px;
    background: #ffffff;
}
.page-btn.disabled {
    color: #bfbfbf;
    pointer-events: none;
}
.page-current {
    font-size: 13px;
    color: #595959;
}

/* ==================== 弹窗 ==================== */
.dialog-mask {
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: rgba(0, 0, 0, 0.45);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 999;
}
.dialog {
    width: 86%;
    max-width: 360px;
    background: #ffffff;
    border-radius: 14px;
    padding: 24px 20px;
    box-sizing: border-box;
}
.dialog-title {
    font-size: 18px;
    font-weight: 700;
    color: #1a1a2e;
    text-align: center;
    display: block;
    margin-bottom: 20px;
}
.form-row {
    margin-bottom: 14px;
}
.form-label {
    font-size: 13px;
    color: #595959;
    display: block;
    margin-bottom: 6px;
}
.form-input {
    background: #f5f7fa;
    border-radius: 8px;
    padding: 10px 12px;
    font-size: 14px;
    color: #1a1a2e;
    border: none;
    box-sizing: border-box;
}
.form-picker {
    background: #f5f7fa;
    border-radius: 8px;
    padding: 10px 12px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 14px;
    color: #1a1a2e;
}
.placeholder {
    color: #bfbfbf;
}
.dialog-buttons {
    display: flex;
    gap: 12px;
    margin-top: 20px;
}
.dialog-btn {
    flex: 1;
    text-align: center;
    padding: 12px 0;
    border-radius: 8px;
    font-size: 14px;
    font-weight: 500;
}
.dialog-btn-cancel {
    background: #f5f7fa;
    color: #595959;
}
.dialog-btn-submit {
    background: #1677ff;
    color: #ffffff;
}
</style>
