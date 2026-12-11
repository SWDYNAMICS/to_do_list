const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');

// Every new timestamp is 1 ms later, so pin order never depends on how fast the test runs.
let tick = Date.parse('2026-12-11T00:00:00Z');
class TickingDate extends Date {
    constructor(...args) { super(...(args.length ? args : [tick += 1])); }
    static now() { return tick += 1; }
}
const context = { window: {}, crypto: { randomUUID }, Date: TickingDate };
vm.runInNewContext(fs.readFileSync(`${__dirname}/../plan/model.js`, 'utf8'), context);
const { PlanCollection } = context.window.PlanModel;
// Arrays made inside the vm have its own prototype, so they are copied out before comparing.
const names = chains => JSON.parse(JSON.stringify(chains.map(chain => chain.name)));

test('pinned lines come first, the latest pinned on top, and the rest keep their order', () => {
    const plans = PlanCollection.empty();
    // New lines go first, so the stored order is 다, 나, 가.
    const a = plans.addChain(['하나'], 'personal', '가');
    const b = plans.addChain(['둘'], 'personal', '나');
    plans.addChain(['셋'], 'personal', '다');
    const work = plans.addChain(['회의'], 'work', '업무');
    assert.deepEqual(names(plans.getOrderedChains('personal')), ['다', '나', '가']);

    a.setPinned(true);
    assert.deepEqual(names(plans.getOrderedChains('personal')), ['가', '다', '나']);
    b.setPinned(true);
    assert.deepEqual(names(plans.getOrderedChains('personal')), ['나', '가', '다']);
    // Pins stay within their own tab, and the stored order is untouched.
    assert.deepEqual(names(plans.getOrderedChains('work')), ['업무']);
    assert.deepEqual(names(plans.getChains('personal')), ['다', '나', '가']);

    b.setPinned(false);
    assert.equal(b.pinnedAt, null);
    assert.deepEqual(names(plans.getOrderedChains('personal')), ['가', '다', '나']);
    assert.equal(work.pinnedAt, null);
});

test('a pin survives saving, a broken one is dropped, and unpinned lines store nothing for it', () => {
    const plans = PlanCollection.empty();
    const pinned = plans.addChain(['하나'], 'personal', '가');
    plans.addChain(['둘'], 'personal', '나');
    pinned.setPinned(true);

    const data = JSON.parse(plans.serialize());
    assert.equal(data.chains.find(chain => chain.name === '가').pinnedAt, pinned.pinnedAt);
    assert.equal('pinnedAt' in data.chains.find(chain => chain.name === '나'), false);

    const restored = PlanCollection.fromJSON(plans.serialize());
    assert.deepEqual(names(restored.getOrderedChains('personal')), ['가', '나']);
    assert.equal(restored.findChain(pinned.id).pinnedAt, pinned.pinnedAt);

    data.chains.find(chain => chain.name === '가').pinnedAt = 'not a date';
    assert.equal(PlanCollection.fromJSON(JSON.stringify(data)).findChain(pinned.id).pinnedAt, null);
});

test('an unnamed pinned line keeps the number of its stored place in the deleted history', () => {
    const plans = PlanCollection.empty();
    const unnamed = plans.addChain(['하나'], 'personal');
    plans.addChain(['둘'], 'personal', '나');
    unnamed.setPinned(true);
    plans.removeChain(unnamed.id);
    assert.equal(plans.getDeletedChains('personal')[0].name, '라인 02');
});
