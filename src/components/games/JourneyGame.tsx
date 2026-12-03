import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Bomb, ChevronRight, Hammer, RefreshCw, Rocket, Star } from 'lucide-react';

type District = { ne: string; en: string; aliases: string[]; lat: number; lon: number; hq: string };
type Place = { name: string; type: string; lat: number; lon: number };
type Checkpoint = { lat: number; lon: number; name: string; kind: string; real: boolean; info: string; elevation?: number; difficulty: 'easy'|'medium'|'hard' };
type L = { map: any; route?: any; markers: any[] };

const KATHMANDU = { lat: 27.7172, lon: 85.3240 };
const DISTRICTS: District[] = [
{ne:'ताप्लेजुङ',en:'Taplejung',aliases:['Taplejung'],lat:27.353,lon:87.668,hq:'फुङलिङ'},
{ne:'पाँचथर',en:'Panchthar',aliases:['Panchthar','Panchthar'],lat:27.146,lon:87.760,hq:'फिदिम'},
{ne:'इलाम',en:'Ilam',aliases:['Ilam'],lat:26.909,lon:87.928,hq:'इलाम'},
{ne:'झापा',en:'Jhapa',aliases:['Jhapa'],lat:26.545,lon:87.894,hq:'भद्रपुर'},
{ne:'मोरङ',en:'Morang',aliases:['Morang'],lat:26.658,lon:87.695,hq:'विराटनगर'},
{ne:'सुनसरी',en:'Sunsari',aliases:['Sunsari'],lat:26.663,lon:87.274,hq:'इनरुवा'},
{ne:'धनकुटा',en:'Dhankuta',aliases:['Dhankuta'],lat:26.983,lon:87.349,hq:'धनकुटा'},
{ne:'तेह्रथुम',en:'Terhathum',aliases:['Terhathum','Tehrathum'],lat:27.128,lon:87.542,hq:'म्याङलुङ'},
{ne:'संखुवासभा',en:'Sankhuwasabha',aliases:['Sankhuwasabha','Sankhuwa Sabha'],lat:27.375,lon:87.208,hq:'खाँदबारी'},
{ne:'भोजपुर',en:'Bhojpur',aliases:['Bhojpur'],lat:27.171,lon:87.051,hq:'भोजपुर'},
{ne:'खोटाङ',en:'Khotang',aliases:['Khotang'],lat:27.213,lon:86.791,hq:'दिक्तेल'},
{ne:'ओखलढुङ्गा',en:'Okhaldhunga',aliases:['Okhaldhunga'],lat:27.316,lon:86.504,hq:'ओखलढुङ्गा'},
{ne:'सोलुखुम्बु',en:'Solukhumbu',aliases:['Solukhumbu','Solu'],lat:27.516,lon:86.588,hq:'सल्लेरी'},
{ne:'उदयपुर',en:'Udayapur',aliases:['Udayapur'],lat:26.858,lon:86.554,hq:'गाईघाट'},
{ne:'सप्तरी',en:'Saptari',aliases:['Saptari'],lat:26.646,lon:86.748,hq:'राजविराज'},
{ne:'सिरहा',en:'Siraha',aliases:['Siraha'],lat:26.655,lon:86.207,hq:'सिरहा'},
{ne:'धनुषा',en:'Dhanusha',aliases:['Dhanusha'],lat:26.728,lon:85.926,hq:'जनकपुर'},
{ne:'महोत्तरी',en:'Mahottari',aliases:['Mahottari'],lat:26.650,lon:85.800,hq:'जलेश्वर'},
{ne:'सर्लाही',en:'Sarlahi',aliases:['Sarlahi'],lat:26.966,lon:85.560,hq:'मलंगवा'},
{ne:'रौतहट',en:'Rautahat',aliases:['Rautahat'],lat:26.775,lon:85.277,hq:'गौर'},
{ne:'बारा',en:'Bara',aliases:['Bara'],lat:27.028,lon:84.870,hq:'कलैया'},
{ne:'पर्सा',en:'Parsa',aliases:['Parsa'],lat:27.010,lon:84.877,hq:'वीरगञ्ज'},
{ne:'दोलखा',en:'Dolakha',aliases:['Dolakha'],lat:27.668,lon:86.047,hq:'चरिकोट'},
{ne:'सिन्धुपाल्चोक',en:'Sindhupalchok',aliases:['Sindhupalchok','Sindhupalchowk'],lat:27.951,lon:85.684,hq:'चौतारा'},
{ne:'रसुवा',en:'Rasuwa',aliases:['Rasuwa'],lat:28.111,lon:85.296,hq:'धुन्चे'},
{ne:'धादिङ',en:'Dhading',aliases:['Dhading'],lat:27.873,lon:84.898,hq:'धादिङबेसी'},
{ne:'नुवाकोट',en:'Nuwakot',aliases:['Nuwakot'],lat:27.916,lon:85.166,hq:'विदुर'},
{ne:'काठमाडौं',en:'Kathmandu',aliases:['Kathmandu','Kathmandu District','Ktm'],lat:27.7172,lon:85.3240,hq:'काठमाडौं'},
{ne:'भक्तपुर',en:'Bhaktapur',aliases:['Bhaktapur'],lat:27.671,lon:85.429,hq:'भक्तपुर'},
{ne:'ललितपुर',en:'Lalitpur',aliases:['Lalitpur','Patan'],lat:27.658,lon:85.325,hq:'ललितपुर'},
{ne:'काभ्रेपलाञ्चोक',en:'Kavrepalanchok',aliases:['Kavre','Kavrepalanchok','Kavrepalanchowk'],lat:27.629,lon:85.521,hq:'धुलिखेल'},
{ne:'रामेछाप',en:'Ramechhap',aliases:['Ramechhap'],lat:27.326,lon:86.087,hq:'मन्थली'},
{ne:'सिन्धुली',en:'Sindhuli',aliases:['Sindhuli'],lat:27.253,lon:85.971,hq:'सिन्धुलीमाढी'},
{ne:'मकवानपुर',en:'Makwanpur',aliases:['Makwanpur'],lat:27.428,lon:85.032,hq:'हेटौँडा'},
{ne:'चितवन',en:'Chitwan',aliases:['Chitwan'],lat:27.529,lon:84.354,hq:'भरतपुर'},
{ne:'गोरखा',en:'Gorkha',aliases:['Gorkha'],lat:28.000,lon:84.626,hq:'गोरखा'},
{ne:'मनाङ',en:'Manang',aliases:['Manang'],lat:28.666,lon:84.023,hq:'चामे'},
{ne:'मुस्ताङ',en:'Mustang',aliases:['Mustang'],lat:28.998,lon:83.847,hq:'जोमसोम'},
{ne:'म्याग्दी',en:'Myagdi',aliases:['Myagdi'],lat:28.354,lon:83.568,hq:'बेनी'},
{ne:'कास्की',en:'Kaski',aliases:['Kaski','Pokhara'],lat:28.2096,lon:83.9856,hq:'पोखरा'},
{ne:'लमजुङ',en:'Lamjung',aliases:['Lamjung'],lat:28.232,lon:84.386,hq:'बेसीसहर'},
{ne:'तनहुँ',en:'Tanahun',aliases:['Tanahun'],lat:27.943,lon:84.250,hq:'दमौली'},
{ne:'नवलपुर',en:'Nawalpur',aliases:['Nawalpur','Nawalparasi East'],lat:27.700,lon:84.100,hq:'कावासोती'},
{ne:'स्याङ्जा',en:'Syangja',aliases:['Syangja'],lat:28.091,lon:83.872,hq:'स्याङ्जा'},
{ne:'पर्वत',en:'Parbat',aliases:['Parbat'],lat:28.224,lon:83.689,hq:'कुश्मा'},
{ne:'बागलुङ',en:'Baglung',aliases:['Baglung'],lat:28.272,lon:83.589,hq:'बागलुङ'},
{ne:'रुकुम पूर्व',en:'Eastern Rukum',aliases:['Rukum East','Eastern Rukum','Rukum Purba'],lat:28.627,lon:82.628,hq:'रुकुमकोट'},
{ne:'रोल्पा',en:'Rolpa',aliases:['Rolpa'],lat:28.299,lon:82.642,hq:'लिवाङ'},
{ne:'प्युठान',en:'Pyuthan',aliases:['Pyuthan'],lat:28.104,lon:82.867,hq:'खलङ्गा'},
{ne:'गुल्मी',en:'Gulmi',aliases:['Gulmi'],lat:28.075,lon:83.250,hq:'तम्घास'},
{ne:'अर्घाखाँची',en:'Arghakhanchi',aliases:['Arghakhanchi'],lat:27.979,lon:83.126,hq:'सन्धिखर्क'},
{ne:'पाल्पा',en:'Palpa',aliases:['Palpa','Tansen'],lat:27.867,lon:83.547,hq:'तानसेन'},
{ne:'रुपन्देही',en:'Rupandehi',aliases:['Rupandehi','Bhairahawa'],lat:27.505,lon:83.450,hq:'भैरहवा'},
{ne:'कपिलवस्तु',en:'Kapilvastu',aliases:['Kapilvastu'],lat:27.545,lon:83.054,hq:'तौलिहवा'},
{ne:'पश्चिम नवलपरासी',en:'Western Nawalparasi',aliases:['Nawalparasi West','Parasi'],lat:27.529,lon:83.666,hq:'परासी'},
{ne:'दाङ',en:'Dang',aliases:['Dang','Ghorahi'],lat:28.034,lon:82.486,hq:'घोराही'},
{ne:'बाँके',en:'Banke',aliases:['Banke','Nepalgunj'],lat:28.050,lon:81.617,hq:'नेपालगञ्ज'},
{ne:'बर्दिया',en:'Bardiya',aliases:['Bardiya','Bardia'],lat:28.206,lon:81.345,hq:'गुलरिया'},
{ne:'सुर्खेत',en:'Surkhet',aliases:['Surkhet','Birendranagar'],lat:28.600,lon:81.633,hq:'वीरेन्द्रनगर'},
{ne:'दैलेख',en:'Dailekh',aliases:['Dailekh'],lat:28.844,lon:81.710,hq:'दैलेख'},
{ne:'जाजरकोट',en:'Jajarkot',aliases:['Jajarkot'],lat:28.700,lon:82.187,hq:'खलङ्गा'},
{ne:'डोल्पा',en:'Dolpa',aliases:['Dolpa'],lat:29.036,lon:82.889,hq:'दुनै'},
{ne:'जुम्ला',en:'Jumla',aliases:['Jumla'],lat:29.275,lon:82.184,hq:'चन्दननाथ'},
{ne:'कालिकोट',en:'Kalikot',aliases:['Kalikot'],lat:29.134,lon:81.617,hq:'मान्म'},
{ne:'मुगु',en:'Mugu',aliases:['Mugu'],lat:29.548,lon:82.092,hq:'गमगढी'},
{ne:'हुम्ला',en:'Humla',aliases:['Humla'],lat:29.967,lon:81.818,hq:'सिमकोट'},
{ne:'रुकुम पश्चिम',en:'Western Rukum',aliases:['Rukum West','Western Rukum','Rukum Paschim'],lat:28.627,lon:82.489,hq:'मुसिकोट'},
{ne:'सल्यान',en:'Salyan',aliases:['Salyan'],lat:28.376,lon:82.166,hq:'खलङ्गा'},
{ne:'बाजुरा',en:'Bajura',aliases:['Bajura'],lat:29.502,lon:81.588,hq:'मार्तडी'},
{ne:'बझाङ',en:'Bajhang',aliases:['Bajhang'],lat:29.553,lon:81.185,hq:'चैनपुर'},
{ne:'अछाम',en:'Achham',aliases:['Achham'],lat:29.061,lon:81.252,hq:'मंगलसेन'},
{ne:'डोटी',en:'Doti',aliases:['Doti'],lat:29.263,lon:80.940,hq:'दिपायल'},
{ne:'कैलाली',en:'Kailali',aliases:['Kailali','Dhangadhi'],lat:28.695,lon:80.593,hq:'धनगढी'},
{ne:'कञ्चनपुर',en:'Kanchanpur',aliases:['Kanchanpur','Mahendranagar'],lat:28.963,lon:80.177,hq:'भीमदत्त'},
{ne:'दार्चुला',en:'Darchula',aliases:['Darchula'],lat:29.849,lon:80.552,hq:'दार्चुला'},
{ne:'बैतडी',en:'Baitadi',aliases:['Baitadi'],lat:29.526,lon:80.421,hq:'दशरथचन्द'},
{ne:'डडेलधुरा',en:'Dadeldhura',aliases:['Dadeldhura'],lat:29.300,lon:80.580,hq:'अमरगढी'}
];

