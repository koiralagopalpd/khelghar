import React, { useEffect, useMemo, useState } from 'react';
import { getGAIProfile, saveGAIProfile, type GAIProfile } from '../lib/cloudflareService';
import { getGAgeGroup } from '../lib/gBehavior';

const emptyProfile: GAIProfile = { preferredName:'', about:'', ageRange:'', schoolGrade:'', language:'नेपाली', interests:[], behaviorStyle:'मिल्ने साथी', memoryConsent:false, onboardingComplete:false };
const interestOptions = ['खेल','संगीत','कथा','प्रविधि','यात्रा','पढाइ','विज्ञान','रमाइलो कुराकानी'];
const styles = ['मिल्ने साथी','रमाइलो गर्ने साथी','सल्लाह दिने साथी','शान्त भएर सुन्ने साथी','यी सबै'];
const validAgeValue = (value:string) => /^\d{1,3}$/.test(value) && Number.isInteger(Number(value)) && Number(value)>=5 && Number(value)<=120;

const GAdultOnboarding: React.FC<{onComplete?:(complete:boolean)=>void}> = ({onComplete}) => {
 const [profile,setProfile]=useState<GAIProfile>(emptyProfile);
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState('');
 const [done,setDone]=useState(false);
 const [step,setStep]=useState<1|2|3>(1);
 useEffect(()=>{let live=true;getGAIProfile().then(p=>{if(!live)return;if(p){const next={...emptyProfile,...p};setProfile(next);const validAge=validAgeValue(String(next.ageRange||''))||['Under 13','13–15','13-15','16–17','16-17','18–24','18-24','25–34','25-34','35–44','35-44','45–54','45-54','55+'].includes(next.ageRange);const complete=!!next.onboardingComplete&&!!next.preferredName.trim()&&validAge&&!!next.language;setDone(complete);onComplete?.(complete);setStep(complete?3:1);}else onComplete?.(false);}).catch(e=>{if(live){onComplete?.(false);setError(e instanceof Error?e.message:'प्रोफाइल लोड हुन सकेन।');}}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};},[onComplete]);
 const patch=(value:Partial<GAIProfile>)=>setProfile(p=>({...p,...value}));
 const ageGroup=useMemo(()=>getGAgeGroup(profile.ageRange),[profile.ageRange]);
 const isMinor=ageGroup==='child'||ageGroup==='young_teen'||ageGroup==='older_teen';
 const address=ageGroup==='adult'?'तपाईं':ageGroup==='unknown'?'': 'तिमी';
 const toggleInterest=(item:string)=>patch({interests:profile.interests.includes(item)?profile.interests.filter(x=>x!==item):[...profile.interests,item]});
 const next=()=>{setError('');if(step===1){if(!profile.preferredName.trim()){setError('पहिले तपाईंलाई के भनेर बोलाउने हो त्यो नाम लेख्नुहोस्।');return;}setStep(2);return;}if(step===2){if(!validAgeValue(profile.ageRange)){setError('कृपया आफ्नो उमेर ५ देखि १२० वर्षभित्र लेख्नुहोस्।');return;}setStep(3);}};
 const save=async()=>{if(!profile.preferredName.trim()||!validAgeValue(profile.ageRange)||!profile.language){setError('नाम, सही उमेर र भाषा आवश्यक छन्।');setStep(!profile.preferredName.trim()?1:2);return;}setSaving(true);setError('');try{const nextProfile={...profile,onboardingComplete:true};await saveGAIProfile(nextProfile);setProfile(nextProfile);setDone(true);onComplete?.(true);}catch(e){setError(e instanceof Error?e.message:'सुरक्षित गर्न सकिएन।');}finally{setSaving(false);}};
 if(loading)return <div className="rounded-2xl border border-violet-300/20 bg-violet-950/20 p-4 text-center text-xs text-violet-100">G तपाईंको प्रोफाइल तयार गर्दैछ…</div>;
 if(done)return <div className="rounded-2xl border border-emerald-300/20 bg-emerald-950/20 p-3 text-xs text-emerald-100"><div className="font-semibold">😊 {profile.preferredName}, अब G ले तपाईंलाई चिन्न थाल्यो।</div><div className="mt-1 text-emerald-100/70">{address==='तिमी'?'G तिमीलाई तिमी भनेर बोलाउनेछ।':'G तपाईंलाई तपाईं भनेर सम्मानपूर्वक बोलाउनेछ।'} {profile.memoryConsent?'तपाईंले अनुमति दिनुभएको जानकारी मात्र मेमोरीमा राखिनेछ।':'मेमोरी सुरक्षित गर्ने अनुमति दिनुभएको छैन; त्यसैले व्यक्तिगत कुरा दीर्घकालीन रूपमा सुरक्षित गरिने छैन।'}</div><button type="button" onClick={()=>{setDone(false);onComplete?.(false);setStep(1);}} className="mt-2 text-[11px] underline">परिचय सच्याउनुहोस्</button></div>;
 return <div className="max-h-[55dvh] overflow-y-auto rounded-2xl border border-violet-300/25 bg-gradient-to-br from-[#211D3D] to-[#17283A] p-3 space-y-3">
  <div><div className="text-sm font-bold text-violet-100">नमस्ते! म G हुँ। 💜</div><p className="mt-1 text-[11px] leading-relaxed text-sky-100/80">पहिले नाम, त्यसपछि उमेर सोध्छु। उमेरअनुसार सम्बोधन र सुरक्षा मिलाएपछि मात्र अरू परिचय सोध्छु। नाम वा उमेर बताउन नचाहे G सँग कुराकानी वा खेल सुरु गर्न मिल्दैन। जन्ममिति, ठेगाना वा विद्यालयको नाम चाहिँदैन।</p></div>
  {step===1&&<><div className="text-[11px] font-semibold text-violet-200">पहिलो चरण · नाम</div><label className="block text-[11px] text-sky-100">तपाईंलाई के भनेर बोलाऊँ? *<input autoFocus value={profile.preferredName} onChange={e=>patch({preferredName:e.target.value})} maxLength={60} placeholder="नाम वा बोलाउने नाम" className="mt-1 w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-sm text-white outline-none focus:border-violet-300"/></label><button type="button" onClick={next} className="w-full rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-3 py-2.5 text-xs font-bold text-white">नाम बताएँ →</button></>}
  {step===2&&<><div className="text-[11px] font-semibold text-violet-200">दोस्रो चरण · उमेर</div><div className="rounded-xl border border-violet-200/15 bg-black/20 p-2.5 text-[11px] text-sky-100">{profile.preferredName}, अब उमेर कति वर्ष भयो?</div><label className="block text-[11px] text-sky-100">उमेर (वर्षमा) *<input autoFocus type="number" inputMode="numeric" min="5" max="120" step="1" value={profile.ageRange} onChange={e=>patch({ageRange:e.target.value})} placeholder="उमेर लेख्नुहोस्" className="mt-1 w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-sm text-white outline-none focus:border-violet-300"/></label>{validAgeValue(profile.ageRange)&&<div className="rounded-xl border border-emerald-300/20 bg-emerald-950/20 p-2.5 text-[11px] text-emerald-100">{profile.preferredName}, {getGAgeGroup(profile.ageRange)==='adult'?'G तपाईंलाई “तपाईं” भनेर सम्मानपूर्वक सम्बोधन गर्नेछ।':'G तिमीलाई “तिमी” भनेर आत्मीय तर सम्मानपूर्वक सम्बोधन गर्नेछ।'}</div>}<div className="flex gap-2"><button type="button" onClick={()=>{setStep(1);setError('');}} className="rounded-xl bg-white/10 px-3 py-2.5 text-xs text-white">← नाम</button><button type="button" onClick={next} className="flex-1 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-3 py-2.5 text-xs font-bold text-white">उमेर बताएँ →</button></div></>}
  {step===3&&<><div className="text-[11px] font-semibold text-violet-200">तेस्रो चरण · {isMinor?'पढाइ र रुचि':'कुराकानीको भाषा'}</div><div className="rounded-xl border border-violet-200/15 bg-black/20 p-2.5 text-[11px] text-sky-100">{profile.preferredName}, {ageGroup==='child'?'तिमी बच्चा भएकाले G तिमीसँग सरल, धैर्यवान् र सुरक्षित तरिकाले कुरा गर्नेछ।':ageGroup==='young_teen'||ageGroup==='older_teen'?'G तिम्रो उमेरअनुसार सम्मानपूर्वक कुरा गर्नेछ र पढाइमा सहयोग गर्नेछ।':'G तपाईंसँग सम्मानपूर्वक सामान्य साथीझैँ कुरा गर्नेछ।'} सम्बोधन: <b>{address}</b></div>
   {isMinor&&<label className="block text-[11px] text-sky-100">तिमी कुन कक्षामा पढ्छौ? (ऐच्छिक)<select value={profile.schoolGrade} onChange={e=>patch({schoolGrade:e.target.value})} className="mt-1 w-full rounded-xl border border-white/10 bg-[#20243A] px-3 py-2.5 text-sm text-white"><option value="">कक्षा बताउन चाहन्न</option>{Array.from({length:12},(_,i)=>String(i+1)).map(x=><option key={x} value={x}>कक्षा {x}</option>)}<option value="अन्य">अन्य</option></select></label>}
   <label className="block text-[11px] text-sky-100">कुन भाषा सहज लाग्छ? *<select value={profile.language} onChange={e=>patch({language:e.target.value})} className="mt-1 w-full rounded-xl border border-white/10 bg-[#20243A] px-3 py-2.5 text-sm text-white"><option>नेपाली</option><option>English</option><option>नेपाली + English</option><option>हिन्दी</option></select></label>
   {isMinor&&<><div><div className="mb-1.5 text-[11px] text-sky-100">तिमीलाई के गर्न मन पर्छ?</div><div className="flex flex-wrap gap-1.5">{interestOptions.map(item=><button key={item} type="button" onClick={()=>toggleInterest(item)} className={`rounded-full border px-2.5 py-1.5 text-[10px] ${profile.interests.includes(item)?'border-violet-300 bg-violet-500/30 text-white':'border-white/10 bg-black/20 text-sky-100/70'}`}>{item}</button>)}</div></div><label className="block text-[11px] text-sky-100">G कस्तो साथी बनोस्?<select value={profile.behaviorStyle} onChange={e=>patch({behaviorStyle:e.target.value})} className="mt-1 w-full rounded-xl border border-white/10 bg-[#20243A] px-3 py-2.5 text-sm text-white">{styles.map(x=><option key={x}>{x}</option>)}</select></label><label className="block text-[11px] text-sky-100">आफ्नो बारेमा केही भन्न चाहन्छौ? (ऐच्छिक)<textarea value={profile.about} onChange={e=>patch({about:e.target.value})} maxLength={300} rows={2} placeholder="व्यक्तिगत ठेगाना वा विद्यालयको नाम नलेख्नुहोस्।" className="mt-1 w-full resize-none rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-sm text-white outline-none focus:border-violet-300"/></label></>}
   <label className="flex items-start gap-2 rounded-xl border border-violet-200/15 bg-black/20 p-2.5 text-[10px] leading-relaxed text-sky-100/80"><input type="checkbox" checked={profile.memoryConsent} onChange={e=>patch({memoryConsent:e.target.checked})} className="mt-0.5 accent-violet-400"/><span>म अनुमति दिन्छु कि G ले मेरो उपयोगी परिचय र रुचि भविष्यका कुराकानीका लागि सुरक्षित गरोस्। यो ऐच्छिक हो; पछि अनुमति फिर्ता लिन सकिन्छ।</span></label>
   <div className="flex gap-2"><button type="button" onClick={()=>{setStep(2);setError('');}} className="rounded-xl bg-white/10 px-3 py-2.5 text-xs text-white">← उमेर</button><button type="button" disabled={saving} onClick={()=>void save()} className="flex-1 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-3 py-2.5 text-xs font-bold text-white disabled:opacity-50">{saving?'सुरक्षित गर्दै…':'सुरक्षित गर्नुहोस्'}</button></div>
  </>}
  {error&&<p className="text-[11px] text-rose-300">{error}</p>}
  <p className="text-[9px] text-sky-100/50">उमेरअनुसार सुरक्षा नियम लागू हुन्छन्। G ले आवाज सुनेर कसैको वास्तविक उमेर वा अभिभावकको पहिचान प्रमाणित गरेको दाबी गर्दैन।</p>
 </div>;
};

