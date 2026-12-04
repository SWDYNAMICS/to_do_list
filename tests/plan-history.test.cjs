const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');

const planSource = file => fs.readFileSync(`${__dirname}/../plan/${file}`, 'utf8');
const source = planSource('model.js');
const context = { window: {}, crypto: { randomUUID } };
vm.runInNewContext(source, context);
const { PlanCollection } = context.window.PlanModel;
const plain = value => JSON.parse(JSON.stringify(value));

test('deleted line snapshots survive saving, stay separate by category and do not duplicate', () => {
    const plans = PlanCollection.empty();
    const personal = plans.addChain(['씻기', '<b>밥 먹기</b>'], 'personal');
    const work = plans.addChain(['회의'], 'work');
    const kept = plans.addChain(['남아 있는 계획'], 'personal');
    const before = Date.now();
    plans.removeChain(personal.id);
    plans.removeChain(work.id);
    assert.equal(plans.removeChain(personal.id), null);
    personal.toArray()[0].text = '삭제 후 원본 수정';

    const restored = PlanCollection.fromJSON(plans.serialize());
    assert.equal(restored.chains[0].id, kept.id);
    assert.equal(restored.deletedChains.length, 2);
    assert.deepEqual(plain(restored.getDeletedChains('personal')[0].items), ['씻기', '<b>밥 먹기</b>']);
    assert.deepEqual(plain(restored.getDeletedChains('work')[0].items), ['회의']);
    assert.ok(Date.parse(restored.deletedChains[0].deletedAt) >= before);
});

test('deleted line snapshots keep each element\'s notes, and older records load without them', () => {
    const plans = PlanCollection.empty();
    const chain = plans.addChain(['씻기', '밥 먹기', '산책'], 'personal', '아침');
    const [wash, , walk] = chain.toArray();
    chain.addNote(wash.id, '찬물로');
    chain.addNote(walk.id, '공원 한 바퀴');
    chain.addNote(walk.id, '두 번째\n줄');
    plans.removeChain(chain.id);
    chain.updateNote(walk.id, walk.notes[0].id, '삭제 후 원본 수정');

    const [entry] = PlanCollection.fromJSON(plans.serialize()).getDeletedChains('personal');
    assert.deepEqual(plain(entry.items), ['씻기', '밥 먹기', '산책']);
    assert.deepEqual(plain(entry.notes), [['찬물로'], [], ['공원 한 바퀴', '두 번째\n줄']]);

    const legacy = PlanCollection.fromJSON(JSON.stringify({ chains: [], deletedChains: [
        { deletedAt: '2026-09-26T00:00:00Z', items: ['예전 기록', '두 번째'] },
        { deletedAt: '2026-09-25T00:00:00Z', items: ['A', '', 'B', null, 'C'],
            notes: [['A 메모', '  ', 7], ['빈 항목 메모'], ['  B 메모  '], ['버려질 메모'], 'C 메모', ['남는 메모']] }
    ] }));
    assert.deepEqual(plain(legacy.deletedChains.map(record => record.notes)), [[[], []], [['A 메모'], ['B 메모'], []]]);
    assert.deepEqual(plain(legacy.deletedChains[1].items), ['A', 'B', 'C']);
});

test('deleting through an element cuts the line\'s start into the history and keeps the rest linked', () => {
    const plans = PlanCollection.empty();
    const chain = plans.addChain(['A', 'B', 'C', 'D'], 'personal', '앞부분 정리');
    const [a, b, c, d] = chain.toArray();
    chain.addNote(b.id, 'B 메모');
    chain.addNote(d.id, 'D 메모');
    chain.toggle(a.id);

    assert.equal(plans.removeThrough(chain.id, 'missing'), null);
    assert.equal(plans.removeThrough('missing', a.id), null);
    assert.deepEqual(plain(plans.removeThrough(chain.id, c.id).map(node => node.text)), ['A', 'B', 'C']);
    assert.deepEqual(plain(chain.toArray().map(node => node.text)), ['D']);
    assert.equal(chain.head, d.id);
    assert.equal(chain.nodes.size, 1);

    const restored = PlanCollection.fromJSON(plans.serialize());
    const [entry] = restored.deletedChains;
    assert.equal(entry.partial, true);
    assert.equal(entry.name, '앞부분 정리');
    assert.equal(entry.createdAt, chain.createdAt);
    assert.deepEqual(plain(entry.items), ['A', 'B', 'C']);
    assert.deepEqual(plain(entry.notes), [[], ['B 메모'], []]);
    assert.deepEqual(plain(restored.chains[0].toArray().map(node => [node.text, node.notes.map(note => note.text)])), [['D', ['D 메모']]]);

    // Cutting through the last element is the same as deleting the whole line.
    assert.deepEqual(plain(plans.removeThrough(chain.id, d.id).map(node => node.text)), ['D']);
    assert.equal(plans.findChain(chain.id), null);
    assert.equal(plans.deletedChains[0].partial, undefined);
    assert.deepEqual(plain(plans.deletedChains.map(record => record.items)), [['D'], ['A', 'B', 'C']]);

    const unnamed = plans.addChain(['첫째', '둘째']);
    plans.addChain(['다른 라인']);
    plans.removeThrough(unnamed.id, unnamed.head);
    assert.equal(plans.deletedChains[0].name, '라인 02');
    assert.deepEqual(plain(unnamed.toArray().map(node => node.text)), ['둘째']);

    const legacy = PlanCollection.fromJSON(JSON.stringify({ chains: [], deletedChains: [
        { deletedAt: '2026-09-26T00:00:00Z', items: ['가'], partial: 'yes' }
    ] }));
    assert.equal('partial' in legacy.deletedChains[0], false);
});

