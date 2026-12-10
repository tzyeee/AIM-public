<template>
  <view class="plot" @touchstart="inspect">
    <canvas canvas-id="plot" id="plot" class="canvas" :disable-scroll="true"></canvas>
    <text v-if="tip" class="tip">{{ tip }}</text>
  </view>
</template>
<script>
import { chartScale } from '@/utils/chartScale.js'
// Lightweight native canvas line chart. Missing samples remain gaps; no fabricated interpolation.
export default {
  name:'AimLineChart',
  props:{chartData:{type:Object,default:()=>({categories:[],series:[]})},opts:{type:Object,default:()=>({})},canvasId:String,type:String,canvas2d:Boolean},
  data:()=>({tip:'',width:0,height:0,left:0,top:0,drawToken:0}),
  watch:{chartData:{deep:true,handler(){this.queueDraw()}},opts:{deep:true,handler(){this.queueDraw()}}},
  mounted(){this.queueDraw()},
  beforeUnmount(){this.drawToken++},
  methods:{
    queueDraw(){const token=++this.drawToken;this.$nextTick(()=>{uni.createSelectorQuery().in(this).select('.plot').boundingClientRect(r=>{if(!r||token!==this.drawToken)return;this.width=r.width;this.height=r.height;this.left=r.left;this.top=r.top;this.draw()}).exec()})},
    draw(){
      const w=this.width,h=this.height;if(w<80||h<80)return
      const c=uni.createCanvasContext('plot',this),cats=this.chartData.categories||[],series=this.chartData.series||[]
      const values=series.flatMap(s=>(s.data||[]).filter(v=>v!==null&&v!==undefined&&Number.isFinite(Number(v))).map(Number))
      const configured=this.opts.yAxis||{}
      const marks=this.opts.extra?.markLine?.data||[]
      const {lo,hi,ticks,decimals}=chartScale(values,configured,marks)
      const L=44,R=12,T=28,B=32,W=w-L-R,H=h-T-B,N=Math.max(cats.length,...series.map(s=>(s.data||[]).length),2)
      const x=i=>L+(i/(N-1))*W,y=v=>T+(hi-v)/(hi-lo)*H
      c.setFillStyle('#fff');c.fillRect(0,0,w,h);c.setFontSize(10);c.setLineWidth(0.5)
      c.setFillStyle('#333');c.setTextAlign('left');if(configured.title)c.fillText(configured.title,L,14)
      for(const v of ticks){
        const yy=y(v);c.setStrokeStyle('#ccd1d7');c.setLineDash([2,3],0);c.beginPath();c.moveTo(L,yy);c.lineTo(w-R,yy);c.stroke()
        c.setFillStyle('#333');c.setTextAlign('right');c.fillText(String(Number(v.toFixed(decimals))),L-5,yy+3)
      }
      const indices=this.opts.xAxis?.tickIndices || Array.from({length:Math.min(6,N)},(_,j)=>Math.round(j*(N-1)/(Math.min(6,N)-1)))
      for(let j=0;j<indices.length;j++){
        const i=indices[j],xx=x(i);c.setStrokeStyle('#e1e4e8');c.beginPath();c.moveTo(xx,T);c.lineTo(xx,h-B);c.stroke()
        c.setFillStyle('#333');c.setTextAlign(j===0?'left':j===indices.length-1?'right':'center');c.fillText(String(this.opts.xAxis?.tickLabels?.[j]??cats[i]??''),xx,h-10)
      }
      c.setLineDash([],0);c.setStrokeStyle('#555');c.strokeRect(L,T,W,H)
      for(const m of marks){if(!Number.isFinite(m.value)||m.value<lo||m.value>hi)continue;c.setStrokeStyle(m.color||'#b47b25');c.setLineWidth(0.7);c.setLineDash([4,3],0);c.beginPath();c.moveTo(L,y(m.value));c.lineTo(w-R,y(m.value));c.stroke()}
      c.setLineDash([],0)
      for(const s of series){
        c.setStrokeStyle(s.color||'#0000ee');c.setLineWidth(1);c.beginPath();let drawing=false
        for(let i=0;i<(s.data||[]).length;i++){
          const v=s.data[i]
          if(v===null||v===undefined||!Number.isFinite(Number(v))){drawing=false;continue}
          if(drawing)c.lineTo(x(i),y(Number(v)));else c.moveTo(x(i),y(Number(v)))
          drawing=true
        }c.stroke()
        // A single minute/day is still visible even when both neighbours are missing.
        c.setFillStyle(s.color||'#0000ee')
        for(let i=0;i<(s.data||[]).length;i++){const v=s.data[i];if(v==null||!Number.isFinite(Number(v)))continue;const prev=s.data[i-1],next=s.data[i+1];if(prev==null&&next==null){c.beginPath();c.arc(x(i),y(Number(v)),1.8,0,Math.PI*2);c.fill()}}
      }
      c.draw()
    },
    inspect(e){
      const touch=e.touches&&e.touches[0];if(!touch)return
      const px=touch.x!=null?touch.x:touch.clientX-this.left,cats=this.chartData.categories||[]
      if(!cats.length)return
      const i=Math.max(0,Math.min(cats.length-1,Math.round((px-40)/Math.max(1,this.width-52)*(cats.length-1))))
      const vals=(this.chartData.series||[]).map(s=>`${s.name||''}: ${s.data?.[i]==null?'缺失':s.data[i]}`)
      this.tip=`${cats[i]}  ${vals.join(' · ')}`
    }
  }
}
</script>
<style scoped>
.plot{position:relative;width:100%;height:100%;min-height:220px;background:#fff}.canvas{width:100%;height:100%}.tip{position:absolute;left:40px;top:4px;padding:4px 6px;max-width:75%;font-size:11px;color:#222;background:rgba(255,255,255,.92);pointer-events:none}
</style>