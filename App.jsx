import { useState, useEffect, useCallback } from "react";
import Papa from "papaparse";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = "https://cfijvlomsugjwdikphpe.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNmaWp2bG9tc3VnandkaWtwaHBlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk0NzQ5ODAsImV4cCI6MjA5NTA1MDk4MH0.w3z2O8G-A_SWKIXWvG2Ul9dBQZz7VpT-215U0BAK8QI";
const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

const COL = {
  timestamp: "Coluna 1",
  student:   "What is your student number?",
  email:     "What is your institutional email?",
  phone:     "What is your phone number?",
  cv:        "Please upload your CV.",
  b1:        "Tell us about yourself. What motivates you? How are you different from other applicants? Where do you see yourself in five years?  (Max 750 characters)",
  b2:        "What makes you want to join NIC-UD? Why do you think you could be a valuable member for the club? How are you different from other applicants? (Max 750 characters)",
  t1:        "If you had \u20AC100,000 to invest, how would you allocate this capital across different asset classes or markets to build a solid, future-proof portfolio? Please explain your choices by considering current macroeconomic trends and some key fundamentals. (Max 1000 characters)",
};

// Flexible name detection — tries common column variants
const NAME_COLS = ["Full name","Name","What is your full name?","Full Name","Nome","Nome completo"];
function extractName(row) {
  for (const col of NAME_COLS) {
    if (row[col]?.trim()) return row[col].trim();
  }
  return null;
}
function displayName(c) {
  return c.full_name && c.full_name !== c.student_number ? c.full_name : `#${c.student_number}`;
}

const QUESTIONS = [
  { id: "b1", label: "About Yourself",   sublabel: "Motivation & Differentiation"    },
  { id: "b2", label: "Why NIC-UD?",      sublabel: "Fit & Value Add"                 },
  { id: "t1", label: "Technical",        sublabel: "\u20AC100k Portfolio Allocation"  },
];

const INTERVIEW_CATS = [
  { id: "personal",     label: "Personal",     sublabel: "Personality & motivation"    },
  { id: "technical",    label: "Technical",    sublabel: "Finance & market knowledge"  },
  { id: "brainstormer", label: "Brainstormer", sublabel: "Problem solving & creativity"},
];

const VERDICTS = [
  { id: "pass",       label: "Pass",       color: "#16a34a", bg: "#dcfce7" },
  { id: "borderline", label: "Borderline", color: "#d97706", bg: "#fef3c7" },
  { id: "fail",       label: "Fail",       color: "#dc2626", bg: "#fee2e2" },
];

const SCORE_LABELS = ["No merit","Below avg","Average","Good","Excellent"];

const C = {
  navy:"#0f2952", navyMid:"#1a3a6b", navyLt:"#2451a0", accent:"#2d6ae0",
  bg:"#f4f6fb", white:"#ffffff", border:"#dde3ef",
  text:"#0d1b2a", textMid:"#3d5278", textLt:"#7a90b0",
  green:"#16a34a", amber:"#d97706", red:"#dc2626",
};

// ── Heuristic AI detection ────────────────────────────────────────────────────
function scoreAI(text) {
  if (!text || text.trim().length < 20) return 0;
  const t = text.toLowerCase(); let score = 0;
  ["in today's","in the current","it is worth noting","it is important to","furthermore","moreover","additionally","in terms of","leveraging","utilize","multifaceted","holistic","synergy","robust","comprehensive","nuanced","delve","foster","pivotal","navigate","landscape","needless to say","going forward","in light of","it should be noted","one must consider"].forEach(p => { if (t.includes(p)) score += 6; });
  const sentences = text.split(/[.!?]+/).filter(s => s.trim().length > 10);
  const avgLen = sentences.reduce((a,s) => a+s.length,0)/(sentences.length||1);
  if (avgLen>180) score+=20; else if (avgLen>130) score+=10; else if (avgLen>90) score+=5;
  if ((text.match(/\d+%/g)||[]).length>=4) score+=12;
  if (text.length>700) score+=8;
  ["i've","i'm","i'd","i'll","my father","my brother","my family","growing up","honestly","to be honest","i wasn't","i didn't","i don't","i can't"].forEach(p => { if (t.includes(p)) score-=8; });
  if (text.length<150) score-=15;
  return Math.max(0,Math.min(100,score));
}
async function detectAI(candidate) {
  const b1=scoreAI(candidate.b1), b2=scoreAI(candidate.b2), t1=scoreAI(candidate.t1);
  const overall=Math.round((b1+b2+t1)/3);
  const flags=overall>=70?"Multiple AI-associated patterns detected.":overall>=40?"Some formal phrasing detected — review manually.":"No strong AI patterns detected.";
  return {b1,b2,t1,overall,flags};
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function aiColor(p)    { if(p==null)return C.textLt; if(p>=70)return C.red; if(p>=40)return C.amber; return C.green; }
function scoreColor(s) { if(s==null)return C.textLt; if(s>=75)return C.green; if(s>=50)return C.amber; return C.red; }
function initials(name){ return(name||"?").split(" ").map(w=>w[0]).join("").slice(0,2).toUpperCase(); }
function avgScore(cid, scores) {
  const rows=scores.filter(s=>s.candidate_id===cid);
  if(!rows.length)return null;
  return((rows.reduce((a,r)=>a+parseFloat(r.score),0)/rows.length/4)*100).toFixed(1);
}
function memberProgress(mid,candidates,scores){
  const my=scores.filter(s=>s.member_id===mid);
  const done=(candidates||[]).filter(c=>QUESTIONS.every(q=>my.some(s=>s.candidate_id===c.id&&s.question_id===q.id))).length;
  return{done,total:(candidates||[]).length};
}
function verdictColor(v){ const f=VERDICTS.find(x=>x.id===v); return f?f.color:C.textLt; }
function verdictBg(v)   { const f=VERDICTS.find(x=>x.id===v); return f?f.bg:"#f1f5f9"; }

function Spinner({size=20}){
  return <div style={{width:size,height:size,border:`2px solid ${C.border}`,borderTop:`2px solid ${C.navy}`,borderRadius:"50%",animation:"spin 0.7s linear infinite",flexShrink:0}}/>;
}
function AiBadge({pct}){
  if(pct==null)return<span style={{color:C.textLt,fontSize:12}}>—</span>;
  const col=aiColor(pct);
  return<span style={{background:col+"15",color:col,border:`1px solid ${col}44`,borderRadius:20,padding:"3px 10px",fontSize:11,fontWeight:700,letterSpacing:0.3}}>AI {pct}%</span>;
}
function VerdictBadge({verdict}){
  if(!verdict)return<span style={{color:C.textLt,fontSize:12}}>—</span>;
  return<span style={{background:verdictBg(verdict),color:verdictColor(verdict),border:`1px solid ${verdictColor(verdict)}44`,borderRadius:20,padding:"3px 10px",fontSize:11,fontWeight:700}}>{verdict.charAt(0).toUpperCase()+verdict.slice(1)}</span>;
}
function Toast({toast}){
  if(!toast)return null;
  const ok=toast.type!=="err";
  return<div style={{position:"fixed",top:18,right:18,zIndex:9999,background:ok?"#f0fdf4":"#fef2f2",border:`1px solid ${ok?"#86efac":"#fca5a5"}`,color:ok?C.green:C.red,borderRadius:10,padding:"11px 20px",fontSize:14,fontWeight:600,fontFamily:"system-ui,sans-serif",animation:"fadeUp 0.2s ease",boxShadow:"0 4px 16px rgba(0,0,0,0.10)"}}>{toast.msg}</div>;
}

// ── Score input component ─────────────────────────────────────────────────────
function ScoreInput({value, onChange}){
  return(
    <div style={{display:"flex",alignItems:"center",gap:6,flexWrap:"wrap"}}>
      {[0,1,2,3,4].map(n=>(
        <button key={n} onClick={()=>onChange(n)}
          style={{width:36,height:36,borderRadius:8,border:`1.5px solid ${parseFloat(value)===n?C.navy:C.border}`,background:parseFloat(value)===n?C.navy:"#fff",color:parseFloat(value)===n?"#fff":C.textMid,fontWeight:800,fontSize:14,cursor:"pointer"}}>
          {n}
        </button>
      ))}
      <div style={{display:"flex",alignItems:"center",gap:5,background:C.bg,border:`1.5px solid ${C.border}`,borderRadius:8,padding:"3px 8px"}}>
        <span style={{fontSize:10,color:C.textLt,fontWeight:700}}>CUSTOM</span>
        <input type="number" min="0" max="4" step="0.5" value={value??""} placeholder="2.5"
          onChange={e=>{const v=parseFloat(e.target.value);if(!isNaN(v)&&v>=0&&v<=4)onChange(v);}}
          style={{width:52,border:"none",background:"transparent",fontSize:14,fontWeight:700,color:C.navy,textAlign:"center",outline:"none"}}/>
      </div>
      {value!=null&&<span style={{fontSize:12,color:C.navy,fontWeight:600}}>{parseFloat(value)===0?"No merit":parseFloat(value)<=1?"Below avg":parseFloat(value)<=2?"Average":parseFloat(value)<=3?"Good":"Excellent"}</span>}
    </div>
  );
}

// ── LOGIN ─────────────────────────────────────────────────────────────────────
function LoginScreen({members,onLogin}){
  const [sel,setSel]=useState(null);
  const presidents=members.filter(m=>m.role==="president");
  const regular=members.filter(m=>m.role!=="president");
  return(
    <div style={{minHeight:"100vh",background:C.bg,display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"system-ui,sans-serif"}}>
      <div style={{background:C.white,border:`1px solid ${C.border}`,borderRadius:18,padding:"44px 40px",width:"100%",maxWidth:560,boxShadow:"0 8px 32px rgba(15,41,82,0.10)"}}>
        <div style={{textAlign:"center",marginBottom:28}}><img src="/nic-logo.png" alt="NIC" style={{height:88,objectFit:"contain"}}/></div>
        <div style={{height:1,background:C.border,marginBottom:28}}/>
        <h2 style={{fontSize:22,fontWeight:700,color:C.text,margin:"0 0 6px",textAlign:"center"}}>Recruitment Portal</h2>
        <p style={{fontSize:14,color:C.textMid,marginBottom:28,textAlign:"center"}}>Select your profile to continue</p>
        {presidents.length>0&&<>
          <div style={{fontSize:11,color:C.textLt,letterSpacing:2,fontWeight:700,marginBottom:8}}>CO-PRESIDENTS</div>
          <div style={{display:"flex",gap:8,marginBottom:20,flexWrap:"wrap"}}>
            {presidents.map(m=>(
              <button key={m.id} onClick={()=>setSel(m)} style={{flex:1,minWidth:200,display:"flex",alignItems:"center",gap:10,padding:"12px 14px",background:sel?.id===m.id?C.navy:C.bg,border:`1.5px solid ${sel?.id===m.id?C.navy:C.border}`,borderRadius:10,cursor:"pointer",color:sel?.id===m.id?"#fff":C.text}}>
                <span style={{width:32,height:32,borderRadius:"50%",background:sel?.id===m.id?"rgba(255,255,255,0.2)":C.border,display:"flex",alignItems:"center",justifyContent:"center",fontSize:12,fontWeight:800,flexShrink:0,color:sel?.id===m.id?"#fff":C.navy}}>{initials(m.name)}</span>
                <span style={{fontSize:14,fontWeight:600}}>{m.name}</span>
                <span style={{marginLeft:"auto",fontSize:10,background:sel?.id===m.id?"rgba(255,255,255,0.2)":"#e0e8f7",color:sel?.id===m.id?"#fff":C.navy,borderRadius:4,padding:"2px 7px",letterSpacing:1,fontWeight:700}}>PRES</span>
              </button>
            ))}
          </div>
        </>}
        <div style={{fontSize:11,color:C.textLt,letterSpacing:2,fontWeight:700,marginBottom:8}}>MEMBERS</div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:7,marginBottom:28}}>
          {regular.map(m=>(
            <button key={m.id} onClick={()=>setSel(m)} style={{display:"flex",alignItems:"center",gap:9,padding:"10px 13px",background:sel?.id===m.id?C.navy:C.bg,border:`1.5px solid ${sel?.id===m.id?C.navy:C.border}`,borderRadius:10,cursor:"pointer",color:sel?.id===m.id?"#fff":C.text}}>
              <span style={{width:28,height:28,borderRadius:"50%",background:sel?.id===m.id?"rgba(255,255,255,0.2)":C.border,display:"flex",alignItems:"center",justifyContent:"center",fontSize:11,fontWeight:800,flexShrink:0,color:sel?.id===m.id?"#fff":C.navy}}>{initials(m.name)}</span>
              <span style={{fontSize:13,fontWeight:600}}>{m.name}</span>
            </button>
          ))}
        </div>
        <button onClick={()=>sel&&onLogin(sel)} disabled={!sel} style={{width:"100%",padding:"13px",background:sel?C.navy:"#c5cedc",color:"#fff",border:"none",borderRadius:10,fontSize:15,fontWeight:700,cursor:sel?"pointer":"not-allowed"}}>Enter Portal →</button>
      </div>
    </div>
  );
}

