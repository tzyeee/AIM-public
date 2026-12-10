<template>
  <view class="activity-bars">
    <text class="unit">{{ unit }}</text>
    <view class="columns">
      <view v-for="(bar,i) in bars" :key="i" class="column">
        <text class="number">{{ bar.known === false ? '--' : format(total(bar)) }}</text>
        <view class="well">
          <view v-if="bar.known !== false" class="stack" :style="{height:height(total(bar))+'%'}">
            <view v-for="(seg,j) in bar.segments" :key="j" class="segment" :style="{flex:Number(seg.value)||0,background:seg.color}">
              <text v-if="seg.value > 0 && seg.value / maximum > 0.08" class="inside">{{ format(seg.value) }}</text>
            </view>
          </view>
        </view>
        <text class="label">{{ bar.label }}</text>
      </view>
    </view>
    <view v-if="legend.length" class="legend">
      <view v-for="item in legend" :key="item.label" class="legend-item"><view class="swatch" :style="{background:item.color}"></view><text>{{ item.label }}</text></view>
    </view>
  </view>
</template>
<script>
export default {
  name:'AimActivityBars',
  props:{bars:{type:Array,default:()=>[]},legend:{type:Array,default:()=>[]},unit:{type:String,default:'分钟'},minimumMax:{type:Number,default:1}},
  computed:{maximum(){return Math.max(this.minimumMax,1,...this.bars.map(this.total))}},
  methods:{total(bar){return (bar.segments||[]).reduce((n,s)=>n+(Number(s.value)||0),0)},height(n){return Math.max(0,Math.min(100,n/this.maximum*100))},format(n){return String(Number(Number(n||0).toFixed(1)))}}
}
</script>
<style scoped>
.activity-bars{position:relative;width:100%;padding-top:24rpx}.unit{font-size:20rpx;color:#b8c7db}.columns{display:flex;gap:12rpx;height:350rpx;margin-top:12rpx;border-bottom:1rpx solid #718096}.column{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center}.number{font-size:22rpx;color:#fff;height:36rpx}.well{flex:1;width:70%;display:flex;align-items:flex-end;border-bottom:1rpx solid #718096}.stack{width:100%;display:flex;flex-direction:column-reverse}.segment{width:100%;min-height:0;display:flex;align-items:center;justify-content:center;overflow:hidden}.inside{font-size:18rpx;color:#fff}.label{height:52rpx;font-size:20rpx;color:#dbe6f6;text-align:center;padding-top:10rpx}.legend{display:flex;flex-wrap:wrap;justify-content:center;gap:20rpx;margin-top:22rpx}.legend-item{display:flex;align-items:center;gap:6rpx;font-size:20rpx;color:#dbe6f6}.swatch{width:16rpx;height:16rpx;border-radius:3rpx}
</style>