type FamilyChild = {id:string;familyId:string;displayName:string;grade:string;status:string};
type ChildGProfile = {preferredName:string;about:string;language:string;interests:string[];behaviorStyle:string;memoryConsent:boolean;onboardingComplete:boolean};
const childApi=async(action:string,data:Record<string,unknown>={})=>{
 const response=await fetch('/api/family',{method:'POST',credentials:'include',headers:{'content-type':'application/json'},body:JSON.stringify({action,...data})});
 const result=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(result.error||'अनुरोध पूरा भएन।');
 return result;
};
const emptyChildProfile=(name:string):ChildGProfile=>({preferredName:name,about:'',language:'नेपाली',interests:[],behaviorStyle:'मिल्ने साथी',memoryConsent:false,onboardingComplete:false});
const GChildOnboarding:React.FC<{onComplete?:(complete:boolean)=>void;onChildModeChange?:(active:boolean)=>void}>=({onComplete,onChildModeChange})=>{
 const [children,setChildren]=useState<Array<FamilyChild & {familyId:string}>>([]);
 const [child,setChild]=useState<FamilyChild|null>(null);
 const [selectedId,setSelectedId]=useState('');
 const [pin,setPin]=useState('');
 const [exitPin,setExitPin]=useState('');
 const [token,setToken]=useState('');
 const [profile,setProfile]=useState<ChildGProfile|null>(null);
 const [remaining,setRemaining]=useState(0);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [done,setDone]=useState(false);
 const [showExit,setShowExit]=useState(false);
 const [parentMode,setParentMode]=useState(false);
 const patch=(value:Partial<ChildGProfile>)=>setProfile(p=>p?({...p,...value}):p);
 const applySession=(result:any)=>{
   const nextChild=result.child as FamilyChild;
   const nextProfile=(result.profile||emptyChildProfile(nextChild.displayName)) as ChildGProfile;
   setChild(nextChild);setProfile(nextProfile);setRemaining(Number(result.remainingMinutes)||0);
   setDone(!!nextProfile.onboardingComplete);onComplete?.(!!nextProfile.onboardingComplete);
   onChildModeChange?.(true);
 };
 useEffect(()=>{
   let live=true;
   const existing=sessionStorage.getItem('gchautari.childSession')||'';
   if(existing){
     childApi('child_profile_get',{childToken:existing}).then(r=>{if(live){setToken(existing);applySession(r);}}).catch(()=>{sessionStorage.removeItem('gchautari.childSession');}).finally(()=>{if(live)setLoading(false);});
   }else{
     fetch('/api/family',{credentials:'include'}).then(r=>r.json()).then(data=>{if(!live)return;const list=(data.families||[]).flatMap((f:any)=>(f.members||[]).filter((m:any)=>m.role==='child'&&m.status==='accepted').map((m:any)=>({...m,familyId:f.id})));setChildren(list);if(list.length===1)setSelectedId(list[0].id);}).catch(e=>{if(live)setError(e instanceof Error?e.message:'Family Profile लोड भएन।');}).finally(()=>{if(live)setLoading(false);});
   }
   return()=>{live=false;};
 },[]);
 useEffect(()=>{
   if(!token)return;
   let live=true;
   const tick=async()=>{try{const r=await childApi('child_tick',{childToken:token});if(live)setRemaining(Number(r.remainingMinutes)||0);}catch(e){if(!live)return;sessionStorage.removeItem('gchautari.childSession');setToken('');setChild(null);setProfile(null);setDone(false);onComplete?.(false);onChildModeChange?.(false);setError(e instanceof Error?e.message:'बच्चाको समय सकियो।');}};
   const timer=setInterval(()=>void tick(),60000);
   const onVisible=()=>{if(document.visibilityState==='visible')void tick();};
   document.addEventListener('visibilitychange',onVisible);
   return()=>{live=false;clearInterval(timer);document.removeEventListener('visibilitychange',onVisible);};
 },[token]);
 const unlock=async()=>{
   const selected=children.find(x=>x.id===selectedId);if(!selected){setError('बच्चाको Profile छान्नुहोस्।');return;}
   setBusy(true);setError('');
   try{
     const r=await childApi('child_unlock',{familyId:selected.familyId,memberId:selected.id,pin});
     sessionStorage.setItem('gchautari.childSession',r.childToken);setToken(r.childToken);
     const data=await childApi('child_profile_get',{childToken:r.childToken});applySession(data);
   }catch(e){setError(e instanceof Error?e.message:'PIN मिलेन।');}
   finally{setBusy(false);}
 };
 const save=async()=>{
   if(!token||!profile)return;
   setBusy(true);setError('');
   try{const r=await childApi('child_profile_save',{childToken:token,profile:{...profile,onboardingComplete:true}});setRemaining(Number(r.remainingMinutes)||remaining);setProfile({...profile,onboardingComplete:true});setDone(true);onComplete?.(true);}
   catch(e){setError(e instanceof Error?e.message:'सुरक्षित गर्न सकिएन।');}
   finally{setBusy(false);}
 };
 const exit=async()=>{
   if(!token)return;
   setBusy(true);setError('');
   try{await childApi('child_exit',{childToken:token,pin:exitPin});sessionStorage.removeItem('gchautari.childSession');setToken('');setChild(null);setProfile(null);setDone(false);setShowExit(false);setExitPin('');setParentMode(true);onComplete?.(false);onChildModeChange?.(false);}
   catch(e){setError(e instanceof Error?e.message:'अभिभावक PIN मिलेन।');}
   finally{setBusy(false);}
 };
 if(loading)return <div className="rounded-2xl border border-violet-300/20 bg-violet-950/20 p-4 text-center text-xs text-violet-100">Family Profile जाँच हुँदैछ…</div>;
 if(!token)return <div className="rounded-2xl border border-violet-300/25 bg-gradient-to-br from-[#211D3D] to-[#17283A] p-3 space-y-3">
  <div className="text-sm font-bold text-violet-100">🔐 बच्चाको सुरक्षित प्रवेश</div>
  <p className="text-[11px] leading-relaxed text-sky-100/80">बच्चाको Profile अभिभावकले Family मा बनाएको हुनुपर्छ। बच्चाको छुट्टै Login वा Role बनाउनु पर्दैन। अभिभावकको PIN बाट मात्र प्रवेश खुल्छ।</p>
  {children.length===0?<p className="rounded-xl bg-black/20 p-3 text-xs text-amber-100">स्वीकृत बच्चाको Profile भेटिएन। पहिले User Profile → Family Profile मा बच्चा थपेर स्वीकृत गर्नुहोस् र अभिभावक PIN सेट गर्नुहोस्।</p>:<>
   <label className="block text-[11px] text-sky-100">बच्चाको Profile<select value={selectedId} onChange={e=>setSelectedId(e.target.value)} className="mt-1 w-full rounded-xl border border-white/10 bg-[#20243A] px-3 py-2.5 text-sm text-white"><option value="">बच्चा छान्नुहोस्</option>{children.map(x=><option key={x.id} value={x.id}>{x.displayName}{x.grade?' · कक्षा '+x.grade:''}</option>)}</select></label>
   <label className="block text-[11px] text-sky-100">अभिभावक PIN<input type="password" inputMode="numeric" maxLength={8} value={pin} onChange={e=>setPin(e.target.value.replace(/\D/g,''))} placeholder="४–८ अंकको PIN" className="mt-1 w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-sm text-white"/></label>
   <button type="button" disabled={busy||!selectedId||pin.length<4} onClick={()=>void unlock()} className="w-full rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-3 py-2.5 text-xs font-bold text-white disabled:opacity-50">{busy?'जाँच हुँदैछ…':'PIN राखेर G सुरु गर्नुहोस्'}</button>
  </>}
  {parentMode&&<button type="button" onClick={()=>{onChildModeChange?.(false);}} className="w-full rounded-xl bg-white/10 py-2 text-xs text-white">अभिभावक मोडमा फर्कनुभयो</button>}
  {error&&<p className="text-[11px] text-rose-300">{error}</p>}
 </div>;
 if(!profile||!child)return <div className="text-xs text-rose-200">बच्चाको Profile लोड भएन।</div>;
 return <div className="max-h-[55dvh] overflow-y-auto rounded-2xl border border-violet-300/25 bg-gradient-to-br from-[#211D3D] to-[#17283A] p-3 space-y-3">
  <div className="flex items-center justify-between gap-2"><div><div className="text-sm font-bold text-violet-100">नमस्ते {child.displayName}! 💜</div><p className="text-[10px] text-sky-100/70">G ले Family Profile बाट तिमी बच्चा भएको चिन्छ। उमेर वा बच्चाको Role फेरि सोध्दैन।</p></div><div className="shrink-0 rounded-lg bg-emerald-500/15 px-2 py-1 text-[10px] text-emerald-200">बाँकी {remaining} मिनेट</div></div>
  {done?<div className="space-y-2 rounded-xl bg-emerald-950/20 p-3 text-xs text-emerald-100"><p>😊 {child.displayName}, तिम्रो G Profile तयार छ।</p><p className="text-[10px] text-emerald-100/70">तिमीले अनुमति दिएको परिचय र रुचि मात्र सुरक्षित हुन्छ।</p><button type="button" onClick={()=>setShowExit(true)} className="w-full rounded-lg bg-white/10 py-2 text-xs text-white">अभिभावक मोडमा फर्कनुहोस्</button></div>:<>
   <div className="text-[11px] font-semibold text-violet-200">G सँग कसरी कुरा गर्न मन पर्छ?</div>
   <label className="block text-[11px] text-sky-100">भाषा<select value={profile.language} onChange={e=>patch({language:e.target.value})} className="mt-1 w-full rounded-xl border border-white/10 bg-[#20243A] px-3 py-2.5 text-sm text-white"><option>नेपाली</option><option>English</option><option>नेपाली + English</option><option>हिन्दी</option></select></label>
   <div><div className="mb-1.5 text-[11px] text-sky-100">तिमीलाई के गर्न मन पर्छ?</div><div className="flex flex-wrap gap-1.5">{interestOptions.map(item=><button key={item} type="button" onClick={()=>patch({interests:profile.interests.includes(item)?profile.interests.filter(x=>x!==item):[...profile.interests,item]})} className={`rounded-full border px-2.5 py-1.5 text-[10px] ${profile.interests.includes(item)?'border-violet-300 bg-violet-500/30 text-white':'border-white/10 bg-black/20 text-sky-100/70'}`}>{item}</button>)}</div></div>
   <label className="block text-[11px] text-sky-100">G कस्तो साथी बनोस्?<select value={profile.behaviorStyle} onChange={e=>patch({behaviorStyle:e.target.value})} className="mt-1 w-full rounded-xl border border-white/10 bg-[#20243A] px-3 py-2.5 text-sm text-white">{styles.map(x=><option key={x}>{x}</option>)}</select></label>
   <label className="block text-[11px] text-sky-100">आफ्नो बारेमा केही भन्न चाहन्छौ? (ऐच्छिक)<textarea value={profile.about} onChange={e=>patch({about:e.target.value})} maxLength={300} rows={2} placeholder="ठेगाना वा विद्यालयको नाम नलेख्नुहोस्।" className="mt-1 w-full resize-none rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-sm text-white"/></label>
   <label className="flex items-start gap-2 rounded-xl border border-violet-200/15 bg-black/20 p-2.5 text-[10px] leading-relaxed text-sky-100/80"><input type="checkbox" checked={profile.memoryConsent} onChange={e=>patch({memoryConsent:e.target.checked})} className="mt-0.5 accent-violet-400"/><span>म अनुमति दिन्छु कि G ले मेरो उपयोगी परिचय र रुचि सुरक्षित गरोस्। यो ऐच्छिक हो।</span></label>
   <button type="button" disabled={busy} onClick={()=>void save()} className="w-full rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-3 py-2.5 text-xs font-bold text-white disabled:opacity-50">{busy?'सुरक्षित गर्दै…':'सुरक्षित गरेर G सँग कुरा सुरु गर्नुहोस्'}</button>
   <button type="button" onClick={()=>setShowExit(true)} className="w-full rounded-lg bg-white/10 py-2 text-xs text-white">अभिभावक मोडमा फर्कनुहोस्</button>
  </>}
  {showExit&&<div className="rounded-xl border border-amber-300/20 bg-black/25 p-3 space-y-2"><label className="block text-[11px] text-amber-100">अभिभावक PIN<input type="password" inputMode="numeric" maxLength={8} value={exitPin} onChange={e=>setExitPin(e.target.value.replace(/\D/g,''))} className="mt-1 w-full rounded-lg bg-black/30 border border-white/10 p-2 text-sm text-white"/></label><button type="button" disabled={busy||exitPin.length<4} onClick={()=>void exit()} className="w-full rounded-lg bg-amber-600 py-2 text-xs font-bold text-white disabled:opacity-50">PIN जाँचेर बाहिर निस्कनुहोस्</button></div>}
  {error&&<p className="text-[11px] text-rose-300">{error}</p>}
 </div>;
};
export const GOnboarding:React.FC<{onComplete?:(complete:boolean)=>void;onChildModeChange?:(active:boolean)=>void}>=({onComplete,onChildModeChange})=>{
 const [choice,setChoice]=useState<'ask'|'adult'|'child'>(()=>sessionStorage.getItem('gchautari.childSession')?'child':'ask');
 if(choice==='adult')return <GAdultOnboarding onComplete={onComplete}/>;
 if(choice==='child')return <GChildOnboarding onComplete={onComplete} onChildModeChange={onChildModeChange}/>;
 return <div className="rounded-2xl border border-violet-300/25 bg-gradient-to-br from-[#211D3D] to-[#17283A] p-3 space-y-3">
  <div className="text-sm font-bold text-violet-100">नमस्ते! म G हुँ। 💜</div>
  <p className="text-xs leading-relaxed text-sky-100/80">G सँग कुरा सुरु गर्नुअघि एउटा कुरा सोध्छु — के तपाईं बच्चा हुनुहुन्छ?</p>
  <div className="grid grid-cols-2 gap-3"><button type="button" onClick={()=>setChoice('child')} className="rounded-xl border border-violet-300/30 bg-violet-500/20 py-3 text-sm font-bold text-white">हो, बच्चा हुँ</button><button type="button" onClick={()=>setChoice('adult')} className="rounded-xl border border-sky-300/30 bg-sky-500/20 py-3 text-sm font-bold text-white">होइन</button></div>
 </div>;
};