const norm = (v: string) => v.toLocaleLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9\u0900-\u097f]/g,'');
const CANDIES = ['🍓','🍋','🍇','🍊','🍏','🫐'];
const STORE_KEY = 'khelghar.yatra.progress.v1';
const randBoard = () => { let b:string[]=[]; for(let r=0;r<8;r++)for(let col=0;col<8;col++){let choices=CANDIES.filter(v=>!(col>=2&&b[r*8+col-1]===v&&b[r*8+col-2]===v)&&!(r>=2&&b[(r-1)*8+col]===v&&b[(r-2)*8+col]===v));b.push(choices[Math.floor(Math.random()*choices.length)]);}return b;};
function hasPossibleMove(b:string[]){for(let i=0;i<64;i++){for(const j of [i%8<7?i+1:-1,i<56?i+8:-1])if(j>=0){const n=[...b];[n[i],n[j]]=[n[j],n[i]];if(matches(n).length)return true;}}return false;}
function makePlayableBoard(){let b=randBoard(),tries=0;while(!hasPossibleMove(b)&&tries++<20)b=randBoard();return b;}
function matches(board: string[]) {
  const found = new Set<number>();
  for (let r=0;r<8;r++) for (let c=0;c<8;c++) {
    const i=r*8+c, v=board[i]; if (!v) continue;
    if (c<6 && board[i+1]===v && board[i+2]===v) { let k=c; while(k<8 && board[r*8+k]===v) found.add(r*8+k++); }
    if (r<6 && board[i+8]===v && board[i+16]===v) { let k=r; while(k<8 && board[k*8+c]===v) found.add(k++*8+c); }
  }
  return [...found];
}
function CandyPiece({kind}:{kind:string}) {
  const skins:Record<string,{shell:string;shape:string;shine:string}> = {
    '🍓':{shell:'from-rose-300 via-red-500 to-rose-800',shape:'rounded-[45%_45%_52%_52%] rotate-[-18deg]',shine:'bg-rose-100'},
    '🍋':{shell:'from-yellow-100 via-yellow-400 to-amber-600',shape:'rounded-[48%_48%_55%_55%] rotate-[35deg]',shine:'bg-yellow-50'},
    '🍇':{shell:'from-fuchsia-300 via-purple-500 to-indigo-800',shape:'rounded-[42%]',shine:'bg-fuchsia-100'},
    '🍊':{shell:'from-amber-200 via-orange-500 to-red-700',shape:'rounded-[38%_55%_42%_55%] rotate-[20deg]',shine:'bg-orange-50'},
    '🍏':{shell:'from-lime-200 via-green-500 to-emerald-800',shape:'rounded-[48%_48%_38%_38%] rotate-[-12deg]',shine:'bg-lime-50'},
    '🫐':{shell:'from-sky-200 via-blue-500 to-indigo-900',shape:'rounded-full',shine:'bg-sky-50'}
  };
  if(kind==='🚀'||kind==='🛰️')return <span className={'relative block rounded-full border-2 border-white/90 shadow-[0_3px_5px_#25123c] bg-gradient-to-r '+(kind==='🚀'?'w-[86%] h-[48%] from-pink-300 via-red-500 to-pink-800':'w-[48%] h-[86%] from-cyan-200 via-blue-500 to-indigo-800')}><span className={kind==='🚀'?"absolute inset-y-0 left-[22%] w-[13%] bg-white/80":"absolute inset-x-0 top-[22%] h-[13%] bg-white/80"}/><span className={kind==='🚀'?"absolute inset-y-0 left-[48%] w-[13%] bg-white/80":"absolute inset-x-0 top-[48%] h-[13%] bg-white/80"}/><span className={kind==='🚀'?"absolute inset-y-0 left-[74%] w-[13%] bg-white/80":"absolute inset-x-0 top-[74%] h-[13%] bg-white/80"}/></span>;
  if(kind==='💣')return <span className="relative block w-[76%] aspect-square rounded-[35%] rotate-[-12deg] border-[3px] border-white/90 bg-gradient-to-br from-amber-100 via-pink-400 to-fuchsia-800 shadow-[0_4px_7px_#21102f]"><span className="absolute inset-[18%] rounded-full border-2 border-white/80"/><span className="absolute -top-1 -right-1 text-[10px]">✨</span></span>;
  if(kind==='🌈')return <span className="relative block w-[82%] aspect-square rounded-full border-[3px] border-amber-100 bg-[radial-gradient(circle_at_30%_25%,white,#f9c5ff_22%,#8d4de5_55%,#27134f)] shadow-[0_4px_8px_#160b2b]"><span className="absolute inset-[13%] rounded-full border-2 border-dashed border-yellow-200"/><span className="absolute inset-[30%] rounded-full bg-white/80"/></span>;
  const skin=skins[kind]||skins['🍓'];
  return <span className={'relative block w-[76%] h-[78%] border-[2px] border-white/85 bg-gradient-to-br '+skin.shell+' '+skin.shape+' shadow-[0_4px_6px_rgba(20,10,40,.5),inset_0_2px_3px_rgba(255,255,255,.75),inset_0_-4px_5px_rgba(0,0,0,.24)]'} style={{animation:'candyDrop .24s ease-out'}}><span className={'absolute left-[17%] top-[12%] w-[34%] h-[20%] rounded-full blur-[.5px] '+skin.shine+' opacity-90'/><span className="absolute right-[17%] bottom-[14%] w-[15%] h-[12%] rounded-full bg-white/35"/></span>;
}
function specialFromMatch(board:string[], matched:number[], pivot:number) {
  const set=new Set(matched);
  let best:{kind:string;at:number;rank:number}|null=null;
  for(const i of matched){
    const color=board[i],r=Math.floor(i/8),c=i%8;
    let left=c,right=c,up=r,down=r;
    while(left>0&&board[r*8+left-1]===color&&set.has(r*8+left-1))left--;
    while(right<7&&board[r*8+right+1]===color&&set.has(r*8+right+1))right++;
    while(up>0&&board[(up-1)*8+c]===color&&set.has((up-1)*8+c))up--;
    while(down<7&&board[(down+1)*8+c]===color&&set.has((down+1)*8+c))down++;
    const h=right-left+1,v=down-up+1;
    const kind=h>=5||v>=5?'🌈':h>=4?'🚀':v>=4?'🛰️':h>=3&&v>=3?'💣':'';
    const rank=kind==='🌈'?4:kind==='💣'?3:kind?2:0;
    if(rank&&(!best||rank>best.rank||i===pivot))best={kind,at:(i===pivot?i:Math.floor((left+right)/2)+8*Math.floor((up+down)/2)),rank};
  }
  return best;
}
function cleanBoard() { let b=randBoard(); for(let n=0;n<12;n++){const m=matches(b); if(!m.length)break; m.forEach(i=>b[i]=CANDIES[Math.floor(Math.random()*6)]);} return b; }
function distance(a: any,b: any) { const R=6371000, p1=a[1]*Math.PI/180,p2=b[1]*Math.PI/180,dp=(b[1]-a[1])*Math.PI/180,dl=(b[0]-a[0])*Math.PI/180; const x=Math.sin(dp/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin(dl/2)**2; return 2*R*Math.asin(Math.sqrt(x)); }
function sampleLine(coords: number[][], count: number) {
  const pts: number[][]=[]; for(let i=0;i<count;i++){const pos=i/(count-1)*(coords.length-1),lo=Math.floor(pos),f=pos-lo,a=coords[lo],b=coords[Math.min(coords.length-1,lo+1)];pts.push([a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f]);} return pts;
}
function checkpointIndex(level: number, total: number) { return total <= 1 ? 0 : Math.round((Math.min(100, Math.max(1, level)) - 1) / 99 * (total - 1)); }
function makeCheckpoints(coords: number[][], places: Place[], elevations: number[] = []) {
  const pts=sampleLine(coords,120);
  const elevationPoints=sampleLine(coords,100);
  return pts.map((p,i)=>{
    const nearby=places.map(x=>({x,d:distance(p,[x.lon,x.lat])})).filter(x=>x.d<1800).sort((a,b)=>a.d-b.d)[0]?.x;
    const place=nearby;
    const ei=Math.round(i/119*99), previous=Math.max(0,ei-1);
    const elevation=elevations.length===100?elevations[ei]:undefined;
    const segmentMetres=distance(elevationPoints[previous],elevationPoints[ei]);
    const grade=elevations.length===100&&segmentMetres>0?Math.abs((elevations[ei]||0)-(elevations[previous]||0))/segmentMetres:0;
    const terrainRank=elevations.length===100?(grade>=0.075?2:grade>=0.035?1:0):0;
    const stageRank=i<40?0:i<80?1:2;
    const rank=Math.max(stageRank,terrainRank);
    const difficulty: 'easy'|'medium'|'hard'=rank===2?'hard':rank===1?'medium':'easy';
    return {lat:p[1],lon:p[0],name:place?.name || ('मार्ग चौतारी '+String(i+1).padStart(3,'0')),kind:place?.type || 'मार्ग चौतारी',real:!!place,info:place ? 'OpenStreetMap मा नामसहित देखिएको वास्तविक स्थान।' : 'यो यात्राको खेल-चौतारी हो; वास्तविक होटल वा बस्तीको नाम होइन।',elevation,difficulty};
  });
}
let leafletPromise: Promise<any> | null=null;
function loadLeaflet(): Promise<any> {
  if ((window as any).L) return Promise.resolve((window as any).L);
  if (!leafletPromise) leafletPromise=new Promise((resolve,reject)=>{
    if(!document.querySelector('link[data-yatra-leaflet]')){const l=document.createElement('link');l.rel='stylesheet';l.href='https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';l.dataset.yatraLeaflet='1';document.head.appendChild(l);}
    const existing=document.querySelector('script[data-yatra-leaflet]') as HTMLScriptElement|null;
    if(existing){existing.addEventListener('load',()=>resolve((window as any).L));existing.addEventListener('error',reject);return;}
    const s=document.createElement('script');s.src='https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';s.dataset.yatraLeaflet='1';s.onload=()=>resolve((window as any).L);s.onerror=reject;document.head.appendChild(s);
  });
  return leafletPromise;
}

export function JourneyGame({onExit}:{onExit:()=>void}) {
  const [query,setQuery]=useState('');
  const [district,setDistrict]=useState<District|null>(null);
  const [restoreDistrict,setRestoreDistrict]=useState<string|null>(null);
  const [route,setRoute]=useState<number[][]>([]);
  const [routeIsApproximate,setRouteIsApproximate]=useState(false);
  const [checkpoints,setCheckpoints]=useState<Checkpoint[]>([]);
  const [places,setPlaces]=useState<Place[]>([]);
  const [mapStatus,setMapStatus]=useState('');
  const [loading,setLoading]=useState(false);
  const [level,setLevel]=useState(1);
  const [stars,setStars]=useState(0);
  const [inventory,setInventory]=useState({hammer:2,bomb:1,rocket:0});
  const [board,setBoard]=useState<string[]>(makePlayableBoard);
  const [score,setScore]=useState(0);
  const [collected,setCollected]=useState(0);\n  const [jelly,setJelly]=useState<number[]>([]);
  const [moves,setMoves]=useState(24);
  const [selected,setSelected]=useState<number|null>(null);
  const [goal,setGoal]=useState(450);
  const [won,setWon]=useState(false);
  const [lost,setLost]=useState(false);
  const [booster,setBooster]=useState<'hammer'|'bomb'|'rocket'|null>(null);
  const [resolving,setResolving]=useState(false);
  const [comboLabel,setComboLabel]=useState('');
  const [activeCheckpoint,setActiveCheckpoint]=useState(0);
  const [journeyProgress,setJourneyProgress]=useState(0);
  const dragStart=useRef<number|null>(null);
  const suppressClick=useRef(false);
  const previousCheckpoint=useRef<{lat:number;lon:number}|null>(null);
  const mapDiv=useRef<HTMLDivElement|null>(null);
  const mapRef=useRef<L|null>(null);
  const leafletRef=useRef<any>(null);

  useEffect(()=>{try{const raw=localStorage.getItem(STORE_KEY);if(raw){const p=JSON.parse(raw);setLevel(Math.max(1,Math.min(100,p.level||1)));setStars(p.stars||0);setInventory(p.inventory||{hammer:2,bomb:1,rocket:0});if(p.district)setRestoreDistrict(p.district);if(Number.isFinite(p.progress))setJourneyProgress(Math.max(0,Math.min(100,p.progress)));}}catch{}},[]);
  useEffect(()=>{try{localStorage.setItem(STORE_KEY,JSON.stringify({level,stars,inventory,district:district?.en||null,progress:journeyProgress}));}catch{}},[level,stars,inventory,district,journeyProgress]);
  const suggestions=useMemo(()=>{const q=norm(query.trim());if(!q)return [];return DISTRICTS.filter(d=>[d.ne,d.en,d.hq,...d.aliases].some(x=>norm(x).includes(q))).slice(0,8);},[query]);

  const loadJourney=useCallback(async(d:District)=>{
    setLoading(true);previousCheckpoint.current=null;setMapStatus('वास्तविक सडक मार्ग खोजिँदैछ…');setRoute([]);setPlaces([]);setCheckpoints([]);setDistrict(d);setQuery(d.ne);
    try{
      const response=await fetch('https://router.project-osrm.org/route/v1/driving/'+d.lon+','+d.lat+';'+KATHMANDU.lon+','+KATHMANDU.lat+'?overview=full&geometries=geojson&steps=true');
      if(!response.ok)throw new Error('route');
      const data=await response.json();if(data.code!=='Ok'||!data.routes?.[0]?.geometry?.coordinates?.length)throw new Error('route');
      const coords=data.routes[0].geometry.coordinates as number[][];setRoute(coords);setRouteIsApproximate(false);
      setMapStatus('OpenStreetMap सडक र भू-भागको उचाइ जाँच हुँदैछ…');
      let elevations:number[]=[];
      try{const ep=sampleLine(coords,100);const url='https://api.open-meteo.com/v1/elevation?latitude='+ep.map(p=>p[1]).join(',')+'&longitude='+ep.map(p=>p[0]).join(',');const er=await fetch(url);if(er.ok){const ed=await er.json();if(Array.isArray(ed.elevation)&&ed.elevation.length===100)elevations=ed.elevation;}}catch{}
      let found:Place[]=[];let landmarksLoaded=false;
      try{
        const picks=sampleLine(coords,Math.min(20,Math.max(8,Math.floor(coords.length/15))));
        const clauses=picks.map(p=>'node(around:1300,'+p[1]+','+p[0]+')[name];way(around:1300,'+p[1]+','+p[0]+')[name];');
        const ql='[out:json][timeout:18];('+clauses.join('')+');out center tags;';
        const pr=await fetch('https://overpass-api.de/api/interpreter',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},body:'data='+encodeURIComponent(ql)});
        if(pr.ok){const pd=await pr.json();found=(pd.elements||[]).map((e:any)=>({name:e.tags?.['name:ne']||e.tags?.name||e.tags?.['name:en'],type:e.tags?.bridge?'पुल':e.tags?.tourism==='hotel'||e.tags?.tourism==='guest_house'?'होटल':e.tags?.leisure==='garden'?'बगैँचा':e.tags?.leisure==='park'?'पार्क':e.tags?.tourism?'पर्यटकीय स्थल':e.tags?.amenity==='restaurant'||e.tags?.amenity==='cafe'?'रेस्टुरेन्ट':e.tags?.amenity==='hospital'?'अस्पताल':e.tags?.amenity==='fuel'?'पेट्रोल पम्प':e.tags?.amenity==='place_of_worship'?'मन्दिर':e.tags?.highway?'सडक/चोक':'चिनिएको स्थान',lat:e.lat??e.center?.lat,lon:e.lon??e.center?.lon})).filter((p:Place)=>p.name&&Number.isFinite(p.lat)&&Number.isFinite(p.lon));landmarksLoaded=true;}
      }catch{setMapStatus('सडक मार्ग तयार भयो; नजिकका स्थानका नाम अहिले लोड हुन सकेनन्।');}
      setPlaces(found);setCheckpoints(makeCheckpoints(coords,found,elevations));setActiveCheckpoint(checkpointIndex(level,120));const landmarkStatus=landmarksLoaded?(found.length?found.length+' वटा नाम भएका वास्तविक स्थान भेटिए।':'नजिकका नाम भएका वास्तविक स्थान भेटिएनन्।'):'स्थानका नामको डाटा लोड हुन सकेन।';setMapStatus(landmarkStatus+' '+(elevations.length===100?'भू-उचाइका आधारमा कठिनाइ निर्धारण भयो।':'उचाइ डाटा नआएकाले कठिनाइ चरणअनुसार बढ्छ।'));setLoading(false);
    }catch{
      const coords=[[d.lon,d.lat],[KATHMANDU.lon,KATHMANDU.lat]];
      setRoute(coords);setRouteIsApproximate(true);setPlaces([]);setCheckpoints(makeCheckpoints(coords,[]));setMapStatus('सडक रुट सेवा अहिले उपलब्ध भएन। नक्सामा देखिएको रेखा अनुमानित दिशा मात्र हो, वास्तविक सडक होइन।');setLoading(false);
    }
  },[level]);

  useEffect(()=>{if(!restoreDistrict)return;const d=DISTRICTS.find(x=>x.en===restoreDistrict);if(d)void loadJourney(d);setRestoreDistrict(null);},[restoreDistrict,loadJourney]);

  useEffect(()=>{
    if(!district||!mapDiv.current)return;
    let cancelled=false;
    loadLeaflet().then((L)=>{
      if(cancelled||!mapDiv.current)return;
      leafletRef.current=L;
      if(mapRef.current){mapRef.current.map.remove();mapRef.current=null;}
      const map=L.map(mapDiv.current,{zoomControl:true,scrollWheelZoom:true,dragging:true,doubleClickZoom:true,touchZoom:true,boxZoom:false,keyboard:true,zoomAnimation:false,fadeAnimation:false}).setView([district.lat,district.lon],9);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a> · Routing by OSRM'}).addTo(map);
      L.control.zoom({position:'bottomright'}).addTo(map);
      const markers:any[]=[];
      const cpIndex=journeyProgress>0?checkpointIndex(journeyProgress,checkpoints.length):-1;
      const active=cpIndex>=0?checkpoints[cpIndex]:null;
      if(route.length>1){
        const line=L.polyline(route.map(p=>[p[1],p[0]]),{color:routeIsApproximate?'#64748b':'#f59e0b',weight:5,opacity:.9,dashArray:routeIsApproximate?'8 10':undefined}).addTo(map);markers.push(line);
        if(!routeIsApproximate&&cpIndex>=0&&checkpoints.length){const upto=route.slice(0,Math.max(2,Math.floor(route.length*cpIndex/Math.max(1,checkpoints.length-1))));L.polyline(upto.map(p=>[p[1],p[0]]),{color:'#16a34a',weight:7,opacity:.95}).addTo(map);}
      }
      const start=L.marker([district.lat,district.lon]).addTo(map).bindPopup('यात्रा सुरु: '+district.ne+' ('+district.hq+')');markers.push(start);
      const end=L.marker([KATHMANDU.lat,KATHMANDU.lon]).addTo(map).bindPopup('गन्तव्य: काठमाडौं');markers.push(end);
      const nearby=active?places.map(p=>({...p,dist:distance([active.lon,active.lat],[p.lon,p.lat])})).filter(p=>p.dist<8000).sort((a,b)=>a.dist-b.dist).slice(0,12):places.slice(0,12);
      nearby.forEach(p=>{const m=L.marker([p.lat,p.lon]).addTo(map).bindTooltip(p.name,{direction:'top',permanent:false}).bindPopup('<b>'+p.name+'</b><br/>'+p.type);markers.push(m);});
      if(!active){L.marker([district.lat,district.lon],{icon:L.divIcon({className:"yatra-player",html:'<div style="font-size:27px;filter:drop-shadow(0 2px 3px #000)">🚙</div>',iconAnchor:[14,14]})}).addTo(map);}
      if(active){
        const previous=previousCheckpoint.current||{lat:district.lat,lon:district.lon};
        const player=L.marker([previous.lat,previous.lon],{icon:L.divIcon({className:'yatra-player',html:'<div style="font-size:27px;filter:drop-shadow(0 2px 3px #000)">🚙</div>',iconAnchor:[14,14]})}).addTo(map);
        markers.push(player);
        if(won) player.on('click',()=>{if(level>=100){setLevel(1);setJourneyProgress(0);setStars(v=>v+5);}else setLevel(v=>Math.min(100,v+1));});
        map.setView([active.lat,active.lon],10,{animate:false});
        const from=previousCheckpoint.current?Math.floor(Math.max(0,cpIndex-1)/Math.max(1,checkpoints.length-1)*(route.length-1)):0;
        const to=Math.floor(Math.max(0,cpIndex)/Math.max(1,checkpoints.length-1)*(route.length-1));
        const segment=route.length>1?route.slice(Math.min(from,to),Math.max(from,to)+1):[];
        if(segment.length>1&&!routeIsApproximate){
          let step=0;const timer=window.setInterval(()=>{step++;const pos=Math.min(segment.length-1,Math.floor(step/18*(segment.length-1)));player.setLatLng([segment[pos][1],segment[pos][0]]);map.panTo([segment[pos][1],segment[pos][0]],{animate:true,duration:.12});if(step>=18){window.clearInterval(timer);player.setLatLng([active.lat,active.lon]);previousCheckpoint.current={lat:active.lat,lon:active.lon};}},55);
        }else{player.setLatLng([active.lat,active.lon]);previousCheckpoint.current={lat:active.lat,lon:active.lon};}
        const here=L.marker([active.lat,active.lon],{icon:L.divIcon({className:'yatra-checkpoint-label',html:'<div style="background:#10231e;color:#fff;border:2px solid #fbbf24;border-radius:12px;padding:5px 8px;font-size:12px;font-weight:800;white-space:nowrap;box-shadow:0 2px 8px #0008">📍 '+active.name+'</div>',iconAnchor:[10,18]})}).addTo(map).bindPopup('हालको चौतारी: '+active.name);if(won)here.on('click',()=>{if(level>=100){setLevel(1);setJourneyProgress(0);setStars(v=>v+5);}else setLevel(v=>Math.min(100,v+1));});markers.push(here);
      }
      mapRef.current={map,markers};
      setTimeout(()=>map.invalidateSize(),150);
    }).catch(()=>setMapStatus('नक्सा लोड भएन; इन्टरनेट जडान जाँच गर्नुहोस्।'));
    return()=>{cancelled=true;};
  },[district,route,checkpoints,places,journeyProgress,routeIsApproximate,won,level]);

  const resetLevel=useCallback((n:number)=>{
    const b=makePlayableBoard();const cp=checkpoints[checkpointIndex(n,checkpoints.length)];const difficulty=cp?.difficulty||(n<41?'easy':n<81?'medium':'hard');setBoard(b);setScore(0);setCollected(0);setJelly(n>=4&&n%4===0?[17,18,19,20,21,22,25,26,27,28,29,30,33,34,35,36,37,38].slice(0,Math.min(18,12+Math.floor(n/20)*2)):[]);setMoves(difficulty==='hard'?22:difficulty==='medium'?25:28);setGoal(difficulty==='hard'?1050:difficulty==='medium'?850:650);setSelected(null);setWon(false);setLost(false);setBooster(null);setResolving(false);setComboLabel('');
  },[checkpoints]);
  useEffect(()=>{if(district)resetLevel(level);},[district,level,resetLevel]);

  const settle=useCallback(async(input:string[], bonus=0, pivot=-1, forceDrop=false)=>{
    setResolving(true);let b=[...input],total=bonus,loops=0,cascade=0,dropFirst=forceDrop,collectTotal=0;
    if(!forceDrop){setBoard([...b]);await new Promise(resolve=>window.setTimeout(resolve,125));}
    const mode=level>=4&&level%4===0?'jelly':level%3===0?'collect':level%3===2?'both':'score';
    const targetColor=CANDIES[(level-1)%CANDIES.length];
    const targetCount=10+Math.floor(level/10)*2;
    const blast=(index:number,kind:string,cleared:Set<number>)=>{
      const r=Math.floor(index/8),c=index%8;
      if(kind==='🚀')for(let x=0;x<8;x++)cleared.add(r*8+x);
      else if(kind==='🛰️')for(let y=0;y<8;y++)cleared.add(y*8+c);
      else if(kind==='💣')for(let y=Math.max(0,r-1);y<=Math.min(7,r+1);y++)for(let x=Math.max(0,c-1);x<=Math.min(7,c+1);x++)cleared.add(y*8+x);
      else if(kind==='🌈'){const counts=CANDIES.map(color=>({color,count:b.filter(v=>v===color).length})).sort((x,y)=>y.count-x.count);const color=counts[0]?.color;if(color)b.forEach((v,i)=>{if(v===color)cleared.add(i);});}
    };
    while(loops++<18){
      const m=matches(b);
      if(!m.length&&!dropFirst)break;
      cascade++;
      if(m.length){
        total+=m.length*(cascade===1?35:50+cascade*15);
        const created=specialFromMatch(b,m,pivot);
        let special=created?.kind||'',keep=created?.at??-1;
        if(special&&!m.includes(keep))keep=m.includes(pivot)?pivot:m[Math.floor(m.length/2)];
        const cleared=new Set<number>(m.filter(i=>i!==keep));
        const queue:number[]=[];
        m.forEach(i=>{if(['🚀','🛰️','💣','🌈'].includes(b[i]))queue.push(i);});
        const activated=new Set<number>();
        while(queue.length){const i=queue.shift()!;if(activated.has(i))continue;activated.add(i);blast(i,b[i],cleared);cleared.forEach(j=>{if(['🚀','🛰️','💣','🌈'].includes(b[j])&&!activated.has(j))queue.push(j);});}
        if(special)cleared.delete(keep);
        cleared.forEach(i=>{if(b[i]===targetColor)collectTotal++;if(i!==keep)b[i]='';});
        if(special)b[keep]=special;
        total+=activated.size*90;
        setBoard([...b]);
        setComboLabel(cascade>1?['','मीठो!','स्वादिष्ट!!','वाह! शानदार!!!','अद्भुत!!!'][Math.min(4,cascade)]:'');
        await new Promise(resolve=>window.setTimeout(resolve,150));
      }
      for(let col=0;col<8;col++){
        const vals:string[]=[];for(let r=7;r>=0;r--)if(b[r*8+col])vals.push(b[r*8+col]);
        for(let r=7;r>=0;r--)b[r*8+col]=vals[7-r]||CANDIES[Math.floor(Math.random()*CANDIES.length)];
      }
      dropFirst=false;setBoard([...b]);await new Promise(resolve=>window.setTimeout(resolve,190));
    }
    if(!hasPossibleMove(b)){b=makePlayableBoard();setComboLabel('चालहरू मिलाइयो!');}
    setBoard(b);setScore(v=>v+total);setCollected(v=>v+collectTotal);setJelly(remainingJelly);
    const scoreDone=score+total>=goal,collectDone=collected+collectTotal>=targetCount,jellyDone=remainingJelly.length===0;
    const objectiveDone=mode==='jelly'?jellyDone:mode==='score'?scoreDone:mode==='collect'?collectDone:(scoreDone&&collectDone);
    if(objectiveDone){setWon(true);setJourneyProgress(level);setStars(v=>v+(score+total>=goal*1.6?3:score+total>=goal*1.25?2:1));}
    else if(moves<=1)setLost(true);
    window.setTimeout(()=>setComboLabel(''),1100);setResolving(false);
  },[goal,moves,score,level,collected,jelly]);

  const doSwap=useCallback((a:number,b:number)=>{
    if(won||lost||booster||resolving)return;
    if(Math.abs(a-b)!==1&&Math.abs(a-b)!==8)return;
    if(Math.abs(a-b)===1&&Math.floor(a/8)!==Math.floor(b/8))return;
    const next=[...board];[next[a],next[b]]=[next[b],next[a]];
    const specialKinds=['🚀','🛰️','💣','🌈'];
    const sa=next[a],sb=next[b],aSpecial=specialKinds.includes(sa),bSpecial=specialKinds.includes(sb);
    if(aSpecial||bSpecial){
      const cleared=new Set<number>();
      const addLine=(index:number,kind:string)=>{const r=Math.floor(index/8),c=index%8;if(kind==='🚀')for(let x=0;x<8;x++)cleared.add(r*8+x);else if(kind==='🛰️')for(let y=0;y<8;y++)cleared.add(y*8+c);else if(kind==='💣')for(let y=Math.max(0,r-1);y<=Math.min(7,r+1);y++)for(let x=Math.max(0,c-1);x<=Math.min(7,c+1);x++)cleared.add(y*8+x);};
      if(aSpecial&&bSpecial){
        if(sa==='🌈'&&sb==='🌈'){for(let i=0;i<64;i++)cleared.add(i);}
        else if(sa==='🌈'||sb==='🌈'){
          const other=sa==='🌈'?sb:sa;
          const targetColor=CANDIES.map(color=>({color,count:next.filter(v=>v===color).length})).sort((x,y)=>y.count-x.count)[0]?.color||CANDIES[0];
          const targets=next.map((v,i)=>v===targetColor?i:-1).filter(i=>i>=0);
          targets.forEach(i=>{cleared.add(i);if(other==='🚀'||other==='🛰️')addLine(i,other);else if(other==='💣')addLine(i,'💣');});
        }else if(sa==='💣'&&sb==='💣'){
          const r=Math.floor(a/8),c=a%8;for(let y=Math.max(0,r-2);y<=Math.min(7,r+2);y++)for(let x=Math.max(0,c-2);x<=Math.min(7,c+2);x++)cleared.add(y*8+x);
        }else if(sa==='💣'||sb==='💣'){
          const r=Math.floor(a/8),c=a%8;for(let y=Math.max(0,r-1);y<=Math.min(7,r+1);y++)for(let x=0;x<8;x++)cleared.add(y*8+x);for(let y=0;y<8;y++)for(let x=Math.max(0,c-1);x<=Math.min(7,c+1);x++)cleared.add(y*8+x);
        }else{addLine(a,sa);addLine(b,sb);}
      }else{
        const index=aSpecial?a:b,kind=aSpecial?sa:sb,other=aSpecial?b:a;
        if(kind==='🌈'){const color=CANDIES.includes(next[other])?next[other]:CANDIES[0];next.forEach((v,i)=>{if(v===color)cleared.add(i);});}
        else addLine(index,kind);
      }
      cleared.add(a);cleared.add(b);const bonus=cleared.size*40;cleared.forEach(i=>next[i]='');
      setMoves(v=>v-1);setSelected(null);settle(next,bonus,-1,true);return;
    }
    if(!matches(next).length){setSelected(null);setResolving(true);setBoard(next);setComboLabel('त्यो चाल मिलेन');window.setTimeout(()=>{setBoard(board);setResolving(false);setComboLabel('');},190);return;}
    setMoves(v=>v-1);setSelected(null);settle(next,0,b);
  },[board,booster,lost,resolving,settle,won]);

  const chooseCell=(i:number)=>{
    if(resolving||won||lost)return;
    if(booster){
      if(inventory[booster]<=0){setBooster(null);return;}
      const next=[...board];
      if(booster==='hammer')next[i]='';
      else if(booster==='bomb'){for(let r=Math.max(0,Math.floor(i/8)-1);r<=Math.min(7,Math.floor(i/8)+1);r++)for(let c=Math.max(0,i%8-1);c<=Math.min(7,i%8+1);c++)next[r*8+c]='';}
      else for(let c=0;c<8;c++)next[Math.floor(i/8)*8+c]='';
      setInventory(v=>({...v,[booster]:v[booster]-1}));setBooster(null);setMoves(v=>Math.max(0,v-1));setSelected(null);settle(next,0,-1,true);return;
    }
    if(selected===null){setSelected(i);return;}
    if(selected===i){setSelected(null);return;}
    const adjacent=(Math.abs(selected-i)===1&&Math.floor(selected/8)===Math.floor(i/8))||Math.abs(selected-i)===8;
    if(!adjacent){setSelected(i);return;}
    doSwap(selected,i);
  };
    const buy=(item:'hammer'|'bomb'|'rocket')=>{const cost=item==='hammer'?3:item==='bomb'?5:7;if(stars<cost)return;setStars(v=>v-cost);setInventory(v=>({...v,[item]:v[item]+1}));};
  const nextStage=()=>{const n=Math.min(100,level+1);setLevel(n);};
  const currentCp=journeyProgress>0?checkpoints[checkpointIndex(journeyProgress,checkpoints.length)]:null;
  const targetColor=CANDIES[(level-1)%CANDIES.length];
  const targetCount=10+Math.floor(level/10)*2;
  const targetJelly=Math.min(18,12+Math.floor(level/20)*2);
  const objectiveMode=level>=4&&level%4===0?'jelly':level%3===0?'collect':level%3===2?'both':'score';
  const objectiveProgress=objectiveMode==='jelly'?(targetJelly-jelly.length)/targetJelly:objectiveMode==='collect'?collected/targetCount:objectiveMode==='both'?Math.min(score/goal,collected/targetCount):score/goal;
  const difficulty=currentCp?.difficulty==='hard'?'अप्ठ्यारो बाटो':currentCp?.difficulty==='medium'?'मध्यम बाटो':currentCp?.difficulty==='easy'?'सजिलो बाटो':level<41?'सजिलो बाटो':level<81?'मध्यम बाटो':'अप्ठ्यारो बाटो';
  const diffColor=difficulty==='सजिलो बाटो'?'text-emerald-300':difficulty==='मध्यम बाटो'?'text-amber-300':'text-rose-300';

  if(!district)return <div className="fixed inset-0 z-[120] bg-[#10231e] text-white flex flex-col overflow-hidden"><div className="flex items-center gap-3 p-4 border-b border-white/10"><button onClick={onExit} className="p-2 rounded-full bg-white/10"><ArrowLeft/></button><div><div className="text-xl font-black">यात्रा 🇳🇵</div><div className="text-xs text-emerald-200">आफ्नो जिल्ला छान्नुहोस् — काठमाडौंसम्मको यात्रा</div></div></div><div className="relative flex-1 overflow-y-auto p-4"><div className="absolute inset-0 opacity-30 bg-cover bg-center" style={{backgroundImage:'linear-gradient(130deg,#0b201a,#1b493b,#10231e)'}}/><div className="relative max-w-lg mx-auto pt-8"><div className="text-6xl text-center mb-5">🏔️ 🛣️ 🏞️</div><h2 className="text-2xl font-black text-center mb-2">यात्रा कहाँबाट सुरु गर्ने?</h2><p className="text-center text-emerald-100/80 text-sm mb-6">जिल्लाको नाम नेपाली वा English मा टाइप गर्नुहोस्। ७७ जिल्लामध्ये मिल्ने नाम मात्र देखिन्छ।</p><div className="relative"><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="जस्तै: कास्की / Kaski / Jhapa" className="w-full rounded-2xl bg-white text-slate-900 p-4 text-lg outline-none ring-2 ring-emerald-400/50" autoComplete="off"/>{query&&suggestions.length>0&&<div className="absolute z-20 top-full mt-2 w-full bg-white text-slate-900 rounded-xl shadow-2xl overflow-hidden">{suggestions.map(d=><button key={d.en} onClick={()=>{setJourneyProgress(0);void loadJourney(d)}} className="w-full text-left px-4 py-3 border-b border-slate-100 hover:bg-emerald-50 flex justify-between"><span className="font-bold">{d.ne}</span><span className="text-slate-500 text-sm">{d.en} · {d.hq}</span></button>)}</div>}</div>{loading&&<div className="mt-5 text-center text-emerald-200 animate-pulse">सडक रुट र नक्सा तयार हुँदैछ…</div>}<div className="mt-8 grid grid-cols-3 gap-2 text-center text-xs text-emerald-100/75"><div className="rounded-xl bg-white/10 p-3">🗺️<br/>वास्तविक नक्सा</div><div className="rounded-xl bg-white/10 p-3">💎<br/>स्टार कमाउनुहोस्</div><div className="rounded-xl bg-white/10 p-3">🏁<br/>१००+ चौतारी</div></div></div></div></div>;

  return <div className="fixed inset-0 z-[120] bg-[#101c18] text-white flex flex-col overflow-hidden">
    <div className="absolute inset-0 z-0 overflow-hidden pointer-events-auto"><div ref={mapDiv} className="absolute inset-0"/><div className="absolute inset-0 pointer-events-none bg-gradient-to-b from-[#07130f]/65 via-[#0b211a]/45 to-[#07130f]/80"/><div className="absolute inset-0 pointer-events-none" style={{backgroundImage:"radial-gradient(ellipse at center, transparent 15%, rgba(3,12,9,.42) 100%)"}}/></div>
    <style>{`@keyframes candyDrop{0%{transform:translateY(-9px) scale(.7);opacity:.2}70%{transform:translateY(2px) scale(1.08);opacity:1}100%{transform:translateY(0) scale(1)}}@keyframes candyGlow{0%,100%{filter:drop-shadow(0 0 1px rgba(255,255,255,.25))}50%{filter:drop-shadow(0 0 7px rgba(255,255,255,.8))}}`}</style>
    <header className="relative z-10 shrink-0 flex items-center justify-between gap-2 px-3 py-2 bg-gradient-to-r from-[#682b91] via-[#a52d83] to-[#662e9b] border-b-2 border-[#ffd76a] shadow-lg">
      <div className="flex items-center gap-2 min-w-0"><button onClick={onExit} className="p-2 rounded-xl bg-white/10"><ArrowLeft size={18}/></button><div className="min-w-0"><div className="font-black leading-tight">यात्रा <span className="text-xs text-emerald-200 font-normal">· {district.ne} → काठमाडौं</span></div><div className={'text-[10px] font-bold '+diffColor}>{difficulty} · चरण {level}/100</div></div></div>
      <div className="flex items-center gap-1 rounded-xl bg-black/25 px-2 py-1 text-amber-200 text-sm font-bold"><Star size={15} fill="currentColor"/>{stars}</div>
    </header>
    {!won&&<div className="relative z-10 shrink-0 px-3 py-2 bg-gradient-to-r from-[#562779]/95 via-[#85377f]/95 to-[#562779]/95 backdrop-blur-md border-y border-pink-200/30 shadow-md">
      <div className="flex items-center justify-between gap-2 mb-2"><div className="min-w-0 rounded-full bg-white px-3 py-1.5 text-[11px] font-black text-[#54266f] shadow-md truncate">🎯 {objectiveMode==='jelly'?'जेली हटाउनुहोस्':objectiveMode==='collect'?'रङ सङ्कलन':objectiveMode==='both'?'स्कोर + रङ':'स्कोर लक्ष्य'}</div><div className="flex shrink-0 items-center gap-1.5"><span className="rounded-xl bg-[#ffd66d] px-2.5 py-1.5 text-[11px] font-black text-[#4c236b] shadow">⭐ {score}</span><span className="rounded-xl bg-[#f15b9b] px-2.5 py-1.5 text-[12px] font-black text-white shadow">चाल {moves}</span></div></div><div className="flex justify-between text-[10px] font-bold text-white/90 mb-1"><span>{objectiveMode==='jelly'?'💎 बाँकी जेली: '+jelly.length:objectiveMode==='collect'?'🍬 '+targetColor+': '+collected+'/'+targetCount:objectiveMode==='both'?'🍬 '+targetColor+': '+collected+'/'+targetCount+' · लक्ष्य '+goal:'अंक लक्ष्य: '+goal}</span><span>⭐ {stars}</span></div>{comboLabel&&<div className="text-center text-amber-200 font-black text-sm animate-bounce">{comboLabel}</div>}
      <div className="h-3 rounded-full bg-[#32194e] overflow-hidden border border-white/30"><div className="h-full bg-gradient-to-r from-yellow-300 via-pink-400 to-cyan-300 transition-all duration-300" style={{width:Math.min(100,objectiveProgress*100)+'%'}}/></div>
      <div className="flex gap-2 mt-2 overflow-x-auto">
        <button onClick={()=>setBooster(booster==='hammer'?null:'hammer')} className={'shrink-0 rounded-lg px-2 py-1 text-[11px] '+(booster==='hammer'?'bg-amber-500 text-black':'bg-white/10')}><Hammer size={13} className="inline"/> हथौडा {inventory.hammer}</button>
        <button onClick={()=>setBooster(booster==='bomb'?null:'bomb')} className={'shrink-0 rounded-lg px-2 py-1 text-[11px] '+(booster==='bomb'?'bg-amber-500 text-black':'bg-white/10')}><Bomb size={13} className="inline"/> बम {inventory.bomb}</button>
        <button onClick={()=>setBooster(booster==='rocket'?null:'rocket')} className={'shrink-0 rounded-lg px-2 py-1 text-[11px] '+(booster==='rocket'?'bg-amber-500 text-black':'bg-white/10')}><Rocket size={13} className="inline"/> रकेट {inventory.rocket}</button>
        <span className="shrink-0 text-[10px] text-emerald-100/70 self-center">{resolving?'🍬 मिठाईहरू मिल्दैछन्…':booster?'बोस्टर प्रयोग गर्न टायल छान्नुहोस्':'छेउका दुई मिठाई साट्नुहोस् · ३+ मिलाउनुहोस्'}</span>
      </div>
    </div>}
    {!won&&<div className="relative z-10 flex-1 min-h-0 flex items-center justify-center p-2">
      <div className="h-full max-h-full w-auto max-w-full aspect-square grid grid-cols-8 gap-[3px] p-2 rounded-[24px] bg-gradient-to-br from-[#69359a] via-[#392064] to-[#253e86] border-[4px] border-[#ffda72] shadow-[0_12px_35px_rgba(0,0,0,.55),inset_0_2px_8px_rgba(255,255,255,.25)]">
        {board.map((c,i)=><button key={i} data-candy-index={i} onContextMenu={(e)=>e.preventDefault()} onPointerDown={(e)=>{if(resolving||won||lost)return;e.preventDefault();dragStart.current=i;suppressClick.current=false;}} onPointerUp={(e)=>{if(dragStart.current!==null){const el=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-candy-index]') as HTMLElement|null;const target=el?Number(el.dataset.candyIndex):i;const from=dragStart.current;dragStart.current=null;if(target!==from){suppressClick.current=true;doSwap(from,target);}}}} onPointerCancel={()=>{dragStart.current=null;}} onClick={()=>{if(suppressClick.current){suppressClick.current=false;return;}chooseCell(i)}} className={'relative rounded-xl flex items-center justify-center text-[clamp(18px,5.2vw,29px)] bg-gradient-to-br from-[#a88bd1]/80 to-[#62448f]/90 border border-white/30 shadow-[inset_0_1px_4px_rgba(255,255,255,.3),0_2px_4px_rgba(0,0,0,.35)] transition-all duration-150 touch-none select-none '+(selected===i?'ring-4 ring-yellow-300 scale-90 brightness-125':'')+(resolving?' pointer-events-none':'')+(booster?' cursor-crosshair':'')} aria-label={'टायल '+(i+1)}>{jelly.includes(i)&&<span className="absolute inset-[2px] rounded-lg border-2 border-cyan-100/80 bg-cyan-200/30 shadow-[inset_0_0_8px_rgba(255,255,255,.9)]"/>}{c?<CandyPiece kind={c}/>:<span className="text-white/40">✦</span>}</button>)}
      </div>
    </div>}
    {!won&&<footer className="relative z-10 shrink-0 bg-gradient-to-r from-[#4b236d]/95 via-[#7e337d]/95 to-[#4b236d]/95 backdrop-blur-md border-t-2 border-[#f6cf72] px-3 py-2">
      <div className="flex items-center justify-between gap-2"><div className="min-w-0"><div className="text-[11px] font-bold truncate">🧭 {difficulty}</div><div className="text-[10px] text-emerald-100/70 truncate">{mapStatus}</div><div className="text-[8px] text-emerald-100/45">© OpenStreetMap · OSRM · Open-Meteo / Copernicus DEM</div></div><button onClick={()=>{if(!resolving)resetLevel(level);}} className="rounded-lg bg-white/10 px-3 py-2 text-xs"><RefreshCw size={14} className="inline"/> फेरि</button></div>
      <div className="flex gap-2 mt-2 overflow-x-auto text-[10px]"><span className="shrink-0 text-amber-200 font-bold">स्टार पसल:</span><button onClick={()=>buy('hammer')} className="shrink-0 rounded bg-white/10 px-2 py-1">हथौडा · ३⭐</button><button onClick={()=>buy('bomb')} className="shrink-0 rounded bg-white/10 px-2 py-1">बम · ५⭐</button><button onClick={()=>buy('rocket')} className="shrink-0 rounded bg-white/10 px-2 py-1">रकेट · ७⭐</button><span className="shrink-0 text-emerald-100/70 self-center">अहिले {stars}⭐</span></div>
    </footer>}
    {won&&<div className="absolute inset-x-3 bottom-5 z-[800] flex justify-center"><div className="w-full max-w-sm rounded-3xl bg-[#10231e]/90 backdrop-blur-xl border border-amber-300/50 p-5 text-center shadow-2xl"><div className="text-5xl mb-2">🏆</div><h2 className="text-2xl font-black text-amber-200">चौतारी खुल्यो!</h2><p className="text-sm text-white/90 mt-2">{currentCp?.name||"यात्राको चौतारी"} मा गाडी आइपुग्यो। {currentCp?.real?"यो नक्सामा नामसहित भेटिएको स्थान हो।":"यो यात्राको खेल-चौतारी हो।"}</p><div className="text-amber-300 text-xl my-3">{"⭐".repeat(score>=goal*1.6?3:score>=goal*1.25?2:1)}</div><button onClick={()=>{if(level>=100){setLevel(1);setJourneyProgress(0);setStars(v=>v+5);}else nextStage();}} className="w-full rounded-xl bg-amber-400 text-slate-950 font-black p-3">अर्को चरण खेल्नुहोस् <ChevronRight className="inline"/></button></div></div>}
    {lost&&<div className="absolute inset-0 z-[800] bg-black/75 flex items-center justify-center p-5"><div className="w-full max-w-sm rounded-3xl bg-[#173629] border border-amber-300/40 p-5 text-center shadow-2xl"><div className="text-5xl mb-2">🛣️</div><h2 className="text-2xl font-black">अझै प्रयास गर्नुहोस्</h2><p className="text-sm text-emerald-100/80 mt-2">{won?(currentCp?.name||'अर्को चौतारी')+' — '+(currentCp?.real?'नक्सामा नामसहित भेटिएको स्थान।':'यात्राको खेल चौतारी।'):'चाल सकियो। बोर्ड फेरि मिलाएर लक्ष्य पूरा गर्नुहोस्।'}</p><div className="text-amber-300 text-xl my-3">💪</div><button onClick={()=>resetLevel(level)} className="w-full rounded-xl bg-emerald-500 font-bold p-3">फेरि खेल्नुहोस्</button></div></div>}
    <div className="hidden">{activeCheckpoint}{places.length}</div>
  </div>;
}
