const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const vm = require('node:vm');

function run(source, ctx) {
  vm.runInNewContext(ts.transpileModule(source, {compilerOptions: {target:ts.ScriptTarget.ES2020}}).outputText, ctx);
}

test('cancelled timer labels no longer target the old timer', () => {
  const source = fs.readFileSync('app/apps/timer/timer-app.ts', 'utf8');
  const ctx = {shell: {startVoiceInput(cancel) { cancel?.(); }}};
  run('class Timer {' + source.slice(source.indexOf('private askForLabel('), source.indexOf('// Context menus', source.indexOf('private askForLabel('))) + '\n}\nthis.timer = new Timer()', ctx);
  ctx.timer.askForLabel({kind:'timer', id:1});
  assert.equal(ctx.timer.labelTarget, null);
});

test('T3 Code clears both answer and steer on voice cancellation', () => {
  const file = 'app/apps/t3code/t3code-app.worker.ts';
  const src = ts.createSourceFile(file, fs.readFileSync(file,'utf8'), ts.ScriptTarget.Latest, true);
  const handler = src.statements.find(s => ts.isExpressionStatement(s) && s.getText(src).startsWith('global.onmessage ='));
  const ctx = {global:{}, window:{windowId:'t3'}, threadView:{voiceAnswer:{}, steerNext:true}};
  run(handler.getText(src), ctx);
  ctx.global.onmessage({data:{type:'voice-input-cancelled', windowId:'t3'}});
  assert.equal(ctx.threadView.voiceAnswer, null);
  assert.equal(ctx.threadView.steerNext, false);
});