test('existing saved plans without history continue loading', () => {
    const plans = PlanCollection.empty();
    plans.addChain(['기존 계획']);
    const oldData = JSON.parse(plans.serialize());
    delete oldData.deletedChains;
    const restored = PlanCollection.fromJSON(JSON.stringify(oldData));
    assert.equal(restored.chains.length, 1);
    assert.equal(restored.deletedChains.length, 0);
});

test('history-only data loads newest first and invalid records are ignored', () => {
    const plans = PlanCollection.fromJSON(JSON.stringify({
        chains: [],
        deletedChains: [
            null,
            { deletedAt: 'invalid', items: ['손상된 날짜'] },
            { deletedAt: '2026-09-24T00:00:00Z', items: ['이전 계획', null, ''] },
            { deletedAt: '2026-09-26T00:00:00Z', items: ['최근 계획'] },
            { deletedAt: '2026-09-25T00:00:00Z', items: [] }
        ]
    }));
    assert.deepEqual(plain(plans.deletedChains.map(entry => entry.items)), [['최근 계획'], ['이전 계획']]);
    assert.equal(PlanCollection.fromJSON(plans.serialize()).deletedChains.length, 2);
});

test('permanent deletion removes only the selected legacy record, even with identical timestamps', () => {
    const entry = { category: 'personal', deletedAt: '2026-09-26T00:00:00Z', items: ['같은 내용'] };
    const plans = PlanCollection.fromJSON(JSON.stringify({
        chains: [], deletedChains: [entry, entry, { ...entry, category: 'work' }]
    }));
    const active = plans.addChain(['유지할 계획']);
    const target = plans.getDeletedChains('personal')[1];
    assert.equal(plans.removeDeletedChain(target), target);
    assert.equal(plans.removeDeletedChain(target), null);
    const restored = PlanCollection.fromJSON(plans.serialize());
    assert.equal(restored.getDeletedChains('personal').length, 1);
    assert.equal(restored.getDeletedChains('work').length, 1);
    assert.equal(restored.chains[0].id, active.id);
    restored.deletedChains.slice().forEach(record => restored.removeDeletedChain(record));
    assert.equal(PlanCollection.fromJSON(restored.serialize()).deletedChains.length, 0);
});

function historyUI(saveResult, confirmed = true) {
    let focused = null;
    const element = () => ({
        children: [],
        append(...children) { this.children.push(...children); },
        appendChild(child) { this.children.push(child); },
        replaceChildren() { this.children = []; },
        setAttribute() {},
        addEventListener(event, handler) { this[event] = handler; },
        focus() { focused = this; },
        querySelectorAll() { return this.children.map(row => row.children[0].children[1]); }
    });
    const plans = PlanCollection.empty();
    plans.removeChain(plans.addChain(['삭제할 기록']).id);
    let saves = 0;
    let message = '';
    const elements = {};
    for (const name of ['activePlans', 'historyPanel', 'historyToggle', 'historyHint', 'historyTitle', 'historyEmpty', 'historyList']) {
        elements[name] = element();
    }
    const context = {
        console, Intl,
        document: {
            createElement: element,
            getElementById: id => elements[id] || null,
            querySelector: () => element(),
            querySelectorAll: () => []
        },
        window: {
            confirm: () => confirmed,
            PlanStorage: { loadActiveCategory: () => 'personal', loadActiveTab: () => 'personal' }
        },
        crypto: { randomUUID }
    };
    vm.createContext(context);
    vm.runInContext(source, context);
    vm.runInContext(planSource('fitness-model.js'), context);
    vm.runInContext(planSource('context.js'), context);
    const app = context.window.PlanApp;
    Object.assign(app.state, { plans, activeCategory: 'personal', historyOpen: true });
    app.savePlans = async options => {
        saves++;
        assert.equal(options.cacheOnFailure, false);
        if (saveResult instanceof Error) throw saveResult;
        return saveResult;
    };
    app.announce = value => { message = value; };
    vm.runInContext(planSource('history.js'), context);
    app.history.render();
    return { context, state: app.state, dom: app.dom, button: app.dom.historyList.querySelectorAll()[0],
        result: () => ({ saves, message, focused }) };
}

