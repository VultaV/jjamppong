// Local renderer experiment. Pass a single, unmodified trial-93 source file as a Buffer.
// Returns a new buffer without changing the caller's source snapshot or active package.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex');
const after={
 'list/thin.rs':'f606071f5c5e94518c98129d3532ad7284ef235eb8fc7a20521870a615c85951',
 'rt.rs':'1127cb9f99b008368b0d1d0e1675efccdc25931d9b9c946a91fc65c311168ae6',
 'pipeline.rs':'617fa2e875b05bd05a9c82be7a170ccbbc690e54b8f6120469d60bcb83d40b27'
};
const pins={
 'list/thin.rs':'ebe6006b0b5fb26cd73abc96e25aa5207a3d82df5ad73f4cff6f97d90820b91b',
 'rt.rs':'e021b5ddc3e7222cf02f2559109499041f0c41e1c18ec23d1f22570383b0d582',
 'pipeline.rs':'f601633822dbc9cbee51803c8d23f4bbf7b21dc47885134a52601ea6568ae513'
};
const rtEdits=[
 ['mod first85 {', `pub(crate) fn startup95() -> bool {
    first85::open95(crate::queue::presented())
}

mod first85 {
    pub(super) fn open95(frame: u64) -> bool {
        window95(frame, FIRST.load(Acquire))
    }
    fn window95(frame: u64, first: u64) -> bool {
        frame > 0 && frame < 4096 && (first == 0 || (first != CLOSED && frame.saturating_sub(first) < 2))
    }
    #[test]
    fn defer95_window_has_a_finite_start_and_end() {
        assert!(!window95(0, 0));
        assert!(window95(987, 0));
        assert!(window95(988, 987));
        assert!(!window95(989, 987));
        assert!(!window95(2000, CLOSED));
        assert!(!window95(4096, 0));
    }`]
];
const pipelineEdits=[
 ['pub(crate) fn is_skipped(this: This) -> bool {', `// Trial 95. The four first consumer PSOs observed across the startup logs.
fn first_reader95(stage: &str, hash: &str) -> bool {
    stage == "compute" && matches!(hash,
        "caf96a3229145fa6" | "36f04a4ed0ad1d9b" | "6d7fe7745ab9c6d8" | "02737aba304c298a")
}

pub(crate) fn reader95(this: This) -> bool {
    // SAFETY: called only on a live retained PSO. Ignore nulls and foreign tables.
    if this.is_null() || !crate::rt::startup95() || unsafe { (*this).table() } != FUNCTIONS.0.as_ptr() {
        return false;
    }
    let p = pipeline(this);
    !p.builder && p.shaders.iter().any(|s| first_reader95(s.stage, &s.hash))
}

#[test]
fn defer95_does_not_select_graphics_or_unrelated_compute() {
    assert!(first_reader95("compute", "caf96a3229145fa6"));
    assert!(!first_reader95("pixel", "caf96a3229145fa6"));
    assert!(!first_reader95("compute", "caf96a3229145fa7"));
}

pub(crate) fn is_skipped(this: This) -> bool {`]
];
const thinEdits=[
 ['pub(super) struct Front {', 'pub(super) struct Front {\n    reader95: bool,\n    held95: bool,'],
 ['    fn leave(&mut self) {',`    fn leave(&mut self) {
        self.reader95 = false;
        self.release95("abandon");`],
 ['        self.retain(pipeline);', '        self.retain(pipeline);\n        self.reader95 = crate::pipeline::reader95(pipeline);'],
 ['        self.words.push(op | (args.len() as u64) << 16);',`        if op == Plain::SET_PIPELINE as u64 {
            self.reader95 = crate::pipeline::reader95(args[0] as This);
        } else if self.reader95 && !self.held95 && (op == Plain::DISPATCH as u64
            || op == Plain::DISPATCH_X as u64 || op == Plain::EXECUTE_INDIRECT as u64)
        {
            self.held95 = crate::rt::startup95();
        }
        self.words.push(op | (args.len() as u64) << 16);`],
 ['    fn hand_over(&mut self) {', `    fn release95(&mut self, reason: &str) -> bool {
        if !std::mem::take(&mut self.held95) { return false; }
        tracing::info!("JJAM95 release={} words={} frame={}", reason, self.words.len(), crate::queue::presented());
        true
    }

    fn hand_over(&mut self) {
        // The current words and retained references stay together in the front.
        // Never put a translator to sleep. Bound memory even on unusually large lists.
        if self.held95 {
            if self.words.len() < 16384 { return; }
            self.release95("limit");
        }`],
 ['    let front = front(this);\n    front.hand_over();', '    let front = front(this);\n    front.release95("external");\n    front.hand_over();'],
 ['        front.close();\n        front.submitted = true;', '        front.close();\n        if front.release95("submit") { front.hand_over(); }\n        front.submitted = true;'],
 ['/// Streams\' memory to use again.',`#[test]
fn defer95_close_preserves_suffix_and_reset_discards_it() {
    let mut f = Front::default();
    f.begin(0, std::ptr::null());
    f.held95 = true;
    f.reader95 = true;
    f.put(Plain::DISPATCH as u64, &[1, 2, 3]);
    let n = f.words.len();
    f.hand_over();
    f.close();
    assert_eq!(f.words.len(), n + 1);
    assert_eq!(commands(&f.words).last().unwrap().0, CLOSE);
    f.leave();
    assert!(f.words.is_empty() && !f.held95 && !f.reader95);
}

#[test]
fn defer95_release_is_once_only() {
    let mut f = Front::default();
    f.held95 = true;
    assert!(f.release95("submit"));
    assert!(!f.release95("submit"));
}

/// Streams' memory to use again.`],
];

function transform(name,text){
 assert(Object.hasOwn(pins,name));
 const edits=name==='list/thin.rs'?thinEdits:name==='pipeline.rs'?pipelineEdits:rtEdits;
 let out=text;
 for(const [a,b] of edits){
   assert.equal(out.split(a).length,2,a);
   out=out.replace(a,()=>b);
 }
 let restored=out;
 for(const [a,b] of edits.toReversed()){
   assert.equal(restored.split(b).length,2,b);
   restored=restored.replace(b,()=>a);
 }
 assert.equal(restored,text);
 return out;
}

export function change95(name,source){
 assert(Object.hasOwn(pins,name)&&Buffer.isBuffer(source));
 assert.equal(sha(source),pins[name],'need the exact trial 93 input');
 const text=source.toString(),nl=text.includes('\r\n')?'\r\n':'\n';
 const bytes=Buffer.from(transform(name,text.replaceAll('\r\n','\n')).replaceAll('\n',nl));
 assert.equal(sha(bytes),after[name]);
 return bytes;
}
