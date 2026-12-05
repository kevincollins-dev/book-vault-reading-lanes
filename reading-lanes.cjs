// Shared by the browser projection and the Apps Script transaction handler.
var ReadingLanes = (function () {
  'use strict';
  var DAY = 86400000;
  var modes = ['planned', 'conditional', 'tentative', 'optional', 'deferred'];
  function expect(test, message) { if (!test) throw Error(message); }
  function copy(value) { return JSON.parse(JSON.stringify(value)); }
  function key(value) { return String(value || '').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]/gu,''); }
  function authorKey(name) { var k = key(name); return k === 'victoriaschwab' ? 'veschwab' : k; }
  function text(value, max, label) {
    expect(typeof value === 'string' && value.trim() && value.length <= max, 'Enter a valid '+label+'.');
    return value.trim();
  }
  function id(value) { expect(typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value), 'Invalid plan ID.'); return value; }
  function day(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return null;
    var t = Date.parse(value+'T00:00:00Z');
    return Number.isFinite(t) && new Date(t).toISOString().slice(0,10) === value ? t / DAY : null;
  }
  function date(n) { return !Number.isFinite(n)||n < -719162||n > 2932896 ? '' : new Date(n*DAY).toISOString().slice(0,10); }
  function boundary(value) {
    if (!value) return '';
    var s = String(value); if (/^\d{4}$/.test(s)) s += '-01-01';
    expect(day(s) !== null && s >= '1900-01-01' && s < '9999-01-01', 'Enter a valid date or four-digit year.');
    return s;
  }
  function catalog(books) {
    var ids = new Map(), titles = new Map();
    books.forEach(function(b) { ids.set(b.id,b); var k=key(b.title); if(!titles.has(k))titles.set(k,[]); titles.get(k).push(b); });
    return {ids:ids,titles:titles};
  }
  function names(book) { return Array.isArray(book.authors) && book.authors.length ? book.authors : [book.author || '']; }
  function matches(ref, index) {
    return (index.titles.get(key(ref.title)) || []).filter(function(b) { return names(b).some(function(a){return authorKey(a)===authorKey(ref.author);}); });
  }
  function resolve(ref, index) {
    if (ref.bookId) return index.ids.get(ref.bookId) || null;
    var found=matches(ref,index); return found.length===1 ? found[0] : null;
  }
  function finished(ref,index) {
    if(ref.bookId) { var b=index.ids.get(ref.bookId); return !!b && b.status==='finished'; }
    return matches(ref,index).some(function(b){return b.status==='finished';});
  }
  function work(ref) { return key(ref.title)+'|'+authorKey(ref.author); }
  function ref(title,author,bookId) { return {title:title,author:author,bookId:bookId || ''}; }
  function bookRef(b) { return ref(b.title,names(b)[0],b.id); }
  function entry(eid, type, title, refs, extra) {
    return Object.assign({id:eid,type:type,title:title,refs:refs,mode:'planned'},extra||{});
  }
  function bind(plan,books) {
    var index=catalog(books);
    plan.lanes.forEach(function(l){l.entries.forEach(function(e){e.refs.concat(e.requires||[]).forEach(function(r){
      if(!r.bookId){var b=resolve(r,index); if(b)r.bookId=b.id;}
    });});}); return plan;
  }
  function lane(plan,lid) { var l=plan.lanes.find(function(x){return x.id===lid;});expect(l,'This lane no longer exists.');return l; }
  function locate(plan,eid) { for(var l of plan.lanes){var i=l.entries.findIndex(function(e){return e.id===eid;});if(i>=0)return {lane:l,entry:l.entries[i],index:i};}return null; }
  function slot(plan,eid) { var s=locate(plan,eid);expect(s,'This plan entry no longer exists.');return s; }
  function place(list,value,before) { var i=before ? list.findIndex(function(x){return x.id===before;}) : list.length;expect(i>=0,'The chosen position no longer exists.');list.splice(i,0,value); }
  function cleanRef(v, index) {
    expect(v && typeof v==='object','Supply a title and author or a library ID.');
    if(v.bookId){var b=index.ids.get(v.bookId);expect(b,'That book is missing from your library.');return bookRef(b);}
    return ref(text(v.title,1000,'book title'),text(v.author,250,'author'));
  }
  function setOptions(e,c,index) {
    if('mode' in c){expect(modes.indexOf(c.mode)>=0,'Choose a valid planning status.');e.mode=c.mode;}
    ['after','by'].forEach(function(k){if(k in c){var v=boundary(c[k]);if(v)e[k]=v;else delete e[k];}});
    expect(!e.after||!e.by||e.after<=e.by,'The earliest start falls after the finish-by date.');
    if('alternative' in c){
      if(c.alternative==null)delete e.alternative;
      else{var from=boundary(c.alternative.from),to=boundary(c.alternative.to);expect(from&&to&&from<=to,'Choose both dates in the alternative window.');e.alternative={from:from,to:to};}
    }
    if('note' in c){expect(typeof c.note==='string'&&c.note.length<=500,'Use a note of at most 500 characters.');e.note=c.note.trim();}
    if('requires' in c){expect(Array.isArray(c.requires)&&c.requires.length<=200,'Use up to 200 prerequisite books.');e.requires=c.requires.map(function(r){return cleanRef(r,index);});}
    if('conditionalSeries' in c){expect(e.type==='series'&&typeof c.conditionalSeries==='boolean','Choose a series continuation rule.');if(c.conditionalSeries)e.through=1;else delete e.through;}
  }
  function owners(plan,index) {
    var ids=new Map(),works=new Map();
    plan.lanes.forEach(function(l){l.entries.forEach(function(e){e.refs.forEach(function(r){
      var b=resolve(r,index),k=work(r),prior=works.get(k)||(b&&ids.get(b.id));
      expect(!prior,'This book is already planned'+(prior?' in '+prior.name:'')+'. Move its existing entry first.');
      works.set(k,l);if(b)ids.set(b.id,l);
    });});});
  }
  function reduce(plan,commands,books,stamp) {
    expect(Array.isArray(commands)&&commands.length>=1&&commands.length<=50,'Use 1–50 lane actions at a time.');
    var p=copy(plan),index=catalog(books);
    commands.forEach(function(c){
      expect(c&&typeof c==='object','Invalid lane action.');
      var extras=['mode','after','by','note','requires','conditionalSeries','alternative'];
      var fields={create_lane:['id','name','before'],rename_lane:['lane','name'],move_lane:['lane','before'],remove_lane:['lane'],warnings:['enabled'],
        add_book:['lane','id','bookId','before','tracker'].concat(extras),add_installment:['lane','id','volume','before','tracker'].concat(extras),
        add_series:['lane','id','title','volumes','tracker','before'].concat(extras),move:['entry','lane','before'],remove:['entry'],set:['entry'].concat(extras),continue:['entry'],link:['entry','volume','bookId']};
      expect(Object.prototype.hasOwnProperty.call(fields,c.op),'Unsupported reading lane action.');
      expect(Object.keys(c).every(function(k){return k==='op'||fields[c.op].indexOf(k)>=0;}),'Unsupported field in reading lane action '+c.op+'.');
      var l,e,s,dest,b;
      switch(c.op){
        case 'create_lane':
          id(c.id);expect(!p.lanes.some(function(x){return x.id===c.id;}) && p.lanes.length<16,'Use a unique ID and at most 16 lanes.');
          place(p.lanes,{id:c.id,name:text(c.name,64,'lane name'),entries:[]},c.before);break;
        case 'rename_lane': lane(p,c.lane).name=text(c.name,64,'lane name');break;
        case 'move_lane':
          l=lane(p,c.lane);if(c.before===l.id)break;p.lanes.splice(p.lanes.indexOf(l),1);place(p.lanes,l,c.before);break;
        case 'remove_lane':
          l=lane(p,c.lane);p.lanes.splice(p.lanes.indexOf(l),1);break;
        case 'warnings': expect(typeof c.enabled==='boolean','Choose on or off.');p.warnings=c.enabled;break;
        case 'add_book': case 'add_installment': case 'add_series':
          l=lane(p,c.lane);id(c.id);expect(!locate(p,c.id),'This entry ID is already in use.');
          if(c.op==='add_book'){b=index.ids.get(c.bookId);expect(b,'Choose an existing library book.');e=entry(c.id,'book',b.title,[bookRef(b)]);}
          else if(c.op==='add_installment'){var r=cleanRef(c.volume,index);e=entry(c.id,'book',r.title,[r]);}
          else {expect(Array.isArray(c.volumes)&&c.volumes.length>=1&&c.volumes.length<=200,'Supply 1–200 ordered main-series volumes.');e=entry(c.id,'series',text(c.title,220,'series name'),c.volumes.map(function(v){return cleanRef(v,index);}));if(c.tracker)e.tracker=id(c.tracker);}
          setOptions(e,c,index);place(l.entries,e,c.before);break;
        case 'move':
          s=slot(p,c.entry);dest=lane(p,c.lane);
          if(c.before===s.entry.id&&dest===s.lane)break;
          s.lane.entries.splice(s.index,1);place(dest.entries,s.entry,c.before);break;
        case 'remove': s=slot(p,c.entry);s.lane.entries.splice(s.index,1);break;
        case 'set': setOptions(slot(p,c.entry).entry,c,index);break;
        case 'continue':
          e=slot(p,c.entry).entry;expect(e.type==='series'&&e.through!=null,'This series is already fully planned.');
          expect(e.refs.slice(0,e.through).every(function(r){return finished(r,index);}), 'Finish the committed installments first.');
          var unfinished=e.refs.findIndex(function(r){return !finished(r,index);});e.through=unfinished<0?e.refs.length:Math.min(e.refs.length,unfinished+1);break;
        case 'link':
          e=slot(p,c.entry).entry;b=index.ids.get(c.bookId);expect(b,'Choose an existing library book.');
          expect(Number.isInteger(c.volume)&&c.volume>=0&&c.volume<e.refs.length,'Choose a valid installment.');
          e.refs[c.volume]=bookRef(b);if(e.type==='book')e.title=b.title;break;
        default: throw Error('Unsupported reading lane action.');
      }
    });
    bind(p,books);owners(p,index);
    function activeCount(l){if(!l)return 0;var count=0;l.entries.forEach(function(e){e.refs.forEach(function(r){var b=resolve(r,index);if(b&&b.status==='reading')count++;});});return count;}
    p.lanes.forEach(function(l){var count=activeCount(l);expect(count<=1||count<=activeCount(plan.lanes.find(function(x){return x.id===l.id;})),'This lane already has a currently reading book. Move it first.');});

    expect(p.lanes.reduce(function(n,l){return n+l.entries.length;},0)<=1000 && JSON.stringify(p).length<=420000,'The reading plan is full.');
    p.stamp=stamp;return validate(p);
  }
  function validate(p){
    expect(p&&p.version===1&&typeof p.warnings==='boolean'&&Array.isArray(p.lanes)&&p.lanes.length<=16,'Invalid or unsupported Reading Lanes backup.');
    text(p.stamp,512,'plan revision');expect(JSON.stringify(p).length<=420000,'The reading plan is too large.');
    var lanes=new Set(),entries=new Set(),books=new Set(),works=new Set(),count=0;
    function validRef(r){
      expect(r&&typeof r==='object','Invalid book reference.');text(r.title,1000,'book title');if(!r.bookId||r.author)text(r.author,250,'author');
      expect(r.bookId==null||typeof r.bookId==='string'&&r.bookId.length<=100,'Invalid library ID.');
      if(r.coauthors!=null){expect(Array.isArray(r.coauthors)&&r.coauthors.length<=20,'Invalid coauthors.');r.coauthors.forEach(function(a){text(a,250,'author');});}
    }
    p.lanes.forEach(function(l){
      id(l.id);text(l.name,64,'lane name');expect(!lanes.has(l.id)&&Array.isArray(l.entries),'Invalid or duplicate lane.');lanes.add(l.id);
      count+=l.entries.length;expect(count<=1000,'The reading plan is full.');
      l.entries.forEach(function(e){
        id(e.id);expect(!entries.has(e.id)&&modes.indexOf(e.mode)>=0,'Invalid or duplicate plan entry.');entries.add(e.id);text(e.title,1000,'entry title');
        expect(Array.isArray(e.refs)&&(e.type==='book'&&e.refs.length===1||e.type==='series'&&e.refs.length>=1&&e.refs.length<=200),'Invalid series or book reference list.');
        e.refs.forEach(function(r){validRef(r);expect(!works.has(work(r))&&(!r.bookId||!books.has(r.bookId)),'Duplicate planned book.');works.add(work(r));if(r.bookId)books.add(r.bookId);});
        if(e.requires!=null){expect(Array.isArray(e.requires)&&e.requires.length<=200,'Invalid prerequisite list.');e.requires.forEach(validRef);}
        ['after','by'].forEach(function(k){if(e[k])expect(boundary(e[k])===e[k],'Invalid plan date.');});
        expect(!e.after||!e.by||e.after<=e.by,'The earliest start falls after the finish-by date.');
        if(e.alternative)expect(day(e.alternative.from)!=null&&day(e.alternative.to)!=null&&e.alternative.from<=e.alternative.to,'Invalid alternative window.');
        if(e.through!=null)expect(e.type==='series'&&Number.isInteger(e.through)&&e.through>=1&&e.through<=e.refs.length,'Invalid continuation setting.');
        if(e.note!=null)expect(typeof e.note==='string'&&e.note.length<=500,'Invalid plan note.');
        if(e.tracker)id(e.tracker);
      });
    });
    return p;
  }
  function unionDays(intervals) {
    var end=-Infinity,total=0;intervals.slice().sort(function(a,b){return a[0]-b[0];}).forEach(function(s){total+=Math.max(0,s[1]-Math.max(s[0],end+1)+1);end=Math.max(end,s[1]);});return total;
  }
  function paces(plan,index,today) {
    var all=[],sum=0,rawTotal=0,seen=new Set(),rates=new Map();
    plan.lanes.forEach(function(l){var spans=[],pages=0;
      l.entries.forEach(function(e){e.refs.forEach(function(r){
        var b=resolve(r,index);if(!b||seen.has(b.id)||b.format==='audiobook'||b.status==='tbr')return;
        var start=day(b.startDate),end=b.status==='finished'?day(b.endDate):day(today);
        var n=Number(b.status==='finished'?b.pages:b.currentPage);
        if(start==null||end==null||end<start||end>day(today)||n<=0||!Number.isFinite(n)||(start===end&&b.status==='reading'))return;
        seen.add(b.id);pages+=n;spans.push([start,end]);all.push([start,end]);
      });});
      var days=unionDays(spans),rate=days?pages/days:null;rates.set(l.id,{rate:rate,samples:spans.length,days:days});rawTotal+=rate||0;sum+=pages;
    });
    var pooled=all.length?sum/unionDays(all):0,factor=rawTotal?Math.min(1,pooled/rawTotal):1;
    rates.forEach(function(v){if(v.rate)v.rate*=factor;});return rates;
  }
  function pagesLeft(b) {
    if(!b||b.format==='audiobook'||!(Number(b.pages)>0))return null;
    if(b.status==='reading'&&(b.currentPage==null||b.currentPage===''))return null;
    return b.status==='reading'?Math.max(0,Number(b.pages)-Number(b.currentPage)):Number(b.pages);
  }
  function forecast(plan,books,today) {
    var now=day(today);expect(now!=null,'A valid planning date is required.');
    var index=catalog(books),rates=paces(plan,index,today);
    return plan.lanes.map(function(l){
      var pace=rates.get(l.id),current=[],items=[],units=[],anticipated=new Set();
      l.entries.forEach(function(e){
        var vs=e.refs.map(function(r,i){var b=resolve(r,index);return {ref:r,i:i,book:b,status:b?b.status:(r.bookId?'unlinked':matches(r,index).length>1?'ambiguous':'missing'),start:'',finish:''};});
        var first=vs.find(function(v){return v.status!=='finished';}),item={e:e,volumes:vs,first:first,done:!first,reason:'',start:'',finish:'',warning:false};
        item.title=e.type==='book'&&vs[0].book?vs[0].book.title:e.title;items.push(item);vs.forEach(function(v){if(v.status==='reading')current.push({item:item,v:v});});
      });
      var cursor=now;
      current.forEach(function(x){var v=x.v,n=pagesLeft(v.book);
        v.start=v.book.startDate||'';var scheduled=day(v.start);v.finish=n!=null&&pace.rate?date(scheduled!=null&&scheduled>now?scheduled+Math.max(0,Math.ceil(n/pace.rate)-1):now+Math.ceil(n/pace.rate)):'';
        if(v.finish)cursor=cursor==null?null:Math.max(cursor,day(v.finish)+1);else cursor=null;
        anticipated.add(work(v.ref));});
      if(current.length>1)cursor=null;
      var availableAfterCurrent=cursor;
      items.forEach(function(item){
        var e=item.e,first=item.first;
        if(!first)return;
        var requisite=(e.requires||[]).filter(function(r){return !finished(r,index);});
        var prior=requisite.find(function(r){return !anticipated.has(work(r));});
        item.prerequisite=requisite.length?requisite[0].title:'';
        item.alternative=!!(e.alternative&&today>=e.alternative.from&&today<=e.alternative.to);
        item.deferred=!!(e.after&&today<e.after)||e.mode==='deferred';
        item.expired=!!(e.by&&today>e.by);
        item.reason=prior?'Finish '+prior.title+' first':item.expired?'Finish-by date has passed':e.mode==='deferred'&&!e.after?'Deferred without a date':e.mode!=='planned'&&e.mode!=='deferred'?e.mode:'';
        if(e.through!=null&&first.i>=e.through)item.reason='Choose whether to continue';
        var possible=cursor==null?null:Math.max(cursor,day(e.after)||cursor), n=pagesLeft(first.book);
        var daysNeeded=pace.rate&&n!=null?Math.max(0,Math.ceil(n/pace.rate)-1):null;
        item.choiceFinish=possible!=null&&daysNeeded!=null?date(possible+daysNeeded):'';
        item.alternativeFinish=availableAfterCurrent!=null&&daysNeeded!=null?date(availableAfterCurrent+daysNeeded):'';
        if(item.reason&&plan.warnings&&item.choiceFinish)item.warning=date(possible).slice(0,4)!==item.choiceFinish.slice(0,4);
        if(item.reason)return;
        item.start=first.status==='reading'?first.start:date(possible);
        for(var v of item.volumes){
          if(v.status==='finished')continue;
          if(e.through!=null&&v.i>=e.through)break;
          if(v.status==='reading'){item.finish=v.finish;continue;}
          units.push({item:item,v:v});
          n=pagesLeft(v.book);v.start=date(possible);
          v.finish=possible!=null&&n!=null&&pace.rate?date(possible+Math.max(0,Math.ceil(n/pace.rate)-1)):'';
          possible=v.finish?day(v.finish)+1:null;item.finish=v.finish;cursor=possible;
          anticipated.add(work(v.ref));
        }
        item.warning=plan.warnings&&item.volumes.some(function(v){return v.status!=='finished'&&v.start&&v.finish&&v.start.slice(0,4)!==v.finish.slice(0,4);});
      });
      return {lane:l,pace:pace,current:current,items:items,next:units[0]||null,available:current.length?current.every(function(x){return x.v.finish;})&&current.length===1?date(day(current[0].v.finish)+1):'':today};
    });
  }
  function guard(plan,books,lid,eid,vi,today,alternative) {
    var l=lane(plan,lid),s=slot(plan,eid),index=catalog(books);expect(s.lane===l,'This book moved to another lane.');
    var e=s.entry,r=e.refs[vi],b=r&&resolve(r,index);expect(b&&b.status==='tbr','Link or add this book to TBR first.');
    expect(!l.entries.some(function(item){return item.refs.some(function(x){var other=resolve(x,index);return other&&other.status==='reading';});}),'Finish or move the current book first.');
    var alt=alternative&&e.alternative&&today>=e.alternative.from&&today<=e.alternative.to;
    expect(!alternative||alt,'The alternative reading window has closed.');
    expect(alt||!e.after||today>=e.after,'Deferred until '+e.after+'.');
    expect(alt||e.mode!=='deferred'||(e.after&&today>=e.after),'Choose a date or move this deferred book back into the queue.');
    expect(!(e.requires||[]).some(function(x){return !finished(x,index);})&&e.refs.slice(0,vi).every(function(x){return finished(x,index);}), 'Finish the prerequisite books first.');
    expect(e.through==null||vi<e.through,'Choose to continue the series first.');
    if(e.by||alt){var end=alt?e.alternative.to:e.by;var f=forecast(plan,books,today).find(function(x){return x.lane.id===lid;});var item=f.items.find(function(x){return x.e.id===eid;});
      expect(today<=end&&item.alternativeFinish&&item.alternativeFinish<=end,'Finishing by '+end+' is unverified. Change the date condition to start anyway.');}
    return b;
  }
  return {validate:validate,key:key,bind:bind,copy:copy,catalog:catalog,resolve:resolve,matches:matches,work:work,slot:slot,lane:lane,reduce:reduce,forecast:forecast,guard:guard,day:day,date:date,boundary:boundary,pagesLeft:pagesLeft,modes:modes,bookRef:bookRef};
})();

module.exports = ReadingLanes;
