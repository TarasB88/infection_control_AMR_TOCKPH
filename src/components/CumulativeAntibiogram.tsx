import { useMemo, useState } from 'react';
import { AlertTriangle, Download, FileSpreadsheet } from 'lucide-react';
import * as XLSX from 'xlsx';
import type { SheetRecord } from '../lib/google-sheets';

type Facility = { edrpou:string; name:string };
type Props = { rows:SheetRecord[]; facilities:Facility[] };
type Isolate = { patient:string; isolate:string; species:string; date:string; records:SheetRecord[] };

const norm=(v:string)=>String(v??'').toLocaleLowerCase('uk').replace(/[’'"_\s-]/g,'').replace(/[^a-zа-яіїєґ0-9]/gi,'');
const cell=(r:SheetRecord,...keys:string[])=>{
  for(const key of keys){
    const target=norm(key);
    const found=Object.entries(r).find(([k])=>norm(k)===target);
    if(found)return String(found[1]??'').trim();
  }
  return '';
};
const dateValue=(v:string)=>{const raw=String(v||'').trim();const uk=raw.match(/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})$/);const d=uk?new Date(Number(uk[3]),Number(uk[2])-1,Number(uk[1])):new Date(raw);return Number.isNaN(d.getTime())?null:d;};
const unique=(values:string[])=>Array.from(new Set(values.filter(Boolean)));

