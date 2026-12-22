const http = require('node:http');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT || 5000);
const ROOT = process.env.ProgramFiles || 'C:\\Program Files';
function findPsql() {
  if (process.env.PSQL_PATH) return process.env.PSQL_PATH;
  try {
    const base = path.join(ROOT, 'PostgreSQL');
    for (const dir of fs.readdirSync(base).sort((a,b)=>Number(b)-Number(a))) {
      const file = path.join(base,dir,'bin','psql.exe');
      if (fs.existsSync(file)) return file;
    }
  } catch {}
  return 'psql';
}
const PSQL = findPsql();
const token = crypto.randomBytes(24).toString('hex');
const today = () => new Date().toLocaleDateString('sv-SE');
const f = (name,label,type='text',extra={}) => ({name,label,type,...extra});
const entities = {
  employees: {label:'Сотрудники', key:'id', fields:[
    f('last_name','Фамилия','text',{max:50}),f('first_name','Имя','text',{max:50}),
    f('middle_name','Отчество','text',{max:50,optional:true}),f('birth_date','Дата рождения','date',{optional:true}),
    f('phone','Телефон','tel',{max:20})]},
  departments:{label:'Отделы',key:'id',fields:[f('name','Название отдела','text',{max:100})]},
  positions:{label:'Должности',key:'id',fields:[f('title','Название должности','text',{max:100}),f('salary','Оклад, ₽','number')]},
  department_members:{label:'Назначения',key:'employee_id',fields:[
    f('employee_id','Сотрудник','select',{ref:'employees'}),f('department_id','Отдел','select',{ref:'departments'}),
    f('position_id','Должность','select',{ref:'positions'}),f('hired_on','Дата приёма','date',{maxDate:true}),
    f('role','Роль','select',{options:[['сотрудник','Сотрудник'],['руководитель','Руководитель']]})]}
};
const e = x => String(x ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function sql(statement, params={}) {
  return new Promise((resolve,reject)=>{
    const args=['-X','-w','-q','-A','-t','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose',
      '-h',process.env.PGHOST||'localhost','-p',process.env.PGPORT||'5432','-U',process.env.PGUSER||'postgres','-d',process.env.PGDATABASE||'staff'];
    const child=spawn(PSQL,args,{windowsHide:true,env:{...process.env,PGCLIENTENCODING:'UTF8',PGCONNECT_TIMEOUT:'5'},stdio:['pipe','pipe','pipe']});
    let out='',err='';
    child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
    child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>err+=d);
    child.on('error',reject);child.stdin.on('error',()=>{});
    child.on('close',code=>code===0?resolve(out.trim()):reject(new Error(err||'Ошибка подключения')));
    // Значения передаются через stdin байтами UTF-8 в виде \xNN:
    // аргументы командной строки Windows портят русский текст.
    const hex=v=>[...Buffer.from(String(v??''),'utf8')].map(x=>'\\x'+x.toString(16).padStart(2,'0')).join('');
    const vars=Object.entries(params).map(([k,v])=>'\\set '+k+" '"+hex(v)+"'\n").join('');
    child.stdin.end(vars+statement+';\n');
  });
}
async function rows(query,params={}) {
  return JSON.parse(await sql("SELECT COALESCE(json_agg(t), '[]'::json) FROM ("+query+") t",params));
}
const metricsQuery = `SELECT COUNT(*) AS employees_total, COUNT(department_id) AS assigned,
  COUNT(*)-COUNT(department_id) AS unassigned,
  (SELECT COUNT(*) FROM departments) AS departments_total,
  (SELECT COUNT(*) FROM positions) AS positions_total,
  COALESCE(SUM(salary),0) AS payroll, ROUND(AVG(salary),2) AS avg_salary
  FROM staff_directory`;
const departmentQuery = 'SELECT * FROM department_summary ORDER BY payroll DESC, department';
const positionQuery = 'SELECT * FROM position_summary ORDER BY employees_count DESC, position';
const refQueries={employees:"SELECT id, concat_ws(' ',last_name,first_name,middle_name) AS label FROM employees ORDER BY last_name",
 departments:'SELECT id,name AS label FROM departments ORDER BY name', positions:'SELECT id,title AS label FROM positions ORDER BY title'};
