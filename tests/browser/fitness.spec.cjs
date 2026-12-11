const { test, expect } = require('@playwright/test');

const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('fitnessLog.v1')));

test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: new Date('2026-11-20T12:00:00') });
    await page.route('https://**', route => route.abort());
    await page.goto('/plan/');
    await page.evaluate(() => {
        localStorage.removeItem('fitnessLog.v1');
        localStorage.removeItem('linkedPlans.activeCategory.v1');
    });
    await page.reload();
    await page.locator('#fitnessTab').click();
});

const logSets = page => page.locator('.log-set');

// Neither clock time is cut off inside its field.
const timesFit = page => page.evaluate(() => [...document.querySelectorAll('.time-input')].every(input => {
    const field = input.closest('.stepper-value').getBoundingClientRect();
    const box = input.getBoundingClientRect();
    return box.left >= field.left && box.right <= field.right;
}));

test('workout tab records sets from one form and lists them by exercise below', async ({ page }) => {
    await expect(page.locator('.composer')).toBeHidden();
    await expect(page.locator('.routine-manager')).toBeHidden();
    await expect(page.locator('#categoryPanel')).toBeHidden();
    await expect(page.locator('#planTitle')).toHaveText('운동 기록');
    await expect(page.locator('.log-empty')).toBeVisible();

    await page.locator('.suggestion-chip', { hasText: /^벤치프레스/ }).click();
    await expect(page.locator('#recordSetButton')).toBeFocused();
    await expect(page.locator('#recordSetButton')).toHaveText('1세트 기록');
    await expect(page.locator('#entry-weight')).toHaveValue('20');
    await expect(page.locator('#entry-reps')).toHaveValue('10');

    // The numbers stay after recording, so the same set again is one tap.
    await page.locator('#entry-weight').fill('60');
    await page.locator('#recordSetButton').click();
    await expect(logSets(page)).toHaveCount(1);
    await expect(logSets(page).first()).toContainText('60kg × 10회');
    await expect(page.locator('#entry-weight')).toHaveValue('60');
    await expect(page.locator('#recordSetButton')).toHaveText('2세트 기록');
    await expect(page.locator('#recordSetButton')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(logSets(page)).toHaveCount(2);

    await page.getByRole('button', { name: '무게 2.5kg 늘리기' }).click();
    await expect(page.locator('#entry-weight')).toHaveValue('62.5');
    await page.locator('#entry-reps').press('Enter');
    await expect(logSets(page)).toHaveCount(3);
    await expect(logSets(page).nth(2).locator('.record-badge')).toHaveText('PR');
    await expect(page.locator('.fitness-summary')).toHaveText('3세트 · 볼륨 1,825kg');
    await expect(page.locator('.exercise-meta .is-best')).toContainText('62.5kg × 10회');
    await expect(page.locator('.log-group-meta')).toHaveText('3세트 · 1,825kg');
    await expect(page.locator('#fitnessTabCount')).toHaveText('3');

    // An invalid number is pointed out and nothing is recorded.
    await page.locator('#entry-reps').fill('0');
    await page.locator('#recordSetButton').click();
    await expect(page.locator('#setError')).toContainText('횟수(1회 이상)');
    await expect(page.locator('#entry-reps')).toHaveAttribute('aria-invalid', 'true');
    await expect(logSets(page)).toHaveCount(3);
    await page.locator('#entry-reps').fill('10');
    await expect(page.locator('#setError')).toBeHidden();

    // Tapping a line loads it into the form; saving changes only that set.
    await logSets(page).nth(1).click();
    await expect(page.locator('.editing-badge')).toHaveText('2세트 수정 중');
    await expect(page.locator('#entry-weight')).toHaveValue('60');
    await expect(page.locator('#recordSetButton')).toHaveText('2세트 수정 저장');
    await expect(logSets(page).nth(1)).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#entry-reps').fill('12');
    await page.locator('#recordSetButton').click();
    await expect(logSets(page).nth(1)).toContainText('60kg × 12회');
    await expect(logSets(page)).toHaveCount(3);
    await expect(page.locator('#recordSetButton')).toHaveText('4세트 기록');
    await expect(page.locator('#entry-weight')).toHaveValue('62.5');

    await logSets(page).first().click();
    await page.getByRole('button', { name: '취소' }).click();
    await expect(page.locator('.editing-badge')).toHaveCount(0);
    await expect(logSets(page).first()).toBeFocused();
    await logSets(page).first().click();
    await page.getByRole('button', { name: '삭제', exact: true }).click();
    await expect(logSets(page)).toHaveCount(2);
    await expect(page.locator('#recordSetButton')).toHaveText('3세트 기록');

    // Exercises are grouped in the order they were first done today.
    await page.locator('#exerciseCategory-back').click();
    await page.locator('.suggestion-chip', { hasText: '풀업' }).click();
    await page.locator('#recordSetButton').click();
    await page.locator('#exerciseCategory-chest').click();
    await expect(page.locator('.exercise-chip[aria-pressed="true"]')).toContainText('벤치프레스');
    await page.locator('#recordSetButton').click();
    await expect(page.locator('.log-group h5')).toHaveText(['벤치프레스', '풀업']);
    await expect(page.locator('.log-group').first().locator('.log-set')).toHaveCount(3);

    await page.reload();
    await expect(page.locator('#fitnessTab')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.log-group h5')).toHaveText(['벤치프레스', '풀업']);
    await expect(page.locator('.log-group').first().locator('.log-set-value')).toHaveText(['60kg × 12회', '62.5kg × 10회', '62.5kg × 10회']);
    expect((await stored(page)).sets.filter(set => set.weight !== undefined).map(set => [set.date, set.weight, set.reps])).toEqual([
        ['2026-11-20', 60, 12], ['2026-11-20', 62.5, 10], ['2026-11-20', 62.5, 10]]);

    await page.locator('#personalTab').click();
    await expect(page.locator('.composer')).toBeVisible();
    await expect(page.locator('#fitnessPanel')).toBeHidden();
});

test('past days can be logged, show in the week strip and seed the next session', async ({ page }) => {
    await page.locator('#exerciseCategory-back').click();
    await page.locator('.suggestion-chip', { hasText: '풀업' }).click();
    await expect(page.locator('#fitnessNextDay')).toBeDisabled();
    await expect(page.locator('#fitness-day-2026-11-22')).toBeDisabled();
    await page.locator('#fitnessPrevDay').click();
    await expect(page.locator('.fitness-date')).toContainText('11월 19일 목요일');
    await page.locator('#entry-reps').fill('8');
    await page.locator('#recordSetButton').click();
    await expect(page.locator('#workoutLogTitle')).toHaveText('11/19 기록');
    await expect(page.locator('#fitness-day-2026-11-19')).toHaveClass(/has-workout/);
    await expect(page.locator('#fitness-day-2026-11-20')).not.toHaveClass(/has-workout/);

    await page.locator('.fitness-today-button').click();
    await expect(page.locator('#workoutLogTitle')).toHaveText('오늘의 기록');
    await expect(page.locator('.log-empty')).toBeVisible();
    await expect(page.locator('.exercise-meta')).toContainText('지난번 11/19');
    await expect(page.locator('.exercise-meta')).toContainText('8회');
    await expect(page.locator('#entry-reps')).toHaveValue('8');
    await page.locator('#recordSetButton').click();
    await expect(page.locator('.log-set-previous')).toHaveText(['지난번 8회']);
    await page.getByRole('button', { name: '횟수 1회 늘리기' }).click();
    await page.locator('#recordSetButton').click();
    await expect(logSets(page).nth(1).locator('.record-badge')).toHaveText('PR');
    await expect(page.locator('#fitnessTabCount')).toHaveText('2');
    expect((await stored(page)).sets.map(set => set.reps)).toEqual([8, 8, 9]);

    await page.locator('#exerciseHistoryToggle').click();
    await page.getByRole('button', { name: '11월 19일 목요일로 이동' }).click();
    await expect(logSets(page)).toHaveCount(1);
    await expect(logSets(page).first()).toContainText('8회');

    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: '풀업 종목 삭제' }).click();
    expect((await stored(page)).sets).toHaveLength(0);
    await expect(page.locator('.exercise-form')).toBeVisible();
});

