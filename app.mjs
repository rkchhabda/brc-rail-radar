import {state,services,istSeconds,clock} from './motion.mjs'
const $=s=>document.querySelector(s)
const operator=location.search==='?operator'
if(operator){
  $('h1').textContent='Operator board'
  $('#details').innerHTML='<fieldset><label>Search train <input id="query" type="search"></label> <label>Station <select id="station"><option value="0">Surat</option><option value="1" selected>Bharuch</option><option value="2">Vadodara</option></select></label> <label>Replay IST <input id="replay" type="time" step="1"></label><p class="board"></p><a href="/review">Private PDF sample review</a></fieldset>'
}
function tick(){
  const now=Date.now(), replay=operator && $('#replay').value
  const s=replay?replay.split(':').reduce((n,v,i)=>n+Number(v)*[3600,60,1][i],0):istSeconds(now)
  $('time').textContent=clock(now)+' IST'
  const cards=[]
  services.forEach((train,i)=>{
    const {x,status}=state(train,s+1800),el=document.querySelectorAll('i')[i]
    el.style.left=x*50+'%'; el.textContent=train.number+(i?' ◀':' ▶')
    cards.push('<article><b>'+train.number+' · '+train.direction+'</b><br>'+status+(x===1?' at Bharuch':'')+'</article>')
  })
  if(!operator) $('#details').innerHTML=cards.join('')
  else {
    const fmt=t=>new Date((Math.floor((s+1800)/3600)*3600-1800+t)*1000).toISOString().slice(11,19)
    $('.board').textContent=services.filter(t=>t.number.includes($('#query').value)).map(t=>{
      const [,a,d]=t.visits.find(v=>v[0]===Number($('#station').value))
      return t.number+' '+t.direction+' · '+(a===d?'Scheduled visit '+fmt(a):'Halt '+fmt(a)+' – '+fmt(d))
    }).join('\n') || 'No matching services'
  }
  $('#health').textContent=(replay?'Operator replay':'Rendering')+' · '+clock(now).split(', ').at(-1)
}
tick();setInterval(tick,500);document.addEventListener('input',tick)


