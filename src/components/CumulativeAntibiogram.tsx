import { useMemo, useState } from 'react';
import { AlertTriangle, Download, FileSpreadsheet } from 'lucide-react';
import * as XLSX from 'xlsx';
import type { SheetRecord } from '../lib/google-sheets';

type Facility = { edrpou:string; name:string };
type Props = { rows:SheetRecord[]; facilities:Facility[] };
type Isolate = { patient:string; isolate:string; species:string; date:string; records:SheetRecord[] };
type Report = { year:string; rows:SheetRecord[]; selectedIsolates:Isolate[]; ambiguous:number; species:string[]; agents:string[]; rowsOut:Record<string,string|number>[]; standards:string[]; blockers:string[]; duplicateRows:number };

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
const facilityKey=(value:string)=>String(value??'').replace(/\D/g,'');

function buildReport(year:string, rows:SheetRecord[], reportType:'all'|'urine'|'blood', regional:boolean):Report{
  const blockers:string[]=[];
  const eligibleRows=rows.filter(r=>{
    const matrix=norm(cell(r,'Sample_Matrix_Type'));
    if(reportType==='urine'&&!/(urine|сеча)/.test(matrix))return false;
    if(reportType==='blood'&&!/(blood|кров)/.test(matrix))return false;
    return true;
  });
  const hasPatient=eligibleRows.length>0&&eligibleRows.every(r=>cell(r,'Patient_ID'));
  const hasSample=eligibleRows.length>0&&eligibleRows.every(r=>cell(r,'Sample_ID'));
  const hasStandard=eligibleRows.length>0&&eligibleRows.every(r=>cell(r,'Interpretation_Standard'));
  const standards=unique(eligibleRows.map(r=>cell(r,'Interpretation_Standard')));
  const singleStandard=standards.length===1;
  if(eligibleRows.length&&!hasPatient)blockers.push('У частині записів відсутній Patient_ID; правило першого ізоляту не може бути застосоване.');
  if(eligibleRows.length&&!hasSample)blockers.push('У частині записів відсутній Sample_ID; неможливо ідентифікувати зразок.');
  if(eligibleRows.length&&!hasStandard)blockers.push('У частині записів відсутній Interpretation_Standard або його версія.');
  if(eligibleRows.length&&hasStandard&&!singleStandard)blockers.push('У цьому році виявлено декілька версій стандарту інтерпретації; їх не можна об’єднувати в одну таблицю.');
  const usableRows=singleStandard&&hasPatient&&hasSample?eligibleRows:[];
  const groups=new Map<string,SheetRecord[]>();
  for(const r of usableRows){
    const patient=cell(r,'Patient_ID'), sample=cell(r,'Sample_ID'), species=cell(r,'Bacterial_Species');
    if(!patient||!sample||!species)continue;
    const facility=regional?facilityKey(cell(r,'Hospital_ID','EDRPOU','ЄДРПОУ')):'';
    const key=facility+'|'+patient+'|'+species;
    groups.set(key,[...(groups.get(key)||[]),r]);
  }
  const selectedIsolates:Isolate[]=[];
  let ambiguous=0;
  for(const group of groups.values()){
    const ordered=[...group].sort((a,b)=>(dateValue(cell(a,'Sampling_Date'))?.getTime()??Infinity)-(dateValue(cell(b,'Sampling_Date'))?.getTime()??Infinity));
    const first=ordered[0];
    const firstTime=dateValue(cell(first,'Sampling_Date'))?.getTime();
    const firstDateRows=ordered.filter(r=>dateValue(cell(r,'Sampling_Date'))?.getTime()===firstTime);
    const firstIds=unique(firstDateRows.map(r=>cell(r,'Sample_ID')));
    if(firstIds.length!==1){ambiguous++;continue;}
    const firstIsolate=cell(first,'Sample_ID');
    selectedIsolates.push({patient:cell(first,'Patient_ID'),isolate:firstIsolate,species:cell(first,'Bacterial_Species'),date:cell(first,'Sampling_Date'),records:ordered.filter(r=>cell(r,'Sample_ID')===firstIsolate)});
  }
  if(ambiguous)blockers.push('Для '+ambiguous+' комбінацій «заклад–пацієнт–вид» виявлено декілька різних перших ізолятів з однаковою датою; їх виключено.');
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
        if(category==='S')s++;else if(category==='I')iCount++;else rCount++;
      }
      values[agent]=tested>0?Math.round(s/tested*100):'—';
      values[agent+'__n']=tested;values[agent+'__s']=s;values[agent+'__i']=iCount;values[agent+'__r']=rCount;values[agent+'__dup']=duplicate;
    }
    return values;
  });
  const duplicateRows=rowsOut.reduce((sum,row)=>sum+agents.reduce((n,agent)=>n+Number(row[agent+'__dup']||0),0),0);
  if(duplicateRows)blockers.push('Виявлено '+duplicateRows+' повторних результатів для тієї самої пари «ізолят–препарат»; їх виключено з розрахунку.');
  return {year,rows:eligibleRows,selectedIsolates,ambiguous,species,agents,rowsOut,standards,blockers,duplicateRows};
}

