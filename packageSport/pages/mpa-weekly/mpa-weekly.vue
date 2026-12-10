<template>
  <view class="page">
    <view class="nav"><view @click="goBack"><uni-icons type="arrowleft" size="22" color="#fff" /></view><text>每周MPA</text><view class="space"></view></view>
    <view class="date-row"><text @click="shiftWeek(-1)">‹</text><picker mode="date" :value="selectedDate" :end="today" @change="pickDate"><text>{{ rangeText }}</text></picker><text @click="shiftWeek(1)">›</text></view>
    <view v-if="loading" class="notice">正在读取本周数据…</view>
    <view v-else-if="error" class="notice">{{ error }}</view>
    <view v-else-if="!params || !params.ready" class="notice"><text>{{ params?.reason || '请先保存最大摄氧量测试结果。' }}</text><view class="link" @click="openVo2">前往最大摄氧量测试</view></view>
    <template v-else-if="model">
      <view class="notice"><text>采用已保存 VO₂max {{ params.vo2max.toFixed(2) }}、静息心率 {{ params.hrRest }} bpm。</text><text>本周已有 {{ model.observedDays }} 天、{{ model.validHrMinutes }} 个 MET 分钟点；{{ model.classifiedMinutes }} 分钟同时有步数，可分类。缺失分钟和未来日期不补零。</text></view>
      <view v-if="!model.validHrMinutes" class="notice">本周暂无有效分钟心率，请连接手环完成同步。</view>
      <template v-else>
        <view v-for="mode in modes" :key="'days-'+mode.key" class="card">
          <text class="title">每日强度时间总计（{{ mode.label }}）</text>
          <text class="sub">{{ mode.key === 'standard' ? '阈值：1.5、3、6 MET' : '阈值：1.5、'+params.MET_VT1.toFixed(2)+'、'+params.MET_VT2.toFixed(2)+' MET' }}</text>
          <aim-activity-bars :bars="dailyBars(mode.key)" :legend="intensityLegend" />
        </view>
        <view v-for="mode in modes" :key="mode.key" class="card">
          <text class="title">每周身体活动时间（{{ mode.label }}）</text>
          <aim-activity-bars :bars="timeBars(mode.key)" :minimumMax="150" />
          <text class="sub">MPA：{{ minuteText(stat(mode.key).moderate) }}/150 分钟；VPA：{{ minuteText(stat(mode.key).vigorous) }}/75 分钟。</text>
          <text class="sub">中等强度等效时间：{{ minuteText(stat(mode.key).moderate + 2 * stat(mode.key).vigorous) }} 分钟（MPA＋2×VPA）。</text>
          <text class="section">PA构成分布（{{ mode.label }}）</text>
          <text class="sub">按分钟统计中、高强度时间；运动包含普通运动与最大摄氧量测试；分钟与运动时段有交集即归为运动，同一分钟仅计一次。</text>
          <aim-activity-bars :bars="compositionBars(mode.key)" :legend="mvpaLegend" />
          <view class="metric"><text>中高强度PA总时间</text><text>{{ minuteText(stat(mode.key).moderate + stat(mode.key).vigorous) }} 分钟</text></view>
          <view class="metric"><text>运动中高强度PA</text><text>{{ minuteText(stat(mode.key).sport.moderate + stat(mode.key).sport.vigorous) }} 分钟</text></view>
          <view class="metric"><text>非运动中高强度PA</text><text>{{ minuteText(stat(mode.key).nonSport.moderate + stat(mode.key).nonSport.vigorous) }} 分钟</text></view>
          <text class="section">每周PA推荐量剂量效应曲线（{{ mode.label }}）</text>
          <aim-met-dose :dose="stat(mode.key).totalMetMin / 60" :mvpa="(stat(mode.key).modMetMin + stat(mode.key).vigMetMin) / 60" />
          <text class="sub">总剂量＝有效分钟的实际 MET 求和÷60；另列中高强度剂量。两套阈值共用同一实际 MET，总剂量相同，分类剂量可不同。</text>
          <text class="sub">已记录久坐 {{ minuteText(stat(mode.key).sb) }} 分钟，仅代表有心率和步数的时段，不能据此判断全天风险。</text>
        </view>
      </template>
    </template>
  </view>
</template>
<script setup>
import { ref, computed, onUnmounted } from 'vue'
import { onShow, onHide, onUnload } from '@dcloudio/uni-app'
import AimActivityBars from '@/components/aim-activity-bars/aim-activity-bars.vue'
import AimMetDose from '@/components/aim-met-dose/aim-met-dose.vue'
import { getEffectiveMetParams, invalidateMetParamsCache } from '@/utils/metHelper.js'
import { metDateKey, mondayKey, dayStart, MET_DAY, metContext, metContextKey, loadMetWeek } from '@/utils/metData.js'
import { syncHistory } from '@/utils/bleManager.js'

