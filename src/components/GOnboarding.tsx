import React, { useEffect, useState } from 'react';
import { getGAIProfile, saveGAIProfile, type GAIProfile } from '../lib/cloudflareService';

const emptyProfile: GAIProfile = { preferredName:'', about:'', ageRange:'', schoolGrade:'', language:'नेपाली', interests:[], behaviorStyle:'मिल्ने साथी', memoryConsent:false, onboardingComplete:false };
const interestOptions = ['खेल','संगीत','कथा','प्रविधि','यात्रा','पढाइ','विज्ञान','रमाइलो कुराकानी'];
const styles = ['मिल्ने साथी','रमाइलो गर्ने साथी','सल्लाह दिने साथी','शान्त भएर सुन्ने साथी','यी सबै'];
const validAgeValue = (value:string) => /^\d{1,3}$/.test(value) && Number.isInteger(Number(value)) && Number(value)>=5 && Number(value)<=120;

const GAdultOnboarding: React.FC<{onComplete?:(complete:boolean)=>void}> = ({onComplete}) => {
 const [ready,setReady]=useState(false);
 const [error,setError]=useState('');
 useEffect(()=>{
  let live=true;
  (async()=>{
   try{
    const existing=await getGAIProfile();
    if(!existing){
     await saveGAIProfile({...emptyProfile,preferredName:'',ageRange:'',language:'नेपाली',onboardingComplete:false});
    }
    if(live){setReady(true);onComplete?.(true);}
   }catch(e){if(live)setError(e instanceof Error?e.message:'G सुरु गर्न सकिएन।');}
  })();
  return()=>{live=false;};
 },[onComplete]);
 if(!ready)return <div className="rounded-xl border border-violet-300/20 bg-violet-950/20 p-3 text-center text-xs text-violet-100">{error||'G सँग जोडिँदैछ…'}</div>;
 return null;
};

