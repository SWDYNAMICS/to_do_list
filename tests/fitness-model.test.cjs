const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');

// Every new timestamp is 1 ms later, so ordering never depends on how fast the test runs.
let tick = Date.parse('2026-11-20T00:00:00Z');
class TickingDate extends Date {
    constructor(...args) { super(...(args.length ? args : [tick += 1])); }
    static now() { return tick += 1; }
}
const context = { window: {}, crypto: { randomUUID }, Date: TickingDate };
vm.runInNewContext(fs.readFileSync(`${__dirname}/../plan/fitness-model.js`, 'utf8'), context);
const { FitnessLog } = context.window.FitnessModel;
const plain = value => JSON.parse(JSON.stringify(value));

test('sets are validated per kind, ordered, and flag records only when they beat earlier sets', () => {
    const log = FitnessLog.empty();
    const bench = log.addExercise(' 벤치프레스 ', 'weight').exercise;
    assert.equal(bench.name, '벤치프레스');
    assert.equal(log.addExercise('벤치프레스', 'reps').created, false);
    assert.equal(log.addExercise('   '), null);

    assert.equal(log.addSet(bench.id, '2026-11-18', { weight: 60, reps: 0 }), null);
    assert.equal(log.addSet(bench.id, '2026-11-18', { weight: '', reps: 5 }), null);
    assert.equal(log.addSet(bench.id, '2026-13-01', { weight: 60, reps: 5 }), null);
    assert.equal(log.addSet(bench.id, '2026-11-18', { weight: 60, reps: 10 }).record, false);
    assert.equal(log.addSet(bench.id, '2026-11-18', { weight: 60, reps: 8 }).record, false);
    assert.equal(log.addSet(bench.id, '2026-11-20', { weight: 60, reps: 11 }).record, true);
    assert.equal(log.addSet(bench.id, '2026-11-20', { weight: '62.5', reps: '5' }).record, true);
    assert.deepEqual(plain(log.best(bench.id)), plain({ ...log.lastSet(bench.id) }));
    assert.deepEqual(plain(log.sessions(bench.id).map(session => [session.date, session.sets.length])), [['2026-11-20', 2], ['2026-11-18', 2]]);
    assert.equal(FitnessLog.volume(log.setsFor(bench.id, '2026-11-18')), 1080);

    const run = log.addExercise('러닝', 'cardio').exercise;
    assert.equal(log.addSet(run.id, '2026-11-20', { minutes: '', km: '' }), null);
    assert.deepEqual(plain(log.addSet(run.id, '2026-11-20', { minutes: 30, km: '' }).set).km, 0);
    const pullup = log.addExercise('풀업', 'reps').exercise;
    assert.equal(log.addSet(pullup.id, '2026-11-19', { reps: 8, weight: 999 }).set.weight, undefined);
    assert.deepEqual(plain(log.orderedExercises().map(item => item.name)), ['러닝', '벤치프레스', '풀업']);

    const removed = log.removeExercise(bench.id);
    assert.equal(removed.removedSets, 4);
    assert.equal(log.sets.some(item => item.exerciseId === bench.id), false);
});