const today=ref(metDateKey()),selectedDate=ref(today.value),loading=ref(false),error=ref(''),params=ref(null),model=ref(null)
const modes=[{key:'standard',label:'标准线'},{key:'custom',label:'个性化'}]
const intensityLegend=[{key:'sb',label:'久坐',color:'#718096'},{key:'low',label:'低强度',color:'#4d9fff'},{key:'moderate',label:'中等强度',color:'#00c853'},{key:'vigorous',label:'高强度',color:'#ffa500'}]
const mvpaLegend=intensityLegend.slice(2)
const rangeText=computed(()=>mondayKey(selectedDate.value)+' — '+metDateKey(dayStart(mondayKey(selectedDate.value))+6*MET_DAY))
let visible=false,disposed=false,token=0,timer=null
const events=['hr-sync-done','step-full-history-sync-done','step-total-sync-done','step-data-refreshed','sport-records-synced']
async function load(force=false){
  if(!visible||disposed)return
  const mine=++token,ctx=metContext(),key=metContextKey(ctx),date=selectedDate.value
  const stale=()=>disposed||!visible||mine!==token||key!==metContextKey(metContext())||date!==selectedDate.value
  loading.value=true;error.value='';model.value=null
  try{
    const p=await getEffectiveMetParams(ctx,force)
    if(stale())return
    params.value=p
    if(!p.ready){return}
    const data=await loadMetWeek(ctx,date,p)
    if(stale())return
    model.value=data

  }catch(e){if(!stale()){error.value='本周数据读取失败，请稍后重试。';console.error('[每周MPA]',e)}}
  finally{if(!stale())loading.value=false}
}
function stat(mode){return model.value.total[mode]}
function minuteText(n){return model.value.classifiedMinutes?String(n):'--'}
function dailyBars(mode){return model.value.rows.map((day,i)=>({label:['周一','周二','周三','周四','周五','周六','周日'][i],known:day.coverage.classifiedMinutes>0,segments:intensityLegend.map(item=>({value:day[mode][item.key],color:item.color}))}))}
function timeBars(mode){const s=stat(mode),known=model.value.classifiedMinutes>0;return[{label:'MPA',known,segments:[{value:s.moderate,color:'#00c853'}]},{label:'VPA',known,segments:[{value:s.vigorous,color:'#ffa500'}]},{label:'MPA＋VPA',known,segments:[{value:s.moderate+s.vigorous,color:'#4d9fff'}]}]}
function compositionBars(mode){const s=stat(mode),known=model.value.classifiedMinutes>0;return[{label:'总PA',data:s},{label:'运动PA',data:s.sport},{label:'非运动PA',data:s.nonSport}].map(row=>({label:row.label,known,segments:mvpaLegend.map(item=>({value:row.data[item.key],color:item.color}))}))}
function refresh(){if(!visible||disposed)return;if(timer)clearTimeout(timer);timer=setTimeout(()=>{timer=null;load().catch(()=>{})},800)}
function changed(){++token;params.value=null;model.value=null;invalidateMetParamsCache();refresh()}
function suspend(){visible=false;++token;if(timer){clearTimeout(timer);timer=null}for(const e of events)uni.$off(e,refresh);uni.$off('vo2max-saved',changed);uni.$off('user-context-changed',changed)}
function cleanup(){disposed=true;suspend()}
onShow(()=>{visible=true;today.value=metDateKey();for(const e of events)uni.$on(e,refresh);uni.$on('vo2max-saved',changed);uni.$on('user-context-changed',changed);load(true).catch(()=>{});syncHistory().catch(e=>console.warn('[每周MPA] 同步未完成',e))})
onHide(suspend);onUnload(cleanup);onUnmounted(cleanup)
function pickDate(e){selectedDate.value=e.detail.value;load().catch(()=>{})}
function shiftWeek(n){const key=metDateKey(dayStart(mondayKey(selectedDate.value))+n*7*MET_DAY);if(key>today.value)return;selectedDate.value=key;load().catch(()=>{})}
const goBack=()=>uni.navigateBack()
const openVo2=()=>uni.navigateTo({url:'/packageSport/pages/sport-vo2max/sport-vo2max'})
</script>
<style scoped>
.page{min-height:100vh;background:#0a1628;padding:0 24rpx 48rpx;box-sizing:border-box;color:#fff}.nav{height:88rpx;margin-top:env(safe-area-inset-top);display:flex;align-items:center;justify-content:space-between;font-size:32rpx;font-weight:600}.space{width:44rpx}.date-row{display:flex;align-items:center;justify-content:space-between;padding:24rpx 0;font-size:23rpx}.date-row>text{padding:0 16rpx;font-size:44rpx}.card,.notice{background:#152540;border-radius:24rpx;padding:28rpx 24rpx;margin-bottom:24rpx}.notice{font-size:23rpx;line-height:1.8;color:#cedbec}.notice text{display:block}.title{display:block;font-size:30rpx;font-weight:600;margin-bottom:18rpx}.section{display:block;font-size:28rpx;font-weight:600;margin:36rpx 0 20rpx}.sub{display:block;font-size:22rpx;color:#b8c7db;line-height:1.7;margin:16rpx 0}.metric{display:flex;justify-content:space-between;gap:20rpx;font-size:24rpx;padding:16rpx 0;border-bottom:1rpx solid #304563}.metric text:last-child{color:#79e5b7;text-align:right}.link{color:#64e3aa;margin-top:20rpx}
</style>