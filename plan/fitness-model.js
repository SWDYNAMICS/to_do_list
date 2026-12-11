// Workout sets, protein intake and nightly sleep. Independent from the linked plan data.
(function initializeFitnessModel() {
    const DATE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
    const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
    const DAY_MINUTES = 1440;
    const NAME_MAX_LENGTH = 40;
    const DEFAULT_GOAL = 100;
    const DEFAULT_SLEEP_GOAL = 420; // minutes
    // Times offered for the very first sleep record.
    const DEFAULT_SLEEP_TIMES = Object.freeze({ bedtime: '23:00', wake: '07:00' });

    // Each kind decides which numbers a set records.
    const KINDS = Object.freeze({
        weight: Object.freeze({ label: '무게', hint: 'kg × 회' }),
        reps: Object.freeze({ label: '맨몸', hint: '회' }),
        cardio: Object.freeze({ label: '유산소', hint: '분 · km' })
    });

    const LIMITS = Object.freeze({
        weight: { min: 0, max: 1000, decimals: 2 },
        reps: { min: 1, max: 1000, decimals: 0 },
        minutes: { min: 0, max: 1440, decimals: 0 },
        km: { min: 0, max: 1000, decimals: 2 },
        grams: { min: 0.1, max: 500, decimals: 1 },
        goal: { min: 1, max: 500, decimals: 0 },
        sleepGoal: { min: 60, max: 960, decimals: 0 } // minutes
    });

    // Fixed body-part tabs, in display order. Anything else, cardio and core included, is 기타.
    const CATEGORIES = Object.freeze({
        chest: '가슴', back: '등', legs: '하체', shoulders: '어깨', arms: '팔', other: '기타'
    });

    // Name keywords that sort an exercise saved without a tab. Groups are checked in this order,
    // so 레그레이즈 is not 하체, 레그컬 is not 팔, 업라이트 로우 is not 등 and 플랫 벤치 is not 등.
    const CATEGORY_KEYWORDS = Object.freeze([
        ['other', ['플랭크', '크런치', '레그레이즈', '싯업', '윗몸', '복근', '할로우', '러시안트위스트', '롤아웃', '버피',
            '러닝', '달리기', '조깅', '걷기', '사이클', '자전거', '스피닝', '수영', '줄넘기', '천국의계단', '트레드밀',
            'plank', 'crunch', 'legraise', 'situp', 'running', 'cycling', 'bike']],
        ['legs', ['스쿼트', '런지', '레그', '힙', '둔근', '글루트', '카프', '종아리', '루마니안', '스티프', '굿모닝', '스텝업',
            '어덕션', '어브덕션', '노르딕', 'squat', 'lunge', 'leg', 'rdl', 'hipthrust', 'calf']],
        ['arms', ['컬', '이두', '삼두', '트라이셉', '바이셉', '푸시다운', '푸쉬다운', '프레스다운', '킥백', '스컬크러셔',
            'curl', 'tricep', 'bicep', 'pushdown', 'kickback']],
        ['shoulders', ['오버헤드', '숄더', '밀리터리', '레터럴', '래터럴', '사레레', '프론트레이즈', '리어델트', '리버스플라이',
            '리버스펙덱', '페이스풀', '업라이트', '아놀드', '슈러그', '비하인드넥', 'ohp', 'shoulder', 'lateral', 'facepull',
            'upright', 'shrug']],
        ['back', ['데드리프트', '로우', '풀업', '턱걸이', '친업', '풀다운', '랫풀', '렛풀', '백익스텐션', '하이퍼익스텐션', '풀오버',
            'deadlift', 'pullup', 'chinup', 'pulldown']],
        ['chest', ['벤치', '체스트', '플라이', '펙덱', '딥스', '푸시업', '푸쉬업', '팔굽혀', '크로스오버', '덤벨프레스', '인클라인',
            '디클라인', 'bench', 'chest', 'pushup', 'dips']]
    ].map(([category, words]) => Object.freeze([category, Object.freeze(words)])));

    // Cardio always goes to 기타; other names are matched without spaces, and unknown ones go to 기타.
    function guessCategory(name, kind) {
        if (kind === 'cardio') return 'other';
        const key = normalizeName(name).toLocaleLowerCase('ko-KR').replace(/[\s_·-]/g, '');
        const match = CATEGORY_KEYWORDS.find(([, words]) => words.some(word => key.includes(word)));
        return match ? match[0] : 'other';
    }

    const readCategory = (value, name, kind) => Object.hasOwn(CATEGORIES, value) ? value : guessCategory(name, kind);

    // Offered when a tab's add form opens, a few per tab.
    const SUGGESTED_EXERCISES = Object.freeze([
        ['벤치프레스', 'weight', 'chest'], ['인클라인 벤치프레스', 'weight', 'chest'], ['덤벨 플라이', 'weight', 'chest'],
        ['딥스', 'reps', 'chest'], ['푸시업', 'reps', 'chest'],
        ['데드리프트', 'weight', 'back'], ['바벨로우', 'weight', 'back'], ['랫풀다운', 'weight', 'back'],
        ['시티드 로우', 'weight', 'back'], ['풀업', 'reps', 'back'],
        ['스쿼트', 'weight', 'legs'], ['레그프레스', 'weight', 'legs'], ['런지', 'weight', 'legs'],
        ['레그컬', 'weight', 'legs'], ['레그 익스텐션', 'weight', 'legs'],
        ['오버헤드프레스', 'weight', 'shoulders'], ['사이드 레터럴 레이즈', 'weight', 'shoulders'],
        ['페이스풀', 'weight', 'shoulders'], ['리어 델트 플라이', 'weight', 'shoulders'],
        ['바벨컬', 'weight', 'arms'], ['해머컬', 'weight', 'arms'], ['트라이셉스 푸시다운', 'weight', 'arms'],
        ['스컬크러셔', 'weight', 'arms'],
        ['러닝', 'cardio', 'other'], ['사이클', 'cardio', 'other'], ['크런치', 'reps', 'other'],
        ['행잉 레그레이즈', 'reps', 'other']
    ].map(([name, kind, category]) => Object.freeze({ name, kind, category })));

    // Values for the very first row of an exercise with no history.
    const DEFAULT_SET_VALUES = Object.freeze({
        weight: Object.freeze({ weight: 20, reps: 10 }),
        reps: Object.freeze({ reps: 10 }),
        cardio: Object.freeze({ minutes: 30, km: 0 })
    });

    // Approximate protein per serving; users can edit or delete these.
    const DEFAULT_FOODS = Object.freeze([
        ['닭가슴살 100g', 23], ['계란 1개', 6], ['프로틴 1스쿱', 24],
        ['우유 200ml', 6], ['그릭요거트', 10], ['두부 반 모', 12]
    ].map(([name, grams]) => Object.freeze({ name, grams })));

    function createId() {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
            return crypto.randomUUID();
        }
        return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }

    const isValidId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);
    const isDateKey = value => typeof value === 'string' && DATE_PATTERN.test(value);
    const normalizeName = value => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, NAME_MAX_LENGTH) : '';
    const normalizeTime = value => typeof value === 'string' && Number.isFinite(Date.parse(value))
        ? new Date(value).toISOString() : null;

    // Returns null for missing or out-of-range numbers instead of silently clamping user input.
    function readNumber(value, { min, max, decimals }) {
        if (value === '' || value === null || value === undefined) return null;
        const number = Number(value);
        if (!Number.isFinite(number) || number < min || number > max) return null;
        const factor = 10 ** decimals;
        return Math.round(number * factor) / factor;
    }

    function readSetValues(kind, values = {}) {
        if (kind === 'weight') {
            const weight = readNumber(values.weight, LIMITS.weight);
            const reps = readNumber(values.reps, LIMITS.reps);
            return weight === null || reps === null ? null : { weight, reps };
        }
        if (kind === 'reps') {
            const reps = readNumber(values.reps, LIMITS.reps);
            return reps === null ? null : { reps };
        }
        // Cardio may record only time or only distance; a blank field means zero.
        const blank = value => value === '' || value === null || value === undefined;
        const minutes = blank(values.minutes) ? 0 : readNumber(values.minutes, LIMITS.minutes);
        const km = blank(values.km) ? 0 : readNumber(values.km, LIMITS.km);
        if (minutes === null || km === null || (minutes === 0 && km === 0)) return null;
        return { minutes, km };
    }

    // Weight: heavier wins, then more reps. Reps: more wins. Cardio: farther, then longer.
    function compareSets(kind, a, b) {
        if (kind === 'weight') return a.weight - b.weight || a.reps - b.reps;
        if (kind === 'reps') return a.reps - b.reps;
        return a.km - b.km || a.minutes - b.minutes;
    }

    const chronological = (a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at);
    const roundGrams = value => Math.round(value * 10) / 10;

    // Sleep is a bedtime and a wake-up time on the clock ("HH:MM"), filed under the day it ended.
    const clockMinutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
    const isClockTime = value => typeof value === 'string' && TIME_PATTERN.test(value);

    // A bedtime later on the clock than the wake-up time means the night began the day before.
    function sleepMinutes(bedtime, wake) {
        if (!isClockTime(bedtime) || !isClockTime(wake)) return 0;
        return (clockMinutes(wake) - clockMinutes(bedtime) + DAY_MINUTES) % DAY_MINUTES;
    }

    function readSleepTimes(values = {}) {
        return sleepMinutes(values.bedtime, values.wake) > 0 ? { bedtime: values.bedtime, wake: values.wake } : null;
    }

    // A day holds one sleep record; when two devices each made one, the later entry is kept.
    function latestPerDate(entries) {
        const latest = new Map();
        entries.forEach(item => {
            const kept = latest.get(item.date);
            if (!kept || kept.at.localeCompare(item.at) < 0) latest.set(item.date, item);
        });
        return entries.filter(item => latest.get(item.date) === item);
    }

    class FitnessLog {
        constructor({ exercises = [], sets = [], goal = DEFAULT_GOAL, foods = null, entries = [],
            sleepGoal = DEFAULT_SLEEP_GOAL, sleepEntries = [] } = {}) {
            this.exercises = exercises;
            this.sets = sets;
            this.proteinGoal = goal;
            this.foods = foods ?? DEFAULT_FOODS.map(food => ({ id: createId(), ...food }));
            this.proteinEntries = entries;
            this.sleepGoal = sleepGoal;
            this.sleepEntries = sleepEntries;
        }

        static empty() {
            return new FitnessLog();
        }

        static fromData(data) {
            if (!data || typeof data !== 'object') return FitnessLog.empty();
            const unique = () => {
                const seen = new Set();
                return item => item && isValidId(item.id) && !seen.has(item.id) && seen.add(item.id);
            };

            // Exercises saved before tabs existed have no category; they are sorted by name.
            const exercises = (Array.isArray(data.exercises) ? data.exercises : [])
                .filter(unique())
                .map(item => {
                    const name = normalizeName(item.name);
                    const kind = Object.hasOwn(KINDS, item.kind) ? item.kind : 'weight';
                    return {
                        id: item.id,
                        name,
                        kind,
                        category: readCategory(item.category, name, kind),
                        createdAt: normalizeTime(item.createdAt) || new Date(0).toISOString()
                    };
                })
                .filter(item => item.name);
            const kinds = new Map(exercises.map(item => [item.id, item.kind]));

            const sets = (Array.isArray(data.sets) ? data.sets : [])
                .filter(unique())
                .filter(item => kinds.has(item.exerciseId) && isDateKey(item.date))
                .map(item => {
                    const values = readSetValues(kinds.get(item.exerciseId), item);
                    return values && {
                        id: item.id,
                        exerciseId: item.exerciseId,
                        date: item.date,
                        ...values,
                        at: normalizeTime(item.at) || `${item.date}T00:00:00.000Z`
                    };
                })
                .filter(Boolean);

            const protein = data.protein && typeof data.protein === 'object' ? data.protein : {};
            const entries = (Array.isArray(protein.entries) ? protein.entries : [])
                .filter(unique())
                .filter(item => isDateKey(item.date))
                .map(item => ({
                    id: item.id,
                    date: item.date,
                    grams: readNumber(item.grams, LIMITS.grams),
                    label: normalizeName(item.label),
                    at: normalizeTime(item.at) || `${item.date}T00:00:00.000Z`
                }))
                .filter(item => item.grams !== null);
            // A missing food list means the defaults were never seeded; an empty list is a user choice.
            const foods = Array.isArray(protein.foods)
                ? protein.foods.filter(unique())
                    .map(item => ({ id: item.id, name: normalizeName(item.name), grams: readNumber(item.grams, LIMITS.grams) }))
                    .filter(item => item.name && item.grams !== null)
                : null;

            const sleep = data.sleep && typeof data.sleep === 'object' ? data.sleep : {};
            const sleepEntries = latestPerDate((Array.isArray(sleep.entries) ? sleep.entries : [])
                .filter(unique())
                .filter(item => isDateKey(item.date))
                .map(item => {
                    const times = readSleepTimes(item);
                    return times && {
                        id: item.id,
                        date: item.date,
                        ...times,
                        at: normalizeTime(item.at) || `${item.date}T00:00:00.000Z`
                    };
                })
                .filter(Boolean));

            return new FitnessLog({
                exercises,
                sets,
                goal: readNumber(protein.goal, LIMITS.goal) ?? DEFAULT_GOAL,
                foods,
                entries,
                sleepGoal: readNumber(sleep.goal, LIMITS.sleepGoal) ?? DEFAULT_SLEEP_GOAL,
                sleepEntries
            });
        }

        toData() {
            return {
                version: 1,
                exercises: this.exercises,
                sets: this.sets,
                protein: { goal: this.proteinGoal, foods: this.foods, entries: this.proteinEntries },
                sleep: { goal: this.sleepGoal, entries: this.sleepEntries }
            };
        }

        findExercise(exerciseId) {
            return this.exercises.find(item => item.id === exerciseId) || null;
        }

        findExerciseByName(name) {
            const key = normalizeName(name).toLocaleLowerCase('ko-KR');
            return this.exercises.find(item => item.name.toLocaleLowerCase('ko-KR') === key) || null;
        }

        // Adding an existing name returns that exercise, in whichever tab it is, instead of creating a duplicate.
        // Without a tab the name decides it.
        addExercise(name, kind = 'weight', category = null) {
            const cleanName = normalizeName(name);
            if (!cleanName || !Object.hasOwn(KINDS, kind)) return null;
            const existing = this.findExerciseByName(cleanName);
            if (existing) return { exercise: existing, created: false };
            const exercise = {
                id: createId(),
                name: cleanName,
                kind,
                category: readCategory(category, cleanName, kind),
                createdAt: new Date().toISOString()
            };
            this.exercises.push(exercise);
            return { exercise, created: true };
        }

        setExerciseCategory(exerciseId, category) {
            const exercise = this.findExercise(exerciseId);
            if (!exercise || !Object.hasOwn(CATEGORIES, category)) return null;
            exercise.category = category;
            return exercise;
        }

        renameExercise(exerciseId, name) {
            const exercise = this.findExercise(exerciseId);
            const cleanName = normalizeName(name);
            if (!exercise || !cleanName) return null;
            const duplicate = this.findExerciseByName(cleanName);
            if (duplicate && duplicate.id !== exerciseId) return null;
            exercise.name = cleanName;
            return exercise;
        }

        removeExercise(exerciseId) {
            const index = this.exercises.findIndex(item => item.id === exerciseId);
            if (index < 0) return null;
            const removedSets = this.sets.filter(item => item.exerciseId === exerciseId).length;
            this.sets = this.sets.filter(item => item.exerciseId !== exerciseId);
            return { exercise: this.exercises.splice(index, 1)[0], removedSets };
        }

        // Most recently used first, so today's exercises stay within reach.
        orderedExercises() {
            const lastUsed = new Map();
            this.sets.forEach(item => {
                const key = `${item.date}${item.at}`;
                if ((lastUsed.get(item.exerciseId) || '') < key) lastUsed.set(item.exerciseId, key);
            });
            return [...this.exercises].sort((a, b) =>
                (lastUsed.get(b.id) || '').localeCompare(lastUsed.get(a.id) || '')
                || a.createdAt.localeCompare(b.createdAt));
        }

        addSet(exerciseId, date, values) {
            const exercise = this.findExercise(exerciseId);
            const clean = exercise && isDateKey(date) ? readSetValues(exercise.kind, values) : null;
            if (!clean) return null;
            const set = { id: createId(), exerciseId, date, ...clean, at: new Date().toISOString() };
            this.sets.push(set);
            return { set, record: this.recordSetIds(exerciseId).has(set.id) };
        }

        // Edits keep the set's day and position; invalid values leave it unchanged.
        updateSet(setId, values) {
            const set = this.sets.find(item => item.id === setId);
            const exercise = set && this.findExercise(set.exerciseId);
            const clean = exercise ? readSetValues(exercise.kind, { ...set, ...values }) : null;
            if (!clean) return null;
            Object.assign(set, clean);
            return set;
        }

        // A new row repeats the day's last set, else opens with the nearest session's first set.
        nextSetValues(exerciseId, date) {
            const exercise = this.findExercise(exerciseId);
            if (!exercise) return null;
            const sameDay = this.setsFor(exerciseId, date);
            const sessions = this.sessions(exerciseId);
            const nearest = sessions.find(session => session.date < date) || sessions[sessions.length - 1];
            const source = sameDay[sameDay.length - 1] || nearest?.sets[0];
            return source ? readSetValues(exercise.kind, source) : { ...DEFAULT_SET_VALUES[exercise.kind] };
        }

        // The latest session before the given day, used for the "previous" column.
        previousSession(exerciseId, date) {
            return this.sessions(exerciseId).find(session => session.date < date) || null;
        }

        removeSet(setId) {
            const index = this.sets.findIndex(item => item.id === setId);
            return index < 0 ? null : this.sets.splice(index, 1)[0];
        }

        setsFor(exerciseId, date = null) {
            return this.sets
                .filter(item => item.exerciseId === exerciseId && (!date || item.date === date))
                .sort(chronological);
        }

        setsOnDate(date) {
            return this.sets.filter(item => item.date === date).sort(chronological);
        }

        lastSet(exerciseId) {
            const sets = this.setsFor(exerciseId);
            return sets[sets.length - 1] || null;
        }

        // Sessions grouped by day, newest first.
        sessions(exerciseId) {
            const byDate = new Map();
            this.setsFor(exerciseId).forEach(item => {
                if (!byDate.has(item.date)) byDate.set(item.date, []);
                byDate.get(item.date).push(item);
            });
            return [...byDate].map(([date, sets]) => ({ date, sets })).reverse();
        }

        best(exerciseId) {
            const exercise = this.findExercise(exerciseId);
            if (!exercise) return null;
            return this.setsFor(exerciseId).reduce((best, item) =>
                !best || compareSets(exercise.kind, item, best) > 0 ? item : best, null);
        }

        // A set is a record when it beats every earlier set; the very first set is not.
        recordSetIds(exerciseId) {
            const exercise = this.findExercise(exerciseId);
            const records = new Set();
            if (!exercise) return records;
            let best = null;
            this.setsFor(exerciseId).forEach(item => {
                if (best && compareSets(exercise.kind, item, best) > 0) records.add(item.id);
                if (!best || compareSets(exercise.kind, item, best) > 0) best = item;
            });
            return records;
        }

        static volume(sets) {
            return sets.reduce((total, item) => total + (item.weight ?? 0) * (item.reps ?? 0), 0);
        }

        addProtein(date, grams, label = '') {
            const clean = readNumber(grams, LIMITS.grams);
            if (!isDateKey(date) || clean === null) return null;
            const entry = { id: createId(), date, grams: clean, label: normalizeName(label), at: new Date().toISOString() };
            this.proteinEntries.push(entry);
            return entry;
        }

        removeProtein(entryId) {
            const index = this.proteinEntries.findIndex(item => item.id === entryId);
            return index < 0 ? null : this.proteinEntries.splice(index, 1)[0];
        }

        proteinOn(date) {
            return this.proteinEntries.filter(item => item.date === date).sort(chronological);
        }

        proteinTotal(date) {
            return roundGrams(this.proteinOn(date).reduce((total, item) => total + item.grams, 0));
        }

        setProteinGoal(grams) {
            const goal = readNumber(grams, LIMITS.goal);
            if (goal === null) return null;
            this.proteinGoal = goal;
            return goal;
        }

        // Saving a food with an existing name updates its amount.
        saveFood(name, grams) {
            const cleanName = normalizeName(name);
            const clean = readNumber(grams, LIMITS.grams);
            if (!cleanName || clean === null) return null;
            const existing = this.foods.find(item => item.name === cleanName);
            if (existing) {
                existing.grams = clean;
                return existing;
            }
            const food = { id: createId(), name: cleanName, grams: clean };
            this.foods.push(food);
            return food;
        }

        removeFood(foodId) {
            const index = this.foods.findIndex(item => item.id === foodId);
            return index < 0 ? null : this.foods.splice(index, 1)[0];
        }

        // `date` is the day the sleep ended: the night of the 7th into the 8th belongs to the 8th.
        sleepOn(date) {
            return this.sleepEntries.find(item => item.date === date) || null;
        }

        static sleepMinutes(entry) {
            return entry ? sleepMinutes(entry.bedtime, entry.wake) : 0;
        }

        // Recording a day that already has a sleep replaces its times. `at` is when the record
        // was last changed, which decides the copy kept when two devices recorded the same day.
        setSleep(date, bedtime, wake) {
            const times = isDateKey(date) ? readSleepTimes({ bedtime, wake }) : null;
            if (!times) return null;
            const at = new Date().toISOString();
            const existing = this.sleepOn(date);
            if (existing) {
                Object.assign(existing, times, { at });
                return { entry: existing, created: false };
            }
            const entry = { id: createId(), date, ...times, at };
            this.sleepEntries.push(entry);
            return { entry, created: true };
        }

        removeSleep(date) {
            const index = this.sleepEntries.findIndex(item => item.date === date);
            return index < 0 ? null : this.sleepEntries.splice(index, 1)[0];
        }

        // The form opens with the day's own times, else the nearest earlier night's, else the latest.
        nextSleepTimes(date) {
            const ordered = [...this.sleepEntries].sort(chronological).reverse();
            const source = this.sleepOn(date) || ordered.find(item => item.date < date) || ordered[0];
            return source ? { bedtime: source.bedtime, wake: source.wake } : { ...DEFAULT_SLEEP_TIMES };
        }

        setSleepGoal(minutes) {
            const goal = readNumber(minutes, LIMITS.sleepGoal);
            if (goal === null) return null;
            this.sleepGoal = goal;
            return goal;
        }
    }

    const EMPTY_DATA = Object.freeze({
        version: 1,
        exercises: [],
        sets: [],
        protein: { goal: DEFAULT_GOAL, foods: [], entries: [] },
        sleep: { goal: DEFAULT_SLEEP_GOAL, entries: [] }
    });
    const readData = data => FitnessLog.fromData(data && typeof data === 'object' ? data : EMPTY_DATA).toData();

    // Items added, edited or deleted locally since `base` are replayed onto `remote`;
    // everything else follows `remote`. A remote deletion wins over a local edit.
    function mergeList(base, local, remote) {
        const baseItems = new Map(base.map(item => [item.id, JSON.stringify(item)]));
        const localItems = new Map(local.map(item => [item.id, item]));
        const merged = remote
            .filter(item => !(baseItems.has(item.id) && !localItems.has(item.id)))
            .map(item => {
                const mine = localItems.get(item.id);
                return mine && baseItems.has(item.id) && baseItems.get(item.id) !== JSON.stringify(mine) ? mine : item;
            });
        const ids = new Set(merged.map(item => item.id));
        local.forEach(item => {
            if (!baseItems.has(item.id) && !ids.has(item.id)) merged.push(item);
        });
        return merged;
    }

    // Combines the changes made on this device with a newer server copy, so a phone and
    // a computer saving in turn never erase each other's records.
    function mergeData(base, local, remote) {
        const [b, l, r] = [readData(base), readData(local), readData(remote ?? base)];
        let exercises = mergeList(b.exercises, l.exercises, r.exercises);
        let sets = mergeList(b.sets, l.sets, r.sets);

        // The same exercise created on two devices becomes one; the first (server) copy keeps its id.
        const byName = new Map();
        const renamed = new Map();
        exercises = exercises.filter(item => {
            const key = item.name.toLocaleLowerCase('ko-KR');
            if (!byName.has(key)) {
                byName.set(key, item.id);
                return true;
            }
            renamed.set(item.id, byName.get(key));
            return false;
        });
        sets = sets.map(item => renamed.has(item.exerciseId) ? { ...item, exerciseId: renamed.get(item.exerciseId) } : item);

        const foodNames = new Set();
        const foods = mergeList(b.protein.foods, l.protein.foods, r.protein.foods)
            .filter(item => !foodNames.has(item.name) && foodNames.add(item.name));

        return readData({
            version: 1,
            exercises,
            sets,
            protein: {
                goal: l.protein.goal !== b.protein.goal ? l.protein.goal : r.protein.goal,
                foods,
                entries: mergeList(b.protein.entries, l.protein.entries, r.protein.entries)
            },
            sleep: {
                goal: l.sleep.goal !== b.sleep.goal ? l.sleep.goal : r.sleep.goal,
                entries: mergeList(b.sleep.entries, l.sleep.entries, r.sleep.entries)
            }
        });
    }

    window.FitnessModel = Object.freeze({
        mergeData,
        sleepMinutes,
        guessCategory,
        CATEGORIES,
        KINDS,
        LIMITS,
        NAME_MAX_LENGTH,
        SUGGESTED_EXERCISES,
        FitnessLog
    });
})();