// ── IMPORT PANEL ──────────────────────────────────────────────────────────────
function ImportPanel({onImport,loading,hasCandidates}){
  const [drag,setDrag]=useState(false);
  const [err,setErr]=useState(null);
  const parse=f=>{
    if(!f)return;
    Papa.parse(f,{header:true,skipEmptyLines:true,complete:r=>{
      if(!r.data?.length){setErr("CSV appears empty.");return;}
      const seen={};
      r.data.forEach(row=>{const sn=row[COL.student]?.trim();if(!sn||sn==="teste")return;if(!seen[sn]||row[COL.timestamp]>seen[sn][COL.timestamp])seen[sn]=row;});
      const deduped=Object.values(seen);
      if(!deduped.length){setErr("No valid candidates found.");return;}
      onImport(deduped);
    },error:()=>setErr("Failed to parse CSV.")});
  };
  return(
    <div style={{background:C.white,border:`1px solid ${C.border}`,borderRadius:14,padding:24,marginBottom:24}}>
      <div style={{fontSize:12,fontWeight:700,color:C.navy,letterSpacing:1,marginBottom:16}}>{hasCandidates?"📂 REPLACE APPLICATIONS":"📂 IMPORT APPLICATIONS"}</div>
      {hasCandidates&&<div style={{background:"#fff8e6",border:"1px solid #fcd34d",borderRadius:8,padding:"10px 14px",fontSize:13,color:"#92400e",marginBottom:14}}>⚠️ Importing a new CSV will replace all existing candidates and scores.</div>}
      <div style={{border:`2px dashed ${drag?C.navy:C.border}`,borderRadius:10,padding:"28px 20px",cursor:"pointer",textAlign:"center",background:drag?"#eef3ff":C.bg,transition:"all 0.2s"}}
        onDragOver={e=>{e.preventDefault();setDrag(true);}} onDragLeave={()=>setDrag(false)}
        onDrop={e=>{e.preventDefault();setDrag(false);parse(e.dataTransfer.files[0]);}}
        onClick={()=>document.getElementById("csvImport").click()}>
        <div style={{fontSize:32,marginBottom:8}}>📄</div>
        <p style={{margin:"0 0 4px",fontWeight:700,color:C.text,fontSize:14}}>Drop CSV or click to upload</p>
        <p style={{margin:0,fontSize:12,color:C.textLt}}>NIC-UD Application Answers · duplicates auto-removed</p>
        <input id="csvImport" type="file" accept=".csv" style={{display:"none"}} onChange={e=>parse(e.target.files[0])}/>
      </div>
      {err&&<p style={{color:C.red,fontSize:13,marginTop:10}}>{err}</p>}
      {loading&&<div style={{display:"flex",justifyContent:"center",marginTop:14}}><Spinner/></div>}
    </div>
  );
}