test('rows are edited in place and new rows start from the latest matching values', () => {
    const log = FitnessLog.empty();
    const squat = log.addExercise('스쿼트', 'weight').exercise;
    assert.deepEqual(plain(log.nextSetValues(squat.id, '2026-11-18')), { weight: 20, reps: 10 });

    const first = log.addSet(squat.id, '2026-11-18', log.nextSetValues(squat.id, '2026-11-18')).set;
    assert.equal(log.updateSet(first.id, { weight: '100' }).weight, 100);
    assert.equal(log.updateSet(first.id, { reps: '' }), null);
    assert.equal(log.updateSet(first.id, { weight: 1001 }), null);
    assert.equal(log.updateSet('missing', { weight: 50 }), null);
    assert.deepEqual(plain([first.weight, first.reps, first.date]), [100, 10, '2026-11-18']);
    log.addSet(squat.id, '2026-11-18', { weight: 80, reps: 8 });
    assert.deepEqual(plain(log.nextSetValues(squat.id, '2026-11-18')), { weight: 80, reps: 8 });

    // A new day opens with the nearest earlier session's first set, then repeats the day's last row.
    assert.deepEqual(plain(log.nextSetValues(squat.id, '2026-11-20')), { weight: 100, reps: 10 });
    assert.deepEqual(plain(log.nextSetValues(squat.id, '2026-11-01')), { weight: 100, reps: 10 });
    const today = log.addSet(squat.id, '2026-11-20', log.nextSetValues(squat.id, '2026-11-20')).set;
    log.updateSet(today.id, { reps: 12 });
    assert.deepEqual(plain(log.nextSetValues(squat.id, '2026-11-20')), { weight: 100, reps: 12 });
    assert.equal(log.previousSession(squat.id, '2026-11-20').date, '2026-11-18');
    assert.equal(log.previousSession(squat.id, '2026-11-18'), null);
    assert.equal(log.recordSetIds(squat.id).has(today.id), true);

    const run = log.addExercise('러닝', 'cardio').exercise;
    const lap = log.addSet(run.id, '2026-11-20', log.nextSetValues(run.id, '2026-11-20')).set;
    assert.deepEqual(plain([lap.minutes, lap.km]), [30, 0]);
    assert.equal(log.updateSet(lap.id, { minutes: '' }), null);
    assert.equal(log.updateSet(lap.id, { km: 5 }).km, 5);
    assert.equal(log.updateSet(lap.id, { minutes: '' }).minutes, 0);
});

test('saving from two devices merges their changes instead of overwriting', () => {
    const { mergeData } = context.window.FitnessModel;
    const start = FitnessLog.empty();
    const bench = start.addExercise('벤치프레스', 'weight').exercise;
    const kept = start.addSet(bench.id, '2026-11-19', { weight: 60, reps: 10 }).set;
    const edited = start.addSet(bench.id, '2026-11-19', { weight: 60, reps: 8 }).set;
    const removed = start.addSet(bench.id, '2026-11-19', { weight: 60, reps: 6 }).set;
    const base = plain(start.toData());

    // Phone: adds a set, edits one, deletes one, adds a squat, changes the goal.
    const phone = FitnessLog.fromData(plain(base));
    const phoneSet = phone.addSet(bench.id, '2026-11-20', { weight: 62.5, reps: 5 }).set;
    phone.updateSet(edited.id, { reps: 9 });
    phone.removeSet(removed.id);
    const phoneSquat = phone.addExercise('스쿼트', 'weight').exercise;
    phone.addSet(phoneSquat.id, '2026-11-20', { weight: 100, reps: 5 });
    phone.setProteinGoal(140);

    // Computer, meanwhile: adds its own set, protein, and also creates 스쿼트.
    const computer = FitnessLog.fromData(plain(base));
    const computerSet = computer.addSet(bench.id, '2026-11-20', { weight: 65, reps: 3 }).set;
    computer.addProtein('2026-11-20', 30, '닭가슴살');
    const computerSquat = computer.addExercise('스쿼트', 'weight').exercise;
    computer.addSet(computerSquat.id, '2026-11-20', { weight: 90, reps: 8 });

    const merged = FitnessLog.fromData(mergeData(base, phone.toData(), computer.toData()));
    assert.deepEqual(plain(merged.setsFor(bench.id).map(item => item.id)).sort(),
        [kept.id, edited.id, phoneSet.id, computerSet.id].sort());
    assert.equal(merged.sets.find(item => item.id === edited.id).reps, 9);
    assert.equal(merged.proteinTotal('2026-11-20'), 30);
    assert.equal(merged.proteinGoal, 140);
    assert.deepEqual(plain(merged.exercises.map(item => item.name)), ['벤치프레스', '스쿼트']);
    assert.deepEqual(plain(merged.setsFor(computerSquat.id).map(item => item.weight)).sort(), [100, 90]);

    // A deletion on the server wins over an edit here; nothing changed here keeps the server copy.
    const server = FitnessLog.fromData(plain(base));
    server.removeSet(edited.id);
    const after = FitnessLog.fromData(mergeData(base, phone.toData(), server.toData()));
    assert.equal(after.sets.some(item => item.id === edited.id), false);
    assert.deepEqual(plain(mergeData(base, base, server.toData())), plain(FitnessLog.fromData(server.toData()).toData()));
    assert.equal(FitnessLog.fromData(mergeData(null, phone.toData(), null)).sets.length, 4);
});

