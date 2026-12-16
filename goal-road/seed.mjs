// Offline AMD 11 cone -> Road comparison inputs. Never launch, stop or modify a game.
import fs from 'node:fs';
import {diagnostics,nativeModes} from './native-modes.mjs';
import path from 'node:path';
import childProcess from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const pins = Object.freeze({
  inventory: 'b753755bdb88b0bbc24d34a51aaf41479adfe4bea8af81ac18b52832a7d7c19c',
  manifest: '1709d6169724f92416be3e3e746459c45b6b93d60a9347bc705d6491d622b7a9',
});
const title = '7952987A';
const ini = title + '/settings.ini';
const xml = title + '/storage/settings/settings.xml';
const slots = ['SARC0000', 'SARC0001', 'SARC0015', 'SettingsProfileSettings'];
import {modes} from './trials.mjs';
import {verifyTrial} from '../goal-amd11/launch.mjs';
import {checkRecording,pilotRuntime,separateArm} from './lmb-storage.mjs';
import {reflectionRecords,afterIni} from './lmb-reflection43.mjs';
import {quality44Records,quality44Ini} from './lmb-quality44.mjs';
export {modes};
const sha = data => createHash('sha256').update(data).digest('hex');
const digestOK = d => typeof d === 'string' && /^[0-9a-f]{64}$/.test(d);
const text = bytes => new TextDecoder('utf-8', { fatal: true }).decode(bytes);
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
class Refusal extends Error {}
function requireOK(value, message = 'Invalid or incomplete seed') {
  if (!value) throw new Refusal(message);
}

// Require positive evidence that the process listing succeeded. No shell or PATH lookup.
export function stopped() {
  const result = childProcess.spawnSync('C:\\Windows\\System32\\tasklist.exe', ['/FO', 'CSV', '/NH'], {
    windowsHide: true, shell: false, timeout: 15000, maxBuffer: 8 << 20, encoding: 'latin1',
  });
  const failure = 'Cannot confirm game process state';
  requireOK(!result.error && result.status === 0 && !result.signal &&
    !result.stderr?.trim() && result.stdout?.trim(), failure);
  const processes = result.stdout.trim().split(/\r?\n/).map(line => {
    const row = /^"([^"]+)","(\d+)","[^"]*","\d+","[^"]*"$/.exec(line);
    requireOK(row, failure);
    return row[1].toLowerCase();
  });
  requireOK(processes.includes('tasklist.exe') && processes.includes('node.exe'), failure);
  requireOK(!processes.some(name => /^(?:jjamppong|larp|vodka|game_scarlett_master|gta(?:vi|6))(?:[-_. ].*)?\.exe$/i.test(name)),
    'A game process is active');
}

