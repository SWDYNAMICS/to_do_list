// Sends chosen elements of a line, with their notes, to the TIL desk as one record.
// The line heading gets a TIL button (only when the line has notes); it opens a panel where the
// elements with notes not yet sent are already ticked, so most of the time one press posts them.
(function initializePlanTil() {
    const app = window.PlanApp;
    const { state, announce, savePlans, formatPosition, closeOpenForms } = app;
    const { TITLE_MAX_LENGTH, CATEGORY_MAX_LENGTH, hasUnsentNote, buildRecord } = window.PlanTilRecord;
    const categories = window.TilCategories;
    const { LOCATION } = window.TilRecordData;
    const library = window.TilLibrary.create();
    const BOOK_ICON = 'M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3M9 7h6';

    // TIL records, read when a panel opens: for category suggestions, and the library must load before it saves.
    let loading = null;
    let tilRecords = [];
    let saving = false;

    function loadRecords() {
        loading = library.load().then(data => {
            tilRecords = data.records;
            fillCategoryOptions();
            return data;
        });
        loading.catch(error => {
            console.error('TIL 기록 불러오기 실패', error);
            loading = null; // tried again on the next open or save
        });
        return loading;
    }

    const pad = value => String(value).padStart(2, '0');
    const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
    const render = focusElementId => app.board.render(focusElementId ? { focusElementId } : {});

    function h(tag, props = {}, ...children) {
        const element = document.createElement(tag);
        Object.entries(props).forEach(([key, value]) => {
            if (value === null || value === undefined || value === false) return;
            if (key === 'class') element.className = value;
            else if (key === 'text') element.textContent = value;
            else if (key === 'for') element.htmlFor = value;
            else if (key.startsWith('on')) element.addEventListener(key.slice(2), value);
            else if (key.startsWith('aria-') || key === 'role' || key === 'list') element.setAttribute(key, value);
            else element[key] = value;
        });
        element.append(...children.flat().filter(child => child !== null && child !== undefined && child !== false));
        return element;
    }

    function bookIcon() {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', BOOK_ICON);
        svg.append(path);
        return svg;
    }

    function open(chain, lineTitle) {
        closeOpenForms();
        state.tilDraft = {
            chainId: chain.id,
            title: lineTitle.slice(0, TITLE_MAX_LENGTH),
            category: '',
            selected: new Set(chain.toArray().filter(hasUnsentNote).map(node => node.id)),
            error: ''
        };
        loadRecords();
        render(`til-pick-${chain.id}-0`);
    }

    function close(chain) {
        state.tilDraft = null;
        render(`til-open-${chain.id}`);
    }

    // Shown in the line heading only when the line has at least one note.
    function createButton(chain, lineTitle) {
        if (!chain.toArray().some(node => node.notes?.length)) return null;
        const isOpen = state.tilDraft?.chainId === chain.id;
        return h('button', {
            type: 'button',
            id: `til-open-${chain.id}`,
            class: 'til-chain-button',
            title: 'TIL로 보내기',
            'aria-label': `${lineTitle} TIL로 보내기`,
            'aria-expanded': String(isOpen),
            'aria-controls': `til-form-${chain.id}`,
            onclick: () => {
                if (saving) return;
                if (isOpen) close(chain);
                else open(chain, lineTitle);
            }
        }, bookIcon(), h('span', { text: 'TIL' }));
    }

    function noteSummary(node) {
        const notes = node.notes || [];
        if (!notes.length) return '메모 없음';
        const sent = notes.filter(note => note.tilAt).length;
        if (sent === notes.length) return `메모 ${notes.length}개 · TIL 보냄`;
        return `메모 ${notes.length}개${sent ? ` · 새 메모 ${notes.length - sent}개` : ''}`;
    }

    const submitLabel = count => (saving ? '올리는 중…' : `데스크에 올리기 · ${count}개`);

    function fillCategoryOptions() {
        const list = document.querySelector('.til-category-options');
        if (!list) return;
        list.replaceChildren(...categories.catalog(tilRecords.filter(record => record.location !== LOCATION.ARCHIVE))
            .map(item => h('option', { value: item.name })));
    }

    function showError(form, message, field) {
        state.tilDraft.error = message;
        form.querySelector('.til-error').textContent = message;
        announce(message);
        field?.focus();
    }

    async function submit(chain, form) {
        const draft = state.tilDraft;
        if (!draft || saving) return;
        const nodes = chain.toArray().filter(node => draft.selected.has(node.id));
        if (!nodes.length) {
            showError(form, '보낼 요소를 하나 이상 골라 주세요.', form.querySelector('.til-item input'));
            return;
        }
        const title = draft.title.trim();
        if (!title) {
            showError(form, 'TIL 제목을 입력해 주세요.', form.querySelector('.til-title-input'));
            return;
        }

        saving = true;
        draft.error = '';
        form.querySelector('.til-error').textContent = '';
        const button = form.querySelector('.til-submit');
        button.disabled = true;
        button.textContent = submitLabel(nodes.length);
        try {
            await (loading || loadRecords());
            // Reuse the spelling of an existing TIL category, as the TIL page does.
            const known = categories.catalog(tilRecords).find(item => item.key === categories.key(draft.category));
            const record = buildRecord({
                id: globalThis.crypto?.randomUUID?.() ?? String(Date.now()),
                title,
                category: known?.name || categories.clean(draft.category),
                date: today(),
                nodes
            });
            await library.update(record.id, record);
            tilRecords = [record, ...tilRecords];

            // The plans may have been reloaded from another device while the record was saving.
            const current = state.plans.findChain(chain.id) || chain;
            current.markSentToTil(nodes.map(node => node.id));
            savePlans();
            saving = false;
            state.tilDraft = null;
            state.tilNotice = { chainId: chain.id, recordId: record.id, title: record.title };
            render(`til-notice-${chain.id}`);
            announce(`‘${record.title}’ 기록을 TIL 데스크에 올렸습니다.`);
        } catch (error) {
            console.error('TIL 저장 실패', error);
            saving = false;
            const message = error.name === 'TilConflictError'
                ? error.message : 'TIL에 올리지 못했습니다. 잠시 후 다시 시도해 주세요.';
            if (state.tilDraft !== draft) {
                announce(message);
                return;
            }
            button.disabled = false;
            button.textContent = submitLabel(draft.selected.size);
            showError(form, message, button);
        }
    }

    // The panel between the line heading and its cards; its choices live in state.tilDraft so they survive redraws.
    function createPanel(chain) {
        const draft = state.tilDraft;
        if (draft?.chainId !== chain.id) return null;
        const nodes = chain.toArray();
        const headingId = `til-heading-${chain.id}`;
        const count = () => nodes.filter(node => draft.selected.has(node.id)).length;
        const submitButton = h('button', { type: 'submit', class: 'til-submit', disabled: saving, text: submitLabel(count()) });

        const items = nodes.map((node, index) => h('label', { class: 'til-item' },
            h('input', {
                type: 'checkbox',
                id: `til-pick-${chain.id}-${index}`,
                checked: draft.selected.has(node.id),
                onchange: event => {
                    if (event.target.checked) draft.selected.add(node.id);
                    else draft.selected.delete(node.id);
                    submitButton.textContent = submitLabel(count());
                }
            }),
            h('span', { class: 'til-item-index', 'aria-hidden': 'true', text: formatPosition(index) }),
            h('span', { class: 'til-item-text', text: node.text }),
            h('span', { class: 'til-item-meta', text: noteSummary(node) })));

        const allSent = !nodes.some(hasUnsentNote);
        const form = h('form', {
            class: 'til-form',
            id: `til-form-${chain.id}`,
            novalidate: true,
            'aria-labelledby': headingId,
            onsubmit: event => {
                event.preventDefault();
                submit(chain, form);
            },
            onkeydown: event => {
                if (event.key !== 'Escape' || event.isComposing) return;
                event.preventDefault();
                if (!saving) close(chain);
            }
        },
        h('div', { class: 'til-form-head' },
            h('h4', { id: headingId, text: 'TIL로 보내기' }),
            h('p', { class: 'til-form-help', text: allSent
                ? '이 라인의 메모는 모두 TIL로 보냈어요. 다시 보낼 요소를 골라 주세요.'
                : '고른 요소가 소제목, 메모가 그 아래 목록인 TIL 기록 1개로 데스크에 올라갑니다.' })),
        h('fieldset', { class: 'til-items' },
            h('legend', { class: 'visually-hidden', text: '보낼 요소' }),
            items),
        h('div', { class: 'til-fields' },
            h('label', { class: 'til-field' },
                h('span', { text: '제목' }),
                h('input', {
                    type: 'text', class: 'til-title-input', maxLength: TITLE_MAX_LENGTH, value: draft.title, required: true,
                    oninput: event => { draft.title = event.target.value; }
                })),
            h('label', { class: 'til-field' },
                h('span', { text: '카테고리' }),
                h('input', {
                    type: 'text', class: 'til-category-input', maxLength: CATEGORY_MAX_LENGTH, value: draft.category,
                    placeholder: '미분류', autocomplete: 'off', list: `til-categories-${chain.id}`,
                    oninput: event => { draft.category = event.target.value; }
                }),
                h('datalist', { id: `til-categories-${chain.id}`, class: 'til-category-options' }))),
        h('p', { class: 'til-error', role: 'alert', text: draft.error }),
        h('div', { class: 'til-actions' },
            h('button', { type: 'button', class: 'til-cancel', text: '취소', onclick: () => { if (!saving) close(chain); } }),
            submitButton));
        window.requestAnimationFrame(fillCategoryOptions);
        return form;
    }

    // Confirms the post and links to the record in the TIL editor, where underlines for review can be added.
    function createNotice(chain) {
        const notice = state.tilNotice;
        if (notice?.chainId !== chain.id) return null;
        return h('p', { class: 'til-notice', id: `til-notice-${chain.id}`, tabIndex: -1 },
            h('span', { class: 'til-notice-text', text: `‘${notice.title}’ 기록을 TIL 데스크에 올렸습니다.` }),
            h('a', { class: 'til-notice-link', href: `../learning/?edit=${encodeURIComponent(notice.recordId)}`, text: 'TIL에서 다듬기' }),
            h('button', {
                type: 'button', class: 'til-notice-close', 'aria-label': '알림 닫기', title: '닫기', text: '×',
                onclick: () => {
                    state.tilNotice = null;
                    render(`til-open-${chain.id}`);
                }
            }));
    }

    app.til = Object.freeze({ createButton, createPanel, createNotice });
})();
