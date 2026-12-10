<template>
  <view class="page">
    <view class="nav"><view @click="goBack"><uni-icons type="arrowleft" size="22" color="#fff" /></view><text>每日MPA</text><view class="space"></view></view>
    <view class="date-row"><text @click="shiftDay(-1)">‹</text><picker mode="date" :value="selectedDate" :end="today" @change="pickDate"><text>{{ selectedDate }}</text></picker><text @click="shiftDay(1)">›</text></view>
    <view v-if="loading" class="notice">正在读取数据…</view>
    <view v-else-if="error" class="notice">{{ error }}</view>
    <view v-else-if="!params || !params.ready" class="notice"><text>{{ params?.reason || '请先保存最大摄氧量测试结果。' }}</text><view class="link" @click="openVo2">前往最大摄氧量测试</view></view>
    <template v-else-if="model">
      <view class="notice">
        <text>采用已保存 VO₂max {{ params.vo2max.toFixed(2) }}；METmax {{ params.METmax.toFixed(2) }}。</text>
        <text>静息心率 {{ params.hrRest }}；HRmax {{ params.HRmax.toFixed(1) }}；HR_VT1 {{ params.HR_VT1.toFixed(2) }}；HR_VT2 {{ params.HR_VT2.toFixed(2) }} bpm。</text>
      </view>
      <view v-if="!model.coverage.validHrMinutes" class="notice">当天暂无有效分钟心率，请连接手环完成同步。</view>
      <template v-else>
        <view v-for="mode in modes" :key="'line-'+mode.key" class="card">
          <text class="title">每分钟 MET 变化（{{ mode.label }}）</text>
          <text class="sub">{{ mode.key === 'standard' ? '参考线：1.5、3、6 MET' : '参考线：1.5、'+params.MET_VT1.toFixed(2)+'、'+params.MET_VT2.toFixed(2)+' MET' }}</text>
          <view class="plot"><aim-line-chart :opts="chartOpts(mode.key)" :chartData="chartData(mode.key)" /></view>
        </view>
        <view class="notice"><text>已有 {{ model.coverage.validHrMinutes }} 个 MET 分钟点，{{ model.coverage.classifiedMinutes }} 分钟同时有步数，可用于强度分类。</text><text v-if="model.coverage.missingStepMinutes">另有 {{ model.coverage.missingStepMinutes }} 分钟缺少步数，保持未分类；缺失分钟不补零、不计久坐。</text><text>两张图使用同一实际 MET；参考阈值不同，分类结果可不同。</text></view>
        <view v-for="mode in modes" :key="mode.key" class="card">
          <text class="title">{{ mode.label }} · MPA vs VPA 运动时间</text>
          <aim-activity-bars :bars="timeBars(mode.key)" :minimumMax="30" />
          <text class="sub">MPA {{ model.coverage.classifiedMinutes ? stat(mode.key).moderate : '--' }}/30 分钟；VPA {{ model.coverage.classifiedMinutes ? stat(mode.key).vigorous : '--' }}/15 分钟</text>
          <text class="section">步数强度分布（{{ mode.label }}）</text>
          <aim-activity-bars :bars="stepBars(mode.key)" unit="步" />
          <text class="sub">中高强度步数：{{ model.coverage.classifiedMinutes ? stat(mode.key).steps.moderate + stat(mode.key).steps.vigorous : '--' }} / 6000 步</text>
          <text class="section">已记录时段久坐统计（{{ mode.label }}）</text>
          <text class="value">{{ model.coverage.classifiedMinutes ? (stat(mode.key).sb / 60).toFixed(2) : '--' }} 小时</text>
          <text class="sub">覆盖 {{ model.coverage.classifiedMinutes }} 个可分类分钟，无法据此判断全天久坐风险。</text>
        </view>
        <view class="notice">步频不足30步/分钟或 MET 低于1.5时，按久坐分类；运动模式不改变此规则。</view>
        <view class="reminder">建议每日20:00安排运动</view>
      </template>
    </template>
  </view>
</template>
<script setup>
import { ref, onUnmounted } from 'vue'
import { onLoad, onShow, onHide, onUnload } from '@dcloudio/uni-app'
import AimLineChart from '@/components/aim-line-chart/aim-line-chart.vue'
import AimActivityBars from '@/components/aim-activity-bars/aim-activity-bars.vue'
import { getEffectiveMetParams, invalidateMetParamsCache, metChartOptions } from '@/utils/metHelper.js'
import { metDateKey, metContext, metContextKey, dayStart, MET_DAY, loadMetDay } from '@/utils/metData.js'
import { syncHistory } from '@/utils/bleManager.js'