// All relative names are generated locally or come from the pinned inventory.
// Check every path component, including existing parents of the supplied root.
function inspect(file, directory) {
  const stat = fs.lstatSync(file, { bigint: true });
  requireOK(!stat.isSymbolicLink() && (directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1n),
    'Linked or unexpected filesystem object');
  requireOK(path.relative(file, fs.realpathSync.native(file)) === '', 'Redirected path');
  return stat;
}
function local(base, relative, file = false) {
  const parts = relative.split('/');
  for (const [i, part] of parts.entries()) {
    requireOK(/^[A-Za-z0-9_~-][A-Za-z0-9_.~-]*$/.test(part) && !part.endsWith('.'), 'Invalid path');
    base = path.join(base, part);
    inspect(base, !file || i < parts.length - 1);
  }
  return base;
}
function directory(root, name, fresh = false) {
  inspect(root, true);
  const file = path.join(root, name);
  if (fresh || !fs.existsSync(file)) fs.mkdirSync(file);
  return local(root, name);
}
function stamp(s) {
  return [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs, s.nlink].join(':');
}
function read(base, relative, maxBytes = 1 << 20) {
  const file = local(base, relative, true);
  const before = inspect(file, false);
  requireOK(before.size > 0n && before.size <= BigInt(maxBytes), 'Invalid record size');
  const fd = fs.openSync(file, 'r');
  try {
    const same = () => stamp(fs.fstatSync(fd, { bigint: true })) === stamp(before);
    requireOK(same(), 'File replaced during inspection');
    const bytes = fs.readFileSync(fd);
    requireOK(bytes.length === Number(before.size) && same() && stamp(inspect(file, false)) === stamp(before),
      'File changed during inspection');
    return { relative, bytes, hash: sha(bytes), stamp: stamp(before), modified: Number(before.mtimeNs) / 1e9 };
  } finally { fs.closeSync(fd); }
}
function writeNew(folder, name, bytes, modified) {
  inspect(folder, true);
  const fd = fs.openSync(path.join(folder, name), 'wx');
  try {
    fs.writeFileSync(fd, bytes);
    if (modified !== undefined) fs.futimesSync(fd, modified, modified);
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
}
function exact(folder, names) {
  requireOK(equal(fs.readdirSync(folder).sort(), [...names].sort()), 'Unexpected, duplicate or missing records');
}

// save-v322.csv fixes the account/title path and allowed container names, not current progress.
function schema(root, trusted) {
  const csv = read(root, 'reports/4k30/save-v322.csv');
  const pkg = read(root, 'play-amd3/files.json');
  requireOK(csv.hash === trusted.inventory && pkg.hash === trusted.manifest, 'AMD 3 inventory or manifest changed');
  const iniHash = JSON.parse(text(pkg.bytes))['data\\7952987A\\settings.ini']?.toLowerCase();
  requireOK(digestOK(iniHash), 'Missing pinned settings');
  const entries = text(csv.bytes).trim().split(/\r?\n/);
  requireOK(entries.shift() === '"Path","Size","Modified","SHA256"' && entries.length === 15);
  const paths = entries.map(line => {
    const match = /^"data\\([^"]+)","\d+","[^"]+","[a-fA-F0-9]{64}"$/.exec(line);
    requireOK(match);
    return match[1].replaceAll('\\', '/');
  });
  requireOK(new Set(paths).size === paths.length && paths.includes(xml));
  const groups = new Map();
  let prefix;
  for (const rel of paths.filter(p => p !== xml)) {
    const m = /^(7952987A\/saves\/[a-fA-F0-9]{16}\/[a-fA-F0-9]{8}-(?:[a-fA-F0-9]{4}-){3}[a-fA-F0-9]{12})\/(\w+)(~[a-f0-9]{16})\/(v[1-9]\d*)\/(0|1|blobs|manifest)$/.exec(rel);
    requireOK(m && slots.includes(m[2]));
    const [, parent, slot, suffix, version, leaf] = m;
    prefix ??= parent;
    const g = groups.get(slot) ?? { folder: slot + suffix, version, leaves: [] };
    requireOK(prefix === parent && slot + suffix === g.folder && version === g.version);
    g.leaves.push(leaf);
    groups.set(slot, g);
  }
  requireOK(groups.size === slots.length);
  return { prefix, groups, iniHash };
}

// XGameSave layout.rs uses four length-prefixed UTF-8 fields for these two-blob slots.
function verifyManifest(bytes, slot) {
  let offset = 0;
  for (let i = 0; i < 4; i++) {
    requireOK(offset + 4 <= bytes.length, 'Truncated slot manifest');
    const count = bytes.readUInt32LE(offset);
    offset += 4;
    requireOK(offset + count <= bytes.length && (count || i === 1), 'Invalid slot manifest');
    const field = text(bytes.subarray(offset, offset + count));
    if (!i) requireOK(field === slot, 'Mismatched save slot');
    offset += count;
  }
  requireOK(offset === bytes.length, 'Unexpected slot manifest fields');
}

