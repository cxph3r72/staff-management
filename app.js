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
    for (const [k,v] of Object.entries(params)) args.push('-v',k+'='+String(v??''));
    const child=spawn(PSQL,args,{windowsHide:true,env:{...process.env,PGCLIENTENCODING:'UTF8',PGCONNECT_TIMEOUT:'5'},stdio:['pipe','pipe','pipe']});
    let out='',err='';
    child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
    child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>err+=d);
    child.on('error',reject);child.stdin.on('error',()=>{});
    child.on('close',code=>code===0?resolve(out.trim()):reject(new Error(err||'Ошибка подключения')));
    child.stdin.end(statement+';\n');
  });
}
async function rows(query,params={}) {
  return JSON.parse(await sql("SELECT COALESCE(json_agg(t), '[]'::json) FROM ("+query+") t",params));
}
const join = `SELECT e.id, concat_ws(' ',e.last_name,e.first_name,e.middle_name) AS fio,
  d.name AS department,p.title AS position,p.salary,dm.hired_on,dm.role
  FROM employees e LEFT JOIN department_members dm ON e.id=dm.employee_id
  LEFT JOIN departments d ON d.id=dm.department_id LEFT JOIN positions p ON p.id=dm.position_id
  ORDER BY d.name NULLS LAST,e.last_name`;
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
  if(/42P01/.test(s)) return 'В базе staff нет нужной таблицы. Проверьте схему public в DBeaver.';
  return 'Не удалось выполнить операцию. Проверьте подключение к PostgreSQL и введённые данные.';
}
const css=`
*{box-sizing:border-box}body{margin:0;background:#f4f6fa;color:#19283b;font-family:Segoe UI,Arial,sans-serif;font-size:15px}
header{background:#16334d;color:white;padding:23px 4%;display:flex;align-items:center;justify-content:space-between;gap:18px}header strong{font-size:21px}
header small{color:#c9d7e3}nav{background:white;border-bottom:1px solid #dfe6ed;display:flex;gap:8px;flex-wrap:wrap;padding:13px 4%}
nav a{padding:10px 15px;border-radius:6px;color:#42566e;text-decoration:none;font-weight:600}nav a.active{background:#e5edf8;color:#234c84}
main{max-width:1450px;margin:auto;padding:34px 4%}h1{font-size:29px;margin:0 0 7px}p.sub{color:#65758a;margin:0 0 23px}.top{display:flex;justify-content:space-between;align-items:center;gap:15px;flex-wrap:wrap}
.card{background:white;border:1px solid #dfe6ed;border-radius:12px;padding:22px;box-shadow:0 3px 12px #172a4010}.tablebox{overflow:auto;padding:0}
table{width:100%;border-collapse:collapse;text-align:left}th,td{padding:14px 15px;border-bottom:1px solid #e8edf2;white-space:nowrap}th{background:#edf2f7;font-size:13px;color:#41566d}tr:last-child td{border-bottom:0}tbody tr:hover{background:#f8fafc}
.btn,button{display:inline-block;background:#285d9c;color:white;border:0;border-radius:7px;padding:10px 16px;font:inherit;font-weight:600;text-decoration:none;cursor:pointer}.light{background:#e9eff6;color:#285d9c}.danger{background:#fff1f1;color:#ab3030}.actions{display:flex;gap:8px}.actions form{margin:0}.actions .btn,.actions button{font-size:13px;padding:7px 10px}
.form{max-width:720px}.field{display:flex;flex-direction:column;gap:7px;margin:0 0 18px;font-weight:600}input,select{width:100%;font:inherit;padding:12px;border:1px solid #cbd6e1;background:white;border-radius:7px;color:#19283b}
.form footer{display:flex;gap:12px;margin-top:22px}.notice{padding:14px 18px;background:#e8f5eb;color:#16603c;border-radius:8px;margin-bottom:20px}.error{background:#ffe9e9;color:#9e2727}.empty{padding:22px;color:#65758a}.count{color:#65758a;margin:0 0 14px}.pill{font-size:13px;background:#e6f4f6;color:#176a73;border-radius:20px;padding:5px 10px}
@media(max-width:700px){header{display:block}main{padding:22px 4%}header small{display:block;margin-top:8px}nav a{padding:8px 10px}}
`;
function page(title,active,body,message='',bad=false) {
  return '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+e(title)+' — Учёт сотрудников</title><style>'+css+'</style></head><body><header><strong>Учёт сотрудников</strong><small>PostgreSQL · staff</small></header><nav>'+
    [['/','Главная'],...Object.entries(entities).map(([k,v])=>['/'+k,v.label])].map(([href,label])=>'<a href="'+href+'" class="'+(active===href?'active':'')+'">'+label+'</a>').join('')+
    '</nav><main>'+(message?'<div class="notice '+(bad?'error':'')+'" role="alert">'+e(message)+'</div>':'')+body+'</main></body></html>';
}
function table(headers, data) {
  return '<div class="card tablebox"><table><thead><tr>'+headers.map(h=>'<th>'+e(h)+'</th>').join('')+'</tr></thead><tbody>'+data.map(row=>'<tr>'+row.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')+'</tbody></table>'+(data.length?'':'<div class="empty">Нет записей</div>')+'</div>';
}
const rub = x=>x==null?'—':Number(x).toLocaleString('ru-RU',{maximumFractionDigits:2})+' ₽';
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
  return '<h1>'+(editing?'Редактирование':'Добавление')+'</h1><p class="sub">'+cfg.label+'</p><form method="post" class="card form" action="/'+name+'/'+(editing?id+'/edit':'new')+'"><input type="hidden" name="_token" value="'+token+'">'+
    cfg.fields.map(field=>'<label class="field">'+e(field.label)+(field.optional?' (необязательно)':'')+control(field,record[field.name]??'',opts)+'</label>').join('')+
    '<footer><button>Сохранить</button><a class="btn light" href="/'+name+'">Отмена</a></footer></form>';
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
function send(res,html,status=200){res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"});res.end(html);}
function redirect(res,url){res.writeHead(303,{Location:url});res.end();}
async function readForm(req){let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>16000)throw new Error('FIELD: Слишком большой запрос.');}return new URLSearchParams(raw);}
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1'); const segments=url.pathname.split('/').filter(Boolean);const name=segments[0],cfg=entities[name];const msg=url.searchParams.get('ok')?'Изменения сохранены.':'';
 try{
 if(req.method==='GET'&&!name){
   const data=await rows(join);
   return send(res,page('Главная','/','<h1>Список сотрудников</h1><p class="sub">Отделы, должности, оклады и роли</p><p class="count">Всего сотрудников: '+data.length+'</p>'+table(['ФИО','Отдел','Должность','Оклад','Дата приёма','Роль'],data.map(r=>[e(r.fio),e(r.department||'Не назначен'),e(r.position||'—'),e(rub(r.salary)),e(r.hired_on||'—'),e(r.role||'—')]))));
 }
 if(!cfg||segments.length>3)return send(res,page('Не найдено','/','<h1>Страница не найдена</h1>'),404);
 const editing=segments[2]==='edit', deleting=segments[2]==='delete', creating=segments[1]==='new'&&segments.length===2;
 const id=segments[1];
 if((editing||deleting)&&!/^\d+$/.test(id))return send(res,page('Ошибка','/'+name,'<h1>Неверный номер записи</h1>'),400);
 if(req.method==='GET'&&segments.length===1){
   const data=await rows('SELECT * FROM '+name+' ORDER BY '+cfg.key), opts=await optionsFor(cfg);
   const html='<div class="top"><div><h1>'+cfg.label+'</h1><p class="sub">'+name+'</p></div><a class="btn" href="/'+name+'/new">+ Добавить запись</a></div><p class="count">Записей: '+data.length+'</p>'+
   table([...(cfg.key==='id'?['ID']:[]),...cfg.fields.map(f=>f.label),'Действия'],data.map(r=>[...(cfg.key==='id'?[e(r.id)]:[]),...cfg.fields.map(f=>e(format(f,r[f.name],opts))),'<div class="actions"><a class="btn light" href="/'+name+'/'+r[cfg.key]+'/edit">Изменить</a><a class="btn danger" href="/'+name+'/'+r[cfg.key]+'/delete">Удалить</a></div>']));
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
 }catch(err){console.error(err.message);send(res,page('Ошибка подключения','/','<h1>Не удалось загрузить данные</h1><p>Проверьте, запущен ли PostgreSQL и существует ли база staff.</p><a class="btn light" href="/">Повторить</a>',errorText(err),true),500);}
});
server.listen(PORT,'127.0.0.1',()=>console.log('Откройте http://127.0.0.1:'+PORT+' (для остановки Ctrl+C)'));
