// Plan line rendering: category header, line sections, element cards and their forms.
(function initializePlanBoard() {
    const app = window.PlanApp;
    const { dom, state, announce, savePlans, formatPosition, getNodeKey, getNoteKey, closeOpenForms, createActionButton } = app;
    const { CATEGORY_INFO, normalizeChainName, NOTE_MAX_LENGTH } = window.PlanModel;

    function updateCategoryUI() {
        const info = CATEGORY_INFO[state.activeCategory];
        const categoryCounts = {
            personal: state.plans.getChains('personal').length,
            work: state.plans.getChains('work').length
        };

        dom.categoryTabs.forEach(tab => {
            const isActive = state.fitnessActive
                ? tab.dataset.category === 'fitness'
                : tab.dataset.category === state.activeCategory;
            tab.classList.toggle('is-active', isActive);
            tab.setAttribute('aria-selected', String(isActive));
            tab.tabIndex = isActive ? 0 : -1;
        });

        dom.personalTabCount.textContent = String(categoryCounts.personal);
        dom.workTabCount.textContent = String(categoryCounts.work);
        dom.composerTitle.textContent = `새 ${info.label} 라인`;
        dom.planInput.placeholder = info.placeholder;
        dom.planTitle.textContent = state.fitnessActive ? '운동 기록' : `${info.label} 계획`;
        dom.categoryPanel.hidden = state.fitnessActive;
        dom.fitnessPanel.hidden = !state.fitnessActive;
        document.querySelector('.plan-page').classList.toggle('is-fitness', state.fitnessActive);
        dom.emptyTitle.textContent = `아직 ${info.label} 계획 라인이 없어요.`;
        dom.emptyDescription.textContent = `위 입력창에서 첫 번째 ${info.label} 계획을 만들어 보세요.`;
        dom.planLines.setAttribute('aria-labelledby', `${state.activeCategory}Tab`);
        dom.categoryPanel.setAttribute('aria-labelledby', `${state.activeCategory}Tab`);
    }

    function createInsertForm(chain, node, lineIndex, { atEnd = false } = {}) {
        const key = getNodeKey(chain.id, node.id);
        const form = document.createElement('form');
        form.className = 'insert-form';
        form.id = `insert-form-${key}`;

        const inputId = `insert-${key}`;
        const label = document.createElement('label');
        label.className = 'visually-hidden';
        label.htmlFor = inputId;
        label.textContent = `${node.text} 뒤에 추가할 계획`;

        const input = document.createElement('input');
        input.id = inputId;
        input.className = 'insert-input';
        input.type = 'text';
        input.maxLength = 120;
        input.placeholder = atEnd ? '끝에 이어 붙일 계획' : '사이에 넣을 계획';
        input.required = true;
        input.addEventListener('input', () => input.setCustomValidity(''));

        const submitButton = document.createElement('button');
        submitButton.type = 'submit';
        submitButton.className = 'insert-submit';
        submitButton.textContent = '연결하기';

        const cancelButton = document.createElement('button');
        cancelButton.type = 'button';
        cancelButton.className = 'insert-cancel';
        cancelButton.textContent = '취소';
        cancelButton.addEventListener('click', () => {
            state.openInsertKey = null;
            render({ focusActionKey: key });
        });
        input.addEventListener('keydown', event => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            cancelButton.click();
        });

        form.addEventListener('submit', event => {
            event.preventDefault();
            const cleanText = input.value.trim();
            if (!cleanText) {
                input.setCustomValidity('계획 내용을 입력해 주세요.');
                input.reportValidity();
                announce('추가할 계획 내용을 입력해 주세요.');
                return;
            }

            const inserted = chain.insertAfter(node.id, cleanText);
            if (!inserted) return;

            savePlans();
            state.openInsertKey = null;
            render({ focusNodeKey: getNodeKey(chain.id, inserted.id) });
            announce(`라인 ${formatPosition(lineIndex)}에서 ${inserted.text} 계획을 ${node.text} 뒤에 연결했습니다.`);
        });

        form.append(label, input, submitButton, cancelButton);
        window.requestAnimationFrame(() => input.focus());
        return form;
    }

    function createEditForm(chain, node) {
        const key = getNodeKey(chain.id, node.id);
        const form = document.createElement('form');
        form.className = 'edit-form';
        form.id = `edit-form-${key}`;

        const inputId = `edit-${key}`;
        const label = document.createElement('label');
        label.className = 'visually-hidden';
        label.htmlFor = inputId;
        label.textContent = `${node.text} 계획 내용 수정`;

        const input = document.createElement('input');
        input.id = inputId;
        input.className = 'edit-input';
        input.type = 'text';
        input.maxLength = 120;
        input.required = true;
        input.value = node.text;
        input.addEventListener('input', () => input.setCustomValidity(''));

        const submitButton = document.createElement('button');
        submitButton.type = 'submit';
        submitButton.className = 'edit-submit';
        submitButton.textContent = '저장';

        const closeEditor = () => {
            state.openEditKey = null;
            render({ focusEditKey: key });
        };

        const cancelButton = document.createElement('button');
        cancelButton.type = 'button';
        cancelButton.className = 'edit-cancel';
        cancelButton.textContent = '취소';
        cancelButton.addEventListener('click', closeEditor);

        input.addEventListener('keydown', event => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            closeEditor();
        });

        form.addEventListener('submit', event => {
            event.preventDefault();
            const cleanText = input.value.trim();
            if (!cleanText) {
                input.setCustomValidity('계획 내용을 입력해 주세요.');
                input.reportValidity();
                announce('수정할 계획 내용을 입력해 주세요.');
                return;
            }

            const updated = chain.updateText(node.id, cleanText);
            if (!updated) return;

            savePlans();
            state.openEditKey = null;
            render({ focusEditKey: key });
            announce(`'${updated.previousText}' 계획을 '${updated.node.text}'(으)로 수정했습니다.`);
        });

        form.append(label, input, submitButton, cancelButton);
        window.requestAnimationFrame(() => {
            input.focus();
            input.select();
        });
        return form;
    }

    async function reorderNode(chain, node, targetIndex) {
        if (state.reorderPending) return;
        const previousIndex = chain.toArray().findIndex(item => item.id === node.id);
        if (!chain.move(node.id, targetIndex)) return;
        const page = document.querySelector('.plan-page');
        state.reorderPending = true;
        page.inert = true;
        announce('변경한 순서를 저장하고 있습니다.');
        let saved = false;
        try { saved = await savePlans({ cacheOnFailure: false }); }
        catch (error) { console.error('계획 순서 저장 실패', error); }
        finally {
            if (!saved) chain.move(node.id, previousIndex);
            state.reorderPending = false;
            page.inert = false;
        }
        const viewport = document.getElementById(`chain-${chain.id}`)?.querySelector('.chain-viewport');
        const scrollLeft = viewport?.scrollLeft || 0;
        render({ focusDragKey: getNodeKey(chain.id, node.id) });
        const nextViewport = document.getElementById(`chain-${chain.id}`)?.querySelector('.chain-viewport');
        if (nextViewport) nextViewport.scrollLeft = scrollLeft;
        announce(saved ? `${node.text} 계획을 ${targetIndex + 1}번째로 옮겼습니다.` : '순서를 저장하지 못해 원래 순서로 되돌렸습니다. 다시 시도해 주세요.');
    }

    // Stroke icons for element and note actions; the accessible name stays on aria-label.
    const ICONS = {
        add: 'M12 5v14M5 12h14',
        note: 'M5 5h14v10H10l-5 4V5zM9 9h6M9 12h3',
        edit: 'M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4',
        delete: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
        deleteThrough: 'M8 4h12v12M4 8h12v12H4zM8 12l4 4M12 12l-4 4',
        // The pin's body is one subpath, so a pinned line can fill it.
        pin: 'M8 3h8M9.5 3v6.5L6.5 13v1.5h11V13l-3-3.5V3M12 14.5V21'
    };

    function setIcon(button, name, tooltip) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', ICONS[name]);
        svg.appendChild(path);
        button.replaceChildren(svg);
        button.title = tooltip;
    }

    function createNoteForm(chain, node, { note = null, afterNoteId = null } = {}) {
        const nodeKey = getNodeKey(chain.id, node.id);
        const editing = Boolean(note);
        const formKey = getNoteKey(nodeKey, editing ? note.id : afterNoteId);
        const form = document.createElement('form');
        form.className = 'note-form';
        form.id = `note-form-${formKey}`;

        const input = document.createElement('textarea');
        input.id = `note-input-${formKey}`;
        input.className = 'note-input';
        input.rows = 2;
        input.maxLength = NOTE_MAX_LENGTH;
        input.required = true;
        input.placeholder = '알아낸 내용 (Enter 저장 · Shift+Enter 줄바꿈)';
        input.value = editing ? note.text : '';
        input.setAttribute('aria-label', editing ? `${node.text} 메모 수정` : `${node.text} 아래에 달 메모`);
        input.addEventListener('input', () => input.setCustomValidity(''));

        const submitButton = document.createElement('button');
        submitButton.type = 'submit';
        submitButton.className = 'note-submit';
        submitButton.textContent = editing ? '저장' : '달기';

        const restoreFocusId = editing ? `note-${formKey}`
            : afterNoteId ? `note-add-${getNoteKey(nodeKey, afterNoteId)}` : `note-action-${nodeKey}`;
        const close = () => {
            state.openNoteKey = null;
            state.openNoteEditKey = null;
            render({ focusElementId: restoreFocusId });
        };
        const cancelButton = createActionButton('취소', 'note-cancel', close);

        input.addEventListener('keydown', event => {
            if (event.key === 'Escape') {
                event.preventDefault();
                close();
            } else if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
                event.preventDefault();
                form.requestSubmit();
            }
        });

        form.addEventListener('submit', event => {
            event.preventDefault();
            const cleanText = input.value.trim();
            if (!cleanText) {
                input.setCustomValidity('메모 내용을 입력해 주세요.');
                input.reportValidity();
                announce('메모 내용을 입력해 주세요.');
                return;
            }
            const saved = editing
                ? chain.updateNote(node.id, note.id, cleanText)?.note
                : chain.addNote(node.id, cleanText, afterNoteId);
            if (!saved) return;
            savePlans();
            state.openNoteKey = null;
            state.openNoteEditKey = null;
            render({ focusElementId: `note-${getNoteKey(nodeKey, saved.id)}` });
            announce(editing ? '메모를 수정했습니다.' : `${node.text} 아래에 메모를 달았습니다.`);
        });

        const buttons = document.createElement('div');
        buttons.className = 'note-form-buttons';
        buttons.append(cancelButton, submitButton);
        form.append(input, buttons);
        window.requestAnimationFrame(() => {
            input.focus();
            if (editing) input.select();
        });
        return form;
    }

    function createNoteFormItem(chain, node, afterNoteId) {
        const item = document.createElement('li');
        item.className = 'node-note-form-item';
        item.appendChild(createNoteForm(chain, node, { afterNoteId }));
        return item;
    }

    function createNotes(chain, node) {
        const nodeKey = getNodeKey(chain.id, node.id);
        const notes = node.notes || [];
        const list = document.createElement('ol');
        list.className = 'node-notes';
        list.setAttribute('aria-label', `${node.text} 메모`);

        notes.forEach((note, index) => {
            const noteKey = getNoteKey(nodeKey, note.id);
            const item = document.createElement('li');
            item.className = 'node-note';
            item.id = `note-${noteKey}`;
            item.tabIndex = -1;

            if (state.openNoteEditKey === noteKey) {
                item.appendChild(createNoteForm(chain, node, { note }));
            } else {
                const text = document.createElement('p');
                text.className = 'node-note-text';
                text.textContent = note.text;
                const tilTag = note.tilAt ? document.createElement('span') : null;
                if (tilTag) {
                    tilTag.className = 'node-note-til';
                    tilTag.textContent = 'TIL';
                    tilTag.title = 'TIL로 보낸 메모';
                }

                const actions = document.createElement('div');
                actions.className = 'node-note-actions';
                const addButton = createActionButton('+ 아래', 'note-action note-add', () => {
                    closeOpenForms();
                    state.openNoteKey = noteKey;
                    render();
                });
                addButton.id = `note-add-${noteKey}`;
                addButton.setAttribute('aria-label', `메모 ${index + 1} 아래에 메모 추가`);
                const editButton = createActionButton('수정', 'note-action', () => {
                    closeOpenForms();
                    state.openNoteEditKey = noteKey;
                    render();
                });
                editButton.setAttribute('aria-label', `메모 ${index + 1} 수정`);
                const deleteButton = createActionButton('삭제', 'note-action note-delete', () => {
                    if (!chain.removeNote(node.id, note.id)) return;
                    closeOpenForms();
                    savePlans();
                    const neighbor = notes[index] || notes[index - 1];
                    render({ focusElementId: neighbor ? `note-${getNoteKey(nodeKey, neighbor.id)}` : `note-action-${nodeKey}` });
                    announce('메모를 삭제했습니다.');
                });
                deleteButton.setAttribute('aria-label', `메모 ${index + 1} 삭제`);
                setIcon(addButton, 'add', '아래에 메모 추가');
                setIcon(editButton, 'edit', '수정');
                setIcon(deleteButton, 'delete', '삭제');
                actions.append(addButton, editButton, deleteButton);
                item.append(...[tilTag, text, actions].filter(Boolean));
            }
            list.appendChild(item);
            if (state.openNoteKey === noteKey) list.appendChild(createNoteFormItem(chain, node, note.id));
        });

        if (state.openNoteKey === getNoteKey(nodeKey, null)) list.appendChild(createNoteFormItem(chain, node, null));
        return list.children.length ? list : null;
    }

    function createPlanNode(chain, node, nodeIndex, positions, lineIndex) {
        const key = getNodeKey(chain.id, node.id);
        const item = document.createElement('li');
        const isTail = !node.next;
        item.className = `plan-node${isTail ? ' is-tail' : ''}${node.completed ? ' is-complete' : ''}${state.justCompletedKey === key ? ' just-completed' : ''}`;

        const card = document.createElement('article');
        card.className = 'node-card';
        card.id = `plan-node-${key}`;
        card.tabIndex = -1;

        const meta = document.createElement('div');
        meta.className = 'node-meta';

        const position = document.createElement('span');
        position.className = 'node-index';
        position.textContent = formatPosition(nodeIndex);

        const pointer = document.createElement('span');
        pointer.className = 'node-pointer';
        pointer.textContent = node.next
            ? `NEXT → ${formatPosition(positions.get(node.next))}`
            : 'NEXT → END';
        const dragHandle = createActionButton('⠿', 'node-drag-handle', () => {});
        dragHandle.id = `drag-${key}`;
        dragHandle.setAttribute('aria-label', `${node.text} 순서 이동`);
        dragHandle.title = '끌어서 이동 · 키보드 ← → / Home / End';
        dragHandle.setAttribute('aria-describedby', `reorder-help-${chain.id}`);
        dragHandle.disabled = chain.nodes.size < 2;
        window.PlanReorder.attach(dragHandle, item, {
            canStart: () => {
                if (state.reorderPending) return false;
                if (state.openEditKey || state.openInsertKey || state.openNoteKey || state.openNoteEditKey) { announce('수정 또는 추가를 마친 뒤 순서를 변경해 주세요.'); return false; }
                return true;
            },
            commit: index => reorderNode(chain, node, index),
            announce
        });
        meta.append(position, pointer, dragHandle);

        const content = document.createElement('div');
        content.className = 'node-content';

        const checkLabel = document.createElement('label');
        checkLabel.className = 'node-check-label';

        const checkbox = document.createElement('input');
        checkbox.id = `toggle-${key}`;
        checkbox.className = 'complete-toggle';
        checkbox.type = 'checkbox';
        checkbox.checked = node.completed;
        checkbox.setAttribute('aria-label', `${node.text} 완료 상태`);
        checkbox.addEventListener('change', () => {
            const changed = chain.toggle(node.id);
            if (!changed) return;
            savePlans();
            state.justCompletedKey = changed.completed ? key : null;
            render({ focusCheckboxKey: key });
            state.justCompletedKey = null;
            announce(`${node.text} 계획을 ${changed.completed ? '완료' : '진행 전'} 상태로 변경했습니다.`);
        });

        const copy = document.createElement('span');
        copy.className = 'node-copy';

        const title = document.createElement('strong');
        title.className = 'node-title';
        title.textContent = node.text;

        const status = document.createElement('span');
        status.className = 'node-status';
        status.textContent = node.completed ? '완료됨' : '진행 전';

        copy.append(title, status);
        checkLabel.append(checkbox, copy);

        const actions = document.createElement('div');
        actions.className = 'node-actions';

        const editButton = createActionButton(
            '수정',
            'action-button edit-button',
            () => {
                const willOpen = state.openEditKey !== key;
                closeOpenForms();
                state.openEditKey = willOpen ? key : null;
                render({ focusEditKey: state.openEditKey ? null : key });
            }
        );
        editButton.id = `edit-action-${key}`;
        editButton.setAttribute('aria-expanded', String(state.openEditKey === key));
        if (state.openEditKey === key) {
            editButton.setAttribute('aria-controls', `edit-form-${key}`);
        }
        editButton.setAttribute('aria-label', `${node.text} 계획 수정`);

        const endNoteKey = getNoteKey(key, null);
        const noteButton = createActionButton('메모', 'action-button note-button', () => {
            const willOpen = state.openNoteKey !== endNoteKey;
            closeOpenForms();
            state.openNoteKey = willOpen ? endNoteKey : null;
            render(willOpen ? {} : { focusElementId: `note-action-${key}` });
        });
        noteButton.id = `note-action-${key}`;
        noteButton.setAttribute('aria-expanded', String(state.openNoteKey === endNoteKey));
        noteButton.setAttribute('aria-label', `${node.text} 아래에 메모 달기`);

        const deleteButton = createActionButton(
            '삭제',
            'action-button delete-button',
            () => {
                const categoryChains = state.plans.getOrderedChains(chain.category);
                const chainIndex = categoryChains.findIndex(itemChain => itemChain.id === chain.id);
                const nextFocusNodeId = node.next || chain.findPrevious(node.id)?.id || null;
                const isLastNode = chain.toArray().length === 1;
                if (isLastNode) state.plans.removeChain(chain.id);
                const removed = chain.remove(node.id);
                if (!removed) return;

                let focusNodeKey = nextFocusNodeId
                    ? getNodeKey(chain.id, nextFocusNodeId)
                    : null;
                let focusChainId = null;

                if (!chain.toArray().length) {
                    const remainingChains = state.plans.getOrderedChains(chain.category);
                    focusNodeKey = null;
                    focusChainId = remainingChains[chainIndex]?.id
                        || remainingChains[chainIndex - 1]?.id
                        || null;
                }

                closeOpenForms();
                savePlans();
                render({
                    focusNodeKey,
                    focusChainId,
                    focusInput: !focusNodeKey && !focusChainId
                });
                announce(`${removed.text} 계획을 삭제했습니다.`);
            }
        );
        deleteButton.setAttribute('aria-label', `${node.text} 계획 삭제`);

        // Clears the line from its start through this element and keeps what was cleared in the history.
        const deleteThroughButton = createActionButton(
            '여기까지 삭제',
            'action-button delete-button delete-through-button',
            () => {
                const nodes = chain.toArray();
                const count = nodes.findIndex(item => item.id === node.id) + 1;
                if (!count) return;
                if (count > 1 && !window.confirm(`처음부터 ‘${node.text}’까지 ${count}개 계획을 삭제할까요?\n삭제한 계획은 메모와 함께 삭제 내역에 남습니다.`)) return;
                const chainIndex = state.plans.getOrderedChains(chain.category).findIndex(itemChain => itemChain.id === chain.id);
                const removed = state.plans.removeThrough(chain.id, node.id);
                if (!removed) return;

                let focusNodeKey = null;
                let focusChainId = null;
                if (state.plans.findChain(chain.id)) {
                    focusNodeKey = getNodeKey(chain.id, chain.head);
                } else {
                    const remainingChains = state.plans.getOrderedChains(chain.category);
                    focusChainId = remainingChains[chainIndex]?.id
                        || remainingChains[chainIndex - 1]?.id
                        || null;
                }

                closeOpenForms();
                savePlans();
                render({
                    focusNodeKey,
                    focusChainId,
                    focusInput: !focusNodeKey && !focusChainId
                });
                announce(`처음부터 ${node.text}까지 ${removed.length}개 계획을 삭제 내역으로 옮겼습니다.`);
            }
        );
        deleteThroughButton.setAttribute('aria-label', `처음부터 ${node.text}까지 삭제`);

        setIcon(editButton, 'edit', '수정');
        setIcon(noteButton, 'note', '메모 달기');
        setIcon(deleteButton, 'delete', '삭제');
        setIcon(deleteThroughButton, 'deleteThrough', '여기까지 삭제');
        actions.append(editButton, noteButton, deleteButton, deleteThroughButton);
        content.append(checkLabel, actions);
        card.append(meta, content);

        if (state.openEditKey === key) {
            card.appendChild(createEditForm(chain, node));
        }

        if (state.openInsertKey === key && !isTail) {
            card.appendChild(createInsertForm(chain, node, lineIndex));
        }

        item.appendChild(card);
        const notes = createNotes(chain, node);
        if (notes) {
            item.classList.add('has-notes');
            item.appendChild(notes);
        }
        if (!isTail) item.appendChild(createInsertButton(key, node));
        return item;
    }

    function toggleInsert(key) {
        const willOpen = state.openInsertKey !== key;
        closeOpenForms();
        state.openInsertKey = willOpen ? key : null;
        render({ focusActionKey: state.openInsertKey ? null : key });
    }

    // A + on the arrow to the next card puts a new element between the two.
    function createInsertButton(key, node) {
        const button = createActionButton('사이에 추가', 'node-insert', () => toggleInsert(key));
        button.id = `insert-action-${key}`;
        button.setAttribute('aria-expanded', String(state.openInsertKey === key));
        if (state.openInsertKey === key) button.setAttribute('aria-controls', `insert-form-${key}`);
        button.setAttribute('aria-label', `${node.text} 뒤에 계획 추가`);
        setIcon(button, 'add', '사이에 추가');
        return button;
    }

    // The tile after the last card appends to the line, and holds the form while it is open.
    function createAppendTile(chain, tail, lineIndex, lineTitle) {
        const key = getNodeKey(chain.id, tail.id);
        const item = document.createElement('li');
        item.className = 'plan-append';
        if (state.openInsertKey === key) {
            item.classList.add('is-open');
            item.appendChild(createInsertForm(chain, tail, lineIndex, { atEnd: true }));
            return item;
        }
        const button = createActionButton('', 'plan-append-button', () => toggleInsert(key));
        button.id = `insert-action-${key}`;
        button.setAttribute('aria-expanded', 'false');
        button.setAttribute('aria-label', `${lineTitle} 끝에 계획 추가`);
        setIcon(button, 'add', '끝에 추가');
        const text = document.createElement('span');
        text.textContent = '추가';
        button.appendChild(text);
        item.appendChild(button);
        return item;
    }

    function createChainSection(chain, lineIndex) {
        const nodes = chain.toArray();
        const positions = new Map(nodes.map((node, index) => [node.id, index]));
        const completed = nodes.filter(node => node.completed).length;

        const section = document.createElement('section');
        section.className = 'chain-group';
        section.id = `chain-${chain.id}`;
        section.tabIndex = -1;
        section.setAttribute('aria-labelledby', `chain-title-${chain.id}`);

        const heading = document.createElement('div');
        heading.className = 'chain-heading';

        const titleGroup = document.createElement('div');
        titleGroup.className = 'chain-title-group';

        const title = document.createElement('h3');
        title.id = `chain-title-${chain.id}`;
        title.className = 'chain-title';
        title.textContent = chain.name || `라인 ${formatPosition(lineIndex)}`;
        const renameButton = createActionButton('이름 수정', 'rename-chain-button', () => {
            renameForm.hidden = !renameForm.hidden;
            renameButton.setAttribute('aria-expanded', String(!renameForm.hidden));
            if (!renameForm.hidden) { nameInput.value = title.textContent; nameInput.focus(); nameInput.select(); }
        });
        renameButton.setAttribute('aria-expanded', 'false');
        renameButton.setAttribute('aria-controls', `rename-${chain.id}`);
        renameButton.setAttribute('aria-label', `${title.textContent} 이름 수정`);
        setIcon(renameButton, 'edit', '이름 수정');
        const renameForm = document.createElement('form');
        renameForm.className = 'rename-chain-form';
        renameForm.id = `rename-${chain.id}`;
        renameForm.hidden = true;
        const nameLabel = document.createElement('label');
        nameLabel.htmlFor = `chain-name-${chain.id}`;
        nameLabel.textContent = '라인 이름';
        const nameInput = document.createElement('input');
        nameInput.id = nameLabel.htmlFor;
        nameInput.className = 'chain-name-input';
        nameInput.maxLength = 80;
        nameInput.required = true;
        const submitName = document.createElement('button');
        submitName.type = 'submit';
        submitName.textContent = '저장';
        const cancelName = createActionButton('취소', 'cancel-chain-name', () => {
            renameForm.hidden = true;
            renameButton.setAttribute('aria-expanded', 'false');
            renameButton.focus();
        });
        nameInput.addEventListener('input', () => nameInput.setCustomValidity(''));
        nameInput.addEventListener('keydown', event => {
            if (event.key === 'Escape') { event.preventDefault(); cancelName.click(); }
        });
        renameForm.addEventListener('submit', async event => {
            event.preventDefault();
            const name = normalizeChainName(nameInput.value);
            if (!name) { nameInput.setCustomValidity('라인 이름을 입력해 주세요.'); nameInput.reportValidity(); return; }
            const previousName = chain.name;
            chain.name = name;
            submitName.disabled = true;
            cancelName.disabled = true;
            nameInput.disabled = true;
            let saved = false;
            try { saved = await savePlans({ cacheOnFailure: false }); }
            catch (error) { console.error('라인 이름 저장 실패', error); }
            if (saved) {
                render({ focusChainId: chain.id });
                announce(`${name}으로 라인 이름을 변경했습니다.`);
            } else {
                chain.name = previousName;
                submitName.disabled = false;
                cancelName.disabled = false;
                nameInput.disabled = false;
                nameInput.focus();
                announce('이름을 저장하지 못했습니다. 다시 시도해 주세요.');
            }
        });
        renameForm.append(nameLabel, nameInput, submitName, cancelName);
        titleGroup.append(title, renameButton);

        const headingActions = document.createElement('div');
        headingActions.className = 'chain-heading-actions';

        const count = document.createElement('span');
        count.className = 'chain-count';
        count.textContent = `${completed} / ${nodes.length} 완료`;
        section.style.setProperty('--progress', `${nodes.length ? Math.round((completed / nodes.length) * 100) : 0}%`);
        section.classList.toggle('is-done', nodes.length > 0 && completed === nodes.length);

        const deleteChainButton = createActionButton(
            '라인 전체 삭제',
            'delete-chain-button',
            () => {
                const categoryChains = state.plans.getOrderedChains(chain.category);
                const currentIndex = categoryChains.findIndex(itemChain => itemChain.id === chain.id);
                const removed = state.plans.removeChain(chain.id);
                if (!removed) return;

                const remainingChains = state.plans.getOrderedChains(chain.category);
                const nextFocusId = remainingChains[currentIndex]?.id
                    || remainingChains[currentIndex - 1]?.id
                    || null;

                closeOpenForms();
                savePlans();
                render({ focusChainId: nextFocusId, focusInput: !nextFocusId });
                announce(`${title.textContent}을 삭제하고 삭제 내역에 보관했습니다.`);
            }
        );
        deleteChainButton.setAttribute('aria-label', `${title.textContent} 전체 삭제`);
        setIcon(deleteChainButton, 'delete', '라인 전체 삭제');

        // Pinning moves the line to the top; focus follows it there so the page shows where it went.
        const pinned = Boolean(chain.pinnedAt);
        section.classList.toggle('is-pinned', pinned);
        const pinButton = createActionButton('맨 위에 고정', 'pin-chain-button', () => {
            chain.setPinned(!pinned);
            closeOpenForms();
            savePlans();
            render({ focusElementId: `pin-${chain.id}` });
            announce(pinned
                ? `‘${title.textContent}’ 라인의 고정을 풀었습니다.`
                : `‘${title.textContent}’ 라인을 맨 위에 고정했습니다.`);
        });
        pinButton.id = `pin-${chain.id}`;
        pinButton.setAttribute('aria-pressed', String(pinned));
        pinButton.setAttribute('aria-label', `${title.textContent} 맨 위에 고정`);
        setIcon(pinButton, 'pin', pinned ? '고정 풀기' : '맨 위에 고정');

        headingActions.append(...[count, pinButton, app.til.createButton(chain, title.textContent), deleteChainButton].filter(Boolean));
        heading.append(titleGroup, headingActions);

        const viewport = document.createElement('div');
        viewport.className = 'chain-viewport';
        viewport.tabIndex = 0;
        viewport.setAttribute('role', 'region');
        viewport.setAttribute('aria-label', `${title.textContent} 가로 연결 목록`);

        const scrollHint = document.createElement('p');
        scrollHint.className = 'scroll-hint';
        scrollHint.id = `reorder-help-${chain.id}`;
        scrollHint.textContent = '⠿ 손잡이를 끌어 같은 라인 안에서 순서를 바꾸세요. 키보드는 ← → / Home / End, 취소는 Escape. 화면 가장자리에서 계속 끌면 자동으로 스크롤됩니다.';

        const list = document.createElement('ol');
        list.className = 'plan-list';
        list.setAttribute('role', 'list');
        nodes.forEach((node, nodeIndex) => {
            list.appendChild(createPlanNode(chain, node, nodeIndex, positions, lineIndex));
        });
        if (nodes.length) list.appendChild(createAppendTile(chain, nodes[nodes.length - 1], lineIndex, title.textContent));

        viewport.appendChild(list);
        section.append(...[heading, renameForm, app.til.createNotice(chain), app.til.createPanel(chain), scrollHint, viewport].filter(Boolean));
        return section;
    }

    function updateProgress(chains) {
        const nodes = chains.flatMap(chain => chain.toArray());
        const completed = nodes.filter(node => node.completed).length;
        const total = nodes.length;
        const percentage = total ? Math.round((completed / total) * 100) : 0;
        const categoryLabel = CATEGORY_INFO[state.activeCategory].label;

        dom.progressText.textContent = `${chains.length}개 라인 · ${completed} / ${total} 완료`;
        dom.progressBar.style.width = `${percentage}%`;
        dom.progressTrack.setAttribute('aria-valuenow', String(percentage));
        dom.progressTrack.setAttribute(
            'aria-valuetext',
            `${categoryLabel} 일정 ${chains.length}개 라인, ${total}개 중 ${completed}개 완료`
        );
    }

    function render(focusTarget = {}) {
        const categoryChains = state.plans.getChains(state.activeCategory);
        updateCategoryUI();
        app.routines.render();
        dom.planLines.replaceChildren();
        // Pinned lines come first, but each keeps the number of its stored place.
        state.plans.getOrderedChains(state.activeCategory).forEach(chain => {
            dom.planLines.appendChild(createChainSection(chain, categoryChains.indexOf(chain)));
        });

        dom.emptyState.hidden = categoryChains.length > 0;
        updateProgress(categoryChains);
        app.history.render();

        window.requestAnimationFrame(() => {
            if (focusTarget.focusElementId) {
                document.getElementById(focusTarget.focusElementId)?.focus();
            } else if (focusTarget.focusDragKey) {
                document.getElementById(`drag-${focusTarget.focusDragKey}`)?.focus({ preventScroll: true });
            } else if (focusTarget.focusNodeKey) {
                document.getElementById(`plan-node-${focusTarget.focusNodeKey}`)?.focus();
            } else if (focusTarget.focusCheckboxKey) {
                document.getElementById(`toggle-${focusTarget.focusCheckboxKey}`)?.focus();
            } else if (focusTarget.focusActionKey) {
                document.getElementById(`insert-action-${focusTarget.focusActionKey}`)?.focus();
            } else if (focusTarget.focusEditKey) {
                document.getElementById(`edit-action-${focusTarget.focusEditKey}`)?.focus();
            } else if (focusTarget.focusChainId) {
                document.getElementById(`chain-${focusTarget.focusChainId}`)?.focus();
            } else if (focusTarget.focusInput) {
                dom.planInput.focus();
            }
        });
    }

    app.board = Object.freeze({ render });
})();
