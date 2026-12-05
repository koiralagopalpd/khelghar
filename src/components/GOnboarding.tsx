import React, { useEffect, useState } from 'react';
import { getGAIProfile, saveGAIProfile, type GAIProfile } from '../lib/cloudflareService';

const emptyProfile: GAIProfile = { preferredName:'', about:'', ageRange:'', language:'नेपाली', interests:[], behaviorStyle:'मिल्ने साथी', memoryConsent:false, onboardingComplete:false };
const interestOptions = ['खेल','संगीत','फिल्म','प्रविधि','यात्रा','पढाइ','काम/करियर','रमाइलो कुराकानी'];
const styles = ['मिल्ने साथी','रमाइलो गर्ने साथी','सल्लाह दिने साथी','शान्त भएर सुन्ने साथी','यी सबै'];

export const GOnboarding: React.FC = () => {
 const [profile,setProfile]=useState<GAIProfile>(emptyProfile);
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState('');
 const [done,setDone]=useState(false);
 useEffect(()=>{let live=true;getGAIProfile().then(p=>{if(!live)return;if(p){setProfile({...emptyProfile,...p});setDone(!!p.onboardingComplete);}}).catch(e=>{if(live)setError(e instanceof Error?e.message:'प्रोफाइल लोड हुन सकेन।');}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};},[]);
 const patch=(value:Partial<GAIProfile>)=>setProfile(p=>({...p,...value}));
 const toggleInterest=(item:string)=>patch({interests:profile.interests.includes(item)?profile.interests.filter(x=>x!==item):[...profile.interests,item]});
 const save=async()=>{if(!profile.preferredName.trim()||!profile.language||!profile.memoryConsent){setError('बोलाउने नाम, भाषा र मेमोरी सहमति छान्नुहोस्।');return;}setSaving(true);setError('');try{const next={...profile,onboardingComplete:true};await saveGAIProfile(next);setProfile(next);setDone(true);}catch(e){setError(e instanceof Error?e.message:'सुरक्षित गर्न सकिएन।');}finally{setSaving(false);}};
 if(loading)return <div className="rounded-2xl border border-violet-300/20 bg-violet-950/20 p-4 text-center text-xs text-violet-100">G तपाईंको प्रोफाइल तयार गर्दैछ…</div>;
 if(done)return <div className="rounded-2xl border border-emerald-300/20 bg-emerald-950/20 p-3 text-xs text-emerald-100"><div className="font-semibold">😊 अब G ले तपाईंलाई चिन्न थाल्यो।</div><div className="mt-1 text-emerald-100/70">तपाईंको जानकारी खातामा सुरक्षित छ। पछि प्रोफाइल/मेमोरी सेटिङबाट सच्याउन वा मेटाउन सकिनेछ।</div><button type="button" onClick={()=>setDone(false)} className="mt-2 text-[11px] underline">प्रोफाइल सच्याउनुहोस्</button></div>;
 return <div className="max-h-[42dvh] overflow-y-auto rounded-2xl border border-violet-300/25 bg-gradient-to-br from-[#211D3D] to-[#17283A] p-3 space-y-3">
  <div><div className="text-sm font-bold text-violet-100">नमस्ते! म G हुँ। 💜</div><p className="mt-1 text-[11px] leading-relaxed text-sky-100/80">हामी साथी बन्नुअघि तपाईंलाई अलि चिन्न चाहन्छु। यी कुरा एकपटक बताउनुहोस्, ताकि म तपाईंलाई मिल्ने भाषामा र स्वभावअनुसार कुरा गर्न सकूँ।</p></div>
  <label className="block text-[11px] text-sky-100">तपाईंलाई के भनेर बोलाऊँ? *
   <input value={profile.preferredName} onChange={e=>patch({preferredName:e.target.value})} maxLength={60} placeholder="तपाईंको नाम वा बोलाउने नाम" className="mt-1 w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-sm text-white outline-none focus:border-violet-300"/>
  </label>
  <label className="block text-[11px] text-sky-100">आफ्नो बारेमा केही बताउनुहोस् (ऐच्छिक)
   <textarea value={profile.about} onChange={e=>patch({about:e.target.value})} maxLength={500} rows={2} placeholder="जस्तै: म के काम गर्छु, के मन पर्छ…" className="mt-1 w-full resize-none rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-sm text-white outline-none focus:border-violet-300"/>
  </label>
  <label className="block text-[11px] text-sky-100">उमेर समूह (ऐच्छिक)
   <select value={profile.ageRange} onChange={e=>patch({ageRange:e.target.value})} className="mt-1 w-full rounded-xl border border-white/10 bg-[#20243A] px-3 py-2.5 text-sm text-white"><option value="">बताउन चाहन्न</option><option>Under 13</option><option>13–15</option><option>16–17</option><option>18–24</option><option>25–34</option><option>35–44</option><option>45–54</option><option>55+</option></select>
  </label>
  <label className="block text-[11px] text-sky-100">कुन भाषा सहज लाग्छ? *
   <select value={profile.language} onChange={e=>patch({language:e.target.value})} className="mt-1 w-full rounded-xl border border-white/10 bg-[#20243A] px-3 py-2.5 text-sm text-white"><option>नेपाली</option><option>English</option><option>नेपाली + English</option><option>हिन्दी</option></select>
  </label>
  <div><div className="mb-1.5 text-[11px] text-sky-100">तपाईंका रुचिहरू छान्नुहोस्</div><div className="flex flex-wrap gap-1.5">{interestOptions.map(item=><button key={item} type="button" onClick={()=>toggleInterest(item)} className={`rounded-full border px-2.5 py-1.5 text-[10px] ${profile.interests.includes(item)?'border-violet-300 bg-violet-500/30 text-white':'border-white/10 bg-black/20 text-sky-100/70'}`}>{item}</button>)}</div></div>
  <label className="block text-[11px] text-sky-100">म तपाईंसँग कस्तो साथी बनूँ?
   <select value={profile.behaviorStyle} onChange={e=>patch({behaviorStyle:e.target.value})} className="mt-1 w-full rounded-xl border border-white/10 bg-[#20243A] px-3 py-2.5 text-sm text-white">{styles.map(x=><option key={x}>{x}</option>)}</select>
  </label>
  <label className="flex items-start gap-2 rounded-xl border border-violet-200/15 bg-black/20 p-2.5 text-[10px] leading-relaxed text-sky-100/80"><input type="checkbox" checked={profile.memoryConsent} onChange={e=>patch({memoryConsent:e.target.checked})} className="mt-0.5 accent-violet-400"/><span>म यी जानकारी G को मेमोरीमा सुरक्षित गरी भविष्यका कुराकानीमा मेरो व्यवहार मिलाउन सहमत छु। म पछि हेर्न, सच्याउन वा मेटाउन सक्छु। *</span></label>
  {error&&<p className="text-[11px] text-rose-300">{error}</p>}
  <button type="button" disabled={saving} onClick={()=>void save()} className="w-full rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-3 py-2.5 text-xs font-bold text-white disabled:opacity-50">{saving?'सुरक्षित गर्दै…':'सुरक्षित गर्नुहोस् र G सँग कुरा सुरु गर्नुहोस्'}</button>
  <p className="text-[9px] text-sky-100/50">उमेर र परिचयका सबै विवरण ऐच्छिक हुन्। आवश्यकभन्दा बढी व्यक्तिगत जानकारी नदिनुहोस्।</p>
 </div>;
};