type FamilyChild = {id:string;familyId:string;displayName:string;grade:string;status:string};
type ChildGProfile = {preferredName:string;ageRange:string;about:string;language:string;interests:string[];behaviorStyle:string;memoryConsent:boolean;onboardingComplete:boolean};
const childApi=async(action:string,data:Record<string,unknown>={})=>{
 const response=await fetch('/api/family',{method:'POST',credentials:'include',headers:{'content-type':'application/json'},body:JSON.stringify({action,...data})});
 const result=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(result.error||'अनुरोध पूरा भएन।');
 return result;
};
const emptyChildProfile=(name:string):ChildGProfile=>({preferredName:name,ageRange:'',about:'',language:'नेपाली',interests:[],behaviorStyle:'मिल्ने साथी',memoryConsent:false,onboardingComplete:false});
const GChildOnboarding:React.FC<{onComplete?:(complete:boolean)=>void;onChildModeChange?:(active:boolean)=>void}>=({onComplete,onChildModeChange})=>{
 const [children,setChildren]=useState<Array<FamilyChild & {familyId:string}>>([]);
 const [child,setChild]=useState<FamilyChild|null>(null);
 const [selectedId,setSelectedId]=useState('');
 const [exitPin,setExitPin]=useState('');
 const [token,setToken]=useState('');
 const [profile,setProfile]=useState<ChildGProfile|null>(null);
 const [,setRemaining]=useState(0);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [done,setDone]=useState(false);
 const [showExit,setShowExit]=useState(false);
 const [parentMode,setParentMode]=useState(false);
 useEffect(()=>{
   const onChildBack=()=>setShowExit(value=>!value);
   window.addEventListener('gchautari-child-back',onChildBack);
   return()=>window.removeEventListener('gchautari-child-back',onChildBack);
 },[]);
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

 const unlock=async()=>{
   const selected=children.find(x=>x.id===selectedId);if(!selected){setError('बच्चाको Profile छान्नुहोस्।');return;}
   setBusy(true);setError('');
   try{
     const r=await childApi('child_start',{familyId:selected.familyId,memberId:selected.id});
     sessionStorage.setItem('gchautari.childSession',r.childToken);setToken(r.childToken);
     const data=await childApi('child_profile_get',{childToken:r.childToken});applySession(data);
   }catch(e){sessionStorage.removeItem('gchautari.childSession');setToken('');setChild(null);setProfile(null);setError(e instanceof Error?e.message:'PIN मिलेन।');}
   finally{setBusy(false);}
 };
 const save=async()=>{
   if(!token||!profile)return;
   if(!/^(?:[5-9]|1[0-7])$/.test(profile.ageRange)){setError('कृपया आफ्नो उमेर लेख।');return;}
   setBusy(true);setError('');
   try{const r=await childApi('child_profile_save',{childToken:token,profile:{...profile,onboardingComplete:true}});setRemaining(Number(r.remainingMinutes)||0);setProfile({...profile,onboardingComplete:true});setDone(true);onComplete?.(true);}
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
  <div className="text-sm font-bold text-violet-100">💜 G सँग आउनुहोस्!</div>
  <p className="text-[11px] leading-relaxed text-sky-100/80">Family Profile मा तपाईंको नाम पहिल्यै छ। नाम वा PIN फेरि चाहिँदैन। आफ्नो नाम छानेर G सँग सिक्न र कुरा गर्न सुरु गर।</p>
  {children.length===0?<p className="rounded-xl bg-black/20 p-3 text-xs text-amber-100">स्वीकृत बच्चाको Profile भेटिएन। पहिले User Profile → Family Profile मा बच्चा थपेर स्वीकृत गर्नुहोस् र अभिभावक PIN सेट गर्नुहोस्।</p>:<>
   <label className="block text-[11px] text-sky-100">बच्चाको Profile<select value={selectedId} onChange={e=>setSelectedId(e.target.value)} className="mt-1 w-full rounded-xl border border-white/10 bg-[#20243A] px-3 py-2.5 text-sm text-white"><option value="">बच्चा छान्नुहोस्</option>{children.map(x=><option key={x.id} value={x.id}>{x.displayName}{x.grade?' · कक्षा '+x.grade:''}</option>)}</select></label>
   <button type="button" disabled={busy||!selectedId} onClick={()=>void unlock()} className="w-full rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-3 py-2.5 text-xs font-bold text-white disabled:opacity-50">{busy?'G तयार हुँदैछ…':'G सँग सुरु गरौँ →'}</button>
  </>}
  {parentMode&&<button type="button" onClick={()=>{onChildModeChange?.(false);}} className="w-full rounded-xl bg-white/10 py-2 text-xs text-white">अभिभावक मोडमा फर्कनुभयो</button>}
  {error&&<p className="text-[11px] text-rose-300">{error}</p>}
 </div>;
 if(done)return showExit ? <div className="rounded-xl border border-amber-300/20 bg-black/35 p-3 space-y-2">
  <div className="text-xs font-semibold text-amber-100">अभिभावक मोडमा फर्कन PIN आवश्यक छ।</div>
  <label className="block text-[11px] text-amber-100">अभिभावक PIN<input type="password" inputMode="numeric" maxLength={8} value={exitPin} onChange={e=>setExitPin(e.target.value.replace(/\\D/g,''))} className="mt-1 w-full rounded-lg bg-black/30 border border-white/10 p-2 text-sm text-white"/></label>
  <div className="grid grid-cols-2 gap-2">
   <button type="button" disabled={busy||exitPin.length<4} onClick={()=>void exit()} className="rounded-lg bg-amber-600 py-2 text-xs font-bold text-white disabled:opacity-50">PIN जाँच्नुहोस्</button>
   <button type="button" onClick={()=>setShowExit(false)} className="rounded-lg bg-white/10 py-2 text-xs text-white">रद्द गर्नुहोस्</button>
  </div>
  {error&&<p className="text-[11px] text-rose-300">{error}</p>}
 </div> : null;
 if(!profile||!child)return <div className="text-xs text-rose-200">बच्चाको Profile लोड भएन।</div>;
 return <div className="max-h-[55dvh] overflow-y-auto rounded-2xl border border-violet-300/25 bg-gradient-to-br from-[#211D3D] to-[#17283A] p-3 space-y-3">
  {!done&&<div className="space-y-3">
   <div className="text-sm font-bold text-violet-100">नमस्ते {child.displayName}! 💜</div>
   <p className="text-[11px] leading-relaxed text-sky-100/80">अब G सँग सिधै कुरा गर्न सक्छौ। पहिलो पटक उमेर मात्र सोध्छु, त्यसपछि फेरि सोध्दिनँ।</p>
   <label className="block text-[11px] text-sky-100">तिम्रो उमेर कति वर्ष भयो? *<input type="number" inputMode="numeric" min="5" max="17" value={profile?.ageRange||''} onChange={e=>patch({ageRange:e.target.value})} placeholder="उमेर लेख" className="mt-1 w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-sm text-white"/></label>
   <button type="button" disabled={busy} onClick={()=>void save()} className="w-full rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-3 py-2.5 text-xs font-bold text-white disabled:opacity-50">{busy?'सुरक्षित गर्दै…':'G सँग कुरा सुरु गरौँ →'}</button>
  </div>}

  {showExit&&<div className="rounded-xl border border-amber-300/20 bg-black/25 p-3 space-y-2"><label className="block text-[11px] text-amber-100">अभिभावक PIN<input type="password" inputMode="numeric" maxLength={8} value={exitPin} onChange={e=>setExitPin(e.target.value.replace(/\D/g,''))} className="mt-1 w-full rounded-lg bg-black/30 border border-white/10 p-2 text-sm text-white"/></label><button type="button" disabled={busy||exitPin.length<4} onClick={()=>void exit()} className="w-full rounded-lg bg-amber-600 py-2 text-xs font-bold text-white disabled:opacity-50">PIN जाँचेर बाहिर निस्कनुहोस्</button></div>}
  {error&&<p className="text-[11px] text-rose-300">{error}</p>}
 </div>;
};
export const GOnboarding:React.FC<{onComplete?:(complete:boolean)=>void;onChildModeChange?:(active:boolean)=>void}>=({onComplete,onChildModeChange})=>{
 const [choice,setChoice]=useState<'ask'|'adult'|'child'>(()=>sessionStorage.getItem('gchautari.childSession')?'child':'ask');
 if(choice==='adult')return <GAdultOnboarding onComplete={onComplete}/>;
 if(choice==='child')return <GChildOnboarding onComplete={onComplete} onChildModeChange={(active)=>{onChildModeChange?.(active);if(!active)setChoice('ask');}}/>;
 return <div className="rounded-2xl border border-violet-300/25 bg-gradient-to-br from-[#211D3D] to-[#17283A] p-3 space-y-3">
  <div className="text-sm font-bold text-violet-100">नमस्ते! म G हुँ। 💜</div>
  <p className="text-xs leading-relaxed text-sky-100/80">G सँग कुरा सुरु गर्नुअघि एउटा कुरा सोध्छु — के तपाईं बच्चा हुनुहुन्छ?</p>
  <div className="grid grid-cols-2 gap-3"><button type="button" onClick={()=>setChoice('child')} className="rounded-xl border border-violet-300/30 bg-violet-500/20 py-3 text-sm font-bold text-white">हो, बच्चा हुँ</button><button type="button" onClick={()=>setChoice('adult')} className="rounded-xl border border-sky-300/30 bg-sky-500/20 py-3 text-sm font-bold text-white">होइन</button></div>
 </div>;
};
