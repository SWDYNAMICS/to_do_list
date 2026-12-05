const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');

const context = { window: {}, crypto: { randomUUID } };
for (const file of ['plan/model.js', 'plan/til-record.js', 'learning/record-data.js']) {
    vm.runInNewContext(fs.readFileSync(`${__dirname}/../${file}`, 'utf8'), context);
}
const { PlanCollection } = context.window.PlanModel;
const { buildRecord, hasUnsentNote, TITLE_MAX_LENGTH } = context.window.PlanTilRecord;
const plain = value => JSON.parse(JSON.stringify(value));
const text = value => ({ type: 'text', text: value });
const heading = value => ({ type: 'heading', attrs: { level: 3 }, content: [text(value)] });
const list = (...items) => ({ type: 'bulletList', content: items.map(content => ({ type: 'listItem', content: [{ type: 'paragraph', content }] })) });

test('chosen elements and their notes become one TIL desk record: a heading per element, its notes listed below', () => {
    const plans = PlanCollection.empty();
    const chain = plans.addChain(['useEffect 정리', '공식 문서 읽기', '커스텀 훅 만들기'], 'personal');
    const [a, b, c] = chain.toArray();
    chain.addNote(a.id, '의존성 배열이 비면 한 번만');
    chain.addNote(a.id, 'cleanup은\n\n다음 실행 전에');
    chain.addNote(c.id, '이름은 use로 시작');

    const record = buildRecord({ id: 'r1', title: '  리액트 공부  ', category: 'React', date: '2026-12-05', nodes: [a, c] });
    assert.deepEqual(plain(record), {
        id: 'r1',
        title: '리액트 공부',
        category: 'React',
        date: '2026-12-05',
        location: 'desk',
        content: 'useEffect 정리\n\n의존성 배열이 비면 한 번만\n\ncleanup은\n\n다음 실행 전에\n\n커스텀 훅 만들기\n\n이름은 use로 시작',
        contentFormat: 'tiptap-v1',
        richContent: { type: 'doc', content: [
            heading('useEffect 정리'),
            list([text('의존성 배열이 비면 한 번만')], [text('cleanup은'), { type: 'hardBreak' }, { type: 'hardBreak' }, text('다음 실행 전에')]),
            heading('커스텀 훅 만들기'),
            list([text('이름은 use로 시작')])
        ] },
        review: null
    });

    // An element chosen without notes is a heading alone; long titles keep to the TIL form's limit.
    const bare = buildRecord({ id: 'r2', title: '가'.repeat(100), date: '2026-12-05', nodes: [b] });
    assert.deepEqual(plain(bare.richContent.content), [heading('공식 문서 읽기')]);
    assert.equal(bare.title.length, TITLE_MAX_LENGTH);
    assert.equal(bare.category, '');

    // The TIL storage accepts both as desk records.
    const stored = context.window.TilRecordData.read({ version: 3, records: [record, bare] });
    assert.deepEqual(plain(stored.records.map(item => item.location)), ['desk', 'desk']);
});

test('notes remember going to TIL until their text changes, and the mark is saved with the plan', () => {
    const plans = PlanCollection.empty();
    const chain = plans.addChain(['조사하기', '정리하기'], 'personal');
    const [a, b] = chain.toArray();
    const first = chain.addNote(a.id, '첫 발견');
    chain.addNote(a.id, '두 번째');
    assert.equal(hasUnsentNote(a), true);
    assert.equal(hasUnsentNote(b), false);

    assert.equal(chain.markSentToTil([a.id, b.id, 'missing'], '2026-12-05T01:00:00.000Z'), 2);
    assert.equal(hasUnsentNote(a), false);

    const restored = PlanCollection.fromJSON(plans.serialize());
    const restoredChain = restored.chains[0];
    const restoredNode = restoredChain.toArray()[0];
    assert.deepEqual(plain(restoredNode.notes.map(note => note.tilAt)), ['2026-12-05T01:00:00.000Z', '2026-12-05T01:00:00.000Z']);

    // Saving the same text keeps the mark; new text has not been to TIL.
    restoredChain.updateNote(restoredNode.id, first.id, '  첫 발견 ');
    assert.equal(restoredNode.notes[0].tilAt, '2026-12-05T01:00:00.000Z');
    restoredChain.updateNote(restoredNode.id, first.id, '첫 발견 고침');
    assert.equal('tilAt' in restoredNode.notes[0], false);
    assert.equal(hasUnsentNote(restoredNode), true);
    restoredChain.addNote(restoredChain.toArray()[1].id, '새 메모');
    assert.equal(hasUnsentNote(restoredChain.toArray()[1]), true);

    // An unreadable mark is dropped rather than kept as sent.
    const data = JSON.parse(plans.serialize());
    data.chains[0].nodes[0].notes[0].tilAt = 'yesterday';
    const reread = PlanCollection.fromJSON(JSON.stringify(data)).chains[0].toArray()[0];
    assert.equal('tilAt' in reread.notes[0], false);
    assert.equal(reread.notes[1].tilAt, '2026-12-05T01:00:00.000Z');
});