// ── INTERVIEW CARD (member or president) ──────────────────────────────────────
// MemberInterviewForm — for assigned members to fill in scores/verdict/feedback
function MemberInterviewForm({candidate,interviewData,user,onSave,round}){
  const myInterview = interviewData?.find(i=>i.interviewer_id===user.id&&i.candidate_id===candidate.id&&i.round===round);
  const [personal,    setPersonal]    = useState(myInterview?.personal_score??null);
  const [technical,   setTechnical]   = useState(myInterview?.technical_score??null);
  const [brainstormer,setBrainstormer]= useState(myInterview?.brainstormer_score??null);
  const [feedback,    setFeedback]    = useState(myInterview?.feedback??"");
  const [verdict,     setVerdict]     = useState(myInterview?.verdict??"");
  const [saving,      setSaving]      = useState(false);

  const handleSave = async()=>{
    setSaving(true);
    await onSave({candidate_id:candidate.id,interviewer_id:user.id,round,personal_score:personal,technical_score:technical,brainstormer_score:brainstormer,feedback,verdict});
    setSaving(false);
  };

  return(
    <div style={{padding:20,background:C.white,border:`1px solid ${C.border}`,borderRadius:"0 0 12px 0"}}>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:16,marginBottom:20}}>
        {[{label:"Personal",val:personal,set:setPersonal},{label:"Technical",val:technical,set:setTechnical},{label:"Brainstormer",val:brainstormer,set:setBrainstormer}].map(cat=>(
          <div key={cat.label} style={{background:C.bg,borderRadius:10,padding:14}}>
            <div style={{fontSize:11,color:C.navy,letterSpacing:1.5,fontWeight:700,marginBottom:10}}>{cat.label.toUpperCase()}</div>
            <ScoreInput value={cat.val} onChange={cat.set}/>
          </div>
        ))}
      </div>
      <div style={{marginBottom:16}}>
        <div style={{fontSize:11,color:C.textLt,letterSpacing:1.5,fontWeight:700,marginBottom:8}}>YOUR VERDICT</div>
        <div style={{display:"flex",gap:8}}>
          {VERDICTS.map(v=>(
            <button key={v.id} onClick={()=>setVerdict(v.id)}
              style={{flex:1,padding:"10px",borderRadius:9,border:`2px solid ${verdict===v.id?v.color:C.border}`,background:verdict===v.id?v.bg:"#fff",color:verdict===v.id?v.color:C.textMid,fontWeight:700,fontSize:14,cursor:"pointer"}}>
              {v.id==="pass"?"✅":v.id==="borderline"?"🟡":"❌"} {v.label}
            </button>
          ))}
        </div>
      </div>
      <div style={{marginBottom:16}}>
        <div style={{fontSize:11,color:C.textLt,letterSpacing:1.5,fontWeight:700,marginBottom:8}}>YOUR FEEDBACK</div>
        <textarea value={feedback} onChange={e=>setFeedback(e.target.value)} rows={4} placeholder="Write your interview notes and feedback here…"
          style={{width:"100%",border:`1px solid ${C.border}`,borderRadius:9,padding:"12px 14px",fontSize:14,color:C.text,resize:"vertical",fontFamily:"system-ui,sans-serif",outline:"none",background:C.bg}}/>
      </div>
      <button onClick={handleSave} disabled={saving}
        style={{background:C.navy,color:"#fff",border:"none",borderRadius:9,padding:"11px 24px",fontSize:14,fontWeight:700,cursor:"pointer"}}>
        {saving?"Saving…":"💾 Save Feedback"}
      </button>
    </div>
  );
}

// PresidentFeedbackView — read-only view of member feedback for presidents
function PresidentFeedbackView({candidate,interviewData,members,round}){
  const allFeedback=interviewData.filter(i=>i.candidate_id===candidate.id&&i.round===round);
  if(allFeedback.length===0)return(
    <div style={{padding:20,background:C.white,border:`1px solid ${C.border}`,borderRadius:"0 0 12px 0",color:C.textLt,fontSize:13,textAlign:"center"}}>
      No feedback submitted yet by assigned members.
    </div>
  );
  return(
    <div style={{background:C.white,border:`1px solid ${C.border}`,borderRadius:"0 0 12px 0",overflow:"hidden"}}>
      {allFeedback.map((iv,idx)=>(
        <div key={iv.interviewer_id} style={{padding:20,borderTop:idx>0?`1px solid ${C.border}`:"none",background:idx%2===0?"#fff":"#fafbff"}}>
          <div style={{fontSize:11,color:C.navy,letterSpacing:1.5,fontWeight:700,marginBottom:14}}>
            {members.find(m=>m.id===iv.interviewer_id)?.name?.toUpperCase() || iv.interviewer_id}
          </div>
          <div style={{display:"flex",gap:10,marginBottom:14,flexWrap:"wrap"}}>
            {[["Personal",iv.personal_score],["Technical",iv.technical_score],["Brainstormer",iv.brainstormer_score]].map(([lbl,val])=>(
              <div key={lbl} style={{background:C.bg,borderRadius:9,padding:"12px 18px",minWidth:110,textAlign:"center"}}>
                <div style={{fontSize:10,color:C.textLt,marginBottom:6,fontWeight:700}}>{lbl.toUpperCase()}</div>
                <div style={{fontSize:24,fontWeight:900,color:val!=null?scoreColor((parseFloat(val)/4)*100):C.textLt}}>{val!=null?parseFloat(val).toFixed(parseFloat(val)%1===0?0:1):"-"}<span style={{fontSize:13,color:C.textLt,fontWeight:400}}>/4</span></div>
              </div>
            ))}
            <div style={{background:verdictBg(iv.verdict),borderRadius:9,padding:"12px 18px",minWidth:110,textAlign:"center",border:`1px solid ${verdictColor(iv.verdict)}33`}}>
              <div style={{fontSize:10,color:C.textLt,marginBottom:6,fontWeight:700}}>VERDICT</div>
              <div style={{fontSize:15,fontWeight:800,color:verdictColor(iv.verdict)}}>{iv.verdict?iv.verdict.charAt(0).toUpperCase()+iv.verdict.slice(1):"—"}</div>
            </div>
          </div>
          {iv.feedback&&<div style={{fontSize:14,color:C.textMid,lineHeight:1.75,background:C.bg,borderRadius:9,padding:"14px 16px",borderLeft:`3px solid ${C.border}`,whiteSpace:"pre-wrap"}}>{iv.feedback}</div>}
          {!iv.feedback&&<div style={{fontSize:13,color:C.textLt,fontStyle:"italic"}}>No written feedback provided.</div>}
        </div>
      ))}
    </div>
  );
}

// Legacy InterviewCard — kept for president round where presidents evaluate themselves
function InterviewCard({candidate,interviewData,user,isPresident,members,onSave,round}){
  return isPresident
    ? <MemberInterviewForm candidate={candidate} interviewData={interviewData} user={user} onSave={onSave} round={round}/>
    : <div style={{padding:20,background:"#fff",border:`1px solid ${C.border}`,borderRadius:"0 0 12px 0",color:C.textLt,fontSize:13,textAlign:"center"}}>Final Round interviews are conducted by Co-Presidents only.</div>;
}

