<template>
  <view>
    <view class="plot"><aim-line-chart :chartData="data" :opts="opts" /></view>
    <text class="amount">总剂量：{{ dose.toFixed(2) }} MET-h/week</text>
    <text class="note">中高强度剂量：{{ mvpa.toFixed(2) }} MET-h/week</text>
    <text class="note">最小推荐量7.5 MET-h/week；最佳范围22.5–30（3–4倍）。曲线为剂量效应示意，不用于预测个人疾病风险。</text>
  </view>
</template>
<script>
import AimLineChart from '@/components/aim-line-chart/aim-line-chart.vue'
const points=[[0,100],[7.5,55],[22.5,40],[30,35],[50,30]]
function relative(x){for(let i=1;i<points.length;i++)if(x<=points[i][0]){const a=points[i-1],b=points[i];return a[1]+(b[1]-a[1])*(x-a[0])/(b[0]-a[0])}return 30}
export default {
  name:'AimMetDose',components:{AimLineChart},props:{dose:{type:Number,default:0},mvpa:{type:Number,default:0}},
  computed:{
    maximum(){return Math.max(50,Math.ceil(this.dose*1.1/10)*10)},
    data(){const categories=Array.from({length:1001},(_,i)=>Number((i*this.maximum/1000).toFixed(2))),dot=new Array(1001).fill(null),i=Math.min(1000,Math.round(this.dose/this.maximum*1000));dot[i]=relative(this.dose);return{categories,series:[{name:'模型相对值',color:'#0000ee',data:categories.map(relative)},{name:'本周总剂量',color:'#00a85a',data:dot}]}},
    opts(){const ticks=[0,7.5,22.5,30,this.maximum];return{yAxis:{min:0,max:100,title:'模型相对值'},xAxis:{tickIndices:ticks.map(n=>Math.round(n/this.maximum*1000)),tickLabels:ticks.map(String)}}}
  }
}
</script>
<style scoped>
.plot{width:100%;height:520rpx;min-height:260px;background:#fff}.amount{display:block;color:#6de5b1;font-size:27rpx;margin-top:20rpx}.note{display:block;color:#b8c7db;font-size:22rpx;line-height:1.7;margin-top:10rpx}
</style>