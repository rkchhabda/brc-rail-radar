export const MAIN_SECTIONS = [
  'Surat – Bharuch – Vadodara',
  'Vadodara – Anand – Ahmedabad',
  'Vadodara – Godhra',
]

// Single-line direction comes from train numbers. Boundaries belong to
// both adjoining paths, while any one edge belongs to only one board.
const boards = [
  ['ST–MYG · BH–DGFJ', ['ST URN KSE GTX SYN KIM KSB PAO AKV BH CVJ NIU VRE PLJ LKD MYG', 'BH DGFJ']],
  ['MYG–BRC–BJW · BRC–PIO · BJW–CYI', ['MYG ITA VRM MPR VS BRC', 'BRC BJW', 'BRC CYI PIO', 'BJW CYI']],
  ['BJW–GER · ANND–CBY · VDA–KTNA · ND–MDSA · KBRV–VTL', ['BJW RNO NDR VDA ADD VXD ANND KBRV UTD ND GTE MHD NEP KANJ BJD GER',
    'ANND VLYN KRYR AGAS BHAL PTD PNDR NTN TRP YVP SAY KLWD CBY', 'VDA BO BCHN KTNA', 'ND MDSA', 'KBRV VTL']],
  ['PIO–GDA · ANND–GDA · VS–PRTN–DB–CTD–TDRD · DB–EKNR · MYG–DB', [
    'PIO SMLA CPN BKRL DRL KRSA GDA', 'ANND SNA BAJ UMH DK SVL TBA TUWA VKG GDA',
    'PRTN KEP TWV DB', 'DB VRJ CDD GDWR EKNR', 'DB VAN AMLP SAK CCP JJW BDE JBU SSKL PAVI TJH PQT CTD PLRD MTSI ABRV ARPR KADA JOBT DAKD TDRD', 'VS PRTN', 'MYG DB']]
]
export const MONITORING_GROUPS = boards.map(([description,lines],i)=>{
  const paths=lines.map(line=>line.split(' '))
  return {id:'group-'+(i+1),name:['ST','BRC','GER','GDA'][i]+' Board',description,paths,
    stations:[...new Set(paths.flat())],unresolved:[]}
})

// Only follow contiguous segments on a known alignment. Do not join
// alternative routes through Anand/Godhra or guess from longitude.
const [south,centre,north,east]=MONITORING_GROUPS.map(g=>g.paths)
const alignments=[
  [south[0],centre[0],centre[1],north[0]], [south[0],centre[0],centre[2],east[0]],
  ...MONITORING_GROUPS.flatMap(g=>g.paths.map(path=>[path])), [east[5],east[2],east[3]], [east[5],east[2],east[4]]
]
const routes=new Map()
// Expand express legs into physical sections for schematic rendering.
const doublePaths=new Set([south[0], centre[0], centre[1], centre[2], north[0], east[0], east[1]])
const track=new Map(), itineraries=new Map()
for(const chain of alignments){
  const codes=[chain[0][0]], edge=[]
  for(const path of chain){
    const id=MONITORING_GROUPS.find(g=>g.paths.includes(path)).id
    for(const code of path.slice(1)){
      const prev=codes.at(-1)
      const type=doublePaths.has(path)?'Double':'Single'
      track.set(prev+'/'+code,type)
      track.set(code+'/'+prev,type)
      codes.push(code);edge.push(id)
    }
  }
  for(let i=0;i<codes.length;i++) for(let j=i+1;j<codes.length;j++){
    const groups=[...new Set(edge.slice(i,j))]
    routes.set(codes[i]+'/'+codes[j],{direction:'DOWN',groups})
    routes.set(codes[j]+'/'+codes[i],{direction:'UP',groups:[...groups].reverse()})
    itineraries.set(codes[i]+'/'+codes[j],codes.slice(i,j+1))
    itineraries.set(codes[j]+'/'+codes[i],codes.slice(i,j+1).reverse())
  }
}
// BRC–PRTN is a branch service with a board boundary at VS.
// Classify each side separately when a dated report identifies it.
routes.set('BRC/PRTN',{direction:'UNASSIGNED',groups:['group-2','group-4']})
routes.set('PRTN/BRC',{direction:'UNASSIGNED',groups:['group-4','group-2']})
// The public BH–PRTN polyline passes MYG and VS, bypassing BRC.
// This labels the traversed boards, never the current handover point.
routes.set('BH/PRTN',{direction:'DOWN',groups:['group-1','group-2','group-4']})
routes.set('PRTN/BH',{direction:'UP',groups:['group-4','group-2','group-1']})

