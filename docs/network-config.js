export const MAIN_SECTIONS = [
  'Surat – Bharuch – Vadodara',
  'Vadodara – Anand – Ahmedabad',
  'Vadodara – Godhra',
]

// Each path is ordered in the DOWN direction. Boundaries belong to
// both adjoining paths, while any one edge belongs to only one board.
const boards = [
  ['ST–MYG', ['ST URN KSE GTX SYN KIM KSB PAO AKV BH CVJ NIU VRE PLJ LKD MYG']],
  ['MYG–BRC–PIO–BJW', ['MYG ITA VRM MPR VS BRC', 'BRC BJW', 'BRC CYI PIO']],
  ['BJW–GER · ANN–CBY · ANND–CBY', ['BJW RNO NDR VDA ADD VXD ANND UTD ND GTE MHD NEP KANJ GER',
    'ANND VLYN KRYR AGAS BHAL PTD PNDR NTN TRP YVP SAY KLWD CBY']],
  ['PIO–GDA · ANND–GDA · PRTN–DB–EKNR · DB–CTD–TDRD', [
    'PIO SMLA CPN BKRL DRL KRSA GDA', 'ANND SNA BAJ UMH DK SVL TBA TUWA VKG GDA',
    'PRTN KEP TWV DB', 'DB VRJ CDD GDWR EKNR', 'DB VAN AMLP SAK CCP JJW BDE JBU SSKL PAVI TJH PQT CTD PLRD MTSI TDRD']]
]
export const MONITORING_GROUPS = boards.map(([description,lines],i)=>{
  const paths=lines.map(line=>line.split(' '))
  return {id:'group-'+(i+1),name:'Board '+(i+1),description,paths,
    stations:[...new Set(paths.flat())],unresolved:[[],[],['ANN'],['EKNR','TDRD']][i]}
})

// Only follow contiguous segments on a known alignment. Do not join
// alternative routes through Anand/Godhra or guess from longitude.
const [south,centre,north,east]=MONITORING_GROUPS.map(g=>g.paths)
const alignments=[
  [south[0],centre[0],centre[1],north[0]], [south[0],centre[0],centre[2],east[0]],
  [north[1]], [east[1]], [east[2],east[3]], [east[2],east[4]]
]
const routes=new Map()
for(const chain of alignments){
  const codes=[chain[0][0]], edge=[]
  for(const path of chain){
    const id=MONITORING_GROUPS.find(g=>g.paths.includes(path)).id
    for(const code of path.slice(1)){codes.push(code);edge.push(id)}
  }
  for(let i=0;i<codes.length;i++) for(let j=i+1;j<codes.length;j++){
    const groups=[...new Set(edge.slice(i,j))]
    routes.set(codes[i]+'/'+codes[j],{direction:'DOWN',groups})
    routes.set(codes[j]+'/'+codes[i],{direction:'UP',groups})
  }
}
export function routeInfo(leg){
  return routes.get(leg[1]+'/'+leg[2]) || {direction:'UNASSIGNED',groups:[]}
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

// Read-only local register. A duration or timetable gap never creates a block.
export function parseRegister(text) {
  const [header,...lines]=text.trim().split(/\r?\n/)
  if(header.trim().toLowerCase()!=='board,from,to,direction,start_ist,end_ist,status,reference' || !lines.length)
    throw new Error('Expected the template header and at least one row.')
  const timestamp=value=>{
    if(!/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(value)) return NaN
    const ms=Date.parse(value.replace(' ','T')+':00+05:30')
    if(!Number.isFinite(ms) || new Date(ms+19800000).toISOString().slice(0,16).replace('T',' ')!==value) return NaN
    return ms
  }
  const seen=new Set()
  return lines.map((line,i)=>{
    const fields=line.split(',').map(v=>v.trim())
    const [id,a,b,dir,s,t,status,ref]=fields
    const start=timestamp(s), end=timestamp(t), key=JSON.stringify(fields)
    if(fields.length!==8 || !/^[1-4]$/.test(id) || !/^[A-Z0-9]{2,6}$/.test(a) ||
       !/^[A-Z0-9]{2,6}$/.test(b) || a===b || !['UP','DOWN','BOTH'].includes(dir) ||
       !(end>start) || !status || !ref || seen.has(key))
      throw new Error('Invalid or duplicate register row '+(i+2)+'. Check station codes, direction and IST dates.')
    seen.add(key)
    return {board:'group-'+id,a,b,dir,start,end,status,ref}
  }).sort((a,b)=>a.start-b.start)
}
