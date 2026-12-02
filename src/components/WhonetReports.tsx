import { useMemo, useState } from 'react';
import { AlertTriangle, Download, FileSpreadsheet, Printer, RefreshCw } from 'lucide-react';
import * as XLSX from 'xlsx';
import type { SheetRecord } from '../lib/google-sheets';

type Facility = { edrpou:string; name:string };
type Props = { rows:SheetRecord[]; facilities:Facility[] };
type Isolate = { patient:string; sample:string; species:string; date:string; records:SheetRecord[] };
type CellStats = { tested:number; s:number; i:number; r:number; duplicate:number };
type ReportRow = { species:string; total:number; cells:Record<string,CellStats> };
type AnnualReport = { year:string; standard:string; rows:ReportRow[]; ambiguous:number; duplicate:number; excluded:number; agents:string[]; specimens:number };

const norm=(v:string)=>String(v??'').toLocaleLowerCase('uk').replace(/[’'"_\s-]/g,'').replace(/[^a-zа-яіїєґ0-9]/gi,'');
const cell=(r:SheetRecord,...keys:string[])=>{
  for(const key of keys){const target=norm(key);const found=Object.entries(r).find(([k])=>norm(k)===target);if(found)return String(found[1]??'').trim();}
  return '';
};
const unique=(values:string[])=>Array.from(new Set(values.filter(Boolean)));
const facilityKey=(v:string)=>String(v??'').replace(/\D/g,'');
const dateValue=(v:string):Date|null=>{
  const raw=String(v||'').trim();
  const uk=raw.match(/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})$/);
  const d=uk?new Date(Number(uk[3]),Number(uk[2])-1,Number(uk[1])):new Date(raw);
  return Number.isNaN(d.getTime())?null:d;
};
const pct=(n:number,d:number)=>d?Math.round(n/d*100):0;
const safeSheetName=(v:string)=>v.replace(/[\\/?*:[\]]/g,' ').slice(0,31);

function makeAnnualReport(year:string, rows:SheetRecord[], facilityScoped:boolean):AnnualReport{
  const standards=unique(rows.map(r=>cell(r,'Interpretation_Standard')));
  const standard=standards.length===1?standards[0]:standards.length?standards.join(' / '):'Не зазначено';
  const usable=standards.length===1?rows.filter(r=>cell(r,'Interpretation_Standard')===standards[0]&&cell(r,'Patient_ID')&&cell(r,'Sample_ID')&&cell(r,'Bacterial_Species')):[];
  const groups=new Map<string,SheetRecord[]>();
  for(const r of usable){
    const key=(facilityScoped?'':facilityKey(cell(r,'Hospital_ID'))+'|')+cell(r,'Patient_ID')+'|'+cell(r,'Bacterial_Species');
    groups.set(key,[...(groups.get(key)||[]),r]);
  }
  const isolates:Isolate[]=[];
  let ambiguous=0,excluded=rows.length-usable.length;
  for(const group of groups.values()){
    const ordered=[...group].sort((a,b)=>(dateValue(cell(a,'Sampling_Date'))?.getTime()??Infinity)-(dateValue(cell(b,'Sampling_Date'))?.getTime()??Infinity));
    const firstDate=dateValue(cell(ordered[0],'Sampling_Date'))?.getTime();
    const firstRows=ordered.filter(r=>dateValue(cell(r,'Sampling_Date'))?.getTime()===firstDate);
    const firstSamples=unique(firstRows.map(r=>cell(r,'Sample_ID')));
    if(firstSamples.length!==1){ambiguous++;continue;}
    const sample=firstSamples[0];
    const first=ordered.find(r=>cell(r,'Sample_ID')===sample)!;
    isolates.push({patient:cell(first,'Patient_ID'),sample,species:cell(first,'Bacterial_Species'),date:cell(first,'Sampling_Date'),records:ordered.filter(r=>cell(r,'Sample_ID')===sample)});
  }
  const agents=unique(isolates.flatMap(i=>i.records.map(r=>cell(r,'Antimicrobial_Agent')))).sort((a,b)=>a.localeCompare(b));
  const species=unique(isolates.map(i=>i.species)).sort((a,b)=>a.localeCompare(b));
  let duplicate=0;
  const reportRows=species.map(name=>{
    const selected=isolates.filter(i=>i.species===name);
    const cells:Record<string,CellStats>={};
    for(const agent of agents){
      const stats:CellStats={tested:0,s:0,i:0,r:0,duplicate:0};
      for(const isolate of selected){
        const matches=isolate.records.filter(r=>cell(r,'Antimicrobial_Agent')===agent);
        if(matches.length>1){stats.duplicate++;duplicate++;continue;}
        if(!matches.length)continue;
        const sir=cell(matches[0],'SIR_Category').toUpperCase();
        if(!['S','I','R'].includes(sir))continue;
        stats.tested++;
        if(sir==='S')stats.s++;else if(sir==='I')stats.i++;else stats.r++;
      }
      cells[agent]=stats;
    }
    return {species:name,total:selected.length,cells};
  });
  return {year,standard,rows:reportRows,ambiguous,duplicate,excluded,agents,specimens:unique(rows.map(r=>cell(r,'Sample_Matrix_Type'))).length};
}