async function optionsFor(cfg) {
  const values={};
  for (const field of cfg.fields) if(field.ref) values[field.name]=(await rows(refQueries[field.ref])).map(r=>[r.id,r.label]);
  return values;
}
function errorText(err) {
  const s=err.message;
  if(/23505/.test(s)){
    if(/phone/.test(s)) return 'Такой телефон уже зарегистрирован.';
    if(/department_members_pkey/.test(s)) return 'Сотрудник уже назначен в отдел.';
    return 'Запись с таким названием уже существует.';
  }
  if(/23503/.test(s)) return 'Операция невозможна: запись связана с другими таблицами или выбранная запись не существует.';
  if(/hired_not_future/.test(s)) return 'Дата приёма не может быть в будущем.';
  if(/positive_salary/.test(s)) return 'Оклад должен быть больше нуля.';
  if(/phone_number/.test(s)) return 'Проверьте формат телефона.';
  if(/staff_role/.test(s)) return 'Выберите допустимую роль.';
  if(/23502|22P02|22001|22007|22003/.test(s)) return 'Проверьте обязательные поля, длину и формат значений.';
  if(/password|authentication|no password|28P01/i.test(s)) return 'Не удалось войти в PostgreSQL. Проверьте пароль и пользователя при запуске.';
  if(/ENOENT/i.test(s)) return 'Не найден psql. Установите PostgreSQL или укажите PSQL_PATH.';
  if(/42P01|42883/.test(s)) return 'Не найден объект базы. Проверьте таблицы и выполните analytics.sql на базе staff.';
  return 'Не удалось выполнить операцию. Проверьте подключение к PostgreSQL и введённые данные.';
}
const styles = fs.readFileSync(path.join(__dirname,'public','style.css'),'utf8');
const templates = Object.fromEntries(['layout','dashboard','reports','entity-list','entity-form'].map(name=>
  [name,fs.readFileSync(path.join(__dirname,'views',name+'.html'),'utf8')]));
