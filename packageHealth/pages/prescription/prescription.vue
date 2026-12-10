<template>
  <view class="page">
    <view class="nav"><view @click="goBack"><uni-icons type="arrowleft" size="22" color="#fff" /></view><text>运动处方</text><view class="space"></view></view>
    <view v-if="loading" class="notice">正在读取本周数据…</view>
    <view v-else-if="error" class="notice">{{ error }}</view>
    <view v-else-if="!params || !params.ready" class="notice"><text>{{ params?.reason || '请先保存最大摄氧量测试结果。' }}</text><view class="link" @click="openVo2">前往最大摄氧量测试</view></view>
    <template v-else-if="model">
      <view class="notice"><text>采用已保存 VO₂max {{ params.vo2max.toFixed(2) }}、静息心率 {{ params.hrRest }} bpm。</text><text>本周已有 {{ model.observedDays }} 天、{{ model.validHrMinutes }} 个 MET 分钟点，其中 {{ model.classifiedMinutes }} 分钟可分类。统计截止目前，缺失时段不补零。</text></view>
      <view v-if="!model.validHrMinutes" class="notice">本周暂无有效分钟心率，请先连接手环完成同步。</view>
      <template v-else>
        <view class="card">
          <text class="title">第一部分：身体活动剂量效应模型</text>
          <view class="reference"><text>设定最低推荐量：7.5 MET-h/week</text><text>最佳推荐范围：22.5–30 MET-h/week（3–4倍）</text></view>
          <view v-for="mode in modes" :key="mode.key" class="dose-block">
            <text class="section">{{ mode.label }}</text>
            <aim-met-dose :dose="model.total[mode.key].totalMetMin / 60" :mvpa="(model.total[mode.key].modMetMin + model.total[mode.key].vigMetMin) / 60" />
          </view>
          <text class="sub">总剂量按有效分钟的实际 MET 求和÷60。两套阈值使用相同实际 MET，总剂量一致；中、高强度分类和相应剂量可以不同。</text>
        </view>
        <view class="card">
          <text class="title">第二部分：阶段判定与处方建议</text>
          <view class="switch"><text v-for="mode in modes" :key="mode.key" :class="{active:selectedMode===mode.key}" @click="selectedMode=mode.key">{{ mode.label }}</text></view>
          <text class="section">1. 已记录剂量阶段</text>
          <view class="reference"><text>{{ phase }}</text><text>仅描述已记录时段，不代表整周完整活动量或个人疾病风险。</text></view>
          <text class="section">2. 本周PA分析</text>
          <view class="metric"><text>总剂量</text><text>{{ (stats.totalMetMin / 60).toFixed(2) }} MET-h/week</text></view>
          <view class="metric"><text>中等强度MPA</text><text>{{ timeText(stats.moderate) }} 分钟</text></view>
          <view class="metric"><text>高强度VPA</text><text>{{ timeText(stats.vigorous) }} 分钟</text></view>
          <view class="metric"><text>中等强度等效时间</text><text>{{ timeText(stats.moderate + 2 * stats.vigorous) }} 分钟</text></view>
          <view class="bars"><aim-activity-bars :bars="activityBars" :minimumMax="150" /></view>
          <text class="sub">每周参考目标：MPA150分钟或VPA75分钟，或二者等效组合。标准线与个性化结果分别统计。</text>
          <text class="section">3. 处方建议</text>
          <view class="reference"><text v-for="(item,i) in recommendations" :key="i">{{ i + 1 }}. {{ item }}</text></view>
          <text class="section">4. 已记录时段久坐统计</text>
          <view class="reference"><text>已记录久坐：{{ timeText(stats.sb) }} 分钟。</text><text>有可分类数据的 {{ classifiedDays }} 天，平均 {{ classifiedDays ? (stats.sb / classifiedDays / 60).toFixed(2) : '--' }} 小时/天。缺失时段未参与统计，无法据此判断全天久坐风险。</text></view>
        </view>
        <view class="card">
          <text class="title">第三部分：注意事项</text>
          <view class="reference"><text>1. 初阶者从低强度、短时间开始，逐步适应后增加负荷。</text><text>2. 每次运动前后安排5–10分钟热身与整理活动。</text><text>3. 根据自身感受、体能和恢复情况调整强度、时长与频率。</text><text>4. 运动中出现胸闷、头晕、恶心或明显疼痛时停止运动；症状持续时及时就医。</text><text>5. 本建议用于健康参考，不能替代医疗专业人员的个体评估。</text></view>
        </view>
      </template>
    </template>
  </view>
</template>
<script setup>
import { ref, computed, onUnmounted } from 'vue'
import { onShow, onHide, onUnload } from '@dcloudio/uni-app'
import AimMetDose from '@/components/aim-met-dose/aim-met-dose.vue'
import AimActivityBars from '@/components/aim-activity-bars/aim-activity-bars.vue'
import { getEffectiveMetParams, invalidateMetParamsCache } from '@/utils/metHelper.js'
import { metDateKey, metContext, metContextKey, loadMetWeek } from '@/utils/metData.js'

