// Synthetic services repeat every hour and cross the hour boundary.
export const services = [
  {number:'09001',variant:'demo-through',direction:'DN', visits:[[-1,-600,-600],[0,0,0],[1,1800,1800],[2,3600,3600],[3,4200,4200]]},
  {number:'09002',variant:'demo-local',direction:'UP', visits:[[2,0,0],[1,1770,1830],[0,3600,3600]]}
]
export function state(service, second) {
  const t=((second%3600)+3600)%3600
  for (const [i,[x,a,d]] of service.visits.entries()) {
    if(t>=a && t<=d) return {x,status:a===d?'Passing':'Halted'}
    const next=service.visits[i+1]
    if(next && t>d && t<next[1]) return {x:x+(next[0]-x)*(t-d)/(next[1]-d),status:'Running'}
  }
  throw Error('Missing synthetic anchor')
}
export const istSeconds = ms => Math.floor(ms/1000)+19800
export const clock = ms => new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'medium',hour12:false}).format(ms)

