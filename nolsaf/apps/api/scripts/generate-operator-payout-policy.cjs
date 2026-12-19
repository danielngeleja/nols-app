const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, "../../..");
const ts = require(path.join(root, 'node_modules/typescript'));
const source = fs.readFileSync(path.join(root, 'apps/web/components/tourOperatorDisbursementPolicyContent.tsx'), 'utf8').replace(/\r\n/g, '\n'); // LF, so the hash matches on any checkout
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 } }).outputText;
const output = { exports: {} };
const jsx = (type, props) => ({ type, props });
vm.runInNewContext(code, { exports: output.exports, require: name => {
  if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' };
  if (name === '@/components/PolicyLink') return { default: 'link' };
  throw new Error('Unexpected policy import: ' + name);
} });
const flat = value => value == null || value === false ? '' : Array.isArray(value) ? value.map(flat).join('') : typeof value === 'string' || typeof value === 'number' ? String(value) : flat(value.props?.children);
function paragraphs(value) {
  if (!value || typeof value !== 'object') return [];
  if (Array.isArray(value)) return value.flatMap(paragraphs);
  if (['p', 'li', 'h2', 'h3', 'h4'].includes(value.type)) return [flat(value).trim()].filter(Boolean);
  return paragraphs(value.props?.children);
}
const sections = output.exports.TOUR_OPERATOR_DISBURSEMENT_POLICY_SECTIONS.map(section => ({ title: section.title, paragraphs: paragraphs(section.content) }));
if (!sections.length || sections.some(s => !s.paragraphs.length)) throw new Error('Policy sections were not fully extracted');
const data = { title: 'Tour Operator Disbursement Policy', lastUpdated: output.exports.TOUR_OPERATOR_DISBURSEMENT_POLICY_LAST_UPDATED, sourceSha256: crypto.createHash('sha256').update(source).digest('hex'), sections };
fs.writeFileSync(path.join(root, 'apps/api/src/lib/operatorPayoutPolicyDocument.ts'), '// Generated from the canonical web policy. Regenerate and verify the source hash whenever that document changes.\nexport const operatorPayoutPolicyDocument = '+ JSON.stringify(data, null, 2) +' as const;\n');
console.log(JSON.stringify({ sections: sections.length, paragraphs: sections.reduce((n,s)=>n+s.paragraphs.length,0) }));
