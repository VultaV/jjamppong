import assert from 'node:assert/strict';
const records={
 native:{pages:25560,exe:'53CF645C681E5E9CDA4112300293004DA4C6ED55B97BA37DCA97DBA333E0DC94',tree:'1d8c511c26737f9177273468dab66a796c8f31b11f3050d3e007ad27e2999739',pin:'964F48D22F4FB0DAD640CA4B7B22B991AABBE848F016251ACD58ED7DF2392225'},
 native2:{pages:32768,exe:'BF0B5C6DCCCDB4B03DB0CB88FE4E937D9C4087618D0B1F1A8B7C91D4D4C00A10',tree:'07ff181706308c4f1cea766c00fa0a4f6b5125a4b9cbd856cafc10143debf407',pin:'F1BB955BB573BA1155F1ED93C8910B132AFC6664955A4D06D886EF66FDF57028'}
};
export function nativeBuild(mode){
 assert(['native','native2'].includes(mode));
 return Object.freeze({...records[mode],mode,play:'play-'+mode,bench:'bench-'+mode,reports:'reports/'+mode});
}