function snapshot(data, layout, strict) {
  const records = [];
  const versions = {};
  const take = (name, limit) => {
    const record = read(data, name, limit);
    records.push(record);
    return record;
  };
  requireOK(take(ini).hash === layout.iniHash, 'AMD 3 settings differ from manifest');
  const settings = text(take(xml).bytes).trim();
  requireOK(/^(?:<\?xml[^?]*\?>\s*)?<rage__fwSystemSettingsCollection>[\s\S]+<\/rage__fwSystemSettingsCollection>$/.test(settings),
    'Invalid game settings');
  const parent = local(data, layout.prefix);
  const names = fs.readdirSync(parent);
  requireOK(names.every(n => !/^SARC\d/i.test(n) || slots.includes(n.split('~')[0])),
    'Unexpected story slot in the selected profile');
  for (const slot of slots) {
    const group = layout.groups.get(slot);
    const matches = names.filter(n => n.split('~')[0].toLowerCase() === slot.toLowerCase());
    requireOK(matches.length === 1 && matches[0] === group.folder, 'Ambiguous or missing save slot');
    const folder = local(parent, group.folder);
    const versionsHere = fs.readdirSync(folder);
    const version = versionsHere[0];
    requireOK(versionsHere.length === 1 && /^v[1-9]\d{0,19}$/.test(version) &&
      BigInt(version.slice(1)) <= 0xffffffffffffffffn &&
      BigInt(version.slice(1)) >= BigInt(group.version.slice(1)), 'Ambiguous, older or incomplete save version');
    const base = [layout.prefix, group.folder, version].join('/');
    const files = ['0', '1', 'manifest'];
    if (group.leaves.includes('blobs') || group.version !== version) files.push('blobs');
    exact(local(folder, version), files);
    for (const file of files) {
      const { bytes } = take(base + '/' + file, file === '0' ? 256 << 20 : 1 << 20);
      if (file === 'manifest') verifyManifest(bytes, slot);
      if (file === 'blobs') requireOK(bytes.length === 4 && bytes.readUInt32LE() === 2, 'Wrong blob count');
      if (file === '1') requireOK(bytes.length === 296, 'Invalid paired record');
    }
    versions[slot] = version;
  }
  if (strict) verifyRecordTree(data,records);
  const digest = sha(JSON.stringify(records.map(r => [r.relative, r.hash])));
  return { records, summary: { digest, slots: versions } };
}

function verifyRecordTree(data,records) {
  const expected = new Map();
  for (const { relative } of records) {
    let folder = data;
    for (const part of relative.split('/')) {
      if (!expected.has(folder)) expected.set(folder, new Set());
      expected.get(folder).add(part);
      folder = path.join(folder, part);
    }
  }
  for (const [folder, names] of expected) exact(folder, names);
}
function copyData(base, records) {
  const data = directory(base, 'data', true);
  for (const { relative, bytes, modified } of records) {
    const parts = relative.split('/');
    const name = parts.pop();
    let parent = data;
    for (const part of parts) parent = directory(parent, part);
    writeNew(parent, name, bytes, modified);
  }
  return data;
}

// A store accepts explicit inventory pins so tests can use a wholly synthetic package.
// The CLI and validateSeed always use the pinned production inventory above.
export class SeedStore {
  constructor(root, trusted = pins) {
    requireOK(typeof root === 'string' && path.isAbsolute(root) && path.resolve(root) === root &&
      (process.platform !== 'win32' || /^[A-Za-z]:\\/.test(root)), 'Expected an absolute local root');
    let current = path.parse(root).root;
    for (const part of root.slice(current.length).split(path.sep)) {
      requireOK(part && !/[:\0]|[ .]$/.test(part), 'Invalid root component');
      current = path.join(current, part);
      inspect(current, true);
    }
    this.target = local(root, 'play-road');
    this.root = root;
    this.trusted = trusted;
  }