test('cancel leaves the history untouched; confirmed deletion shows the empty state and moves focus', async () => {
    const canceled = historyUI(true, false);
    await canceled.button.click();
    assert.equal(canceled.state.plans.deletedChains.length, 1);
    assert.equal(canceled.result().saves, 0);
    const deleted = historyUI(true);
    const pending = deleted.button.click();
    await deleted.button.click();
    await pending;
    assert.equal(deleted.result().saves, 1);
    assert.equal(deleted.state.plans.deletedChains.length, 0);
    assert.equal(deleted.dom.historyEmpty.hidden, false);
    assert.equal(deleted.result().focused, deleted.dom.historyToggle);
    assert.match(deleted.result().message, /영구삭제했습니다/);
});

test('failed persistence restores the record and allows retry', async () => {
    for (const failure of [false, new Error('offline')]) {
        const ui = historyUI(failure);
        ui.context.console = { error() {} };
        await ui.button.click();
        assert.equal(ui.state.plans.deletedChains.length, 1);
        assert.equal(ui.state.historyDeletePending, false);
        assert.equal(ui.dom.historyList.querySelectorAll()[0].disabled, false);
        assert.match(ui.result().message, /다시 시도/);
    }
});

test('creation time and renamed title survive reload and deletion', () => {
    const plans = PlanCollection.empty();
    const before = Date.now();
    const chain = plans.addChain(['기록']);
    assert.ok(Date.parse(chain.createdAt) >= before);
    chain.name = '아침 준비';
    const createdAt = chain.createdAt;
    const restored = PlanCollection.fromJSON(plans.serialize());
    assert.equal(restored.chains[0].name, '아침 준비');
    assert.equal(restored.chains[0].createdAt, createdAt);
    restored.removeChain(chain.id);
    const history = PlanCollection.fromJSON(restored.serialize()).deletedChains[0];
    assert.equal(history.createdAt, createdAt);
    assert.equal(history.name, '아침 준비');
});

test('a new line keeps the name it is given, trimmed and limited like a rename', () => {
    const plans = PlanCollection.empty();
    assert.equal(plans.addChain(['A'], 'work', '  주간 회의 준비  ').name, '주간 회의 준비');
    assert.equal(plans.addChain(['B'], 'work', '가'.repeat(100)).name.length, 80);
    assert.equal(plans.addChain(['C']).name, '');
    const restored = PlanCollection.fromJSON(plans.serialize());
    assert.deepEqual(plain(restored.getChains('work').map(chain => chain.name)), ['가'.repeat(80), '주간 회의 준비']);
});

test('legacy lines and history never invent a creation time', () => {
    const plans = PlanCollection.empty();
    plans.addChain(['기존 기록']);
    const data = JSON.parse(plans.serialize());
    delete data.chains[0].createdAt;
    delete data.chains[0].name;
    data.deletedChains = [{ deletedAt: '2026-09-26T00:00:00Z', items: ['이전 삭제'] }];
    const restored = PlanCollection.fromJSON(JSON.stringify(data));
    assert.equal(restored.chains[0].createdAt, null);
    assert.equal(restored.deletedChains[0].createdAt, null);
    restored.removeChain(restored.chains[0].id);
    assert.equal(restored.deletedChains[0].createdAt, null);
    assert.equal(restored.deletedChains[0].name, '라인 01');
});

test('reordering relinks head, middle and tail while retaining identity, content and completion', () => {
    const plans = PlanCollection.empty();
    const chain = plans.addChain(['A', 'B', 'C', 'D']);
    const [a, b, c, d] = chain.toArray();
    chain.toggle(c.id);
    assert.equal(chain.move(d.id, 0), true);
    assert.deepEqual(plain(chain.toArray().map(node => node.text)), ['D', 'A', 'B', 'C']);
    chain.move(d.id, 3);
    chain.move(c.id, 1);
    assert.deepEqual(plain(chain.toArray().map(node => node.id)), [a.id, c.id, b.id, d.id]);
    assert.equal(chain.move('missing', 0), false);
    assert.equal(chain.move(a.id, 0), false);
    assert.equal(chain.move(a.id, -1), false);
    const restored = PlanCollection.fromJSON(plans.serialize()).chains[0];
    assert.deepEqual(plain(restored.toArray().map(node => node.text)), ['A', 'C', 'B', 'D']);
    assert.equal(restored.nodes.get(c.id).completed, true);
    assert.equal(restored.getTail().next, null);
    assert.equal(plans.deletedChains.length, 0);
});