test('protein entries, goal and foods round-trip through the stored document', () => {
    const log = FitnessLog.empty();
    assert.equal(log.foods.length, 6);
    log.addProtein('2026-11-20', 23, '닭가슴살 100g');
    log.addProtein('2026-11-20', '12.35');
    log.addProtein('2026-11-19', 30);
    assert.equal(log.addProtein('2026-11-20', 0), null);
    assert.equal(log.proteinTotal('2026-11-20'), 35.4);
    assert.equal(log.setProteinGoal(0), null);
    assert.equal(log.setProteinGoal(130), 130);
    log.saveFood('닭가슴살 100g', 25);
    log.saveFood('연어 100g', 20);
    log.removeFood(log.foods.find(food => food.name === '계란 1개').id);

    const restored = FitnessLog.fromData(plain(log.toData()));
    assert.equal(restored.proteinGoal, 130);
    assert.equal(restored.proteinTotal('2026-11-20'), 35.4);
    assert.deepEqual(plain(restored.foods.map(food => [food.name, food.grams])).slice(-2), [['두부 반 모', 12], ['연어 100g', 20]]);
    assert.equal(restored.foods.find(food => food.name === '닭가슴살 100g').grams, 25);
    assert.equal(restored.foods.some(food => food.name === '계란 1개'), false);
    assert.equal(FitnessLog.fromData({ version: 1, protein: { foods: [] } }).foods.length, 0);
});

test('invalid stored data is dropped without losing valid records', () => {
    const restored = FitnessLog.fromData({
        version: 1,
        exercises: [{ id: 'a', name: '스쿼트', kind: 'weight' }, { id: 'a', name: '중복' }, { id: 'b', name: ' ', kind: 'reps' }, { id: 'c', name: '플랭크', kind: 'unknown' }],
        sets: [
            { id: 's1', exerciseId: 'a', date: '2026-11-20', weight: 100, reps: 5, at: '2026-11-20T10:00:00Z' },
            { id: 's2', exerciseId: 'missing', date: '2026-11-20', weight: 100, reps: 5 },
            { id: 's3', exerciseId: 'a', date: 'yesterday', weight: 100, reps: 5 },
            { id: 's4', exerciseId: 'a', date: '2026-11-20', weight: -5, reps: 5 }
        ],
        protein: { goal: 'lots', entries: [{ id: 'p1', date: '2026-11-20', grams: 20 }, { id: 'p2', date: '2026-11-20', grams: 9999 }] },
        sleep: {
            goal: 5,
            entries: [
                { id: 'n1', date: '2026-11-20', bedtime: '23:00', wake: '07:00', at: '2026-11-20T08:00:00Z' },
                { id: 'n2', date: '2026-11-20', bedtime: '22:00', wake: '06:00', at: '2026-11-20T09:00:00Z' },
                { id: 'n3', date: '2026-11-19', bedtime: '25:00', wake: '07:00' },
                { id: 'n4', date: 'today', bedtime: '23:00', wake: '07:00' },
                { id: 'n5', date: '2026-11-18', bedtime: '07:00', wake: '07:00' }
            ]
        }
    });
    assert.deepEqual(plain(restored.exercises.map(item => [item.id, item.kind])), [['a', 'weight'], ['c', 'weight']]);
    assert.deepEqual(plain(restored.sets.map(item => item.id)), ['s1']);
    assert.equal(restored.proteinGoal, 100);
    assert.equal(restored.proteinTotal('2026-11-20'), 20);
    // Two records for one day keep the later one; impossible times and dates are dropped.
    assert.deepEqual(plain(restored.sleepEntries.map(item => item.id)), ['n2']);
    assert.equal(restored.sleepGoal, 420);
    assert.equal(FitnessLog.fromData(null).exercises.length, 0);
    // A log saved before sleep existed opens with the default goal and no nights.
    const older = FitnessLog.fromData({ version: 1, exercises: [], sets: [], protein: { goal: 120, foods: [], entries: [] } });
    assert.deepEqual(plain([older.sleepGoal, older.sleepEntries.length, older.proteinGoal]), [420, 0, 120]);
});