function template(name,values) {
  return templates[name].replace(/\{\{([a-zA-Z_]+)\}\}/g, (_,key)=>String(values[key]??''));
}
function page(title,active,body,message='',bad=false) {
  const links=[['/','Обзор'],...Object.entries(entities).map(([k,v])=>['/'+k,v.label]),['/reports','Отчёты и статистика']]
    .map(([href,label])=>'<a href="'+href+'" class="'+(active===href?'active':'')+'"'+(active===href?' aria-current="page"':'')+'>'+label+'</a>').join('');
  return template('layout',{title:e(title),links,database:e(process.env.PGDATABASE||'staff'),body,
     notice:message?'<div class="notice '+(bad?'error':'')+'" role="alert">'+e(message)+'</div>':''});
}
function table(headers, data) {
  return '<div class="card tablebox"><table><thead><tr>'+headers.map(h=>'<th>'+e(h)+'</th>').join('')+'</tr></thead><tbody>'+data.map(row=>'<tr>'+row.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')+'</tbody></table>'+(data.length?'':'<div class="empty">Нет записей</div>')+'</div>';
}
const rub = x=>x==null?'—':Number(x).toLocaleString('ru-RU',{maximumFractionDigits:2})+' ₽';
const number = x=>Number(x||0).toLocaleString('ru-RU');
const metric=(label,value,detail)=>'<div class="metric"><small>'+e(label)+'</small><strong>'+e(value)+'</strong><span>'+e(detail)+'</span></div>';
function kpis(m){
  return '<div class="kpis">'+metric('Сотрудники',number(m.employees_total),'Назначены: '+number(m.assigned))+
    metric('Отделы',number(m.departments_total),'Должности: '+number(m.positions_total))+
    metric('Средний оклад',rub(m.avg_salary),'По назначенным сотрудникам')+
    metric('Фонд окладов',rub(m.payroll),'Сумма окладов в месяц')+'</div>';
}
function filters(q,dep,sort,deps){
  return '<form method="get" action="/" class="filters"><label>Поиск<input type="search" name="q" maxlength="100" placeholder="ФИО, должность или телефон" value="'+e(q)+'"></label>'+
    '<label>Отдел<select name="dep"><option value="">Все отделы</option>'+deps.map(r=>'<option value="'+e(r.id)+'"'+(String(r.id)===dep?' selected':'')+'>'+e(r.label)+'</option>').join('')+'</select></label>'+
    '<label>Сортировка<select name="sort">'+[['name','По ФИО'],['department','По отделу'],['salary','По окладу ↓']].map(([id,label])=>'<option value="'+id+'"'+(sort===id?' selected':'')+'>'+label+'</option>').join('')+'</select></label>'+
    '<div class="actions"><button>Найти</button><a class="btn light" href="/">Сбросить</a></div></form>';
}
function directoryTable(data){
 return table(['ФИО','Отдел','Должность','Оклад','Дата приёма','Роль','Действие'],data.map(r=>[
  '<strong>'+e(r.fio)+'</strong><div class="muted">'+e(r.phone)+'</div>',e(r.department||'Не назначен'),e(r.position||'—'),
  e(rub(r.salary)),e(r.hired_on||'—'),r.role?'<span class="pill">'+e(r.role)+'</span>':'—',
  '<a class="btn light" href="/employees/'+r.employee_id+'/edit">Изменить</a>']));
}
function reportBody(m,deps,positions){
 const max=Math.max(1,...deps.map(x=>Number(x.payroll)||0));
 const bars=deps.map(x=>'<div class="chartrow"><span>'+e(x.department)+'</span><div class="track"><div class="bar" style="width:'+Math.min(100,Number(x.payroll)/max*100)+'%"></div></div><span class="amount">'+e(rub(x.payroll))+'</span></div>').join('');
 return template('reports',{
  kpis:kpis(m),bars:bars||'<p class="muted">Нет отделов</p>',
  departments:table(['Отдел','Сотрудников','Руководителей','Средний оклад','Фонд окладов'],deps.map(d=>[e(d.department),e(number(d.employees_count)),e(number(d.managers_count)),e(rub(d.avg_salary)),e(rub(d.payroll))])),
  positions:table(['Должность','Оклад','Сотрудников','Фонд окладов'],positions.map(p=>[e(p.position),e(rub(p.salary)),e(number(p.employees_count)),e(rub(p.payroll))]))
 });

}
function csvCell(value) {
 const text=String(value??'');
 const safe=/^[=+@\-]/.test(text) ? "'"+text : text;
 return '"'+safe.replace(/"/g,'""')+'"';
}
const keyOf = x=>String(x);
function format(field,value,opts){
  if(value==null||value==='') return '—';
  if(field.name==='salary')return rub(value);
  if(field.type==='select')return (opts[field.name]||field.options||[]).find(([id])=>keyOf(id)===keyOf(value))?.[1]||value;
  return value;
}
function control(field,value,opts){
  const attributes=(field.optional?'':' required')+(field.max?' maxlength="'+field.max+'"':'')+(field.maxDate?' max="'+today()+'"':'');
  if(field.type==='select')return '<select name="'+field.name+'" required><option value="">Выберите…</option>'+ (opts[field.name]||field.options||[]).map(([id,label])=>'<option value="'+e(id)+'"'+(keyOf(id)===keyOf(value)?' selected':'')+'>'+e(label)+'</option>').join('')+'</select>';
  const extra=field.type==='number'?' min="0.01" max="9999999999.99" step="0.01"':field.type==='tel'?' pattern="[+]?[0-9\\x2D\\x20\\x28\\x29]{10,20}" placeholder="+7-900-123-45-67"':'';
  return '<input type="'+field.type+'" name="'+field.name+'" value="'+e(value)+'"'+attributes+extra+'>';
}
function formBody(name, cfg, record, opts, id, editing) {
  return template('entity-form',{heading:editing?'Редактирование':'Добавление',label:e(cfg.label),
    action:'/'+name+'/'+(editing?id+'/edit':'new'),token,
    controls:cfg.fields.map(field=>'<label class="field">'+e(field.label)+(field.optional?' (необязательно)':'')+control(field,record[field.name]??'',opts)+'</label>').join(''),
    cancel:'/'+name});

}
function validate(cfg,data){
 const values={};for(const field of cfg.fields){
  const v=(data.get(field.name)||'').trim();
  if(!v&&!field.optional)throw new Error('FIELD: Заполните поле «'+field.label+'».');
  if(field.max&&v.length>field.max)throw new Error('FIELD: Слишком длинное значение.');
  if(field.type==='number'&&(!Number.isFinite(Number(v))||Number(v)<=0))throw new Error('FIELD: Оклад должен быть положительным.');
  if(field.type==='tel'&&!/^\+?[0-9\- ()]{10,20}$/.test(v))throw new Error('FIELD: Неверный формат телефона.');
  if(field.maxDate&&v>today())throw new Error('FIELD: Дата приёма не может быть в будущем.');
  if(field.ref&&!/^\d+$/.test(v))throw new Error('FIELD: Выберите запись из списка.');
  if(field.options&&!field.options.some(([id])=>id===v))throw new Error('FIELD: Выберите допустимую роль.');
  values[field.name]=v;
 }return values;
}
function send(res,html,status=200){res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'self' 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"});res.end(html);}
function redirect(res,url){res.writeHead(303,{Location:url});res.end();}
async function readForm(req){let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>16000)throw new Error('FIELD: Слишком большой запрос.');}return new URLSearchParams(raw);}
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1'); const segments=url.pathname.split('/').filter(Boolean);const name=segments[0],cfg=Object.hasOwn(entities,name)?entities[name]:null;const msg=url.searchParams.get('ok')?'Изменения сохранены.':'';
 try{
 if(req.method==='GET'&&url.pathname==='/style.css'){
   res.writeHead(200,{'Content-Type':'text/css; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});
   return res.end(styles);
 }
 if(req.method==='GET'&&!name){
   const q=(url.searchParams.get('q')||'').trim().slice(0,100);
   const rawDep=url.searchParams.get('dep')||'';
   const dep=/^\d{1,9}$/.test(rawDep)?rawDep:'';
   const sorts={name:'fio',department:'department NULLS LAST, fio',salary:'salary DESC NULLS LAST, fio'};
   const rawSort=url.searchParams.get('sort')||'name';
   const sort=Object.hasOwn(sorts,rawSort)?rawSort:'name';
   const [data,metrics,deps]=await Promise.all([
      rows("SELECT * FROM search_staff(:'q', NULLIF(:'dep','')::integer) ORDER BY "+sorts[sort],{q,dep}),
      rows(metricsQuery),rows(refQueries.departments)]);
   const html=template('dashboard',{kpis:kpis(metrics[0]),filters:filters(q,dep,sort,deps),
     found:data.length,total:e(metrics[0].employees_total),directory:directoryTable(data)});

   return send(res,page('Обзор','/',html,msg));
 }
 if(req.method==='GET'&&name==='reports'&&segments.length===1){
   const [metrics,deps,positions]=await Promise.all([rows(metricsQuery),rows(departmentQuery),rows(positionQuery)]);
   return send(res,page('Отчёты','/reports',reportBody(metrics[0],deps,positions)));
 }
 if(req.method==='GET'&&name==='reports'&&segments.length===2&&segments[1]==='export'){
   const deps=await rows(departmentQuery);
   const csv=[['Отдел','Сотрудников','Руководителей','Средний оклад','Фонд окладов'],...deps.map(d=>[d.department,d.employees_count,d.managers_count,d.avg_salary,d.payroll])].map(r=>r.map(csvCell).join(';')).join('\r\n');
   res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="department-report.csv"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
   return res.end('\uFEFF'+csv+'\r\n');
 }
 if(!cfg||segments.length>3)return send(res,page('Не найдено','/','<h1>Страница не найдена</h1>'),404);
 const editing=segments[2]==='edit', deleting=segments[2]==='delete', creating=segments[1]==='new'&&segments.length===2;
 const id=segments[1];
 if((editing||deleting)&&!/^\d+$/.test(id))return send(res,page('Ошибка','/'+name,'<h1>Неверный номер записи</h1>'),400);
 if(req.method==='GET'&&segments.length===1){
   const data=await rows('SELECT * FROM '+name+' ORDER BY '+cfg.key), opts=await optionsFor(cfg);
   const html=template('entity-list',{heading:e(cfg.label),create:'/'+name+'/new',count:data.length,
     records:table([...(cfg.key==='id'?['ID']:[]),...cfg.fields.map(f=>f.label),'Действия'],data.map(r=>[
        ...(cfg.key==='id'?[e(r.id)]:[]),...cfg.fields.map(f=>e(format(f,r[f.name],opts))),
        '<div class="actions"><a class="btn light" href="/'+name+'/'+r[cfg.key]+'/edit">Изменить</a><a class="btn danger" href="/'+name+'/'+r[cfg.key]+'/delete">Удалить</a></div>']))});

   return send(res,page(cfg.label,'/'+name,html,msg));
 }
 if(req.method==='GET'&&(creating||editing||deleting)){
   let record={};if(!creating){record=(await rows('SELECT * FROM '+name+' WHERE '+cfg.key+"=:'key'",{key:id}))[0];if(!record)return send(res,page('Не найдено','/'+name,'<h1>Запись не найдена</h1>'),404);}
   if(deleting)return send(res,page('Удаление','/'+name,'<h1>Удаление записи</h1><p class="sub">'+cfg.label+' · ID '+e(id)+'</p><form method="post" class="card form"><input type="hidden" name="_token" value="'+token+'"><p>Вы действительно хотите удалить эту запись?</p><button class="danger">Удалить</button> <a class="btn light" href="/'+name+'">Отмена</a></form>'));
   return send(res,page(creating?'Добавление':'Редактирование','/'+name,formBody(name,cfg,record,await optionsFor(cfg),id,editing)));
 }
 if(req.method==='POST'&&(creating||editing||deleting)){
   const data=await readForm(req);
   if(data.get('_token')!==token)return send(res,page('Ошибка','/'+name,'<h1>Недействительная форма</h1>'),403);
   let record={}; for(const fd of cfg.fields)record[fd.name]=data.get(fd.name)||'';
   try{
    if(deleting){await sql('DELETE FROM '+name+' WHERE '+cfg.key+"=:'key'",{key:id});}
    else{
      const values=validate(cfg,data), fields=cfg.fields.map(x=>x.name);
      const expr=col=>cfg.fields.find(x=>x.name===col).optional?"NULLIF(:'"+col+"','')"+(col==='birth_date'?'::date':''):":'"+col+"'";
      if(creating)await sql('INSERT INTO '+name+' ('+fields.join(',')+') VALUES ('+fields.map(expr).join(',')+')',values);
      else await sql('UPDATE '+name+' SET '+fields.map(col=>col+'='+expr(col)).join(',')+' WHERE '+cfg.key+"=:'key'",{...values,key:id});
    }
    return redirect(res,'/'+name+'?ok=1');
   }catch(err){
    const reason=err.message.startsWith('FIELD: ')?err.message.slice(7):errorText(err);
    return send(res,page('Ошибка','/'+name,deleting?'<h1>Удаление не выполнено</h1><a class="btn light" href="/'+name+'">Вернуться</a>':formBody(name,cfg,record,await optionsFor(cfg),id,editing),reason,true),400);
   }
 }
 return send(res,page('Не найдено','/','<h1>Страница не найдена</h1>'),404);
 }catch(err){console.error(err.message);send(res,page('Ошибка подключения','/','<h1>Не удалось загрузить данные</h1><p>Проверьте, запущен ли PostgreSQL, существует ли база staff и выполнен ли analytics.sql.</p><a class="btn light" href="/">Повторить</a>',errorText(err),true),500);}
});
server.listen(PORT,'127.0.0.1',()=>console.log('Откройте http://127.0.0.1:'+PORT+' (для остановки Ctrl+C)'));