// ── MAIN APP ──────────────────────────────────────────────────────────────────
export default function App(){
  const [members,       setMembers]       = useState([]);
  const [user,          setUser]          = useState(null);
  const [candidates,    setCandidates]    = useState(null);
  const [allScores,     setAllScores]     = useState([]);
  const [aiScores,      setAiScores]      = useState({});
  const [revealed,      setRevealed]      = useState(false);
  const [topN,          setTopN]          = useState(20);
  const [view,          setView]          = useState("list");
  const [selected,      setSelected]      = useState(null);
  const [detecting,     setDetecting]     = useState(false);
  const [importing,     setImporting]     = useState(false);
  const [appLoading,    setAppLoading]    = useState(true);
  const [toast,         setToast]         = useState(null);
  const [search,        setSearch]        = useState("");
  const [showImport,    setShowImport]    = useState(false);
  // Interview state
  const [interviewData, setInterviewData] = useState([]);
  const [assignments,   setAssignments]   = useState([]);
  const [promoted,      setPromoted]      = useState({}); // {candidateId: "interview"|"president"|null}
  const [assignModal,   setAssignModal]   = useState(null); // candidateId being assigned

  const showToast=(msg,type="ok")=>{setToast({msg,type});setTimeout(()=>setToast(null),3000);};

  useEffect(()=>{
    sb.from("members").select("*").order("name").then(({data})=>{if(data)setMembers(data);});
  },[]);

  useEffect(()=>{
    if(!user)return;
    setAppLoading(true);
    Promise.all([
      sb.from("candidates").select("*").order("student_number"),
      sb.from("scores").select("*"),
      sb.from("ai_scores").select("*"),
      sb.from("settings").select("*"),
      sb.from("interview_feedback").select("*"),
      sb.from("interview_assignments").select("*"),
      sb.from("candidate_promotions").select("*"),
    ]).then(([c,sc,ai,cfg,ivf,iva,promo])=>{
      setCandidates(c.data?.length?c.data:null);
      if(sc.data)setAllScores(sc.data);
      if(ai.data){const m={};ai.data.forEach(r=>{m[r.candidate_id]=r;});setAiScores(m);}
      if(cfg.data){
        const rev=cfg.data.find(r=>r.key==="revealed");
        const tn=cfg.data.find(r=>r.key==="top_n");
        if(rev)setRevealed(rev.value==="true");
        if(tn)setTopN(parseInt(tn.value)||20);
      }
      if(ivf.data)setInterviewData(ivf.data);
      if(iva.data)setAssignments(iva.data);
      if(promo.data){
        const m={};promo.data.forEach(r=>{m[r.candidate_id]=r.round;});setPromoted(m);
      }
      setAppLoading(false);
    });
  },[user]);

  useEffect(()=>{
    if(!user)return;
    const ch=sb.channel("nic-live-v2")
      .on("postgres_changes",{event:"*",schema:"public",table:"scores"},p=>{
        setAllScores(prev=>{
          if(p.eventType==="DELETE")return prev.filter(r=>r.id!==p.old.id);
          const f=prev.filter(r=>!(r.member_id===p.new.member_id&&r.candidate_id===p.new.candidate_id&&r.question_id===p.new.question_id));
          return[...f,p.new];
        });
      })
      .on("postgres_changes",{event:"*",schema:"public",table:"settings"},p=>{
        if(p.new?.key==="revealed")setRevealed(p.new.value==="true");
        if(p.new?.key==="top_n")setTopN(parseInt(p.new.value)||20);
      })
      .on("postgres_changes",{event:"INSERT",schema:"public",table:"candidates"},p=>{
        setCandidates(prev=>prev?[...prev,p.new]:[p.new]);
      })
      .on("postgres_changes",{event:"*",schema:"public",table:"ai_scores"},p=>{
        if(p.new)setAiScores(prev=>({...prev,[p.new.candidate_id]:p.new}));
      })
      .on("postgres_changes",{event:"*",schema:"public",table:"interview_feedback"},p=>{
        if(p.eventType==="DELETE")return;
        setInterviewData(prev=>{
          const f=prev.filter(r=>!(r.interviewer_id===p.new.interviewer_id&&r.candidate_id===p.new.candidate_id&&r.round===p.new.round));
          return[...f,p.new];
        });
      })
      .on("postgres_changes",{event:"*",schema:"public",table:"interview_assignments"},p=>{
        if(p.new)setAssignments(prev=>[...prev.filter(r=>!(r.candidate_id===p.new.candidate_id&&r.round===p.new.round&&r.interviewer_id===p.new.interviewer_id)),p.new]);
      })
      .on("postgres_changes",{event:"*",schema:"public",table:"candidate_promotions"},p=>{
        if(p.new)setPromoted(prev=>({...prev,[p.new.candidate_id]:p.new.round}));
      })
      .subscribe();
    return()=>{sb.removeChannel(ch);};
  },[user]);

  const handleImport=useCallback(async rows=>{
    setImporting(true);
    if(candidates?.length){
      await sb.from("scores").delete().neq("id","00000000-0000-0000-0000-000000000000");
      await sb.from("ai_scores").delete().neq("candidate_id","_");
      await sb.from("candidates").delete().neq("id","_");
      setAllScores([]);setAiScores({});
    }
    const mapped=rows.map((r,i)=>({
      id:`c_${Date.now()}_${i}`,
      full_name:extractName(r)||r[COL.student]||`Candidate ${i+1}`,
      student_number:r[COL.student]||"",
      email:r[COL.email]||"",
      phone:r[COL.phone]||"",
      cv_link:r[COL.cv]||"",
      b1:r[COL.b1]||"",
      b2:r[COL.b2]||"",
      t1:r[COL.t1]||"",
      submitted_at:r[COL.timestamp]||"",
    }));
    let{error}=await sb.from("candidates").insert(mapped);
    if(error&&error.message?.includes("column")){
      const fallback=mapped.map(({email,phone,submitted_at,...rest})=>rest);
      const res2=await sb.from("candidates").insert(fallback);
      error=res2.error;
    }
    if(error)showToast("Import failed: "+error.message,"err");
    else{setCandidates(mapped);setShowImport(false);showToast(`${mapped.length} candidates imported`,"ok");}
    setImporting(false);
  },[candidates]);

  const handleScore=useCallback(async(candidateId,questionId,value)=>{
    setAllScores(prev=>{
      const idx=prev.findIndex(s=>s.member_id===user.id&&s.candidate_id===candidateId&&s.question_id===questionId);
      const row={member_id:user.id,candidate_id:candidateId,question_id:questionId,score:value,id:`opt_${Date.now()}`};
      return idx>=0?prev.map((s,i)=>i===idx?{...s,score:value}:s):[...prev,row];
    });
    await sb.from("scores").upsert({member_id:user.id,candidate_id:candidateId,question_id:questionId,score:value,updated_at:new Date().toISOString()},{onConflict:"member_id,candidate_id,question_id"});
  },[user]);

  const runDetection=useCallback(async candidate=>{
    if(aiScores[candidate.id])return;
    setDetecting(true);
    const result=await detectAI(candidate);
    setDetecting(false);
    if(!result)return;
    const row={candidate_id:candidate.id,b1_pct:result.b1,b2_pct:result.b2,t1_pct:result.t1,overall_pct:result.overall,flags:result.flags};
    await sb.from("ai_scores").upsert(row,{onConflict:"candidate_id"});
    setAiScores(prev=>({...prev,[candidate.id]:row}));
  },[aiScores]);

  const handleReveal=useCallback(async()=>{
    await sb.from("settings").upsert({key:"revealed",value:"true"},{onConflict:"key"});
    setRevealed(true);showToast("Results revealed to all members","ok");
  },[]);

  const handleTopN=useCallback(async n=>{
    setTopN(n);
    await sb.from("settings").upsert({key:"top_n",value:String(n)},{onConflict:"key"});
  },[]);

  // Promote candidate to a round
  const handlePromote=useCallback(async(candidateId,round)=>{
    await sb.from("candidate_promotions").upsert({candidate_id:candidateId,round},{onConflict:"candidate_id"});
    setPromoted(prev=>({...prev,[candidateId]:round}));
    showToast(`Candidate promoted to ${round==="interview"?"Interview":"President"} Round`,"ok");
  },[]);

  // Assign interviewers (presidents only)
  const handleAssign=useCallback(async(candidateId,round,interviewerIds)=>{
    // Delete existing assignments for this candidate+round
    await sb.from("interview_assignments").delete().eq("candidate_id",candidateId).eq("round",round);
    if(interviewerIds.length){
      await sb.from("interview_assignments").insert(interviewerIds.map(id=>({candidate_id:candidateId,round,interviewer_id:id})));
    }
    setAssignments(prev=>[...prev.filter(a=>!(a.candidate_id===candidateId&&a.round===round)),...interviewerIds.map(id=>({candidate_id:candidateId,round,interviewer_id:id}))]);
    showToast("Interviewers assigned","ok");
    setAssignModal(null);
  },[]);

  // Save interview feedback
  const handleInterviewSave=useCallback(async(data)=>{
    await sb.from("interview_feedback").upsert(data,{onConflict:"candidate_id,interviewer_id,round"});
    setInterviewData(prev=>{
      const f=prev.filter(r=>!(r.interviewer_id===data.interviewer_id&&r.candidate_id===data.candidate_id&&r.round===data.round));
      return[...f,data];
    });
    showToast("Feedback saved","ok");
  },[]);

  // Derived
  const isPresident=user?.role==="president";
  const myScores=allScores.filter(s=>s.member_id===user?.id);
  const progress=user?memberProgress(user.id,candidates,allScores):{done:0,total:0};
  const allDone=members.length>0&&(candidates?.length||0)>0&&members.every(m=>{const p=memberProgress(m.id,candidates,allScores);return p.done===p.total&&p.total>0;});
  const filtered=(candidates||[]).filter(c=>!search||c.student_number?.includes(search)||c.email?.toLowerCase().includes(search.toLowerCase()));
  const ranked=(candidates||[]).map(c=>({...c,avg:avgScore(c.id,allScores)})).sort((a,b)=>(parseFloat(b.avg)||0)-(parseFloat(a.avg)||0));
  const candidateAI=selected?(aiScores[selected.id]||{}):{};

  // Interview round candidates
  const interviewCandidates=(candidates||[]).filter(c=>promoted[c.id]==="interview"||promoted[c.id]==="president");
  const presidentCandidates=(candidates||[]).filter(c=>promoted[c.id]==="president");

  // My assigned interviews
  const myAssigned=assignments.filter(a=>a.interviewer_id===user?.id);

  if(!user)return<LoginScreen members={members} onLogin={setUser}/>;
  if(appLoading)return(
    <div style={{minHeight:"100vh",background:C.bg,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:16,fontFamily:"system-ui,sans-serif"}}>
      <img src="/nic-logo.png" alt="NIC" style={{height:70,objectFit:"contain"}}/><Spinner size={28}/>
      <div style={{color:C.textMid,fontSize:14}}>Loading portal…</div>
    </div>
  );

  // ── ASSIGN MODAL ──────────────────────────────────────────────────────────
  const AssignModal=()=>{
    const candidate=candidates?.find(c=>c.id===assignModal?.id);
    const round=assignModal?.round||"interview";
    const current=assignments.filter(a=>a.candidate_id===assignModal?.id&&a.round===round).map(a=>a.interviewer_id);
    const [sel,setSel]=useState(current);
    if(!assignModal||!candidate)return null;
    const eligible=round==="president"?members.filter(m=>m.role==="president"):members.filter(m=>m.role!=="president");
    return(
      <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.4)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center"}} onClick={()=>setAssignModal(null)}>
        <div style={{background:"#fff",borderRadius:16,padding:32,width:440,boxShadow:"0 8px 40px rgba(0,0,0,0.2)"}} onClick={e=>e.stopPropagation()}>
          <h3 style={{margin:"0 0 4px",color:C.navy,fontSize:18}}>Assign Interviewers</h3>
          <p style={{color:C.textMid,fontSize:13,marginBottom:20}}>Student #{candidate.student_number} · {round==="president"?"President Round":"Member Round"}</p>
          <p style={{fontSize:12,color:C.textLt,marginBottom:12}}>Select exactly 2 interviewers:</p>
          <div style={{display:"flex",flexDirection:"column",gap:6,marginBottom:20,maxHeight:280,overflowY:"auto"}}>
            {eligible.map(m=>{
              const on=sel.includes(m.id);
              return(
                <button key={m.id} onClick={()=>setSel(prev=>on?prev.filter(x=>x!==m.id):prev.length<2?[...prev,m.id]:prev)}
                  style={{display:"flex",alignItems:"center",gap:10,padding:"10px 14px",background:on?C.navy:C.bg,border:`1.5px solid ${on?C.navy:C.border}`,borderRadius:9,cursor:!on&&sel.length>=2?"not-allowed":"pointer",color:on?"#fff":C.text,opacity:!on&&sel.length>=(round==="president"?2:2)?0.4:1}}>
                  <span style={{width:28,height:28,borderRadius:"50%",background:on?"rgba(255,255,255,0.2)":C.border,display:"flex",alignItems:"center",justifyContent:"center",fontSize:11,fontWeight:800,color:on?"#fff":C.navy,flexShrink:0}}>{initials(m.name)}</span>
                  <span style={{fontSize:13,fontWeight:600}}>{m.name}</span>
                  {on&&<span style={{marginLeft:"auto",fontSize:16}}>✓</span>}
                </button>
              );
            })}
          </div>
          <div style={{display:"flex",gap:10}}>
            <button onClick={()=>setAssignModal(null)} style={{flex:1,padding:"10px",background:C.bg,border:`1px solid ${C.border}`,borderRadius:9,fontSize:14,fontWeight:600,cursor:"pointer",color:C.textMid}}>Cancel</button>
            <button onClick={()=>handleAssign(assignModal.id,round,sel)} disabled={sel.length===0}
              style={{flex:1,padding:"10px",background:sel.length>0?C.navy:"#c5cedc",color:"#fff",border:"none",borderRadius:9,fontSize:14,fontWeight:700,cursor:sel.length>0?"pointer":"not-allowed"}}>
              Confirm {round==="president"?`(${sel.length} president${sel.length!==1?"s":""})` : `(${sel.length}/2)`}
            </button>
          </div>
        </div>
      </div>
    );
  };

  const TABS=[
    {id:"list",label:"📋 Applications"},
    {id:"results",label:"🏆 Results"},
    {id:"interviews",label:"🎤 Interviews"},
    {id:"presidents",label:"👔 Final Round"},
  ];

  return(
    <div style={{display:"flex",minHeight:"100vh",background:C.bg,fontFamily:"system-ui,sans-serif",color:C.text}}>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}@keyframes fadeUp{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:translateY(0)}}*{box-sizing:border-box}::-webkit-scrollbar{width:5px}::-webkit-scrollbar-track{background:${C.bg}}::-webkit-scrollbar-thumb{background:${C.border};border-radius:4px}button{transition:all 0.15s}button:hover:not(:disabled){filter:brightness(0.93)}a:hover{opacity:0.75}textarea:focus,input:focus{outline:2px solid ${C.navy};outline-offset:1px}`}</style>
      <Toast toast={toast}/>
      {assignModal&&<AssignModal/>}

      {/* ── SIDEBAR ── */}
      <aside style={{width:240,background:C.navy,display:"flex",flexDirection:"column",flexShrink:0,position:"sticky",top:0,height:"100vh",overflowY:"auto"}}>
        <div style={{background:C.navyMid,padding:"22px 20px 18px",textAlign:"center"}}>
          <img src="/nic-logo.png" alt="NIC" style={{height:68,objectFit:"contain",filter:"brightness(10)"}}/>
        </div>
        <div style={{display:"flex",alignItems:"center",gap:10,background:"rgba(255,255,255,0.07)",margin:"14px 14px 0",borderRadius:10,padding:"10px 13px"}}>
          <div style={{width:34,height:34,borderRadius:"50%",background:"rgba(255,255,255,0.15)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:13,fontWeight:800,color:"#fff",flexShrink:0}}>{initials(user.name)}</div>
          <div style={{minWidth:0}}>
            <div style={{fontSize:13,fontWeight:700,color:"#fff",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{user.name}</div>
            {isPresident&&<div style={{fontSize:10,color:"rgba(255,255,255,0.5)",letterSpacing:1,marginTop:1}}>CO-PRESIDENT</div>}
          </div>
        </div>
        <nav style={{display:"flex",flexDirection:"column",gap:2,margin:"18px 10px 0"}}>
          {TABS.map(({id,label})=>(
            <button key={id} onClick={()=>{setView(id);setSelected(null);setShowImport(false);}}
              style={{display:"flex",alignItems:"center",gap:8,padding:"10px 14px",background:view===id?"rgba(255,255,255,0.14)":"transparent",border:"none",borderRadius:9,color:view===id?"#fff":"rgba(255,255,255,0.5)",fontSize:13,fontWeight:600,textAlign:"left"}}>
              {label}
              {id==="interviews"&&myAssigned.length>0&&<span style={{marginLeft:"auto",background:"#ef4444",color:"#fff",borderRadius:20,padding:"1px 7px",fontSize:10,fontWeight:800}}>{myAssigned.length}</span>}
            </button>
          ))}
        </nav>

        <div style={{background:"rgba(255,255,255,0.06)",borderRadius:10,padding:14,margin:"18px 14px 0"}}>
          <div style={{fontSize:10,color:"rgba(255,255,255,0.4)",letterSpacing:2,marginBottom:8}}>MY PROGRESS</div>
          <div style={{fontSize:30,fontWeight:800,color:"#fff",lineHeight:1}}>{progress.done}<span style={{fontSize:15,color:"rgba(255,255,255,0.35)",fontWeight:400}}>/{progress.total}</span></div>
          <div style={{height:3,background:"rgba(255,255,255,0.1)",borderRadius:2,marginTop:9}}><div style={{height:"100%",background:"#fff",borderRadius:2,width:progress.total?`${progress.done/progress.total*100}%`:"0%",transition:"width 0.6s"}}/></div>
          <div style={{fontSize:11,color:"rgba(255,255,255,0.3)",marginTop:5}}>applications evaluated</div>
        </div>

        {isPresident&&(
          <div style={{background:"rgba(255,255,255,0.06)",borderRadius:10,padding:14,margin:"14px 14px 0"}}>
            <div style={{fontSize:10,color:"rgba(255,255,255,0.4)",letterSpacing:2,marginBottom:10}}>PRESIDENT CONTROLS</div>
            {!revealed?(
              <div style={{display:"flex",flexDirection:"column",gap:6}}>
                {!allDone&&<div style={{fontSize:11,color:"rgba(255,255,255,0.4)",lineHeight:1.4}}>⏳ Not all members done yet.</div>}
                <button onClick={handleReveal} style={{background:"#fff",color:C.navy,border:"none",borderRadius:8,padding:"9px 12px",width:"100%",fontSize:12,fontWeight:700,cursor:"pointer"}}>🔓 Reveal Results</button>
              </div>
            ):<div style={{color:"#4ade80",fontSize:12,fontWeight:700}}>✓ Results Revealed</div>}
            <button onClick={()=>setShowImport(v=>!v)} style={{background:"rgba(255,255,255,0.10)",color:"rgba(255,255,255,0.7)",border:"1px solid rgba(255,255,255,0.15)",borderRadius:8,padding:"8px 12px",width:"100%",fontSize:12,fontWeight:600,marginTop:8}}>
              {showImport?"✕ Close Import":"📂 Import CSV"}
            </button>
          </div>
        )}

        <button onClick={()=>{setUser(null);setView("list");setSelected(null);}} style={{background:"none",border:"none",color:"rgba(255,255,255,0.2)",cursor:"pointer",fontSize:12,marginTop:"auto",padding:"14px 18px",textAlign:"left"}}>← Logout</button>
      </aside>

      {/* ── MAIN ── */}
      <main style={{flex:1,padding:"36px 40px",overflowY:"auto"}}>
        {isPresident&&showImport&&<ImportPanel onImport={handleImport} loading={importing} hasCandidates={!!(candidates?.length)}/>}

        {!candidates&&!showImport&&(
          <div style={{textAlign:"center",padding:"80px 20px"}}>
            <div style={{fontSize:48,marginBottom:16}}>📋</div>
            <h3 style={{color:C.navyMid,margin:"0 0 8px",fontSize:20}}>No applications yet</h3>
            <p style={{color:C.textMid,fontSize:14}}>{isPresident?"Use the Import CSV button in the sidebar to load applications.":"Waiting for Co-Presidents to import the applications CSV."}</p>
          </div>
        )}

        {/* ── APPLICATIONS ── */}
        {candidates&&view==="list"&&!selected&&(
          <div style={{animation:"fadeUp 0.2s ease"}}>
            <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",marginBottom:24,gap:16}}>
              <div>
                <h1 style={{fontSize:26,fontWeight:800,color:C.navy,margin:0}}>Applications</h1>
                <p style={{color:C.textMid,fontSize:13,marginTop:4}}>{candidates.length} candidates · {progress.done} evaluated by you</p>
              </div>
              <input type="text" placeholder="Search student no. or email…" value={search} onChange={e=>setSearch(e.target.value)}
                style={{background:"#fff",border:`1px solid ${C.border}`,borderRadius:9,padding:"9px 14px",fontSize:13,color:C.text,width:260,outline:"none"}}/>
            </div>
            <div style={{background:"#fff",border:`1px solid ${C.border}`,borderRadius:12,overflow:"hidden",boxShadow:"0 1px 4px rgba(0,0,0,0.04)"}}>
              <div style={{display:"flex",padding:"10px 20px",background:C.bg,borderBottom:`1px solid ${C.border}`,fontSize:10,color:C.textLt,letterSpacing:1.5,fontWeight:700}}>
                <span style={{flex:0.4}}>#</span><span style={{flex:1.6}}>STUDENT NO.</span><span style={{flex:2}}>EMAIL</span><span style={{flex:1}}>AI</span><span style={{flex:1}}>MY SCORES</span><span style={{flex:0.5}}>CV</span><span style={{flex:0.8,textAlign:"right"}}></span>
              </div>
              {filtered.length===0&&<div style={{padding:"32px 20px",textAlign:"center",color:C.textLt,fontSize:14}}>No candidates match your search.</div>}
              {filtered.map((c,i)=>{
                const cs=myScores.filter(s=>s.candidate_id===c.id);
                const done=QUESTIONS.every(q=>cs.some(s=>s.question_id===q.id));
                const ai=aiScores[c.id];
                return(
                  <div key={c.id} style={{display:"flex",alignItems:"center",padding:"13px 20px",borderBottom:`1px solid #f1f5f9`,background:done?"#f0fdf4":"#fff"}}>
                    <span style={{flex:0.4,color:C.textLt,fontSize:12,fontFamily:"monospace"}}>{String(i+1).padStart(2,"0")}</span>
                    <span style={{flex:1.6,fontWeight:700,color:C.navy,fontSize:14}}>{displayName(c)}</span>
                    <span style={{flex:2,color:C.textMid,fontSize:13}}>{c.email||"—"}</span>
                    <span style={{flex:1}}><AiBadge pct={ai?.overall_pct??null}/></span>
                    <span style={{flex:1,display:"flex",gap:3}}>
                      {QUESTIONS.map(q=>{const sc=cs.find(x=>x.question_id===q.id);return<span key={q.id} title={q.label} style={{width:26,height:26,borderRadius:6,background:sc!=null?C.navy:"#f1f5f9",border:`1px solid ${sc!=null?C.navy:C.border}`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:11,color:sc!=null?"#fff":C.textLt,fontWeight:800}}>{sc!=null?parseFloat(sc.score).toFixed(sc.score%1===0?0:1):"·"}</span>;})}
                    </span>
                    <span style={{flex:0.5}}>{c.cv_link?<a href={c.cv_link} target="_blank" rel="noopener noreferrer" style={{color:C.accent,fontSize:12,textDecoration:"none",fontWeight:600}}>CV ↗</a>:<span style={{color:C.border,fontSize:12}}>—</span>}</span>
                    <span style={{flex:0.8,textAlign:"right"}}><button onClick={()=>{setSelected(c);setView("evaluate");runDetection(c);}} style={{background:done?"#dcfce7":C.bg,color:done?C.green:C.navy,border:`1px solid ${done?"#86efac":C.border}`,borderRadius:7,padding:"6px 13px",fontSize:12,fontWeight:700}}>{done?"✓ Edit":"Evaluate"}</button></span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── EVALUATE ── */}
        {candidates&&view==="evaluate"&&selected&&(
          <div style={{animation:"fadeUp 0.2s ease"}}>
            <button onClick={()=>{setSelected(null);setView("list");}} style={{background:"none",border:"none",color:C.textMid,cursor:"pointer",fontSize:13,marginBottom:16,padding:0}}>← Back to list</button>
            <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",marginBottom:20,gap:16}}>
              <div>
                <h1 style={{fontSize:24,fontWeight:800,color:C.navy,margin:0}}>{displayName(selected)}</h1>
                <p style={{color:C.textMid,fontSize:13,marginTop:4}}>{selected.email}{selected.phone?` · ${selected.phone}`:""}</p>
              </div>
              {selected.cv_link&&<a href={selected.cv_link} target="_blank" rel="noopener noreferrer" style={{background:C.navy,color:"#fff",borderRadius:9,padding:"10px 18px",fontSize:13,fontWeight:700,textDecoration:"none",whiteSpace:"nowrap"}}>📄 Open CV →</a>}
            </div>
            <div style={{background:"#f8fafc",border:`1px solid ${C.border}`,borderRadius:12,padding:20,marginBottom:16}}>
              <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:14}}>
                <span style={{fontSize:11,letterSpacing:2,color:C.textMid,fontWeight:700}}>AI DETECTION</span>
                {detecting&&<Spinner size={13}/>}
              </div>
              {!detecting&&candidateAI.overall_pct!=null?(
                <div style={{display:"flex",gap:10,flexWrap:"wrap"}}>
                  {QUESTIONS.map(q=>(
                    <div key={q.id} style={{background:"#fff",border:`1px solid ${C.border}`,borderRadius:9,padding:"10px 16px",minWidth:100}}>
                      <div style={{fontSize:10,color:C.textLt,marginBottom:4,fontWeight:700}}>{q.label.toUpperCase()}</div>
                      <div style={{fontSize:22,fontWeight:800,color:aiColor(candidateAI[`${q.id}_pct`])}}>{candidateAI[`${q.id}_pct`]??"-"}%</div>
                    </div>
                  ))}
                  <div style={{background:"#fff",border:`1px solid ${C.border}`,borderRadius:9,padding:"10px 16px",minWidth:100}}>
                    <div style={{fontSize:10,color:C.textLt,marginBottom:4,fontWeight:700}}>OVERALL</div>
                    <div style={{fontSize:22,fontWeight:800,color:aiColor(candidateAI.overall_pct)}}>{candidateAI.overall_pct??"-"}%</div>
                  </div>
                  <div style={{background:"#fff",border:`1px solid ${C.border}`,borderRadius:9,padding:"10px 16px",flex:2,minWidth:200}}>
                    <div style={{fontSize:10,color:C.textLt,marginBottom:4,fontWeight:700}}>FLAGS</div>
                    <div style={{fontSize:13,color:C.textMid,lineHeight:1.5}}>{candidateAI.flags||"None detected"}</div>
                  </div>
                </div>
              ):!detecting&&<span style={{color:C.textLt,fontSize:13}}>Running analysis…</span>}
            </div>
            {selected.cv_link&&<div style={{background:"#fff",border:`1px solid ${C.border}`,borderRadius:10,padding:"12px 18px",marginBottom:16}}><a href={selected.cv_link} target="_blank" rel="noopener noreferrer" style={{color:C.accent,fontWeight:700,fontSize:14,textDecoration:"none"}}>📄 Open CV / Portfolio →</a></div>}
            {QUESTIONS.map(q=>{
              const existing=myScores.find(s=>s.candidate_id===selected.id&&s.question_id===q.id);
              const cur=existing?.score;
              return(
                <div key={q.id} style={{background:"#fff",border:`1px solid ${C.border}`,borderRadius:12,padding:22,marginBottom:12,boxShadow:"0 1px 4px rgba(0,0,0,0.03)"}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:14}}>
                    <div>
                      <div style={{fontSize:11,color:C.navy,letterSpacing:2,fontWeight:700}}>{q.label.toUpperCase()}</div>
                      <div style={{fontSize:12,color:C.textLt,marginTop:2}}>{q.sublabel}</div>
                    </div>
                    {cur!=null&&<span style={{background:C.navy,color:"#fff",borderRadius:20,padding:"4px 14px",fontSize:13,fontWeight:700}}>{parseFloat(cur).toFixed(parseFloat(cur)%1===0?0:1)}/4</span>}
                  </div>
                  <div style={{fontSize:14,color:C.text,lineHeight:1.85,marginBottom:20,padding:"16px 18px",background:C.bg,borderRadius:9,borderLeft:`3px solid ${C.border}`,whiteSpace:"pre-wrap",wordBreak:"break-word"}}>
                    {selected[q.id]&&selected[q.id].trim()?selected[q.id]:<em style={{color:C.textLt}}>No answer provided</em>}
                  </div>
                  <ScoreInput value={cur} onChange={v=>handleScore(selected.id,q.id,v)}/>
                </div>
              );
            })}
            <button onClick={()=>{setSelected(null);setView("list");}} style={{background:C.navy,color:"#fff",border:"none",borderRadius:9,padding:"12px 28px",fontSize:15,fontWeight:700,marginTop:8}}>Save & Return →</button>
          </div>
        )}

        {/* ── RESULTS ── */}
        {candidates&&view==="results"&&(
          <div style={{animation:"fadeUp 0.2s ease"}}>
            <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",marginBottom:24,gap:16}}>
              <div>
                <h1 style={{fontSize:26,fontWeight:800,color:C.navy,margin:0}}>Results</h1>
                <p style={{color:C.textMid,fontSize:13,marginTop:4}}>{revealed?"Rankings visible to all members":isPresident?"Preview — not yet revealed":"Locked until Co-Presidents reveal"}</p>
              </div>
              {isPresident&&(
                <div style={{display:"flex",alignItems:"center",gap:10}}>
                  <span style={{fontSize:13,color:C.textMid}}>Show top</span>
                  <input type="number" min={1} max={candidates.length} value={topN} onChange={e=>handleTopN(Math.max(1,parseInt(e.target.value)||1))} style={{width:64,background:"#fff",border:`1px solid ${C.border}`,borderRadius:8,padding:"7px 10px",color:C.text,fontSize:15,textAlign:"center"}}/>
                </div>
              )}
            </div>
            {!revealed&&!isPresident?(
              <div style={{textAlign:"center",padding:"80px 20px"}}>
                <div style={{fontSize:56}}>🔒</div>
                <h3 style={{color:C.textMid,margin:"16px 0 8px",fontSize:20}}>Results are locked</h3>
                <p style={{color:C.textLt,fontSize:14}}>Co-Presidents will reveal results once evaluations are complete.</p>
              </div>
            ):(
              <>
                {!revealed&&isPresident&&<div style={{background:"#fffbeb",border:"1px solid #fcd34d",borderRadius:9,padding:"10px 16px",fontSize:13,color:"#92400e",marginBottom:18,fontWeight:600}}>⚠️ Preview only — members still see locked screen</div>}
                <div style={{display:"flex",flexDirection:"column",gap:8}}>
                  {ranked.slice(0,isPresident?topN:ranked.length).map((c,i)=>{
                    const ai=aiScores[c.id];
                    const isTop=i<topN;
                    const pStatus=promoted[c.id];
                    return(
                      <div key={c.id} style={{display:"flex",alignItems:"center",gap:16,background:"#fff",border:`1px solid ${isTop?C.navyMid+"44":C.border}`,borderLeft:`4px solid ${isTop?C.navy:C.border}`,borderRadius:10,padding:"15px 22px",boxShadow:isTop?"0 2px 8px rgba(15,41,82,0.07)":"none"}}>
                        <div style={{fontSize:15,color:isTop?C.navy:C.textLt,fontWeight:900,fontFamily:"monospace",width:36}}>#{i+1}</div>
                        <div style={{flex:1,minWidth:0}}>
                          <div style={{fontWeight:700,fontSize:15,color:C.text}}>{displayName(c)}</div>
                          <div style={{fontSize:12,color:C.textLt,marginTop:2}}>{c.email}</div>
                        </div>
                        <AiBadge pct={ai?.overall_pct??null}/>
                        {c.cv_link&&<a href={c.cv_link} target="_blank" rel="noopener noreferrer" style={{color:C.accent,fontSize:12,textDecoration:"none",fontWeight:600}}>CV ↗</a>}
                        {/* Promote buttons — presidents only */}
                        {isPresident&&(
                          <div style={{display:"flex",gap:6,flexShrink:0}}>
                            {pStatus==="president"?(
                              <span style={{background:"#ede9fe",color:"#7c3aed",borderRadius:20,padding:"4px 12px",fontSize:11,fontWeight:700}}>👔 Final Round</span>
                            ):pStatus==="interview"?(
                              <span style={{background:"#dcfce7",color:C.green,borderRadius:20,padding:"4px 12px",fontSize:11,fontWeight:700}}>🎤 Promoted</span>
                            ):(
                              <button onClick={()=>handlePromote(c.id,"interview")}
                                style={{background:"#f0fdf4",color:C.green,border:`1px solid #86efac`,borderRadius:8,padding:"6px 12px",fontSize:11,fontWeight:700,cursor:"pointer",whiteSpace:"nowrap"}}>
                                + Interview Round
                              </button>
                            )}
                          </div>
                        )}
                        <div style={{textAlign:"right",minWidth:90}}>
                          <div style={{fontSize:28,fontWeight:900,color:scoreColor(parseFloat(c.avg))}}>{c.avg??"-"}{c.avg?"%":""}</div>
                          <div style={{fontSize:9,color:C.textLt,letterSpacing:1}}>AVG SCORE</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

        {/* ── INTERVIEWS ── */}
        {candidates&&view==="interviews"&&(
          <div style={{animation:"fadeUp 0.2s ease"}}>
            <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",marginBottom:24,gap:16}}>
              <div>
                <h1 style={{fontSize:26,fontWeight:800,color:C.navy,margin:0}}>Member Interviews</h1>
                <p style={{color:C.textMid,fontSize:13,marginTop:4}}>{interviewCandidates.length} candidates promoted to this round</p>
              </div>
            </div>
            {interviewCandidates.length===0?(
              <div style={{textAlign:"center",padding:"60px 20px",background:"#fff",borderRadius:14,border:`1px solid ${C.border}`}}>
                <div style={{fontSize:40,marginBottom:12}}>🎤</div>
                <h3 style={{color:C.navyMid,margin:"0 0 8px"}}>No candidates promoted yet</h3>
                <p style={{color:C.textMid,fontSize:14}}>{isPresident?"Go to Results and click '+ Interview Round' on candidates you want to interview.":"Waiting for Co-Presidents to promote candidates."}</p>
              </div>
            ):(
              <div>
                {interviewCandidates.map(c=>{
                  const cAssignments=assignments.filter(a=>a.candidate_id===c.id&&a.round==="interview");
                  const assignedNames=cAssignments.map(a=>members.find(m=>m.id===a.interviewer_id)?.name).filter(Boolean);
                  const cFeedback=interviewData.filter(i=>i.candidate_id===c.id&&i.round==="interview");
                  const bothDone=cAssignments.length===2&&cAssignments.every(a=>cFeedback.some(f=>f.interviewer_id===a.interviewer_id));
                  const amAssigned=cAssignments.some(a=>a.interviewer_id===user.id);

                  return(
                    <div key={c.id} style={{marginBottom:24}}>
                      {/* Candidate header */}
                      <div style={{display:"flex",alignItems:"center",gap:12,marginBottom:10,padding:"12px 18px",background:C.navy,borderRadius:"12px 12px 0 0"}}>
                        <div style={{flex:1}}>
                          <span style={{fontWeight:700,color:"#fff",fontSize:15}}>{displayName(c)}</span>
                          <span style={{color:"rgba(255,255,255,0.5)",fontSize:12,marginLeft:10}}>{c.email}</span>
                        </div>
                        {/* Assigned interviewers */}
                        <div style={{display:"flex",gap:6,alignItems:"center"}}>
                          {assignedNames.length>0?(
                            assignedNames.map((n,i)=><span key={i} style={{background:"rgba(255,255,255,0.15)",color:"#fff",borderRadius:20,padding:"3px 10px",fontSize:11,fontWeight:600}}>{n.split(" ")[0]}</span>)
                          ):<span style={{color:"rgba(255,255,255,0.4)",fontSize:12}}>No interviewers assigned</span>}
                        </div>
                        {bothDone&&<span style={{background:"#dcfce7",color:C.green,borderRadius:20,padding:"3px 10px",fontSize:11,fontWeight:700}}>✓ Complete</span>}
                        <div style={{display:"flex",gap:6}}>
                          {isPresident&&(
                            <>
                              <button onClick={()=>setAssignModal({id:c.id,round:"interview"})}
                                style={{background:"rgba(255,255,255,0.15)",color:"#fff",border:"1px solid rgba(255,255,255,0.2)",borderRadius:7,padding:"6px 12px",fontSize:11,fontWeight:600,cursor:"pointer"}}>
                                {cAssignments.length===2?"✏️ Reassign":"👥 Assign"}
                              </button>
                              {promoted[c.id]!=="president"&&(
                                <button onClick={()=>handlePromote(c.id,"president")}
                                  style={{background:"#7c3aed",color:"#fff",border:"none",borderRadius:7,padding:"6px 12px",fontSize:11,fontWeight:700,cursor:"pointer"}}>
                                  + Final Round
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                      {/* Interview card */}
                      {isPresident?(
                        <PresidentFeedbackView candidate={c} interviewData={interviewData} members={members} round="interview"/>
                      ):amAssigned?(
                        <MemberInterviewForm candidate={c} interviewData={interviewData} user={user} onSave={handleInterviewSave} round="interview"/>
                      ):(
                        <div style={{background:"#fff",border:`1px solid ${C.border}`,borderRadius:"0 0 12px 0",padding:"24px",color:C.textLt,fontSize:13,textAlign:"center"}}>
                          You are not assigned to interview this candidate.
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ── PRESIDENT FINAL ROUND ── */}
        {candidates&&view==="presidents"&&(
          <div style={{animation:"fadeUp 0.2s ease"}}>
            <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",marginBottom:24,gap:16}}>
              <div>
                <h1 style={{fontSize:26,fontWeight:800,color:C.navy,margin:0}}>Final Round</h1>
                <p style={{color:C.textMid,fontSize:13,marginTop:4}}>{presidentCandidates.length} candidates · Co-President interviews</p>
              </div>
            </div>
            {presidentCandidates.length===0?(
              <div style={{textAlign:"center",padding:"60px 20px",background:"#fff",borderRadius:14,border:`1px solid ${C.border}`}}>
                <div style={{fontSize:40,marginBottom:12}}>👔</div>
                <h3 style={{color:C.navyMid,margin:"0 0 8px"}}>No candidates in Final Round yet</h3>
                <p style={{color:C.textMid,fontSize:14}}>Go to Interviews and promote candidates after member interviews are complete.</p>
              </div>
            ):(
              presidentCandidates.map(c=>{
                const cAssignments=assignments.filter(a=>a.candidate_id===c.id&&a.round==="president");
                const cFeedback=interviewData.filter(i=>i.candidate_id===c.id&&i.round==="president");
                const assignedNames=cAssignments.map(a=>members.find(m=>m.id===a.interviewer_id)?.name).filter(Boolean);
                const amAssignedFinal=cAssignments.some(a=>a.interviewer_id===user.id);
                const doneFinal=cAssignments.length>0&&cAssignments.every(a=>cFeedback.some(f=>f.interviewer_id===a.interviewer_id));
                return(
                  <div key={c.id} style={{marginBottom:24}}>
                    {/* Header */}
                    <div style={{display:"flex",alignItems:"center",gap:12,padding:"12px 18px",background:"#3d1c7a",borderRadius:"12px 12px 0 0",flexWrap:"wrap"}}>
                      <div style={{flex:1,minWidth:0}}>
                        <span style={{fontWeight:700,color:"#fff",fontSize:15}}>{displayName(c)}</span>
                        <span style={{color:"rgba(255,255,255,0.5)",fontSize:12,marginLeft:10}}>{c.email}</span>
                      </div>
                      {/* Assigned presidents */}
                      <div style={{display:"flex",gap:6,alignItems:"center"}}>
                        {assignedNames.length>0?(
                          assignedNames.map((n,i)=><span key={i} style={{background:"rgba(255,255,255,0.15)",color:"#fff",borderRadius:20,padding:"3px 10px",fontSize:11,fontWeight:600}}>{n.split(" ")[0]}</span>)
                        ):<span style={{color:"rgba(255,255,255,0.4)",fontSize:12}}>No interviewer assigned</span>}
                      </div>
                      {doneFinal&&<span style={{background:"#dcfce7",color:C.green,borderRadius:20,padding:"3px 10px",fontSize:11,fontWeight:700}}>✓ Done</span>}
                      {c.cv_link&&<a href={c.cv_link} target="_blank" rel="noopener noreferrer" style={{background:"rgba(255,255,255,0.15)",color:"#fff",borderRadius:7,padding:"6px 12px",fontSize:11,fontWeight:700,textDecoration:"none"}}>CV ↗</a>}
                      {/* Assign button — presidents only */}
                      {isPresident&&(
                        <button onClick={()=>setAssignModal({id:c.id,round:"president"})}
                          style={{background:"rgba(255,255,255,0.15)",color:"#fff",border:"1px solid rgba(255,255,255,0.2)",borderRadius:7,padding:"6px 12px",fontSize:11,fontWeight:600,cursor:"pointer"}}>
                          {cAssignments.length>0?"✏️ Reassign":"👥 Assign"}
                        </button>
                      )}
                    </div>
                    {/* Content */}
                    {isPresident&&!amAssignedFinal?(
                      /* President not assigned — show other president's feedback if any */
                      <div style={{background:"#fff",border:`1px solid ${C.border}`,borderRadius:"0 0 12px 0",overflow:"hidden"}}>
                        <div style={{padding:"14px 20px",background:"#faf8ff",borderBottom:`1px solid ${C.border}`,fontSize:13,color:"#7c3aed",fontWeight:600}}>
                          You are not assigned to this interview. Assign yourself or view feedback below.
                        </div>
                        {cFeedback.length>0&&<PresidentFeedbackView candidate={c} interviewData={interviewData} members={members} round="president"/>}
                      </div>
                    ):isPresident&&amAssignedFinal?(
                      /* Assigned president — show form + other's feedback */
                      <div>
                        <MemberInterviewForm candidate={c} interviewData={interviewData} user={user} onSave={handleInterviewSave} round="president"/>
                        {cFeedback.filter(f=>f.interviewer_id!==user.id).length>0&&(
                          <div style={{marginTop:2}}>
                            <div style={{padding:"10px 18px",background:"#f5f3ff",fontSize:11,color:"#7c3aed",letterSpacing:1,fontWeight:700}}>OTHER PRESIDENT'S FEEDBACK</div>
                            <PresidentFeedbackView candidate={c} interviewData={{filter:fn=>cFeedback.filter(fn)}} members={members} round="president"/>
                          </div>
                        )}
                      </div>
                    ):(
                      <div style={{background:"#fff",border:`1px solid ${C.border}`,borderRadius:"0 0 12px 0",padding:20,color:C.textLt,fontSize:13,textAlign:"center"}}>
                        Final Round interviews are conducted by Co-Presidents only.
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </main>
    </div>
  );
}