export function CumulativeAntibiogram({rows,facilities}:Props){
  const [edrpou,setEdrpou]=useState('');
  const [year,setYear]=useState('all');
  const [reportType,setReportType]=useState<'all'|'urine'|'blood'>('all');
  const facilityIds=useMemo(()=>new Set(facilities.map(f=>facilityKey(f.edrpou)).filter(Boolean)),[facilities]);
  const regionalRows=useMemo(()=>rows.filter(r=>{
    const region=cell(r,'Region_Oblast').toLocaleLowerCase('uk');
    const id=cell(r,'Hospital_ID','EDRPOU','ЄДРПОУ');
    const key=facilityKey(id);
    return key!==''&&(/тернопіль|ternopil/.test(region)||facilityIds.has(key));
  }),[rows,facilityIds]);
  const selectedFacility=facilities.find(f=>facilityKey(f.edrpou)===facilityKey(edrpou));
  const scopeRows=useMemo(()=>edrpou?rows.filter(r=>facilityKey(cell(r,'Hospital_ID','EDRPOU','ЄДРПОУ'))===facilityKey(edrpou)):regionalRows,[rows,edrpou,regionalRows]);
  const regionalMissingFacilityIdCount=useMemo(()=>rows.filter(r=>/тернопіль|ternopil/.test(cell(r,'Region_Oblast').toLocaleLowerCase('uk'))&&!facilityKey(cell(r,'Hospital_ID','EDRPOU','ЄДРПОУ'))).length,[rows]);
  const years=useMemo(()=>unique(scopeRows.map(r=>{const d=dateValue(cell(r,'Sampling_Date'));return d?String(d.getFullYear()):'';})).sort((a,b)=>b.localeCompare(a)),[scopeRows]);
  const invalidDateCount=scopeRows.filter(r=>!dateValue(cell(r,'Sampling_Date'))).length;
  const datedRows=useMemo(()=>scopeRows.filter(r=>{const d=dateValue(cell(r,'Sampling_Date'));return d&&(year==='all'||String(d.getFullYear())===year);}),[scopeRows,year]);
  const annualGroups=useMemo(()=>{
    const grouped=new Map<string,SheetRecord[]>();
    for(const r of datedRows){const d=dateValue(cell(r,'Sampling_Date'));if(!d)continue;const y=String(d.getFullYear());grouped.set(y,[...(grouped.get(y)||[]),r]);}
    return Array.from(grouped.entries()).sort((a,b)=>b[0].localeCompare(a[0]));
  },[datedRows]);
  const reports=useMemo(()=>annualGroups.map(([y,items])=>buildReport(y,items,reportType,!edrpou)),[annualGroups,reportType,edrpou]);
  const blockers=unique(reports.flatMap(r=>r.blockers));
  if(!edrpou&&regionalRows.length===0)blockers.push('Не знайдено записів AST, які вдалося ідентифікувати як дані закладів Тернопільської області. Перевірте Hospital_ID у AST_Data та ЄДРПОУ в Facilities, а також Region_Oblast.');
  if(!edrpou&&regionalMissingFacilityIdCount)blockers.push('У '+regionalMissingFacilityIdCount+' записах Тернопільської області відсутній Hospital_ID; їх не включено до регіонального звіту, оскільки неможливо коректно розмежувати пацієнтів між закладами.');
  if(scopeRows.length&&invalidDateCount)blockers.push('У '+invalidDateCount+' рядках немає коректної Sampling_Date; ці записи не можна віднести до року.');
  const totalIsolates=reports.reduce((n,r)=>n+r.selectedIsolates.length,0);
  const totalSpecies=unique(reports.flatMap(r=>r.species)).length;
  const totalAgents=unique(reports.flatMap(r=>r.agents)).length;
  const canValidate=reports.length>0&&reports.every(r=>r.blockers.length===0)&&invalidDateCount===0&&reports.every(r=>r.rowsOut.length>0)&&(!!edrpou||regionalMissingFacilityIdCount===0);
  const exportReport=()=>{
    const wb=XLSX.utils.book_new();
    const detailRows:Record<string,string|number>[]=[];
    for(const report of reports){
      const sheetRows=report.rowsOut.map(row=>{
        const out:Record<string,string|number>={Мікроорганізм:String(row.Мікроорганізм),N:Number(row.N)};
        for(const agent of report.agents)out[agent]=row[agent];
        return out;
      });
      const sheetName=('АБГ '+report.year).slice(0,31);
      XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(sheetRows),sheetName);
      detailRows.push(...report.rowsOut.flatMap(row=>report.agents.map(agent=>({Рік:report.year,Мікроорганізм:String(row.Мікроорганізм),Антибіотик:agent,N_ізолятів:Number(row.N),N_тестованих:Number(row[agent+'__n']),S:Number(row[agent+'__s']),I:Number(row[agent+'__i']),R:Number(row[agent+'__r']),Відсоток_S:String(row[agent]),Повторні_результати:Number(row[agent+'__dup'])}))));
    }
    XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(detailRows),'Деталізація');
    XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([
      ['Режим',edrpou?'Окремий заклад':'Загальнообласний звіт'],['Заклад',selectedFacility?.name||'Усі заклади Тернопільської області'],['ЄДРПОУ',edrpou||'—'],['Період',year==='all'?'Увесь доступний період (окремо за роками)':year],['Тип зразків',reportType],['Метод','Перший ізолят виду на пацієнта в межах року; для загальнообласного звіту дедуплікація в межах закладу'],['Стандарти інтерпретації',unique(reports.flatMap(r=>r.standards)).join('; ')],['Рядки з некоректною датою',invalidDateCount],['Рядки області без Hospital_ID',regionalMissingFacilityIdCount],['Статус',canValidate?'Розрахунок пройшов автоматичні перевірки; потрібна лабораторна валідація':'Попередній розрахунок; є обмеження'],...blockers.map(v=>['Обмеження',v])
    ]),'Метадані');
    XLSX.writeFile(wb,'Cumulative_antibiogram_'+(edrpou||'Ternopil_oblast')+'_'+(year==='all'?'all-years':year)+'.xlsx');
  };
  return <div className="cum-wrap">
    <div className="cum-filters">
      <label>Заклад за ЄДРПОУ<select value={edrpou} onChange={e=>setEdrpou(e.target.value)}><option value="">Усі заклади Тернопільської області</option>{facilities.filter(f=>f.edrpou).sort((a,b)=>a.name.localeCompare(b.name)).map(f=><option key={f.edrpou} value={f.edrpou}>{f.edrpou} — {f.name}</option>)}</select></label>
      <label>Звітний період<select value={year} onChange={e=>setYear(e.target.value)}><option value="all">Увесь доступний період</option>{years.map(y=><option key={y} value={y}>{y}</option>)}</select></label>
      <label>Тип зразка<select value={reportType} onChange={e=>setReportType(e.target.value as typeof reportType)}><option value="all">Усі клінічні зразки</option><option value="urine">Ізоляти із сечі</option><option value="blood">Ізоляти з крові</option></select></label>
    </div>
    <div className="cum-summary">
      <div><small>Рядки AST за період</small><b>{datedRows.length}</b></div>
      <div><small>Перші ізоляти після дедуплікації</small><b>{totalIsolates}</b></div>
      <div><small>Види мікроорганізмів</small><b>{totalSpecies}</b></div>
      <div><small>Антимікробні препарати</small><b>{totalAgents}</b></div>
    </div>
    {blockers.length>0&&<div className="cum-warning"><AlertTriangle size={18}/><div><b>Розрахунок попередній — є обмеження якості або повноти даних</b><ul>{blockers.map((b,i)=><li key={i}>{b}</li>)}</ul></div></div>}
    <div className="cum-note"><b>{edrpou?(selectedFacility?.name||edrpou):'Загальнообласний рівень · усі заклади Тернопільської області'}</b> · {year==='all'?'Увесь доступний період; результати розділені за календарними роками':year} · %S = частка категорії S серед валідних результатів S/I/R. Категорія I залишається окремою і не входить до %S. За відсутності окремого Isolate_ID використовується Sample_ID у поєднанні з видом. Для регіонального звіту дедуплікація пацієнтів виконується в межах кожного закладу, оскільки Patient_ID може бути локальним. Завантажуйте лише людські діагностичні зразки: джерело та показання зразка відсутні у 16-польовій структурі.</div>
    {reports.length===0&&<section className="panel tablepanel"><div className="empty"><FileSpreadsheet size={20}/>{scopeRows.length?'Немає записів AST за обраними фільтрами або дати не розпізнано.':'Для обраного рівня не знайдено записів AST. Перевірте Hospital_ID та Region_Oblast у джерелі.'}</div></section>}
    {reports.map(report=><section className="panel tablepanel" key={report.year}>
      <div className="paneltitle"><div><h3>Кумулятивна антибіотикограма · {report.year} · %S</h3><p>N — кількість перших ізолятів на пацієнта для виду; n під %S — кількість протестованих ізолятів; %S відображається за будь-якого n; мала вибірка позначається окремо</p></div><button className="btn" onClick={exportReport} disabled={!reports.some(r=>r.rowsOut.length)}><Download size={15}/> Експорт Excel</button></div>
      <div className="cum-sensitivity-legend" aria-label="Легенда кольорів чутливості"><span><i className="cum-sens-high"/>90–100% · висока</span><span><i className="cum-sens-good"/>70–89%</span><span><i className="cum-sens-mid"/>50–69%</span><span><i className="cum-sens-low"/>30–49%</span><span><i className="cum-sens-very-low"/>0–29% · низька</span></div>
      <div className="tablewrap"><table className="cum-table"><thead><tr><th>Мікроорганізм</th><th>N</th>{report.agents.map(a=><th key={a}>{a}</th>)}</tr></thead><tbody>{report.rowsOut.map((r,i)=><tr key={i}><td><b>{String(r.Мікроорганізм)}</b></td><td className={Number(r.N)<30?'cum-low-n':''} title={Number(r.N)<30?'Менше 30 ізолятів: обмежена статистична надійність':''}>{r.N}{Number(r.N)<30?' *':''}</td>{report.agents.map(a=>{const value=r[a];const pct=typeof value==='number'?value:null;const tested=Number(r[a+'__n']||0);const title=pct===null?'Немає валідних результатів S/I/R':'%S; N тестованих: '+tested+'; I: '+r[a+'__i']+'; R: '+r[a+'__r']+'; дублікати: '+r[a+'__dup']+(tested>0&&tested<30?'; мала вибірка: %S має лише описовий характер':'');const sensitivityClass=pct===null?'':pct>=90?'cum-sens-high':pct>=70?'cum-sens-good':pct>=50?'cum-sens-mid':pct>=30?'cum-sens-low':'cum-sens-very-low';return <td key={a} className={sensitivityClass} title={title}>{value}{tested>0?<small className={tested<30?'cum-n-tested cum-low-tested':'cum-n-tested'}>n={tested}</small>:null}</td>;})}</tr>)}</tbody></table>{!report.rowsOut.length&&<div className="empty"><FileSpreadsheet size={20}/>За {report.year} немає придатних записів для розрахунку за вибраними критеріями.</div>}</div>
    </section>)}
    <p className="cum-foot">Відсоток %S розраховується за всіма доступними валідними результатами S/I/R незалежно від n; для малої вибірки результат має описовий характер і потребує обережної інтерпретації. Автоматично не присвоюються позначки природної резистентності R або «не тестувався» за довідником: такі правила потребують затвердженого переліку EUCAST і лабораторної перевірки. Позначка * біля N означає менше 30 ізолятів і обмежену статистичну надійність.</p>
  </div>;
}