const today=ref(metDateKey()),selectedDate=ref(today.value),loading=ref(false),error=ref(''),params=ref(null),model=ref(null)
const modes=[{key:'standard',label:'标准线'},{key:'custom',label:'个性化'}]
let visible=false,disposed=false,token=0,timer=null
const events=['hr-sync-done','step-full-history-sync-done','step-total-sync-done','step-data-refreshed','sport-records-synced']
onLoad(options=>{if(/^\d{4}-\d{2}-\d{2}$/.test(options?.date||''))selectedDate.value=options.date})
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
    const data=await loadMetDay(ctx,date,p)
    if(stale())return
    model.value=data

  }catch(e){if(!stale()){error.value='数据读取失败，请稍后重试。';console.error('[每日MPA]',e)}}
  finally{if(!stale())loading.value=false}
}
function stat(mode){return model.value.dayStats[mode]}
function chartOpts(mode){return metChartOptions(params.value,mode)}
function chartData(mode){const rows=mode==='standard'?model.value.chartStandardData:model.value.chartCustomData;return{categories:Array.from({length:1440},(_,i)=>String(Math.floor(i/60)).padStart(2,'0')+':'+String(i%60).padStart(2,'0')),series:[{name:'实际 MET',color:'#0000ee',data:rows.map(p=>p?p.met:null)}]}}
function bars(mode,items){const s=stat(mode),known=model.value.coverage.classifiedMinutes>0;return items.map(item=>({label:item[0],known,segments:[{value:item[1](s),color:item[2]}]}))}
function timeBars(mode){return bars(mode,[['MPA',s=>s.moderate,'#00c853'],['VPA',s=>s.vigorous,'#ffa500']])}
function stepBars(mode){return bars(mode,[['低强度',s=>s.steps.low,'#4d9fff'],['中等强度',s=>s.steps.moderate,'#00c853'],['高强度',s=>s.steps.vigorous,'#ffa500']])}
function refresh(){if(!visible||disposed)return;if(timer)clearTimeout(timer);timer=setTimeout(()=>{timer=null;load().catch(()=>{})},800)}
function changed(){++token;params.value=null;model.value=null;invalidateMetParamsCache();refresh()}
function suspend(){visible=false;++token;if(timer){clearTimeout(timer);timer=null}for(const e of events)uni.$off(e,refresh);uni.$off('vo2max-saved',changed);uni.$off('user-context-changed',changed)}
function cleanup(){disposed=true;suspend()}
onShow(()=>{visible=true;today.value=metDateKey();for(const e of events)uni.$on(e,refresh);uni.$on('vo2max-saved',changed);uni.$on('user-context-changed',changed);load(true).catch(()=>{});syncHistory().catch(e=>console.warn('[每日MPA] 同步未完成',e))})
onHide(suspend);onUnload(cleanup);onUnmounted(cleanup)
function pickDate(e){selectedDate.value=e.detail.value;load().catch(()=>{})}
function shiftDay(n){const key=metDateKey(dayStart(selectedDate.value)+n*MET_DAY);if(key>today.value)return;selectedDate.value=key;load().catch(()=>{})}
const goBack=()=>uni.navigateBack()
const openVo2=()=>uni.navigateTo({url:'/packageSport/pages/sport-vo2max/sport-vo2max'})
</script>
<style scoped>
.page{min-height:100vh;background:#0a1628;padding:0 24rpx 48rpx;box-sizing:border-box;color:#fff}.nav{height:88rpx;margin-top:env(safe-area-inset-top);display:flex;align-items:center;justify-content:space-between;font-size:32rpx;font-weight:600}.space{width:44rpx}.date-row{display:flex;justify-content:space-between;align-items:center;padding:24rpx 12rpx;font-size:28rpx}.date-row>text{padding:0 24rpx;font-size:44rpx}.card,.notice{background:#152540;border-radius:24rpx;padding:28rpx 24rpx;margin-bottom:24rpx}.notice{font-size:23rpx;line-height:1.8;color:#cedbec}.notice text{display:block}.title{display:block;font-size:30rpx;font-weight:600;margin-bottom:18rpx}.sub{display:block;font-size:22rpx;color:#b8c7db;line-height:1.7;margin:16rpx 0}.plot{height:560rpx;min-height:280px;background:#fff}.section{display:block;font-size:28rpx;font-weight:600;margin-top:36rpx}.value{display:block;font-size:40rpx;color:#79e5b7;margin:20rpx 0}.link,.reminder{color:#64e3aa;margin-top:20rpx}.reminder{padding:24rpx;background:#08292b;border-radius:20rpx;font-size:26rpx}
</style>