test('sleep keeps one record per wake-up day and measures across midnight', () => {
    const { sleepMinutes } = context.window.FitnessModel;
    const log = FitnessLog.empty();
    assert.equal(log.sleepGoal, 420);
    assert.deepEqual(plain(log.nextSleepTimes('2026-11-20')), { bedtime: '23:00', wake: '07:00' });

    assert.equal(log.setSleep('2026-11-20', '23:40', ''), null);
    assert.equal(log.setSleep('2026-11-20', '24:00', '07:00'), null);
    assert.equal(log.setSleep('2026-11-20', '07:00', '07:00'), null);
    assert.equal(log.setSleep('2026-13-01', '23:00', '07:00'), null);

    const night = log.setSleep('2026-11-20', '23:40', '07:10');
    assert.equal(night.created, true);
    assert.equal(FitnessLog.sleepMinutes(night.entry), 450);
    assert.equal(sleepMinutes('01:30', '08:00'), 390);
    assert.equal(sleepMinutes('23:59', '00:00'), 1);
    assert.equal(FitnessLog.sleepMinutes(log.sleepOn('2026-11-19')), 0);

    // Recording the same day again replaces its times instead of adding a second record.
    const again = log.setSleep('2026-11-20', '00:20', '07:10');
    assert.equal(again.created, false);
    assert.equal(again.entry.id, night.entry.id);
    assert.equal(log.sleepEntries.length, 1);
    assert.equal(FitnessLog.sleepMinutes(log.sleepOn('2026-11-20')), 410);
    assert.equal(log.setSleep('2026-11-20', '07:10', '07:10'), null);
    assert.equal(log.sleepOn('2026-11-20').bedtime, '00:20');

    // A day without a record opens with the nearest earlier night, else the latest one.
    log.setSleep('2026-11-18', '22:30', '06:00');
    assert.deepEqual(plain(log.nextSleepTimes('2026-11-19')), { bedtime: '22:30', wake: '06:00' });
    assert.deepEqual(plain(log.nextSleepTimes('2026-11-21')), { bedtime: '00:20', wake: '07:10' });
    assert.deepEqual(plain(log.nextSleepTimes('2026-11-01')), { bedtime: '00:20', wake: '07:10' });

    assert.equal(log.setSleepGoal(30), null);
    assert.equal(log.setSleepGoal(480), 480);
    const restored = FitnessLog.fromData(plain(log.toData()));
    assert.equal(restored.sleepGoal, 480);
    assert.deepEqual(plain(restored.sleepOn('2026-11-20')), plain(log.sleepOn('2026-11-20')));
    assert.equal(log.removeSleep('2026-11-18').wake, '06:00');
    assert.equal(log.removeSleep('2026-11-18'), null);
    assert.equal(log.sleepOn('2026-11-18'), null);
});

test('sleep recorded on two devices merges to one record per day', () => {
    const { mergeData } = context.window.FitnessModel;
    const start = FitnessLog.empty();
    start.setSleep('2026-11-18', '23:00', '07:00');
    start.setSleep('2026-11-19', '23:00', '07:00');
    const base = plain(start.toData());

    // Phone: fixes the 18th, deletes the 19th, records the 20th and changes the goal.
    const phone = FitnessLog.fromData(plain(base));
    phone.setSleep('2026-11-18', '23:30', '07:00');
    phone.removeSleep('2026-11-19');
    phone.setSleep('2026-11-20', '00:10', '06:40');
    phone.setSleepGoal(450);

    // Computer, meanwhile, also records the 20th. It did so later, so its copy is the one kept.
    const computer = FitnessLog.fromData(plain(base));
    const later = computer.setSleep('2026-11-20', '23:50', '07:20').entry;

    const merged = FitnessLog.fromData(mergeData(base, phone.toData(), computer.toData()));
    assert.deepEqual(plain(merged.sleepEntries.map(item => item.date)).sort(), ['2026-11-18', '2026-11-20']);
    assert.equal(merged.sleepOn('2026-11-18').bedtime, '23:30');
    assert.equal(merged.sleepOn('2026-11-20').id, later.id);
    assert.equal(merged.sleepGoal, 450);

    // Nothing changed here: the server's nights and goal are taken as they are.
    computer.setSleepGoal(400);
    const untouched = FitnessLog.fromData(mergeData(base, base, computer.toData()));
    assert.equal(untouched.sleepGoal, 400);
    assert.equal(untouched.sleepEntries.length, 3);
});