export function CumulativeAntibiogram({rows,facilities}:Props){
  const [edrpou,setEdrpou]=useState('');
  const [year,setYear]=useState(String(new Date().getFullYear()-1));
  const [reportType,setReportType]=useState<'all'|'urine'|'blood'>('all');
  const years=useMemo(()=>unique(rows.map(r=>cell(r,'Sampling_Date')).map(v=>{const d=dateValue(v);return d?String(d.getFullYear()):'';})).sort((a,b)=>b.localeCompare(a)),[rows]);
  const selectedFacility=facilities.find(f=>f.edrpou===edrpou);
  const facilityRows=useMemo(()=>rows.filter(r=>cell(r,'Hospital_ID','EDRPOU','ЄДРПОУ')===edrpou),[rows,edrpou]);
  const invalidDateCount=facilityRows.filter(r=>!dateValue(cell(r,'Sampling_Date'))).length;
  const datedRows=useMemo(()=>facilityRows.filter(r=>{const d=dateValue(cell(r,'Sampling_Date'));return d&&String(d.getFullYear())===year;}),[facilityRows,year]);
  const hasPatient=datedRows.length>0&&datedRows.every(r=>cell(r,'Patient_ID'));
  const hasIsolate=datedRows.length>0&&datedRows.every(r=>cell(r,'Isolate_ID'));
  const hasSource=datedRows.length>0&&datedRows.every(r=>cell(r,'Sample_Source'));
  const hasIndication=datedRows.length>0&&datedRows.every(r=>cell(r,'Sample_Indication'));
  const isHumanSource=(v:string)=>/(human|людин|людськ|пацієнт|patient)/.test(norm(v));
  const isDiagnostic=(v:string)=>/(diagnostic|діагност|клінічн)/.test(norm(v));
  const isNonHumanSource=(v:string)=>/(environment|animal|тварин|довкіл|навколиш)/.test(norm(v));
  const isScreening=(v:string)=>/(screen|скринінг)/.test(norm(v));
  const unknownSourceCount=datedRows.filter(r=>{const v=cell(r,'Sample_Source');return v&&!isHumanSource(v)&&!isNonHumanSource(v);}).length;
  const unknownIndicationCount=datedRows.filter(r=>{const v=cell(r,'Sample_Indication');return v&&!isDiagnostic(v)&&!isScreening(v);}).length;
  const validSource=hasSource&&unknownSourceCount===0;
  const validIndication=hasIndication&&unknownIndicationCount===0;
  const eligibleRows=datedRows.filter(r=>{
    if(!isHumanSource(cell(r,'Sample_Source'))||isNonHumanSource(cell(r,'Sample_Source')))return false;
    if(!isDiagnostic(cell(r,'Sample_Indication'))||isScreening(cell(r,'Sample_Indication')))return false;
    const matrix=norm(cell(r,'Sample_Matrix_Type'));
    if(reportType==='urine'&&!/(urine|сеча)/.test(matrix))return false;
    if(reportType==='blood'&&!/(blood|кров)/.test(matrix))return false;
    return true;
  });
  const hasStandard=eligibleRows.length>0&&eligibleRows.every(r=>cell(r,'Interpretation_Standard'));
  const standardVersions=unique(eligibleRows.map(r=>cell(r,'Interpretation_Standard')));
  const singleStandard=standardVersions.length===1;
  const filteredRows=singleStandard?eligibleRows:[];
  const {selectedIsolates,ambiguousFirstIsolates}=useMemo(()=>{
    const groups=new Map<string,SheetRecord[]>();
    for(const r of filteredRows){
      const patient=cell(r,'Patient_ID'), isolate=cell(r,'Isolate_ID'), species=cell(r,'Bacterial_Species');
      if(!patient||!isolate||!species)continue;
      const key=patient+'|'+species;
      groups.set(key,[...(groups.get(key)||[]),r]);
    }
    const result:Isolate[]=[];
    let ambiguous=0;
    for(const [,group] of groups){
      const ordered=[...group].sort((a,b)=>(dateValue(cell(a,'Sampling_Date'))?.getTime()??Infinity)-(dateValue(cell(b,'Sampling_Date'))?.getTime()??Infinity));
      const first=ordered[0];
      const firstTime=dateValue(cell(first,'Sampling_Date'))?.getTime();
      const firstDateRows=ordered.filter(r=>dateValue(cell(r,'Sampling_Date'))?.getTime()===firstTime);
      const firstIds=unique(firstDateRows.map(r=>cell(r,'Isolate_ID')));
      if(firstIds.length!==1){ambiguous++;continue;}
      const firstIsolate=cell(first,'Isolate_ID');
      const firstDate=cell(first,'Sampling_Date');
      const patient=cell(first,'Patient_ID');
      const species=cell(first,'Bacterial_Species');
      const records=ordered.filter(r=>cell(r,'Isolate_ID')===firstIsolate);
      result.push({patient,isolate:firstIsolate,species,date:firstDate,records});
    }
    return {selectedIsolates:result,ambiguousFirstIsolates:ambiguous};
  },[filteredRows]);
  const report=useMemo(()=>{
    const species=unique(selectedIsolates.map(i=>i.species)).sort((a,b)=>a.localeCompare(b));
    const agents=unique(selectedIsolates.flatMap(i=>i.records.map(r=>cell(r,'Antimicrobial_Agent')))).sort((a,b)=>a.localeCompare(b));
    const rowsOut=species.map(name=>{
      const isolates=selectedIsolates.filter(i=>i.species===name);
      const values:Record<string,string|number>={Мікроорганізм:name,N:isolates.length};
      for(const agent of agents){
        let tested=0,s=0,iCount=0,rCount=0,duplicate=0;
        for(const isolate of isolates){
          const matches=isolate.records.filter(r=>cell(r,'Antimicrobial_Agent')===agent);
          if(matches.length>1){duplicate++;continue;}
          if(!matches.length)continue;
          const category=cell(matches[0],'SIR_Category').toUpperCase();
          if(!['S','I','R'].includes(category))continue;
          tested++;
          if(category==='S')s++; else if(category==='I')iCount++; else rCount++;
        }
        values[agent]=tested>=30?Math.round(s/tested*100):'—';
        values[agent+'__n']=tested;
        values[agent+'__s']=s;
        values[agent+'__i']=iCount;
        values[agent+'__r']=rCount;
        values[agent+'__dup']=duplicate;
      }
      return values;
    });
    return {species,agents,rowsOut};
  },[selectedIsolates,filteredRows]);
  const duplicateAstRows=report.rowsOut.reduce((sum,row)=>sum+report.agents.reduce((n,agent)=>n+Number(row[agent+'__dup']||0),0),0);
  const blockers:string[]=[];
  if(!edrpou)blockers.push('Оберіть заклад за кодом ЄДРПОУ.');
  if(edrpou&&facilityRows.length===0)blockers.push('У AST_Data немає записів із Hospital_ID, що точно відповідає цьому ЄДРПОУ.');
  if(facilityRows.length&&invalidDateCount>0)blockers.push('У '+invalidDateCount+' рядках закладу відсутня або некоректна Sampling_Date; ці записи не можна віднести до звітного року.');
  if(datedRows.length&&!hasPatient)blockers.push('У частині записів відсутній Patient_ID: правило першого ізоляту не може бути застосоване.');
  if(duplicateAstRows>0)blockers.push('Виявлено '+duplicateAstRows+' повторних результатів для тієї самої пари «ізолят–препарат»; такі пари виключено з розрахунку до перевірки.');
  if(ambiguousFirstIsolates>0)blockers.push('Для '+ambiguousFirstIsolates+' комбінацій «пацієнт–вид» виявлено декілька різних ізолятів з однаковою найранішою датою; їх виключено до ручного уточнення.');
  if(datedRows.length&&!hasIsolate)blockers.push('У частині записів відсутній Isolate_ID: неможливо надійно ідентифікувати ізолят.');
  if(datedRows.length&&!hasSource)blockers.push('Немає повного поля Sample_Source: не можна підтвердити відбір лише людських зразків.');
  if(datedRows.length&&!hasIndication)blockers.push('Немає повного поля Sample_Indication: не можна відокремити діагностичні зразки від скринінгових.');
  if(unknownSourceCount>0)blockers.push('Невідоме кодування Sample_Source у '+unknownSourceCount+' рядках; ці записи не включено до розрахунку. Узгодьте значення з довідником.');
  if(unknownIndicationCount>0)blockers.push('Невідоме кодування Sample_Indication у '+unknownIndicationCount+' рядках; ці записи не включено до розрахунку. Узгодьте значення з довідником.');
  if(eligibleRows.length===0&&datedRows.length>0)blockers.push('За обраними критеріями немає придатних людських діагностичних зразків для антибіотикограми.');
  if(eligibleRows.length&&hasStandard&&!singleStandard)blockers.push('У звітному періоді виявлено декілька версій стандарту інтерпретації; їх не можна об’єднувати в одну кумулятивну антибіотикограму.');
  if(eligibleRows.length&&!hasStandard)blockers.push('У частині записів відсутній Interpretation_Standard або його версія.');
  const canValidate=Boolean(edrpou&&datedRows.length&&hasPatient&&hasIsolate&&validSource&&validIndication&&hasStandard&&singleStandard&&ambiguousFirstIsolates===0&&invalidDateCount===0&&duplicateAstRows===0);
  const exportReport=()=>{
    const wb=XLSX.utils.book_new();
    const sheetRows=report.rowsOut.map(row=>{
      const out:Record<string,string|number>={Мікроорганізм:String(row.Мікроорганізм),N:Number(row.N)};
      for(const agent of report.agents)out[agent]=row[agent];
      return out;
    });
    XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(sheetRows),'Кумулятивна АБГ');
    const detailRows=report.rowsOut.flatMap(row=>report.agents.map(agent=>({Мікроорганізм:row.Мікроорганізм,Антибіотик:agent,N_ізолятів:row.N,N_тестованих:row[agent+'__n'],S:row[agent+'__s'],I:row[agent+'__i'],R:row[agent+'__r'],Відсоток_S:row[agent],Повторні_результати:row[agent+'__dup']})));
    XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(detailRows),'Деталізація');
    XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([
      ['Заклад',selectedFacility?.name||''],['ЄДРПОУ',edrpou],['Рік',year],['Тип звіту',reportType],
      ['Метод','Перший ізолят певного виду на пацієнта; %S = лише категорія S'],['Стандарт інтерпретації',standardVersions.join('; ')],['Рядки з некоректною датою',invalidDateCount],['Неоднозначні перші ізоляти',ambiguousFirstIsolates],
      ['Статус',canValidate?'Потребує лабораторної валідації':'Попередній розрахунок; є обмеження'],
      ...blockers.map(v=>['Обмеження',v]),
    ]),'Метадані');
    XLSX.writeFile(wb,'Cumulative_antibiogram_'+edrpou+'_'+year+'.xlsx');
  };
  return <div className="cum-wrap">
    <div className="cum-filters">
      <label>Заклад за ЄДРПОУ<select value={edrpou} onChange={e=>setEdrpou(e.target.value)}><option value="">Оберіть заклад</option>{facilities.filter(f=>f.edrpou).sort((a,b)=>a.name.localeCompare(b.name)).map(f=><option key={f.edrpou} value={f.edrpou}>{f.edrpou} — {f.name}</option>)}</select></label>
      <label>Звітний рік<select value={year} onChange={e=>setYear(e.target.value)}>{years.map(y=><option key={y} value={y}>{y}</option>)}{!years.includes(year)&&<option value={year}>{year}</option>}</select></label>
      <label>Тип антибіотикограми<select value={reportType} onChange={e=>setReportType(e.target.value as typeof reportType)}><option value="all">Усі клінічні зразки</option><option value="urine">Ізоляти із сечі</option><option value="blood">Ізоляти з крові</option></select></label>
    </div>
    <div className="cum-summary">
      <div><small>Рядки AST за період</small><b>{datedRows.length}</b></div>
      <div><small>Перші ізоляти після дедуплікації</small><b>{selectedIsolates.length}</b></div>
      <div><small>Види мікроорганізмів</small><b>{report.species.length}</b></div>
      <div><small>Антимікробні препарати</small><b>{report.agents.length}</b></div>
    </div>
    {blockers.length>0&&<div className="cum-warning"><AlertTriangle size={18}/><div><b>Розрахунок попередній — методологічні умови не підтверджені</b><ul>{blockers.map((b,i)=><li key={i}>{b}</li>)}</ul></div></div>}
    {edrpou&&datedRows.length>0&&<div className="cum-note"><b>{selectedFacility?.name||edrpou}</b> · ЄДРПОУ {edrpou} · {year} · %S рахується як частка категорії S серед валідних результатів S/I/R для відповідної пари «мікроорганізм–препарат». Категорія I залишається окремою і не входить до %S.</div>}
    <section className="panel tablepanel">
      <div className="paneltitle"><div><h3>Кумулятивна антибіотикограма · %S</h3><p>N — кількість перших ізолятів на пацієнта для виду; n під %S — кількість протестованих ізолятів; %S не наводиться за n менше 30</p></div><button className="btn" onClick={exportReport} disabled={!report.rowsOut.length}><Download size={15}/> Експорт Excel</button></div>
      <div className="tablewrap"><table className="cum-table"><thead><tr><th>Мікроорганізм</th><th>N</th>{report.agents.map(a=><th key={a}>{a}</th>)}</tr></thead><tbody>{report.rowsOut.map((r,i)=><tr key={i}><td><b>{r.Мікроорганізм}</b></td><td className={Number(r.N)<30?'cum-low-n':''} title={Number(r.N)<30?'Менше 30 ізолятів: обмежена статистична надійність':''}>{r.N}{Number(r.N)<30?' *':''}</td>{report.agents.map(a=>{const value=r[a];const pct=typeof value==='number'?value:null;const title=pct===null?'Менше 30 валідних тестів або немає валідних результатів':'%S; N тестованих: '+r[a+'__n']+'; I: '+r[a+'__i']+'; R: '+r[a+'__r']+'; дублікати: '+r[a+'__dup'];return <td key={a} title={title}>{value}{Number(r[a+'__n'])>0?<small className="cum-n-tested">n={r[a+'__n']}</small>:null}</td>;})}</tr>)}</tbody></table>{!report.rowsOut.length&&<div className="empty"><FileSpreadsheet size={20}/>Оберіть заклад і період із наявними даними AST.</div>}</div>
    </section>
    <p className="cum-foot">Автоматично не присвоюються позначки природної резистентності R або «не тестувався» за довідником: такі правила потребують затвердженого переліку EUCAST і лабораторної перевірки. Позначка * біля N означає менше 30 ізолятів і обмежену статистичну надійність.</p>
  </div>;
}
