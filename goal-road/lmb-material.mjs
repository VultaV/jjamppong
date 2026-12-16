// Source-only material classification. No file I/O, DXC invocation or deployment.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const digest=s=>createHash('sha256').update(s).digest('hex');
const sites={
 // SHA-256 of the UTF-8 original, line of the five-bit input, first declaration,
 // input id, unmasked operand, output id. dbdb's conditional second site stays intact.
 '002e93a6cc2aa355':['deeaa1911ed771cedf4bbec7a76e98575ae7387683f3b791b87b83456b272fb4',226,239,'_702','_630','_773'],
 '96ccb14ef981fd85':['93701b1474ccc83bcf36edb51e6eaa15041262b7e8265a1085a61d7f227e29a7',215,256,'_682','_681','_819'],
 '0e64f14fae060d04':['27699d7e98ff5402998579873bfacc4ce0dc4bb46a3fcbaf91211ef9dcb96e6e',240,252,'_751','_673','_825'],
 'dbdbf36298727135':['a6f43736e1436427f3f04cbcfa7aecbac90f007f7a77366427c0eab9f08907d2',290,303,'_822','_739','_894'],
 'b0f711280e298008':['00ede9ee991d4109d1edd7eeb00340f405db0abd789352c9e9344ef5ce45cedc',293,294,'_570','_569','_631']
};
export const materialKeys=Object.freeze(Object.keys(sites));
// Independently present in f0c91b4d2578f5bf.compute.hlsl, MAT_FLAGS.
export const materialFlags=Object.freeze([
 0,1,4,2,64,16,128,8,4096,512,16384,32768,98304,5,32769,98305,
 3,4097,12,44,10,1058,1570,576,32832,33280,135168,135184,262144,8224,0,0
]);
const tableName='jjam_material_flags';
const table='static const uint '+tableName+'[32] = {\n'+[0,8,16,24]
 .map(i=>'    '+materialFlags.slice(i,i+8).map(v=>v+'u').join(', ')).join(',\n')+'\n};\n';

// Accept only this pure tree. Every line is consumed, including the assignments
// carrying the result back through the nested temporaries. Both variants of
// the dead fallback are side-effect free. No evaluation of HLSL or JS text.
function decode(lines,id,out){
 let pos=0;
 const next=()=>lines[pos++].trim();
 const expect=s=>assert.equal(next(),s,'unexpected material expression at offset '+pos);
 const take=re=>{
   const m=re.exec(next());
   assert(m,'unexpected material syntax at offset '+pos);
   return m[1];
 };
 const stack=[],names=new Set([id]);
 for(let depth=0;depth<26;depth++){
   const dst=take(/^uint (_\d+);$/);
   assert(!names.has(dst));names.add(dst);
   const index=Number(take(new RegExp('^if \\((\\d+)u != '+id+'\\)$')));
   assert(index<32&&!stack.some(item=>item.index===index));
   expect('{');
   stack.push({dst,index});
 }
 assert.equal(stack[0].dst,out);
 const a=take(new RegExp('^bool (_\\d+) = 24u != '+id+';$'));
 const b=take(new RegExp('^bool (_\\d+) = 25u != '+id+';$'));
 const c=take(new RegExp('^bool (_\\d+) = '+a+' && '+b+';$'));
 assert.equal(new Set([...names,a,b,c]).size,names.size+3);
 const tail=next(),dead=tail.match(/ : (asuint\(_\d+\)|_\d+)\) : 135168u\)/)?.[1];
 assert(dead);
 const both='('+a+' && ('+b+' && (';
 const t26=both+'26u != '+id+')))',t27=both+'27u == '+id+')))';
 assert.equal(tail,stack.at(-1).dst+' = '+c+' ? ('+t26+' ? ('+c+' ? ('+t27+' ? 135184u : 0u) : '+dead+
   ') : 135168u) : ('+a+' ? 33280u : 32832u);');
 for(let i=stack.length-1;i>=0;i--){
   const frame=stack[i];
   if(i<stack.length-1)expect(frame.dst+' = '+stack[i+1].dst+';');
   expect('}');expect('else');expect('{');
   frame.value=Number(take(new RegExp('^'+frame.dst+' = (\\d+)u;$')));
   expect('}');
 }
 assert.equal(pos,lines.length);
 const values=Array.from({length:32},(_,x)=>{
   const hit=stack.find(item=>item.index===x);
   if(hit)return hit.value;
   const p=x!==24,q=x!==25,r=p&&q;
   if(!r)return p?33280:32832;
   if(!(p&&q&&x!==26))return 135168;
   assert(r,'unreachable fallback became live');
   return p&&q&&x===27?135184:0;
 });
 assert.deepEqual(values,materialFlags);
 return values;
}

export function proveMaterial(srcString,shaderKey){
 assert.equal(typeof srcString,'string');
 assert(materialKeys.includes(shaderKey),'unsupported shader');
 const [pin,maskLine,first,id,operand,out]=sites[shaderKey];
 const last=first+236;
 const lines=srcString.split('\n');
 assert.equal(lines[maskLine-1].trim(),'uint '+id+' = 31u & '+operand+';','unbounded material id');
 const pre=lines.slice(maskLine,first-1);
 assert(pre.every(line=>!line.includes(id)),'material id touched before lookup');
 const body=lines.slice(first-1,last);
 const values=decode(body,id,out);
 assert(!srcString.includes(tableName));
 assert.equal(digest(srcString),pin,'unexpected shader source');
 const indent=body[0].match(/^ */)[0];
 const prefix=lines.slice(0,first-1).join('\n')+'\n',suffix='\n'+lines.slice(last).join('\n');
 const lookup=indent+'uint '+out+' = '+tableName+'['+id+'];';
 const transformed=table+prefix+lookup+suffix;
 assert.equal(transformed.slice(table.length).replace(lookup,body.join('\n')),srcString);
 return {key:shaderKey,maskLine,first,last,id,out,values,sourceSHA256:pin,bodySHA256:digest(body.join('\n')),
   transformedSHA256:digest(transformed),transformed};
}

export function transform(srcString,shaderKey){
 return proveMaterial(srcString,shaderKey).transformed;
}

// Both snippets declare the output. Declare the masked uint input and a
// zero-valued rescue variable outside the original tree for standalone DXC.
export function probeParts(srcString,shaderKey){
 const {id:input,out:output,first,last,transformed}=proveMaterial(srcString,shaderKey);
 const before=srcString.split('\n').slice(first-1,last).join('\n');
 const after=transformed.slice(table.length).split('\n')[first-1];
 const [,symbol]=before.match(/ : (?:asuint\()?(_\d+)\)?\) : 135168u\)/);
 const dead=before.includes('asuint('+symbol+')')?'float '+symbol+' = 0.0f;':'uint '+symbol+' = 0u;';
 return {before:dead+'\n'+before,after,input,output,table};
}