// A log saved before body-part tabs existed: no exercise has a category yet.
const logWithoutCategories = () => ({
    version: 1,
    exercises: [
        ['bench', '벤치프레스', 'weight'], ['legcurl', '레그컬', 'weight'], ['raise', '행잉 레그레이즈', 'reps'],
        ['swing', '케틀벨 스윙', 'weight'], ['upright', '업라이트 로우', 'weight'], ['run', '러닝', 'cardio']
    ].map(([id, name, kind], index) => ({ id, name, kind, createdAt: `2026-11-0${index + 1}T00:00:00.000Z` })),
    sets: [
        { id: 's1', exerciseId: 'bench', date: '2026-11-18', weight: 60, reps: 10, at: '2026-11-18T10:00:00.000Z' },
        { id: 's2', exerciseId: 'legcurl', date: '2026-11-19', weight: 30, reps: 12, at: '2026-11-19T10:00:00.000Z' }
    ],
    protein: { goal: 100, foods: [], entries: [] }
});

const chipNames = page => page.locator('.exercise-chip:not(.exercise-chip-add) .exercise-chip-name');

test('exercises are picked by body-part tab, and ones saved before tabs are sorted by name', async ({ page }) => {
    await page.evaluate(data => localStorage.setItem('fitnessLog.v1', JSON.stringify(data)), logWithoutCategories());
    await page.reload();

    // The tab opens on the latest exercise's part and lists only that part.
    await expect(page.locator('.category-tab')).toHaveText(['가슴', '등', '하체', '어깨', '팔', '기타']);
    await expect(page.locator('#exerciseCategory-legs')).toHaveAttribute('aria-selected', 'true');
    await expect(chipNames(page)).toHaveText(['레그컬']);
    await expect(page.locator('.exercise-card h4')).toHaveText('레그컬');

    await page.locator('#exerciseCategory-legs').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#exerciseCategory-shoulders')).toBeFocused();
    await expect(page.locator('#exerciseCategory-shoulders')).toHaveAttribute('aria-selected', 'true');
    await expect(chipNames(page)).toHaveText(['업라이트 로우']);
    await page.keyboard.press('End');
    await expect(page.locator('#exerciseCategory-other')).toBeFocused();
    await expect(chipNames(page)).toHaveText(['행잉 레그레이즈', '케틀벨 스윙', '러닝']);

    // 기타 is sorted in one list whose rows stay put, so a wrong tap is fixed in place.
    await page.locator('#sortOtherButton').click();
    await expect(page.locator('#sort-raise-other')).toBeFocused();
    await expect(page.locator('.category-sort-name')).toHaveText(['행잉 레그레이즈', '케틀벨 스윙', '러닝']);
    await expect(page.locator('#sort-swing-other')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#sort-swing-chest').click();
    await page.locator('#sort-swing-legs').click();
    await expect(page.locator('#sort-swing-legs')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#sort-swing-chest')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#sort-swing-legs')).toBeFocused();
    await expect(page.locator('.category-sort-name')).toHaveText(['행잉 레그레이즈', '케틀벨 스윙', '러닝']);
    await page.locator('#categorySortDone').click();
    await expect(page.locator('#exerciseCategory-other')).toBeFocused();
    await expect(chipNames(page)).toHaveText(['행잉 레그레이즈', '러닝']);
    await page.locator('#exerciseCategory-legs').click();
    await expect(chipNames(page)).toHaveText(['레그컬', '케틀벨 스윙']);

    // The pencil edits the name and the part together, and the exercise stays chosen in its new tab.
    await page.locator('#exerciseCategory-shoulders').click();
    await page.getByRole('button', { name: '업라이트 로우 이름·부위 수정' }).click();
    await expect(page.locator('#editCategory-shoulders')).toBeChecked();
    await page.locator('#renameExercise').fill('바벨 업라이트 로우');
    await page.locator('.category-option', { has: page.locator('#editCategory-back') }).click();
    await page.getByRole('button', { name: '저장' }).click();
    await expect(page.locator('#exerciseCategory-back')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.exercise-card h4')).toHaveText('바벨 업라이트 로우');

    // An empty tab opens its add form with that part's suggestions; a typed name joins the open tab.
    await page.locator('#exerciseCategory-shoulders').click();
    await expect(page.locator('label[for="exerciseName"]')).toHaveText('새 어깨 종목');
    await expect(page.locator('.suggestion-chip').first()).toContainText('오버헤드프레스');
    await page.locator('#exerciseName').fill('머신 프레스');
    await page.locator('#exerciseName').press('Enter');
    await expect(page.locator('#exerciseCategory-shoulders')).toHaveAttribute('aria-selected', 'true');
    await expect(chipNames(page)).toHaveText(['머신 프레스']);

    // A name that already exists opens that exercise in its own tab.
    await page.locator('#addExerciseToggle').click();
    await page.locator('#exerciseName').fill('벤치프레스');
    await page.locator('#exerciseName').press('Enter');
    await expect(page.locator('#exerciseCategory-chest')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.exercise-card h4')).toHaveText('벤치프레스');

    // Editing a set from the day's log opens its exercise's tab.
    await page.locator('#recordSetButton').click();
    await page.locator('#exerciseCategory-legs').click();
    await logSets(page).first().click();
    await expect(page.locator('#exerciseCategory-chest')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.editing-badge')).toHaveText('1세트 수정 중');

    expect(Object.fromEntries((await stored(page)).exercises.map(item => [item.name, item.category]))).toEqual({
        '벤치프레스': 'chest', '레그컬': 'legs', '행잉 레그레이즈': 'other', '케틀벨 스윙': 'legs',
        '바벨 업라이트 로우': 'back', '러닝': 'other', '머신 프레스': 'shoulders'
    });
});

test('protein quick add, custom foods, goal and deletions persist', async ({ page }) => {
    // A wide screen shows both cards at once and needs no switch.
    await expect(page.locator('#fitnessSwitch')).toBeHidden();
    await expect(page.locator('.workout-card')).toBeVisible();
    await expect(page.locator('.diet-card .protein-section')).toBeVisible();
    await page.getByRole('button', { name: '닭가슴살 100g 23g 추가' }).click();
    await page.getByRole('button', { name: '닭가슴살 100g 23g 추가' }).click();
    await expect(page.locator('#proteinTotal')).toHaveText('46');
    await page.locator('#proteinName').fill('연어 스테이크');
    await page.locator('#proteinGrams').fill('30.5');
    await page.locator('#proteinGrams').press('Enter');
    await expect(page.locator('#proteinTotal')).toHaveText('76.5');
    await expect(page.locator('.protein-status')).toHaveText('23.5g 남았어요');
    await expect(page.getByRole('button', { name: '연어 스테이크 30.5g 추가' })).toBeVisible();

    await page.locator('#proteinGoalButton').click();
    await page.locator('#proteinGoalInput').fill('70');
    await page.locator('#proteinGoalInput').press('Enter');
    await expect(page.locator('.protein-status')).toHaveText('목표 달성!');

    await page.locator('#editFoodsButton').click();
    await page.getByRole('button', { name: '계란 1개 빠른 추가에서 지우기' }).click();
    await page.locator('#editFoodsButton').click();
    await expect(page.getByRole('button', { name: /계란 1개/ })).toHaveCount(0);
    await page.getByRole('button', { name: '닭가슴살 100g 23g 삭제' }).first().click();

    await page.reload();
    await expect(page.locator('#proteinTotal')).toHaveText('53.5');
    await expect(page.locator('#proteinGoalButton')).toContainText('목표 70g');
    await expect(page.locator('.entry-label')).toHaveText(['닭가슴살 100g', '연어 스테이크']);
    await expect(page.locator('#fitness-day-2026-11-20 .fitness-day-protein span')).toHaveAttribute('style', /width: 76\.4/);
    const data = await stored(page);
    expect(data.protein.goal).toBe(70);
    expect(data.protein.foods.map(food => food.name)).not.toContain('계란 1개');
});

test('sleep is recorded once a day from two clock times and measured against a goal', async ({ page }) => {
    await expect(page.locator('.diet-card .sleep-section')).toBeVisible();
    await expect(page.locator('#sleepTotal')).toHaveText('–');
    await expect(page.locator('#sleepStatus')).toHaveText('아직 기록이 없어요');
    await expect(page.locator('#sleepGoalButton')).toContainText('목표 7시간');
    await expect(page.locator('#sleep-bedtime')).toHaveValue('23:00');
    await expect(page.locator('#sleep-wake')).toHaveValue('07:00');
    await expect(page.locator('#sleepPreview')).toHaveText('8시간');
    await expect(page.locator('.sleep-form .fitness-label')).toContainText('어젯밤 → 오늘 아침');

    // The ± buttons move to the next ten-minute mark, and the duration follows before recording.
    await page.locator('#sleep-bedtime').fill('23:34');
    await page.getByRole('button', { name: '잠든 시각 10분 늦추기' }).click();
    await expect(page.locator('#sleep-bedtime')).toHaveValue('23:40');
    await page.getByRole('button', { name: '일어난 시각 10분 늦추기' }).click();
    await expect(page.locator('#sleep-wake')).toHaveValue('07:10');
    await expect(page.locator('#sleepPreview')).toHaveText('7시간 30분');
    await expect(page.locator('#sleepTotal')).toHaveText('–');
    await page.locator('#recordSleepButton').click();
    await expect(page.locator('#sleepTotal')).toHaveText('7시간 30분');
    await expect(page.locator('#sleepStatus')).toHaveText('23:40 → 07:10 · 목표 달성!');
    await expect(page.locator('.sleep-track')).toHaveAttribute('aria-valuenow', '100');
    await expect(page.locator('#recordSleepButton')).toHaveText('수정 저장');
    await expect(page.locator('#recordSleepButton')).toBeFocused();

    // Recording again changes the day's one record; a bedtime after midnight counts from that morning.
    await page.locator('#sleep-bedtime').fill('01:10');
    await page.locator('#sleep-bedtime').press('Enter');
    await expect(page.locator('#sleepTotal')).toHaveText('6시간');
    await expect(page.locator('#sleepStatus')).toHaveText('01:10 → 07:10 · 목표보다 1시간 부족해요');
    await expect(page.locator('.sleep-track')).toHaveAttribute('aria-valuenow', '86');
    expect((await stored(page)).sleep.entries).toHaveLength(1);

    // Missing or identical times are pointed out and the record stays as it was.
    await page.locator('#sleep-wake').fill('');
    await expect(page.locator('#sleepPreview')).toHaveText('–');
    await page.locator('#recordSleepButton').click();
    await expect(page.locator('#sleepError')).toHaveText('잠든 시각과 일어난 시각을 모두 입력해 주세요.');
    await expect(page.locator('#sleep-wake')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#sleep-bedtime')).not.toHaveAttribute('aria-invalid', 'true');
    await page.locator('#sleep-wake').fill('01:10');
    await expect(page.locator('#sleepError')).toBeHidden();
    await page.locator('#recordSleepButton').click();
    await expect(page.locator('#sleepError')).toHaveText('잠든 시각과 일어난 시각이 같아요.');
    await expect(page.locator('#sleepTotal')).toHaveText('6시간');
    await page.locator('#sleep-wake').fill('07:10');

    await page.locator('#sleepGoalButton').click();
    await page.locator('#sleepGoalInput').fill('99');
    await page.locator('#sleepGoalInput').press('Enter');
    await expect(page.locator('#sleepGoalInput')).toBeFocused();
    await page.locator('#sleepGoalInput').fill('5.5');
    await page.locator('#sleepGoalInput').press('Enter');
    await expect(page.locator('#sleepGoalButton')).toContainText('목표 5시간 30분');
    await expect(page.locator('#sleepStatus')).toHaveText('01:10 → 07:10 · 목표 달성!');

    // Each day has its own night; a day without one opens with the nearest night's times.
    await page.locator('#fitnessPrevDay').click();
    await expect(page.locator('#sleepStatus')).toHaveText('아직 기록이 없어요');
    await expect(page.locator('.sleep-form .fitness-label')).toContainText('11/18 밤 → 11/19 아침');
    await expect(page.locator('#sleep-bedtime')).toHaveValue('01:10');
    await page.locator('#sleep-bedtime').fill('22:30');
    await page.locator('#sleep-wake').fill('06:00');
    await page.locator('#recordSleepButton').click();
    await expect(page.locator('#sleepTotal')).toHaveText('7시간 30분');

    await page.reload();
    await expect(page.locator('#sleepTotal')).toHaveText('6시간');
    await expect(page.locator('#sleepGoalButton')).toContainText('목표 5시간 30분');
    await expect(page.locator('#sleep-bedtime')).toHaveValue('01:10');
    let data = await stored(page);
    expect(data.sleep.goal).toBe(330);
    expect(data.sleep.entries.map(entry => [entry.date, entry.bedtime, entry.wake]).sort()).toEqual([
        ['2026-11-19', '22:30', '06:00'],
        ['2026-11-20', '01:10', '07:10']
    ]);

    // Deleting clears only that day and the form falls back to the night before.
    await page.locator('.sleep-section').getByRole('button', { name: '삭제' }).click();
    await expect(page.locator('#sleepStatus')).toHaveText('아직 기록이 없어요');
    await expect(page.locator('#recordSleepButton')).toHaveText('수면 기록');
    await expect(page.locator('#sleep-bedtime')).toHaveValue('22:30');
    data = await stored(page);
    expect(data.sleep.entries.map(entry => entry.date)).toEqual(['2026-11-19']);
});

test('sleep is the lower part of the diet card, and its two times share a row only where both fit', async ({ page }) => {
    const layout = () => page.evaluate(() => {
        const protein = document.querySelector('.protein-section');
        const sleep = document.querySelector('.sleep-section');
        const top = id => document.getElementById(id).getBoundingClientRect().top;
        return {
            panes: document.querySelectorAll('#fitnessPanes > .fitness-pane').length,
            sameCard: sleep.parentElement === protein.parentElement && sleep.parentElement.matches('.fitness-card.diet-card'),
            below: sleep.getBoundingClientRect().top >= protein.getBoundingClientRect().bottom,
            sideBySide: Math.abs(top('sleep-bedtime') - top('sleep-wake')) < 1
        };
    });
    await page.getByRole('button', { name: '닭가슴살 100g 23g 추가' }).click();
    await page.locator('#recordSleepButton').click();
    await expect(page.locator('#sleepTotal')).toHaveText('8시간');
    await expect(page.locator('#proteinTotal')).toHaveText('23');

    expect(await layout()).toEqual({ panes: 2, sameCard: true, below: true, sideBySide: true });
    expect(await timesFit(page)).toBe(true);

    await page.setViewportSize({ width: 920, height: 720 });
    expect(await layout()).toEqual({ panes: 2, sameCard: true, below: true, sideBySide: false });
    expect(await timesFit(page)).toBe(true);
    await expect(page.locator('#fitnessSwitch')).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    const paneState = page => page.evaluate(() => {
        const strip = document.getElementById('fitnessPanes');
        const shown = [...strip.children].find(pane => !pane.inert);
        return {
            left: strip.scrollLeft,
            width: strip.clientWidth,
            height: strip.offsetHeight,
            shownHeight: shown.offsetHeight,
            inert: [...strip.children].map(pane => pane.inert),
            pageFits: document.documentElement.scrollWidth <= innerWidth
        };
    });

    test('workout and diet sit side by side and switch with a swipe or the switch', async ({ page, context }) => {
        const workoutSwitch = page.locator('#fitnessSwitch-workout');
        const proteinSwitch = page.locator('#fitnessSwitch-protein');
        await expect(page.locator('.fitness-switch-button')).toHaveText(['운동0세트', '식단·수면0/100g']);
        await expect(workoutSwitch).toHaveAttribute('aria-pressed', 'true');
        await page.locator('.suggestion-chip', { hasText: /^벤치프레스/ }).click();
        await page.locator('#recordSetButton').click();
        await page.locator('#recordSetButton').click();
        await expect(workoutSwitch).toContainText('2세트');

        // Only the workout card shows; the diet card is a swipe away and out of reach until then.
        let state = await paneState(page);
        expect(state).toMatchObject({ left: 0, inert: [false, true], pageFits: true });
        expect(state.height).toBe(state.shownHeight);

        await proteinSwitch.click();
        await expect(proteinSwitch).toHaveAttribute('aria-pressed', 'true');
        await expect.poll(async () => (await paneState(page)).inert).toEqual([true, false]);
        state = await paneState(page);
        expect(state.left).toBe(state.width);
        expect(state.height).toBe(state.shownHeight);

        // Recording on the diet card redraws the tab and stays on the diet card.
        await page.getByRole('button', { name: '닭가슴살 100g 23g 추가' }).click();
        await expect(page.locator('#proteinTotal')).toHaveText('23');
        await expect(proteinSwitch).toContainText('23/100g');
        await expect(proteinSwitch).toHaveAttribute('aria-pressed', 'true');
        state = await paneState(page);
        expect(state).toMatchObject({ left: state.width, inert: [true, false], pageFits: true });

        // Sleep is further down the same card: recording it also stays there, with each time on its own row.
        await page.locator('#recordSleepButton').click();
        await expect(page.locator('#sleepTotal')).toHaveText('8시간');
        await expect(page.locator('#recordSleepButton')).toHaveText('수정 저장');
        await expect(proteinSwitch).toHaveAttribute('aria-pressed', 'true');
        state = await paneState(page);
        expect(state).toMatchObject({ left: state.width, inert: [true, false], pageFits: true });
        expect(state.height).toBe(state.shownHeight);
        expect(await timesFit(page)).toBe(true);
        expect(await page.evaluate(() => {
            const top = id => document.getElementById(id).getBoundingClientRect().top;
            return top('sleep-wake') > top('sleep-bedtime');
        })).toBe(true);
        await page.evaluate(() => window.scrollTo(0, 0));

        // A real touch swipe goes back and forth.
        const cdp = await context.newCDPSession(page);
        const box = await page.locator('#fitnessPanes').boundingBox();
        const swipe = xDistance => cdp.send('Input.synthesizeScrollGesture', {
            x: xDistance > 0 ? 60 : 330, y: Math.round(box.y + 120), xDistance, yDistance: 0, gestureSourceType: 'touch', speed: 1200
        });
        await swipe(260);
        await expect(workoutSwitch).toHaveAttribute('aria-pressed', 'true');
        await expect.poll(async () => (await paneState(page)).inert).toEqual([false, true]);
        expect((await paneState(page)).left).toBe(0);
        await swipe(-260);
        await expect(proteinSwitch).toHaveAttribute('aria-pressed', 'true');
        await expect.poll(async () => (await paneState(page)).inert).toEqual([true, false]);
        state = await paneState(page);
        expect(state.height).toBe(state.shownHeight);
        expect(state.pageFits).toBe(true);
    });

    test('the six body-part tabs and the sorting list fit a phone without scrolling sideways', async ({ page }) => {
        await page.evaluate(data => localStorage.setItem('fitnessLog.v1', JSON.stringify(data)), logWithoutCategories());
        await page.reload();
        // Every label shows whole, and the tabs and each row of parts stay inside the entry box.
        const fits = () => page.evaluate(() => {
            const box = document.querySelector('.workout-entry').getBoundingClientRect();
            const inside = element => {
                const rect = element.getBoundingClientRect();
                return rect.left >= box.left && rect.right <= box.right;
            };
            const buttons = [...document.querySelectorAll('.category-tab, .category-sort-option')];
            return buttons.length > 0
                && buttons.every(button => button.scrollWidth <= button.clientWidth && inside(button))
                && document.documentElement.scrollWidth <= innerWidth;
        });
        await expect(page.locator('.category-tab')).toHaveCount(6);
        expect(await fits()).toBe(true);
        await page.locator('#exerciseCategory-other').click();
        await page.locator('#sortOtherButton').click();
        await expect(page.locator('.category-sort-option')).toHaveCount(18);
        expect(await fits()).toBe(true);
    });
});