  // Freeze the last closed Road session, before launching either comparison.
  // Exclude all account records and non-story containers.
  freezeRoad(create=false) {
    const initial='9dc1907b88c9f0cfffb4719ba5a4195920652970264c8f5ffdc44f21804fe12c';
    const run='logs/2026-12-15T04-05-27-648Z-4k30-road';
    const base='tests/'+initial.slice(0,20)+'/road';
    const receipt=JSON.parse(text(read(this.target,base+'/started.json').bytes));
    requireOK(receipt.run===run.split('/').join(path.sep)&&receipt.mode==='road'&&
      receipt.snapshotSha256===initial,'Unexpected source receipt');
    const log=text(read(this.target,run+'/play.log.err',128<<20).bytes);
    requireOK(log.includes('title: suspending (window closed)')&&log.includes('title: ending'),'Missing shutdown');
    const layout=schema(this.root,this.trusted);
    const source=()=>snapshot(local(this.target,base+'/data'),layout,false);
    stopped();
    const original=source();
    const {digest,slots}=original.summary;
    requireOK(slots.SARC0015==='v453'&&slots.SARC0000==='v5'&&slots.SARC0001==='v5'&&slots.SettingsProfileSettings==='v6','Source version changed');
    const confirm=()=>{
      stopped();
      const again=source();
      requireOK(equal(again.summary,original.summary)&&
        again.records.every((e,i)=>e.stamp===original.records[i].stamp),'Changing Road save');
    };
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,1200);
    confirm();
    const seeds=local(this.target,'seeds'), tests=local(this.target,'tests');
    if(create){
      for(const dir of [path.join(seeds,digest),path.join(tests,digest.slice(0,20))])
        requireOK(!fs.lstatSync(dir,{throwIfNoEntry:false}),'Snapshot already exists');
      const seed=directory(seeds,digest,true);
      const test=directory(tests,digest.slice(0,20),true);
      for(const dest of [seed,directory(test,'road60',true),directory(test,'taau',true)]){
        stopped();
        requireOK(equal(snapshot(copyData(dest,original.records),layout,true).summary,original.summary),'Copy mismatch');
      }
      confirm();
      writeNew(seed,'seed.json',JSON.stringify(original.summary)+'\n');
    }
    return {digest,slots,files:original.records.length,source:run,
      hashes:original.records.map(({relative,hash})=>[relative.split('/').slice(-3).join('/').replace(/~[0-9a-f]+/,'').replace(/^[0-9A-Fa-f-]+\//,''),hash])};
  }

  // Build a paired 60 FPS test from the immutable pre-run seed. Neither
  // source nor destination is the running session's data directory.
  paired60(digest, create = false, mode = 'road60') {
    requireOK(digestOK(digest) && ['road60','taau'].includes(mode),'Invalid paired profile');
    if(create) requireOK(digest === '9dc1907b88c9f0cfffb4719ba5a4195920652970264c8f5ffdc44f21804fe12c'&&mode==='road60','Unexpected baseline');
    const layout = schema(this.root, this.trusted);
    const seed = local(this.target, 'seeds/' + digest);
    exact(seed, ['data','seed.json']);
    const source = snapshot(local(seed, 'data'), layout, true);
    requireOK(source.summary.digest === digest &&
      equal(JSON.parse(text(read(seed, 'seed.json').bytes)), source.summary), 'Baseline changed');
    const parent = local(this.target, 'tests/' + digest.slice(0,20));
    const work = create ? directory(parent, mode, true) : local(parent, mode);
    if (create) copyData(work, source.records);
    const data = local(work, 'data');
    requireOK(equal(snapshot(data, layout, true).summary, source.summary), 'Paired input changed');
    return {work, data, slots:source.summary.slots};
  }

  // Work only with the immutable v453 reference and the unused, matching copy.
  // Neither contains account records. The INI derivative has its own digest.
  // New VRAM trials have their own executable directory, data, cache and start marker.
  // Re-read the verified unused native comparison, never a live or latest player save.
  vramTrial(arm, create=false) {
    requireOK(['control','rt','texture','card','copies'].includes(arm),'Unknown native VRAM trial');
    const ref=this.diagnostic('native2-repeat');
    const pin='fdd633facdd57094710228591834480a2569480b3ef889665785db4f40fca0b9';
    requireOK(ref.iniSha256===pin&&ref.derived==='34fa6dd2df90bbc83b17afc6b94a87ad8814fd55eedadfef103e08002e5b8a7b');
    const layout={...schema(this.root,this.trusted),iniHash:pin};
    const source=snapshot(ref.data,layout,true);
    requireOK(source.summary.digest===ref.derived&&source.summary.slots.SARC0015==='v453');
    const parent=local(this.root,'play-vram2/tests');
    const work=create?directory(parent,arm,true):local(parent,arm);
    const data=create?copyData(work,source.records):local(work,'data');
    const result=snapshot(data,layout,true);
    requireOK(result.summary.digest===ref.derived&&equal(result.summary.slots,ref.slots),'VRAM input mismatch');
    requireOK(snapshot(ref.data,layout,true).summary.digest===ref.derived,'Native source changed');
    return {...ref,mode:'vram2-'+arm,work,data};
  }

  // Carry the local profile exactly as the user left it, only after a clean
  // exit of the matching session. Ignore temp files. No edits to any slot.
  waterTrial(create=false,arm='control',lab=false) {
    requireOK(typeof lab==='boolean'&&(!lab||arm!=='control'),'Unknown pilot profile');
    requireOK(arm==='control'||/^pad-[1-9][0-9]?$/.test(arm),'Unknown water trial');
    stopped();
    const id='2026-12-15T12-36-49-240Z-4k30-vram2-control';
    const start=JSON.parse(text(read(this.root,'play-vram2/tests/control/started.json').bytes));
    const end=JSON.parse(text(read(this.root,'play-vram2/logs/'+id+'/exit.json').bytes));
    requireOK(start.run===path.join('logs',id)&&start.mode==='vram2-control'&&end.code===0&&end.signal===null,
      'Water experiment requires a normally closed VRAM2 control');
    const original=local(this.root,'play-vram2/tests/control/data');
    const layout={...schema(this.root,this.trusted),iniHash:'fdd633facdd57094710228591834480a2569480b3ef889665785db4f40fca0b9'};
    const take=(base,strict,iniHash=layout.iniHash)=>{
      const result=snapshot(base,{...layout,iniHash},false);
      const parent=local(base,layout.prefix);
      const profiles=fs.readdirSync(parent).filter(n=>/^Player~[a-f0-9]{16}$/.test(n));
      requireOK(profiles.length===1,'Missing local PLAYER record');
      const folder=layout.prefix+'/'+profiles[0];
      const versions=fs.readdirSync(local(base,folder));
      requireOK(versions.length===1&&/^v[1-9]\d{0,19}$/.test(versions[0]));
      const sub=folder+'/'+versions[0],names=['0','1','blobs','manifest'];
      exact(local(base,sub),names);
      for(const n of names){
        const r=read(base,sub+'/'+n);
        if(n==='manifest')verifyManifest(r.bytes,'Player');
        if(n==='1')requireOK(r.bytes.length===296);
        if(n==='blobs')requireOK(r.bytes.length===4&&r.bytes.readUInt32LE()===2);
        result.records.push(r);
      }
      if(strict)verifyRecordTree(base,result.records);
      result.summary.fullDigest=sha(JSON.stringify(result.records.map(r=>[r.relative,r.hash])));
      return result;
    };
    const old=take(original,false);
    const reflection=lab&&['pad-43','pad-45','pad-46','pad-47','pad-49'].includes(arm);
    const quality=lab&&arm==='pad-44';
    const desired=quality?quality44Records(old):reflection?reflectionRecords(old):old;
    const parent=lab&&separateArm(arm)?checkRecording(path.join(pilotRuntime(arm),'tests')):
      local(this.root,lab?'play-lmb/tests':'play-water/tests');
    const work=create?directory(parent,arm,true):local(parent,arm);
    const data=create?copyData(work,desired.records):local(work,'data');
    requireOK(equal(desired.summary,take(data,true,quality?quality44Ini:reflection?afterIni:layout.iniHash).summary)&&equal(old.summary,take(original,false).summary),
      'Water profile copy or source changed');
    stopped();
    return {work,data,...desired.summary};
  }

  // Quality uses the original picture scale. Require that only the native
  // picture-scale line differs from the paired 4K input.
  vramQualityTrial(arm, create=false) {
    requireOK(['control','rt','texture','card','copies'].includes(arm),'Unknown FSR VRAM trial');
    const digest='c8e5b03b2452caf7c343af0f434c64b2b25dbd19fc176833af815bd0d25c09b9';
    const ref=this.paired60(digest,false,'taau');
    const layout=schema(this.root,this.trusted);
    const source=snapshot(ref.data,layout,true);
    requireOK(source.summary.digest===digest&&source.summary.slots.SARC0015==='v453');
    const native=this.diagnostic('native2-repeat');
    const dataIni=source.records.find(r=>r.relative===ini);
    const pin=sha(diagnosticIni(dataIni.bytes,'timing'));
    const useNative=sha(diagnosticIni(dataIni.bytes,'taau'));
    requireOK(native.iniSha256===useNative&&native.derived==='34fa6dd2df90bbc83b17afc6b94a87ad8814fd55eedadfef103e08002e5b8a7b');
    requireOK(sha(JSON.stringify(source.records.map(r=>[r.relative,r===dataIni?useNative:r.hash])))===native.derived);
    const parent=local(this.root,'play-vram-fsr/tests');
    const work=create?directory(parent,arm,true):local(parent,arm);
    const data=create?copyData(work,source.records):local(work,'data');
    requireOK(equal(snapshot(data,layout,true).summary,source.summary),'Quality input changed');
    requireOK(snapshot(ref.data,layout,true).summary.digest===digest,'Quality source changed');
    return {work,data,digest,mode:'vram-fsr-'+arm,derived:digest,iniSha256:pin,slots:ref.slots};
  }

  diagnostic(mode, create=false) {
    requireOK(diagnostics.includes(mode),'Unknown diagnostic profile');
    const digest='c8e5b03b2452caf7c343af0f434c64b2b25dbd19fc176833af815bd0d25c09b9';
    const base=this.paired60(digest,false,'taau');
    const layout=schema(this.root,this.trusted);
    const original=snapshot(base.data,layout,true);
    requireOK(original.summary.digest===digest,'Reference mismatch');
    const dataIni=original.records.find(r=>r.relative===ini);
    dataIni.bytes=diagnosticIni(dataIni.bytes,mode.startsWith('atlas-')?'timing':nativeModes.includes(mode)?'taau':mode);
    const pin=sha(dataIni.bytes);
    const expected=sha(JSON.stringify(original.records.map(r=>[r.relative, r===dataIni?pin:r.hash])));
    let work=this.root;
    for(const part of ['play-off','tests',digest.slice(0,20),mode])
      work=create?directory(work,part,part===mode):local(work,part);
    const data=create?copyData(work,original.records):local(work,'data');
    const copied=snapshot(data,{...layout,iniHash:pin},true);
    requireOK(copied.summary.digest===expected&&equal(copied.summary.slots,base.slots),'Diagnostic copy changed');
    requireOK(snapshot(base.data,layout,true).summary.digest===digest,'Reference changed');
    return {work,data,digest,mode,derived:expected,iniSha256:pin,slots:base.slots};
  }

  prepare() {
    stopped();
    const expected='43040b13dcdcfc813921e8f9104e2d0ddf7f220741be241f17f8b9167febe0d1';
    const runDir='play-amd11/logs/2026-12-15T02-35-15-885Z-4k30-cone';
    const request=JSON.parse(text(read(this.root,runDir+'/request.json').bytes));
    requireOK(request.snapshotSha256===expected,'Incorrect source trial');
    verifyTrial(local(this.root,runDir),request);
    const source = () => snapshot(local(this.root,'play-amd11/tests/'+expected.slice(0,20)+'/cone/data'),schema(this.root,this.trusted),false);
    const first = source();
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1200);
    stopped();
    const second = source();
    const unchanged = s => equal(s.summary, first.summary) &&
      s.records.every((record, i) => record.stamp === first.records[i].stamp);
    requireOK(unchanged(second), 'Source changed between checks');
    const { digest } = first.summary;
    stopped();
    const seeds = directory(this.target, 'seeds');
    const tests = directory(this.target, 'tests');
    // Leave room for the title's own temporary save filenames on legacy Win32 paths.
    // The immutable seed, verification and receipts always use the full hash.
    for (const [base, key] of [[seeds,digest],[tests,digest.slice(0,20)]]) {
      requireOK(!fs.lstatSync(path.join(base, key), { throwIfNoEntry: false }), 'Seed already exists');
    }
    const seed = directory(seeds, digest, true);
    const run = directory(tests, digest.slice(0,20), true);
    const layout = schema(this.root, this.trusted);
    for (const destination of [seed, ...modes.map(mode => directory(run, mode, true))]) {
      stopped();
      const copied = copyData(destination, first.records);
      requireOK(equal(snapshot(copied, layout, true).summary, first.summary), 'Copy verification failed');
    }
    stopped();
    requireOK(unchanged(source()), 'Source changed while copying');
    stopped();
    // A partial preparation has no commit marker. Never repair or overwrite it automatically.
    writeNew(seed, 'seed.json', JSON.stringify(first.summary) + '\n');
    return this.check(digest);
  }

  check(digest, mode) {
    const seeds = local(this.target, 'seeds');
    if (digest === undefined) {
      const names = fs.readdirSync(seeds);
      requireOK(names.length === 1, 'Specify one seed digest');
      [digest] = names;
    }
    requireOK(digestOK(digest) && (mode === undefined || modes.includes(mode)), 'Invalid digest or mode');
    const layout = schema(this.root, this.trusted);
    const seed = local(seeds, digest);
    exact(seed, ['data', 'seed.json']);
    const receipt = JSON.parse(text(read(seed, 'seed.json').bytes));
    const { summary } = snapshot(local(seed, 'data'), layout, true);
    requireOK(summary.digest === digest && equal(summary, receipt), 'Seed digest mismatch');
    for (const side of mode ? [mode] : modes) {
      const data = local(this.target, 'tests/' + digest.slice(0,20) + '/' + side + '/data');
      requireOK(equal(snapshot(data, layout, true).summary, summary), 'Test copy changed');
    }
    return summary;
  }

  dataForLaunch(digest, mode) {
    requireOK(digestOK(digest) && modes.includes(mode), 'Invalid digest or mode');
    this.check(digest, mode);
    const trial = local(this.target, 'tests/' + digest.slice(0,20) + '/' + mode);
    exact(trial, ['data']);
    return local(trial, 'data');
  }
}

export function diagnosticIni(bytes,mode) {
  requireOK(sha(bytes)==='6e2dc5c9f8963f434ad60c9fbef823543efc8b2d1e013f3563f7d1526baa0b02','Unverified baseline');
  const s=bytes.toString('latin1');
  const single=(key,value,section)=>{
    const line=key+' = '+value;
    const entries=[...s.matchAll(new RegExp('^'+key+'[ \\t]*=.*$','gmi'))];
    requireOK(entries.length===1&&entries[0][0]===line&&
      s.slice(0,entries[0].index).split(/\r?\n/).filter(l=>l.startsWith('[')).at(-1)==='['+section+']','Ambiguous INI');
    return line;
  };
  const scale=single('scaling_mode','default','picture');
  const localShadow=single('rt_local_shadows','high','untested');
  single('rt_directional_shadows','high','untested');
  single('rt_lod_light_shadows','on','untested');
  single('rt_dynamic_shadows','on','untested');
  if(mode==='taau')return Buffer.from(s.replace(scale,'scaling_mode = 1/1'),'latin1');
  if(mode==='local-low')return Buffer.from(s.replace(localShadow,'rt_local_shadows = low'),'latin1');
  requireOK(mode==='timing','Unknown diagnostic');
  return Buffer.from(bytes);
}

export function validateSeed(root, digest, mode) {
  requireOK(digestOK(digest) && modes.includes(mode), 'Invalid digest or mode');
  try {
    return new SeedStore(root).dataForLaunch(digest, mode);
  } catch (error) {
    if (error instanceof Refusal) throw error;
    throw new Refusal('Unable to validate local seed files');
  }
}

if (import.meta.main) {
  try {
    requireOK(process.platform === 'win32', 'Windows is required');
    const [action, ...args] = process.argv.slice(2);
    requireOK((action === 'prepare' && !args.length) || (action === 'check' && args.length <= 2),
      'Usage: node seed.mjs prepare | check [digest ['+modes.join('|')+']]');
    const store = new SeedStore(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
    const summary = action === 'prepare' ? store.prepare() : store.check(...args);
    console.log(JSON.stringify(summary));
  } catch (error) {
    console.error(error instanceof Refusal ? error.message : 'Seed operation stopped. Check local files and permissions.');
    process.exitCode = 1;
  }
}