export function WhonetReports({rows,facilities}:Props){
  const [facility,setFacility]=useState('');
  const [year,setYear]=useState('all');
  const [specimen,setSpecimen]=useState('all');
  const [organism,setOrganism]=useState('all');
  const [agent,setAgent]=useState('all');
  const facilityIds=useMemo(()=>new Set(facilities.map(f=>facilityKey(f.edrpou)).filter(Boolean)),[facilities]);
  const regionalRows=useMemo(()=>rows.filter(r=>{
    const region=cell(r,'Region_Oblast').toLocaleLowerCase('uk');
    const id=facilityKey(cell(r,'Hospital_ID','EDRPOU','ЄДРПОУ'));
    return !!id&&(/тернопіль|ternopil/.test(region)||facilityIds.has(id));
  }),[rows,facilityIds]);
  const scopeRows=useMemo(()=>facility?rows.filter(r=>facilityKey(cell(r,'Hospital_ID','EDRPOU','ЄДРПОУ'))===facilityKey(facility)):regionalRows,[rows,facility,regionalRows]);
  const years=useMemo(()=>unique(scopeRows.map(r=>{const d=dateValue(cell(r,'Sampling_Date'));return d?String(d.getFullYear()):'';})).sort((a,b)=>b.localeCompare(a)),[scopeRows]);
  const specimens=useMemo(()=>unique(scopeRows.map(r=>cell(r,'Sample_Matrix_Type'))).sort((a,b)=>a.localeCompare(b)),[scopeRows]);
  const organisms=useMemo(()=>unique(scopeRows.map(r=>cell(r,'Bacterial_Species'))).sort((a,b)=>a.localeCompare(b)),[scopeRows]);
  const agents=useMemo(()=>unique(scopeRows.map(r=>cell(r,'Antimicrobial_Agent'))).sort((a,b)=>a.localeCompare(b)),[scopeRows]);
  const filtered=useMemo(()=>scopeRows.filter(r=>{
    const d=dateValue(cell(r,'Sampling_Date'));
    return !!d&&(year==='all'||String(d.getFullYear())===year)&&(specimen==='all'||cell(r,'Sample_Matrix_Type')===specimen);
  }),[scopeRows,year,specimen]);
  const annualGroups=useMemo(()=>{
    const map=new Map<string,SheetRecord[]>();
    for(const r of filtered){const d=dateValue(cell(r,'Sampling_Date'));if(!d)continue;const y=String(d.getFullYear());map.set(y,[...(map.get(y)||[]),r]);}
    return Array.from(map.entries()).sort((a,b)=>b[0].localeCompare(a[0]));
  },[filtered]);
  const reports=useMemo(()=>annualGroups.map(([y,items])=>makeAnnualReport(y,items,!!facility)),[annualGroups,facility]);
  const visibleReports=useMemo(()=>reports.map(r=>({...r,rows:organism==='all'?r.rows:r.rows.filter(x=>x.species===organism),agents:agent==='all'?r.agents:r.agents.filter(x=>x===agent)})),[reports,organism,agent]);
  const invalidDates=scopeRows.filter(r=>!dateValue(cell(r,'Sampling_Date'))).length;
  const missingRegionalIds=!facility?rows.filter(r=>/тернопіль|ternopil/.test(cell(r,'Region_Oblast').toLocaleLowerCase('uk'))&&!facilityKey(cell(r,'Hospital_ID','EDRPOU','ЄДРПОУ'))).length:0;
  const blockers:string[]=[];
  if(!scopeRows.length)blockers.push('Немає записів для обраного рівня звітності.');
  if(invalidDates)blockers.push(invalidDates+' рядків мають некоректну або відсутню Sampling_Date і не включені до звіту.');
  if(missingRegionalIds)blockers.push(missingRegionalIds+' записів області без Hospital_ID не включені до регіонального розрахунку.');
  if(reports.some(r=>r.excluded))blockers.push('Частину рядків виключено через відсутні Patient_ID, Sample_ID, Bacterial_Species або неоднорідний стандарт інтерпретації.');
  if(reports.some(r=>r.ambiguous))blockers.push('Є пацієнти з декількома різними першими зразками в одну дату; такі випадки виключені з розрахунку.');
  if(reports.some(r=>r.duplicate))blockers.push('Повторні результати для пари «ізолят–препарат» виключені з розрахунку.');
  const totalIsolates=visibleReports.reduce((n,r)=>n+r.rows.reduce((a,x)=>a+x.total,0),0);
  const totalTested=visibleReports.reduce((n,r)=>n+r.rows.reduce((a,x)=>a+r.agents.reduce((b,k)=>b+x.cells[k].tested,0),0),0);
  const selectedFacility=facilities.find(f=>facilityKey(f.edrpou)===facilityKey(facility));
  const exportWorkbook=()=>{
    const wb=XLSX.utils.book_new();
    const detail:Record<string,string|number>[]=[];
    const quality:Record<string,string|number>[]=[];
    for(const report of visibleReports){
      const table=report.rows.map(r=>{
        const out:Record<string,string|number>={'Мікроорганізм':r.species,'N ізолятів':r.total};
        for(const a of report.agents){const c=r.cells[a];out[a+' · S %']=c.tested?pct(c.s,c.tested):'—';out[a+' · I %']=c.tested?pct(c.i,c.tested):'—';out[a+' · R %']=c.tested?pct(c.r,c.tested):'—';out[a+' · n']=c.tested;}
        return out;
      });
      XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(table),safeSheetName('АБГ '+report.year));
      for(const r of report.rows)for(const a of report.agents){const c=r.cells[a];detail.push({Рік:report.year,Стандарт:report.standard,Мікроорганізм:r.species,Антибіотик:a,N_ізолятів:r.total,n_тестованих:c.tested,S:c.s,I:c.i,R:c.r,'%S':c.tested?pct(c.s,c.tested):'—','%I':c.tested?pct(c.i,c.tested):'—','%R':c.tested?pct(c.r,c.tested):'—',Дублікати:c.duplicate});}
      quality.push({Рік:report.year,Стандарт:report.standard,Виключено_рядків:report.excluded,Неоднозначні_перші_ізоляти:report.ambiguous,Дублікати_AST:report.duplicate});
    }
    XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(detail),'Деталізація SIR');
    XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(quality),'Контроль якості');
    const meta=[['Тип','WHONET-style cumulative antibiogram'],['Рівень',facility?(selectedFacility?.name||facility):'Тернопільська область'],['ЄДРПОУ',facility||'—'],['Роки',year==='all'?'Окремі аркуші за роками':year],['Тип матеріалу',specimen==='all'?'Усі типи':specimen],['Мікроорганізм',organism],['Антимікробний препарат',agent],['Метод дедуплікації','Перший ізолят виду на пацієнта за календарний рік; регіонально — в межах закладу'],['Стандарти',unique(reports.map(r=>r.standard)).join('; ')],['Формула','S/I/R % = кількість відповідної категорії / кількість валідних результатів S+I+R × 100'],['Примітка','Кольори та пороги є описовими, не клінічними категоріями EUCAST/CLSI'],...blockers.map(v=>['Обмеження',v])];
    XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(meta),'Метадані');
    XLSX.writeFile(wb,'WHONET_style_AMR_'+(facility||'Ternopil')+'_'+(year==='all'?'all-years':year)+'.xlsx');
  };
  const exportCsv=()=>{
    const report=visibleReports[0];if(!report)return;
    const data=report.rows.map(r=>{const out:Record<string,string|number>={'Мікроорганізм':r.species,'N ізолятів':r.total};for(const a of report.agents){const c=r.cells[a];out[a+' S %']=c.tested?pct(c.s,c.tested):'—';out[a+' I %']=c.tested?pct(c.i,c.tested):'—';out[a+' R %']=c.tested?pct(c.r,c.tested):'—';out[a+' n']=c.tested;}return out;});
    const csv='\uFEFF'+XLSX.utils.sheet_to_csv(XLSX.utils.json_to_sheet(data));
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8;'}));
    const a=document.createElement('a');a.href=url;a.download='WHONET_style_'+report.year+'.csv';a.click();URL.revokeObjectURL(url);
  };
  return <div className="cum-wrap whonet-wrap">
    <div className="whonet-intro"><div><b>WHONET-style · Cumulative antibiogram</b><p>Формування стандартизованої таблиці чутливості S/I/R з річним розділенням, контролем якості та експортом.</p></div><span>AST DATA</span></div>
    <div className="cum-filters whonet-filters">
      <label>Заклад / рівень звіту<select value={facility} onChange={e=>setFacility(e.target.value)}><option value="">Тернопільська область · усі заклади</option>{facilities.filter(f=>f.edrpou).sort((a,b)=>a.name.localeCompare(b.name)).map(f=><option key={f.edrpou} value={f.edrpou}>{f.edrpou} — {f.name}</option>)}</select></label>
      <label>Рік<select value={year} onChange={e=>setYear(e.target.value)}><option value="all">Усі роки · окремо</option>{years.map(y=><option key={y} value={y}>{y}</option>)}</select></label>
      <label>Тип біоматеріалу<select value={specimen} onChange={e=>setSpecimen(e.target.value)}><option value="all">Усі типи</option>{specimens.map(s=><option key={s} value={s}>{s}</option>)}</select></label>
      <label>Мікроорганізм<select value={organism} onChange={e=>setOrganism(e.target.value)}><option value="all">Усі мікроорганізми</option>{organisms.map(s=><option key={s} value={s}>{s}</option>)}</select></label>
      <label>Антимікробний препарат<select value={agent} onChange={e=>setAgent(e.target.value)}><option value="all">Усі препарати</option>{agents.map(a=><option key={a} value={a}>{a}</option>)}</select></label>
    </div>
    <div className="whonet-actions"><button className="btn" onClick={exportWorkbook} disabled={!visibleReports.some(r=>r.rows.length)}><Download size={15}/> Експорт Excel</button><button className="btn" onClick={exportCsv} disabled={!visibleReports.some(r=>r.rows.length)}><FileSpreadsheet size={15}/> CSV першого року</button><button className="btn" onClick={()=>window.print()} disabled={!visibleReports.some(r=>r.rows.length)}><Printer size={15}/> Друк / PDF</button></div>
    <div className="cum-summary"><div><small>Рядки AST у вибірці</small><b>{filtered.length}</b></div><div><small>Перші ізоляти після дедуплікації</small><b>{totalIsolates}</b></div><div><small>Мікроорганізми</small><b>{unique(visibleReports.flatMap(r=>r.rows.map(x=>x.species))).length}</b></div><div><small>Валідні результати S/I/R</small><b>{totalTested}</b></div></div>
    {blockers.length>0&&<div className="cum-warning"><AlertTriangle size={18}/><div><b>Звіт має обмеження якості / повноти даних</b><ul>{blockers.map((b,i)=><li key={i}>{b}</li>)}</ul></div></div>}
    <div className="cum-note"><b>{facility?(selectedFacility?.name||facility):'Тернопільська область · регіональний рівень'}</b> · {year==='all'?'Річні звіти не об’єднуються між собою':year} · S, I та R відображаються окремо. У знаменник входять лише валідні результати S/I/R. Для регіонального звіту перший ізолят визначається в межах закладу, пацієнта, виду та року. Результати різних стандартів інтерпретації не можна об’єднувати в одну річну таблицю.</div>
    {!visibleReports.length&&<section className="panel tablepanel"><div className="empty"><FileSpreadsheet size={20}/>Немає записів для обраних параметрів.</div></section>}
    {visibleReports.map(report=><section className="panel tablepanel whonet-report" key={report.year}>
      <div className="paneltitle"><div><h3>Кумулятивна антибіотикограма · {report.year}</h3><p>Стандарт інтерпретації: {report.standard} · N — перші ізоляти виду · n — протестовані ізоляти для препарату</p></div><span>{report.rows.length} видів</span></div>
      <div className="tablewrap"><table className="cum-table whonet-table"><thead><tr><th>Мікроорганізм</th><th>N</th>{report.agents.map(a=><th key={a}>{a}<small>S % · I % · R % · n</small></th>)}</tr></thead><tbody>{report.rows.map(r=><tr key={r.species}><td><b>{r.species}</b></td><td className={r.total<30?'cum-low-n':''}>{r.total}{r.total<30?' *':''}</td>{report.agents.map(a=>{const c=r.cells[a];const s=c.tested?pct(c.s,c.tested):null;const i=c.tested?pct(c.i,c.tested):null;const resistant=c.tested?pct(c.r,c.tested):null;const cls=s===null?'':s>=90?'cum-sens-high':s>=70?'cum-sens-good':s>=50?'cum-sens-mid':s>=30?'cum-sens-low':'cum-sens-very-low';return <td key={a} className={cls} title={c.tested?'S '+c.s+'; I '+c.i+'; R '+c.r+'; n '+c.tested:'Немає валідних результатів'}>{c.tested?<><b>{s}%</b><small className="whonet-sir">I {i}% · R {resistant}%</small><small className="cum-n-tested">n={c.tested}</small></>:'—'}</td>;})}</tr>)}</tbody></table>{!report.rows.length&&<div className="empty">Немає даних для відображення за обраними фільтрами.</div>}</div>
      <p className="cum-foot">* N менше 30: результат має описовий характер. Кольори відображають лише діапазони %S для візуального аналізу і не є категоріями клінічної інтерпретації EUCAST/CLSI.</p>
    </section>)}
    <div className="cum-note"><b>Методологічні примітки:</b> перший ізолят виду на пацієнта за календарний рік; регіональна дедуплікація — в межах закладу. Результати з однаковою датою, але різними першими Sample_ID, виключаються як неоднозначні. Повторні AST для тієї самої пари «ізолят–препарат» не враховуються. Це WHONET-style звіт, а не офіційний експортний формат або повна реалізація всіх алгоритмів WHONET; для клінічного/офіційного використання потрібна валідація мікробіологом та узгодження з чинним стандартом.</div>
  </div>;
}
