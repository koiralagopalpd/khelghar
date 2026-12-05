import React, { useEffect, useMemo, useState } from 'react';
import { getGAIProfile, saveGAIProfile, type GAIProfile } from '../lib/cloudflareService';
import { getGAgeGroup } from '../lib/gBehavior';

const emptyProfile: GAIProfile = { preferredName:'', about:'', ageRange:'', schoolGrade:'', language:'नेपाली', interests:[], behaviorStyle:'मिल्ने साथी', memoryConsent:false, onboardingComplete:false };
const interestOptions = ['खेल','संगीत','कथा','प्रविधि','यात्रा','पढाइ','विज्ञान','रमाइलो कुराकानी'];
const styles = ['मिल्ने साथी','रमाइलो गर्ने साथी','सल्लाह दिने साथी','शान्त भएर सुन्ने साथी','यी सबै'];

export const GOnboarding: React.FC<{onComplete?:(complete:boolean)=>void}> = ({onComplete}) => {
 const [profile,setProfile]=useState<GAIProfile>(emptyProfile);
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState('');
 const [done,setDone]=useState(false);
 const [step,setStep]=useState<1|2>(1);
 useEffect(()=>{let live=true;getGAIProfile().then(p=>{if(!live)return;if(p){const next={...emptyProfile,...p};setProfile(next);const validAge=/^\d{1,3}$/.test(String(next.ageRange||''))||['Under 13','13–15','13-15','16–17','16-17','18–24','18-24','25–34','25-34','35–44','35-44','45–54','45-54','55+'].includes(next.ageRange);const complete=!!next.onboardingComplete&&!!next.preferredName.trim()&&validAge&&!!next.language;setDone(complete);onComplete?.(complete);setStep(complete?2:1);}}).catch(e=>{if(live){onComplete?.(false);setError(e instanceof Error?e.message:'प्रोफाइल लोड हुन सकेन।');}}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};},[]);
 const patch=(value:Partial<GAIProfile>)=>setProfile(p=>({...p,...value}));
 const age=Number(profile.ageRange);
 const ageGroup=useMemo(()=>getGAgeGroup(profile.ageRange),[profile.ageRange]);
 const isMinor=ageGroup==='child'||ageGroup==='young_teen'||ageGroup==='older_teen';
 const address=ageGroup==='adult'?'तपाईं':ageGroup==='unknown'?'': 'तिमी';
 const toggleInterest=(item:string)=>patch({interests:profile.interests.includes(item)?profile.interests.filter(x=>x!==item):[...profile.interests,item]});
 const next=()=>{setError('');if(!profile.preferredName.trim()){setError('पहिले तपाईंलाई के भनेर बोलाउने हो त्यो नाम लेख्नुहोस्।');return;}if(!Number.isInteger(age)||age<5||age>120){setError('कृपया आफ्नो उमेर ५ देखि १२० वर्षभित्र लेख्नुहोस्।');return;}setStep(2);};
 const save=async()=>{if(!profile.preferredName.trim()||!Number.isInteger(age)||age<5||age>120||!profile.language){setError('नाम, सही उमेर र भाषा आवश्यक छन्।');setStep(1);return;}setSaving(true);setError('');try{const nextProfile={...profile,onboardingComplete:true};await saveGAIProfile(nextProfile);setProfile(nextProfile);setDone(true);onComplete?.(true);}catch(e){setError(e instanceof Error?e.message:'सुरक्षित गर्न सकिएन।');}finally{setSaving(false);}};
 if(loading)return <div className="rounded-2xl border border-violet-300/20 bg-violet-950/20 p-4 text-center text-xs text-violet-100">G तपाईंको प्रोफाइल तयार गर्दैछ…</div>;
 if(done)return <div className="rounded-2xl border border-emerald-300/20 bg-emerald-950/20 p-3 text-xs text-emerald-100"><div className="font-semibold">😊 {profile.preferredName}, अब G ले तपाईंलाई चिन्न थाल्यो।</div><div className="mt-1 text-emerald-100/70">{address==='तिमी'?'G तिमीलाई तिमी भनेर बोलाउनेछ।':'G तपाईंलाई तपाईं भनेर सम्मानपूर्वक बोलाउनेछ।'} {profile.memoryConsent?'तपाईंले अनुमति दिनुभएको जानकारी मात्र मेमोरीमा राखिनेछ।':'मेमोरी सुरक्षित गर्ने अनुमति दिनुभएको छैन; त्यसैले व्यक्तिगत कुरा दीर्घकालीन रूपमा सुरक्षित गरिने छैन।'}</div><button type="button" onClick={()=>{setDone(false);onComplete?.(false);setStep(1);}} className="mt-2 text-[11px] underline">परिचय सच्याउनुहोस्</button></div>;
 return <div className="max-h-[55dvh] overflow-y-auto rounded-2xl border border-violet-300/25 bg-gradient-to-br from-[#211D3D] to-[#17283A] p-3 space-y-3">
  <div><div className="text-sm font-bold text-violet-100">नमस्ते! म G हुँ। 💜</div><p className="mt-1 text-[11px] leading-relaxed text-sky-100/80">पहिले तपाईंको नाम र उमेर सोध्छु। उमेरअनुसार म कसरी बोल्ने र कस्तो सहयोग गर्ने भन्ने मिलाउँछु। यी दुई कुरा नबताएसम्म G सँग कुराकानी सुरु गर्न मिल्दैन। जन्ममिति, ठेगाना वा विद्यालयको नाम चाहिँदैन।</p></div>
  {step===1?<>
   <div className="text-[11px] font-semibold text-violet-200">पहिलो चरण · परिचय</div>
   <label className="block text-[11px] text-sky-100">तपाईंलाई के भनेर बोलाऊँ? *<input value={profile.preferredName} onChange={e=>patch({preferredName:e.target.value})} maxLength={60} placeholder="नाम वा बोलाउने नाम" className="mt-1 w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-sm text-white outline-none focus:border-violet-300"/></label>
   <label className="block text-[11px] text-sky-100">तपाईंको उमेर कति वर्ष भयो? *<input type="number" inputMode="numeric" min="5" max="120" step="1" value={profile.ageRange} onChange={e=>patch({ageRange:e.target.value})} placeholder="उमेर वर्षमा लेख्नुहोस्" className="mt-1 w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-sm text-white outline-none focus:border-violet-300"/></label>
   <button type="button" onClick={next} className="w-full rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-3 py-2.5 text-xs font-bold text-white">अर्को चरण →</button>
  </>:<>
   <div className="text-[11px] font-semibold text-violet-200">दोस्रो चरण · {isMinor?'तिम्रो रुचि र पढाइ':'कुराकानीको भाषा'}</div>
   <div className="rounded-xl border border-violet-200/15 bg-black/20 p-2.5 text-[11px] text-sky-100">{profile.preferredName}, {ageGroup==='child'?'तिमी बच्चा भएकाले G तिमीसँग सरल, धैर्यवान् र सुरक्षित तरिकाले कुरा गर्नेछ।':ageGroup==='young_teen'||ageGroup==='older_teen'?'G तिम्रो उमेरअनुसार सम्मानपूर्वक कुरा गर्नेछ र पढाइमा सहयोग गर्नेछ।':'G तपाईंसँग सम्मानपूर्वक सामान्य साथीझैँ कुरा गर्नेछ।'} सम्बोधन: <b>{address}</b></div>
   {isMinor&&<label className="block text-[11px] text-sky-100">तिमी कुन कक्षामा पढ्छौ? (ऐच्छिक)<select value={profile.schoolGrade} onChange={e=>patch({schoolGrade:e.target.value})} className="mt-1 w-full rounded-xl border border-white/10 bg-[#20243A] px-3 py-2.5 text-sm text-white"><option value="">कक्षा बताउन चाहन्न</option>{Array.from({length:12},(_,i)=>String(i+1)).map(x=><option key={x} value={x}>कक्षा {x}</option>)}<option value="अन्य">अन्य</option></select></label>}
   <label className="block text-[11px] text-sky-100">कुन भाषा सहज लाग्छ? *<select value={profile.language} onChange={e=>patch({language:e.target.value})} className="mt-1 w-full rounded-xl border border-white/10 bg-[#20243A] px-3 py-2.5 text-sm text-white"><option>नेपाली</option><option>English</option><option>नेपाली + English</option><option>हिन्दी</option></select></label>
   {isMinor&&<><div><div className="mb-1.5 text-[11px] text-sky-100">तिमीलाई के गर्न मन पर्छ?</div><div className="flex flex-wrap gap-1.5">{interestOptions.map(item=><button key={item} type="button" onClick={()=>toggleInterest(item)} className={`rounded-full border px-2.5 py-1.5 text-[10px] ${profile.interests.includes(item)?'border-violet-300 bg-violet-500/30 text-white':'border-white/10 bg-black/20 text-sky-100/70'}`}>{item}</button>)}</div></div>
   <label className="block text-[11px] text-sky-100">G कस्तो साथी बनोस्?<select value={profile.behaviorStyle} onChange={e=>patch({behaviorStyle:e.target.value})} className="mt-1 w-full rounded-xl border border-white/10 bg-[#20243A] px-3 py-2.5 text-sm text-white">{styles.map(x=><option key={x}>{x}</option>)}</select></label>
   <label className="block text-[11px] text-sky-100">आफ्नो बारेमा केही भन्न चाहन्छौ? (ऐच्छिक)<textarea value={profile.about} onChange={e=>patch({about:e.target.value})} maxLength={300} rows={2} placeholder="व्यक्तिगत ठेगाना वा विद्यालयको नाम नलेख्नुहोस्।" className="mt-1 w-full resize-none rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-sm text-white outline-none focus:border-violet-300"/></label></>}
   <label className="flex items-start gap-2 rounded-xl border border-violet-200/15 bg-black/20 p-2.5 text-[10px] leading-relaxed text-sky-100/80"><input type="checkbox" checked={profile.memoryConsent} onChange={e=>patch({memoryConsent:e.target.checked})} className="mt-0.5 accent-violet-400"/><span>म अनुमति दिन्छु कि G ले मेरो उपयोगी परिचय र रुचि भविष्यका कुराकानीका लागि सुरक्षित गरोस्। यो ऐच्छिक हो; पछि अनुमति फिर्ता लिन सकिन्छ।</span></label>
   {error&&<p className="text-[11px] text-rose-300">{error}</p>}
   <div className="flex gap-2"><button type="button" onClick={()=>{setStep(1);setError('');}} className="rounded-xl bg-white/10 px-3 py-2.5 text-xs text-white">← पछाडि</button><button type="button" disabled={saving} onClick={()=>void save()} className="flex-1 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-3 py-2.5 text-xs font-bold text-white disabled:opacity-50">{saving?'सुरक्षित गर्दै…':'सुरक्षित गर्नुहोस्'}</button></div>
  </>}
  {error&&step===1&&<p className="text-[11px] text-rose-300">{error}</p>}
  <p className="text-[9px] text-sky-100/50">उमेरअनुसार सुरक्षा नियम लागू हुन्छन्। G ले आवाज सुनेर कसैको वास्तविक उमेर वा अभिभावकको पहिचान प्रमाणित गरेको दाबी गर्दैन।</p>
 </div>;
};
