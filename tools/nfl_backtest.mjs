// NFL-Backtest (nflverse 2019–2026): Elo und Teamtotal gegen Marktlinien; belegt Gewichte in js/calc.js (NFL_BLEND) und model.js (EPA-Gewicht).
// Aufruf: node tools/nfl_backtest.mjs   (braucht pipeline/data/raw/games.csv aus pipeline/fetch.py; lädt stats_team_week_YYYY.csv per curl nach /tmp)
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url"; import { execFileSync } from "node:child_process";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
import * as M from "../js/model.js"; import * as A from "../js/auto.js"; import * as LV from "../js/live.js";
const G=LV.parseCsv(fs.readFileSync(path.join(ROOT,"pipeline/data/raw/games.csv"),"utf8")).filter(g=>g.home_score!==""&&+g.season>=2018);
G.sort((a,b)=>a.gameday<b.gameday?-1:a.gameday>b.gameday?1:0);
const day=(s)=>Date.parse(s+"T00:00:00Z")/864e5;
const ms=G.map(g=>({day:day(g.gameday),h:g.home_team,a:g.away_team,hg:+g.home_score,ag:+g.away_score,odds:[]}));
const {rows}=M.runElo(ms,{k:20,hfa:1.9,epp:25,regress:1/3,sd:13.5,mov:true},null);
const stats={};for(const y of [2018,2019,2020,2021,2022,2023,2024,2025,2026]){{const f=`/tmp/st${y}.csv`; if(!fs.existsSync(f)) execFileSync("curl",["-sSL","-m","60","-o",f,`https://github.com/nflverse/nflverse-data/releases/download/stats_team/stats_team_week_${y}.csv`]); stats[y]=LV.parseCsv(fs.readFileSync(f,"utf8"));}}
const cacheSt={};const stAt=(y,w)=>{const k=y+"|"+w;if(!cacheSt[k])cacheSt[k]=A.nflTeamStats(stats[y].filter(r=>+r.week<w));return cacheSt[k];};
// pf/pa to date within season
const pp={};const D=[];
G.forEach((g,i)=>{const y=+g.season,w=+g.week;const hs=+g.home_score,as=+g.away_score;
 if(g.game_type==="REG"&&g.spread_line!==""&&g.total_line!==""&&y>=2019){
  const st=w>=6?stAt(y,w):null; const sh=st&&st[g.home_team],sa=st&&st[g.away_team];
  const ph=pp[y+g.home_team]||{n:0,pf:0,pa:0},pa=pp[y+g.away_team]||{n:0,pf:0,pa:0};
  D.push({y,w,mov:hs-as,tot:hs+as,mkt:+g.spread_line,mt:+g.total_line,elo:rows[i].spread,epa:sh&&sa?sh.epa-sa.epa:null,ph:{...ph},pa:{...pa},to:sh&&sa?sh.to-sa.to:null});
 }
 for(const [t,f,a] of [[g.home_team,hs,as],[g.away_team,as,hs]]){const k=y+t;const o=pp[k]||(pp[k]={n:0,pf:0,pa:0});o.n++;o.pf+=f;o.pa+=a;}
});
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const ols=(x,y)=>{const mx=mean(x),my=mean(y);let sxy=0,sxx=0;for(let i=0;i<x.length;i++){sxy+=(x[i]-mx)*(y[i]-my);sxx+=(x[i]-mx)**2;}const b=sxy/sxx;const a=my-b*mx;const res=y.map((v,i)=>v-a-b*x[i]);const se=Math.sqrt(mean(res.map(r=>r*r))*x.length/(x.length-2)/sxx);return{a,b,se,n:x.length}};
const rmse=(a)=>Math.sqrt(mean(a.map(x=>x*x)));
console.log("Spiele",D.length);
// Spread
let d=D;
console.log("RMSE margin: Markt",rmse(d.map(r=>r.mov-r.mkt)).toFixed(2),"Elo",rmse(d.map(r=>r.mov-r.elo)).toFixed(2));
console.log("mean(elo-mkt)",mean(d.map(r=>r.elo-r.mkt)).toFixed(2),"sd",Math.sqrt(mean(d.map(r=>(r.elo-r.mkt)**2))).toFixed(2));
let r1=ols(d.map(r=>r.elo-r.mkt),d.map(r=>r.mov-r.mkt));console.log("R1 mov-mkt ~ (elo-mkt): b=",r1.b.toFixed(3),"+-",r1.se.toFixed(3));
for(const w of [0,0.1,0.2,0.3,0.5,1])console.log("blend w_elo",w,"RMSE",rmse(d.map(r=>r.mov-(r.mkt*(1-w)+r.elo*w))).toFixed(3));
const e=D.filter(r=>r.epa!==null);console.log("mit EPA",e.length);
let r2=ols(e.map(r=>r.epa),e.map(r=>r.mov-r.mkt));console.log("R2 mov-mkt ~ epaDiff: b=",r2.b.toFixed(1),"+-",r2.se.toFixed(1));
let r3=ols(e.map(r=>r.epa),e.map(r=>r.mov-r.elo));console.log("R3 mov-elo ~ epaDiff: b=",r3.b.toFixed(1),"+-",r3.se.toFixed(1));
let r3b=ols(e.map(r=>r.epa),e.map(r=>r.elo-r.mkt));console.log("corr epa vs (elo-mkt) slope",r3b.b.toFixed(1));
let r3c=ols(e.map(r=>r.epa),e.map(r=>r.mkt));console.log("mkt ~ epaDiff (Markt preist EPA ein, Pkt je EPA):",r3c.b.toFixed(1));
console.log("RMSE margin, nur EPA-Spiele: Markt",rmse(e.map(r=>r.mov-r.mkt)).toFixed(2),"Elo",rmse(e.map(r=>r.mov-r.elo)).toFixed(2),"Elo+30*EPA",rmse(e.map(r=>r.mov-(r.elo+30*r.epa))).toFixed(2),"Elo+10*EPA",rmse(e.map(r=>r.mov-(r.elo+10*r.epa))).toFixed(2));
// Totals
const L=mean(D.map(r=>r.tot));console.log("Ligaschnitt Total",L.toFixed(2),"Markt-Total Mittel",mean(D.map(r=>r.mt)).toFixed(2));
console.log("RMSE total: Markt",rmse(D.map(r=>r.tot-r.mt)).toFixed(2),"konstant 45.2",rmse(D.map(r=>r.tot-45.2)).toFixed(2));
let t1=ols(D.map(r=>45.2-r.mt),D.map(r=>r.tot-r.mt));console.log("T1 tot-mt ~ (45.2-mt): b=",t1.b.toFixed(3),"+-",t1.se.toFixed(3));
const tm=(r,k)=>{const lg=45.2;const f=(p)=>p.n>0?(p.pf+p.pa)/p.n:lg;const wh=r.ph.n/(r.ph.n+k),wa=r.pa.n/(r.pa.n+k);return lg+wh*(f(r.ph)-lg)/2+wa*(f(r.pa)-lg)/2;};
// Total aus Team-Schnitten: Heim-Kombi (pf+pa)/n pro Team, Mittel -> halber Abstand
for(const k of [2,4,8,16,32,1e9]){const dd=D.filter(r=>r.ph.n>=4&&r.pa.n>=4);const b=dd.map(r=>r.tot-(k>=1e9?45.2:tm(r,k)));console.log("team-total shrink k",k,"RMSE",rmse(b).toFixed(3),"n",dd.length);}
const dd=D.filter(r=>r.ph.n>=4&&r.pa.n>=4);const tx=dd.map(r=>tm(r,8)-r.mt);
let t2=ols(tx,dd.map(r=>r.tot-r.mt));console.log("T2 tot-mt ~ (teamtotal(k=8)-mt): b=",t2.b.toFixed(3),"+-",t2.se.toFixed(3),"n",dd.length);
for(const w of [0,0.1,0.2,0.3,0.5,1])console.log("blend w_model",w,"RMSE",rmse(dd.map(r=>r.tot-(r.mt*(1-w)+tm(r,8)*w))).toFixed(3));
// Streuung (Modell-Markt) Total
console.log("sd(teamtotal-mt)",Math.sqrt(mean(tx.map(x=>x*x))).toFixed(2),"sd(45.2-mt)",Math.sqrt(mean(dd.map(r=>(45.2-r.mt)**2))).toFixed(2));