const loading=ref(false),error=ref(''),params=ref(null),model=ref(null),selectedMode=ref('standard')
const modes=[{key:'standard',label:'标准线'},{key:'custom',label:'个性化'}]
let visible=false,disposed=false,token=0,timer=null
const events=['hr-sync-done','step-full-history-sync-done','step-total-sync-done','step-data-refreshed','sport-records-synced']
const stats=computed(()=>model.value?.total[selectedMode.value])
const classifiedDays=computed(()=>model.value?.rows.filter(d=>d.coverage.classifiedMinutes>0).length||0)
const phase=computed(()=>{const dose=stats.value.totalMetMin/60;return dose<7.5?'已记录剂量低于设定最低推荐量':dose<22.5?'已记录剂量达到最低推荐量':dose<=30?'已记录剂量处于设定最佳范围':'已记录剂量超过设定最佳范围'})
const recommendations=computed(()=>{
  const s=stats.value,dose=s.totalMetMin/60,out=[]
  if(dose<7.5)out.push('已记录剂量距最低参考量还差'+(7.5-dose).toFixed(2)+' MET-h/week；请先确认本周记录覆盖情况。')
  if(model.value.classifiedMinutes&&s.moderate+2*s.vigorous<150)out.push('已记录中等强度等效时间距150分钟还差'+Math.max(0,150-s.moderate-2*s.vigorous)+'分钟，可根据适应情况逐步安排。')
  out.push('从能舒适完成的活动开始，循序渐进增加时间与强度，避免集中突击运动。')
  out.push('将有氧活动与适合自身能力的力量、柔韧性训练结合，并安排恢复。')
  out.push('定时起身活动；统计缺失不能当作没有运动或没有久坐。')
  return out
})
const activityBars=computed(()=>[{label:'MPA',known:!!model.value.classifiedMinutes,segments:[{value:stats.value.moderate,color:'#00c853'}]},{label:'VPA',known:!!model.value.classifiedMinutes,segments:[{value:stats.value.vigorous,color:'#ffa500'}]}])
const timeText=n=>model.value.classifiedMinutes?String(n):'--'
async function load(force=false){
  if(!visible||disposed)return
  const mine=++token,ctx=metContext(),key=metContextKey(ctx)
  const stale=()=>disposed||!visible||mine!==token||key!==metContextKey(metContext())
  loading.value=true;error.value='';model.value=null
  try{
    const p=await getEffectiveMetParams(ctx,force)
    if(stale())return
    params.value=p
    if(!p.ready){return}
    const data=await loadMetWeek(ctx,metDateKey(),p)
    if(stale())return
    model.value=data

  }catch(e){if(!stale()){error.value='本周数据读取失败，请稍后重试。';console.error('[运动处方]',e)}}
  finally{if(!stale())loading.value=false}
}
function refresh(){if(!visible||disposed)return;if(timer)clearTimeout(timer);timer=setTimeout(()=>{timer=null;load().catch(()=>{})},800)}
function changed(){++token;params.value=null;model.value=null;invalidateMetParamsCache();refresh()}
function suspend(){visible=false;++token;if(timer){clearTimeout(timer);timer=null}for(const e of events)uni.$off(e,refresh);uni.$off('vo2max-saved',changed);uni.$off('user-context-changed',changed)}
function cleanup(){disposed=true;suspend()}
onShow(()=>{visible=true;for(const e of events)uni.$on(e,refresh);uni.$on('vo2max-saved',changed);uni.$on('user-context-changed',changed);load(true).catch(()=>{})})
onHide(suspend);onUnload(cleanup);onUnmounted(cleanup)
const goBack=()=>uni.navigateBack()
const openVo2=()=>uni.navigateTo({url:'/packageSport/pages/sport-vo2max/sport-vo2max'})
</script>
<style scoped>
.page{min-height:100vh;background:#0a1628;padding:0 24rpx 48rpx;box-sizing:border-box;color:#fff}.nav{height:88rpx;margin-top:env(safe-area-inset-top);display:flex;align-items:center;justify-content:space-between;font-size:32rpx;font-weight:600}.space{width:44rpx}.card,.notice{background:#152540;border-radius:24rpx;padding:28rpx 24rpx;margin-bottom:24rpx}.notice{font-size:23rpx;line-height:1.8;color:#cedbec}.notice text{display:block}.title{display:block;font-size:31rpx;font-weight:600;margin-bottom:24rpx}.section{display:block;font-size:27rpx;font-weight:600;margin:26rpx 0 16rpx}.sub{display:block;font-size:22rpx;color:#b8c7db;line-height:1.7;margin:16rpx 0}.dose-block{margin-bottom:28rpx}.reference{padding:20rpx;background:#102036;border-radius:14rpx;font-size:24rpx;line-height:1.9;color:#d7e4f4}.reference text{display:block;margin-bottom:8rpx}.switch{display:flex;gap:20rpx;margin-bottom:24rpx}.switch text{padding:14rpx 24rpx;border-radius:30rpx;background:#253b57;font-size:24rpx}.switch text.active{background:#00a85a}.metric{display:flex;justify-content:space-between;gap:20rpx;font-size:24rpx;padding:16rpx 0;border-bottom:1rpx solid #304563}.metric text:last-child{color:#79e5b7;text-align:right}.link{color:#64e3aa;margin-top:20rpx}
</style>