test('exercises saved without a body part are sorted by name, and the rest go to 기타', () => {
    const { guessCategory, SUGGESTED_EXERCISES, CATEGORIES } = context.window.FitnessModel;
    const names = [
        ['벤치프레스', 'weight', 'chest'], ['플랫 벤치프레스', 'weight', 'chest'], ['인클라인 덤벨컬', 'weight', 'arms'],
        ['레그컬', 'weight', 'legs'], ['행잉 레그레이즈', 'reps', 'other'], ['루마니안 데드리프트', 'weight', 'legs'],
        ['데드리프트', 'weight', 'back'], ['시티드 로우', 'weight', 'back'], ['업라이트 로우', 'weight', 'shoulders'],
        ['리어 델트 플라이', 'weight', 'shoulders'], ['오버헤드 트라이셉스 익스텐션', 'weight', 'arms'],
        ['Lat Pulldown', 'weight', 'back'], ['케틀벨 스윙', 'weight', 'other'], ['로잉머신', 'cardio', 'other']
    ];
    names.forEach(([name, kind, category]) => assert.equal(guessCategory(name, kind), category, name));

    // Every tab has suggestions, each filed where its own name would be sorted.
    assert.deepEqual(plain([...new Set(SUGGESTED_EXERCISES.map(item => item.category))]), Object.keys(CATEGORIES));
    SUGGESTED_EXERCISES.forEach(item => assert.equal(guessCategory(item.name, item.kind), item.category, item.name));

    // A stored part is kept, a missing or unknown one is guessed, and the result is saved with it.
    const log = FitnessLog.fromData({ exercises: [
        { id: 'a', name: '데드리프트', kind: 'weight', category: 'legs' },
        { id: 'b', name: '데드리프트 2', kind: 'weight', category: 'abs' },
        { id: 'c', name: '사이드 레터럴 레이즈', kind: 'weight' }
    ] });
    assert.deepEqual(plain(log.toData().exercises.map(item => item.category)), ['legs', 'back', 'shoulders']);

    // A new exercise joins the tab it was added from; without one its name decides.
    assert.equal(log.addExercise('머신 프레스', 'weight', 'shoulders').exercise.category, 'shoulders');
    assert.equal(log.addExercise('바벨컬', 'weight').exercise.category, 'arms');
    assert.equal(log.addExercise('바벨컬', 'weight', 'chest').exercise.category, 'arms');
    assert.equal(log.addExercise('줄넘기', 'cardio', 'abs').exercise.category, 'other');
    assert.equal(log.setExerciseCategory('c', 'back').category, 'back');
    assert.equal(log.setExerciseCategory('c', 'abs'), null);
    assert.equal(log.setExerciseCategory('missing', 'back'), null);
});

test('a part changed on one device survives a save from another', () => {
    const { mergeData } = context.window.FitnessModel;
    // The server still holds exercises from before tabs, so each device guesses the same parts.
    const base = { version: 1, exercises: [
        { id: 'swing', name: '케틀벨 스윙', kind: 'weight', createdAt: '2026-11-01T00:00:00.000Z' },
        { id: 'bench', name: '벤치프레스', kind: 'weight', createdAt: '2026-11-02T00:00:00.000Z' }
    ], sets: [] };

    const phone = FitnessLog.fromData(plain(base));
    phone.setExerciseCategory('swing', 'legs');
    const computer = FitnessLog.fromData(plain(base));
    computer.addSet('bench', '2026-11-20', { weight: 60, reps: 10 });

    const merged = FitnessLog.fromData(mergeData(base, phone.toData(), computer.toData()));
    assert.equal(merged.findExercise('swing').category, 'legs');
    assert.equal(merged.findExercise('bench').category, 'chest');
    assert.equal(merged.sets.length, 1);

    // The computer, saving next with nothing moved, keeps the phone's choice.
    const later = FitnessLog.fromData(mergeData(base, computer.toData(), merged.toData()));
    assert.equal(later.findExercise('swing').category, 'legs');
});
