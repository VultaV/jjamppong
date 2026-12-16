import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {localCap} from './lmb-local-cap.mjs';
import {fromLog,priorities} from './lmb-preset-evidence.mjs';
import {snapshot} from './lmb-qobserve-review.mjs';

const read=name=>readFileSync(new URL('../bench-lmb-flight/crates/'+name,import.meta.url),'utf8');
const original=read('larp-hle/src/settings.rs');
const patched=localCap(original);
function between(s,start,end){
    const a=s.indexOf(start),b=s.indexOf(end,a+start.length);
    assert(a>=0&&b>a,'expected ordered anchors '+start+' ... '+end);
    return s.slice(a,b);
}

test('only accepts the pinned input and emits the same text on repeat',()=>{
    assert.equal(localCap(original),patched);
    for(const bad of [patched,Buffer.from(original),original+'\n',original.replace('o.queued.take()', 'None')])
        assert.throws(()=>localCap(bad));
});

test('the source grade mapping and both startup paths are preserved',()=>{
    const table=read('larp-game/src/settings.rs');
    assert(table.includes('const QUALITY: &[Choice] = &[c("low", 0.0), c("medium", 1.0), c("high", 2.0), c("ultra", 3.0)];'));
    assert.match(table,/untested\("rt_local_shadows".*0x58c, Kind::I32, QUALITY, When::Now\)/);
    const helper=between(patched,'const JJAM_LOCAL_KEY:', '// Whole degrees');
    assert(helper.includes('const JJAM_LOCAL_KEY: &str = "rt_local_shadows"'));
    assert(helper.includes('if requested.unwrap_or(title) == 0.0 { 0.0 } else { title }'));
    assert(helper.includes('Some(v) => Some(v.min(limit))'));
    assert(helper.includes('None if current > limit => Some(limit)'));
    const block=between(patched,'pub unsafe fn applying(', '/// The output this run');
    assert.match(block,/let requested = o\.written\(\);\s+let effective = if o\.def\.key == JJAM_LOCAL_KEY \{\s+let limit = if first \{/);
    assert.match(block,/jjam_local_boot_limit\(was, requested\);\s+JJAM_LOCAL_LIMIT\.store\(cap as i32, Ordering::Relaxed\)/);
    assert.match(block,/jjam_local_value\(was, requested, limit\)\s+\} else \{\s+requested\s+\}\s*;\s+match effective/);
    assert.equal((patched.match(/JJAM_LOCAL_LIMIT\.store/g)||[]).length,1);
    assert.equal((patched.match(/JJAM_LOCAL_LIMIT\.load/g)||[]).length,2);
    assert.equal(block.slice(block.indexOf('match effective {')+'match effective {'.length),
        between(original,'pub unsafe fn applying(', '/// The output this run').split('match o.written() {')[1]);
    assert(block.includes('Jjamppong local RT cap startup title={} requested={} actual={} ceiling={}'));
});

test('F10 defers only the local request and caps explicit changes and resets before manager.set',()=>{
    const block=between(patched,'pub unsafe fn asking(', '/// The calling thread');
    assert.match(block,/if !s\.applied && o\.def\.key == JJAM_LOCAL_KEY && o\.queued\.is_some\(\) \{\s+local_waiting = true;\s+continue;\s+\}\s+let Some\(pick\) = o\.queued\.take\(\)/);
    assert.match(block,/let Some\(v\) = pick\.map\(\|i\| o\.def\.choices\[i\]\.value\)\.or\(o\.title\)\s+\{\s+let v = if o\.def\.key == JJAM_LOCAL_KEY/);
    assert.match(block,/let applied = v\.min\(limit\);[\s\S]*?Jjamppong local RT cap F10[\s\S]*?applied\s+\} else \{\s+v\s+\};\s+\/\/ SAFETY: our copy, BLOCK_SIZE bytes\.\s+unsafe \{ put\(block, o\.def\.target, v\) \}/);
    assert(block.includes('QUEUED.store(local_waiting, Ordering::Release);'));
    assert(!block.includes('QUEUED.store(false,'));
});

test('reversing the six edits restores every byte, including the 23-field probe',()=>{
    let clean=patched;
    for(const [start,end,old] of [
        ['\n// This A/B build limits','\n// Whole degrees',''],
        ['        let requested = o.written();','\n            None => {','        match o.written() {'],
        ['    let mut local_waiting = false;', '    for o in &mut s.opts {',''],
        ['        // Keep an early F10','        let Some(pick) = o.queued.take()',''],
        ['            let v = if o.def.key == JJAM_LOCAL_KEY','            // SAFETY: our copy, BLOCK_SIZE bytes.','']
    ])clean=clean.replace(between(clean,start,end),()=>old);
    clean=clean.replace('QUEUED.store(local_waiting,','QUEUED.store(false,');
    assert.equal(clean.length,original.length);
    assert(clean===original);
});

test('existing QA log parsers accept the actual capped override and ignore separate cap messages',()=>{
    const known=Object.fromEntries(priorities.slice(0,4).map((k,i)=>{
        const [prior,value]=[['low','high'],['low','low'],['off','on'],['on','on']][i];
        return [k,{prior,value}];
    }));
    const fields=Object.entries(known).map(([key,{prior,value}])=>key+' '+value+" (the title's "+prior+")");
    const summary="settings       the title's first settings apply: ours put in: resolution 3840x2160 (the title's 3840x2160), "+fields.join(', ')+', draw_scale 115%';
    const lines=priorities.map(key=>{
        const {prior,value}=known[key]??(key==='water_reflection_ssr'?{prior:'on',value:'on'}:
            key==='directional_screen_space_shadow_quality'?{prior:'2',value:'2'}:{prior:'high',value:'high'});
        const n=v=>({low:0,high:2,on:1,off:0,'2':2})[v];
        return 'Jjamppong first quality '+key+' initial='+n(prior)+' actual='+n(value)+' override='+Object.hasOwn(known,key)+
            ' initial_name='+prior+' actual_name='+value;
    });
    const text=['Jjamppong local RT cap startup title=low requested=high actual=low ceiling=low',...lines,summary,
        'Jjamppong local RT cap F10 requested=high actual=low ceiling=low'].join('\r\n');
    const applied=fromLog(text);
    assert.deepEqual(applied.rt_local_shadows,{prior:'low',value:'low'});
    const rows=snapshot(text,applied);
    assert.equal(rows.length,23);
    assert.equal(rows.find(x=>x.key==='rt_local_shadows').after.number,0);
    assert.throws(()=>snapshot(text,{...applied,rt_local_shadows:{prior:'low',value:'high'}}));
});