// These public timetable legs join routes with different directions.
// Keep the ordered board sequence without inferring one direction for the leg.
for(const [a,b,first,second] of [
  ['ANND','CYI','group-3','group-2'],
  ['ND','CYI','group-3','group-2'],
  ['GER','CYI','group-3','group-2'],
  ['ND','GDA','group-3','group-4'],
  ['GER','GDA','group-3','group-4']
]){
  routes.set(a+'/'+b,{direction:'UNASSIGNED',groups:[first,second]})
  routes.set(b+'/'+a,{direction:'UNASSIGNED',groups:[second,first]})
}

for(const [a,via,b] of [['BRC','VS','PRTN'],['BH','VS','PRTN'],['ANND','BJW','CYI'],['ND','BJW','CYI'],['GER','BJW','CYI'],['ND','ANND','GDA'],['GER','ANND','GDA']]){
  const codes=itineraries.get(a+'/'+via).concat(itineraries.get(via+'/'+b).slice(1))
  itineraries.set(a+'/'+b,codes)
  itineraries.set(b+'/'+a,[...codes].reverse())
}
export const itinerary=(a,b)=>itineraries.get(a+'/'+b)||[a,b]
export const trackType=(a,b)=>track.get(a+'/'+b)||'Unknown'
const types=new Map()
for(const [key,codes] of itineraries){
  const kinds=new Set(codes.slice(1).map((c,i)=>trackType(codes[i],c)))
  types.set(key,kinds.size===1?[...kinds][0]:'Mixed')
}
export const lineType=l=>types.get(l[1]+'/'+l[2])||'Unknown'
export function singleDirection(number){
  const n=String(number??'').trim()
  return /^\d+$/.test(n)?(Number(n.at(-1))%2?'DOWN':'UP'):'UNASSIGNED'
}
export function routeInfo(leg){
  const route=routes.get(leg[1]+'/'+leg[2]) || {direction:'UNASSIGNED',groups:[]}
  if(lineType(leg)==='Single') return {...route,direction:singleDirection(leg[0])}
  if(lineType(leg)==='Mixed') return {...route,direction:'UNASSIGNED'}
  return route
}

// An interpolated marker cannot establish which side of VS a service is on.
export function runningInfo(leg,report,now=Date.now()){
  const line=lineType(leg), base={...routeInfo(leg),line}
  if(line!=='Mixed'||![leg[1],leg[2]].includes('PRTN')) return base
  const e=report?.latest
  const fresh=t=>Number.isFinite(t)&&t<=now&&now-t<=1800000
  if(!e||report.eta||report.old||report.cancelled||report.diverted||!fresh(report.stamp)||!fresh(e.at)||
     e.at>report.stamp||String(report.number)!==String(leg[0])) return base
  const codes=itinerary(leg[1],leg[2]), i=codes.indexOf(e.code)
  if(i<0||i===codes.length-1) return base
  const rows=report.rows?.filter(r=>r.code===e.code)
  if(rows?.length!==1) return base
  const row=rows[0]
  const moved=e.event==='departed'&&row.depObserved&&row.dep===e.at
  const passed=e.event==='arrived'&&row.stops===false&&row.arrObserved&&row.arr===e.at
  if(!moved&&!passed) return base
  const segment=[leg[0],e.code,codes[i+1]]
  return {...base,line:lineType(segment),direction:routeInfo(segment).direction,atCode:e.code}
}
export const classes={
  premium:['#ff89dc','High speed'],
  express:['#ff6468','Mail / Express · TOD'],
  local:['#70b8ff','Passenger · MEMU · DEMU'],
  unknown:['#9fb4c4','Unclassified']
}
export function trainClass(train){
  const category=(train?.category||'').trim().toLowerCase()
  if(['rajdhani','shatabdi','vande bharat','tejas','tej'].includes(category)) return 'premium'
  if(['passenger','memu','demu','emu'].includes(category)) return 'local'
  if(['mail/express','special','superfast','amrit bharat','garib rath','duronto','express','mail','tod','holiday'].includes(category)) return 'express'
  return 'unknown'
}

export const STATION_ALIASES = {
  ANN: null,
  ANND: 'ANND',
  TDRD: null,
  EKNR: null,
  EKTA: 'DB',
  KHAMBHAT: 'CBY',
  VASAD: 'VDA',
  DABHOI: 'DB',
  PRATAPNAGAR: 'PRTN',
  'CHHOTA UDEPUR': 'CTD',
  'MIYAGAM KARJAN': 'MYG',
  NADIAD: 'ND',
  KATHANA: null,
}

export const SECTION_OPTIONS = [
  { value: '', label: 'All Sections', kind: 'all' },
  ...MONITORING_GROUPS.map(g=>({value:g.id,label:g.name+' · '+g.description,kind:'board'}))
]
