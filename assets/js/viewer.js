import {
    CONFIG,
    naturalAscSort,
    encodeRelativePath,
    buildContentsApiUrl
} from './config.js';

const viewerState = {
    isOpen: false,
    book: null,
    pages: [],
    spreadGroups: [],
    currentSpreadIndex: 0,
    currentIndex: 0,
    menuVisible: true,
    isSliderDragging: false, // 슬라이더 드래그 중 여부 추가
    settings: {
        readMode: 'page',
        pageLayout: 'double',
        transition: 'slide',
        alwaysShowMenu: false
    },
    scale: 1,
    translateX: 0,
    translateY: 0
};

/* ==================== 펼침(양면/단면) 그룹 계산 ==================== */
function buildSpreadGroups() {
    const total = viewerState.pages.length;
    const groups = [];
    if (total === 0) {
        viewerState.spreadGroups = [];
        return;
    }

    if (viewerState.settings.pageLayout === 'single' || total === 1) {
        for (let i = 0; i < total; i++) groups.push([i]);
        viewerState.spreadGroups = groups;
        return;
    }

    // 앞표지 단독
    groups.push([0]);

    // 본문 2장씩 묶기
    let i = 1;
    while (i < total - 1) {
        if (i + 1 < total - 1) {
            groups.push([i, i + 1]);
            i += 2;
        } else {
            groups.push([i]);
            i += 1;
        }
    }

    // 뒷표지 단독
    if (total >= 2) {
        groups.push([total - 1]);
    }

    viewerState.spreadGroups = groups;
}

function findSpreadIndexByPage(pageIndex) {
    const groups = viewerState.spreadGroups;
    for (let s = 0; s < groups.length; s++) {
        if (groups[s].includes(pageIndex)) return s;
    }
    return 0;
}

/* ==================== 뷰어 열기 / 닫기 ==================== */
export async function openEbookViewer(book) {
    viewerState.isOpen = true;
    viewerState.book = book;
    viewerState.currentIndex = 0;
    viewerState.currentSpreadIndex = 0;
    resetZoom();

    document.getElementById('libraryView').classList.add('hidden');
    document.getElementById('ebookViewer').classList.remove('hidden');
    document.getElementById('viewerBookTitle').textContent = book.title;
    document.getElementById('viewerLoading').classList.remove('hidden');
    document.getElementById('pageModeContainer').classList.add('hidden');
    document.getElementById('scrollModeContainer').classList.add('hidden');

    viewerState.menuVisible = true;
    updateMenuVisibility();

    try {
        const pages = await fetchBookSpreads(book);
        viewerState.pages = pages;

        if (pages.length === 0) {
            alert(`spreads 폴더 안에 표시할 webp 이미지가 없습니다.\n경로: ${CONFIG.rootPath}/${book.category}/${book.title}/${CONFIG.spreadsDir}`);
            closeEbookViewer();
            return;
        }

        buildSpreadGroups();

        const slider = document.getElementById('pageSlider');
        slider.min = 1;
        slider.max = pages.length;
        slider.value = 1;

        document.getElementById('viewerLoading').classList.add('hidden');
        renderViewerContent();
    } catch (err) {
        console.error('Viewer Load Error:', err);
        alert(`잡지 페이지를 불러오지 못했습니다.\n(${err.message})`);
        closeEbookViewer();
    }
}

async function fetchBookSpreads(book) {
    // 1) catalog.csv에 page_count가 입력되어 있으면 GitHub API 없이 즉시 생성
    if (book.pageCount && book.pageCount > 0) {
        return Array.from({ length: book.pageCount }, (_, idx) => {
            const pageNum = idx + 1;
            const fileName = `page-${String(pageNum).padStart(3, '0')}.webp`;
            return {
                pageNum,
                name: fileName,
                url: encodeRelativePath(CONFIG.rootPath, ...book.pathSegments, CONFIG.spreadsDir, fileName)
            };
        });
    }

    // 2) page_count가 비어 있으면 GitHub API로 spreads 폴더 조회
    const apiUrl = buildContentsApiUrl(CONFIG.rootPath, ...book.pathSegments, CONFIG.spreadsDir);
    const res = await fetch(apiUrl);

    if (!res.ok) {
        throw new Error(`spreads 폴더 조회 실패 (HTTP ${res.status})`);
    }

    const files = await res.json();
    const imageFiles = files
        .filter(f => f.type === 'file' && /\.(webp|jpg|jpeg|png)$/i.test(f.name))
        .sort(naturalAscSort);

    return imageFiles.map((file, idx) => ({
        pageNum: idx + 1,
        name: file.name,
        url: encodeRelativePath(CONFIG.rootPath, ...book.pathSegments, CONFIG.spreadsDir, file.name)
    }));
}

function closeEbookViewer() {
    viewerState.isOpen = false;
    document.getElementById('ebookViewer').classList.add('hidden');
    document.getElementById('libraryView').classList.remove('hidden');
    document.getElementById('viewerSearchPanel').classList.add('hidden');
    document.getElementById('viewerSettingsPanel').classList.add('hidden');
    resetZoom();
}

/* ==================== 화면 렌더링 및 페이지 이동 ==================== */
function renderViewerContent() {
    const pageContainer = document.getElementById('pageModeContainer');
    const scrollContainer = document.getElementById('scrollModeContainer');
    const transitionGroup = document.getElementById('transitionSettingGroup');
    const spreadGroup = document.getElementById('spreadSettingGroup');

    buildSpreadGroups();
    resetZoom();

    if (viewerState.settings.readMode === 'page') {
        pageContainer.classList.remove('hidden');
        scrollContainer.classList.add('hidden');
        transitionGroup.classList.remove('opacity-40', 'pointer-events-none');
        spreadGroup.classList.remove('opacity-40', 'pointer-events-none');
        goToPage(viewerState.currentIndex, false);
    } else {
        pageContainer.classList.add('hidden');
        scrollContainer.classList.remove('hidden');
        transitionGroup.classList.add('opacity-40', 'pointer-events-none');
        spreadGroup.classList.add('opacity-40', 'pointer-events-none');
        renderScrollPages();
    }
}

function renderScrollPages() {
    const wrapper = document.getElementById('scrollImageZoomTarget');
    wrapper.innerHTML = viewerState.pages.map((p, idx) => `
        <img src="${p.url}" data-page-idx="${idx}" alt="${p.pageNum}페이지" loading="lazy" class="scroll-page-img w-full h-auto shadow-sm bg-white dark:bg-zinc-900 pointer-events-none select-none">
    `).join('');
    updatePageIndicator();
}

function stepPage(delta) {
    if (viewerState.settings.readMode === 'page') {
        const nextSpreadIdx = Math.max(0, Math.min(viewerState.currentSpreadIndex + delta, viewerState.spreadGroups.length - 1));
        if (nextSpreadIdx === viewerState.currentSpreadIndex) return;
        renderSpread(nextSpreadIdx, true);
    } else {
        goToPage(viewerState.currentIndex + delta, true);
    }
}

function goToPage(pageIndex, animate = true) {
    const total = viewerState.pages.length;
    if (total === 0) return;

    const clamped = Math.max(0, Math.min(pageIndex, total - 1));

    if (viewerState.settings.readMode === 'page') {
        const spreadIdx = findSpreadIndexByPage(clamped);
        renderSpread(spreadIdx, animate);
    } else {
        viewerState.currentIndex = clamped;
        const targetImg = document.querySelector(`.scroll-page-img[data-page-idx="${clamped}"]`);
        if (targetImg) targetImg.scrollIntoView({ behavior: animate ? 'smooth' : 'auto' });
        updatePageIndicator();
    }
}

function renderSpread(spreadIdx, animate = true) {
    const groups = viewerState.spreadGroups;
    if (groups.length === 0) return;

    const prevSpreadIdx = viewerState.currentSpreadIndex;
    const direction = spreadIdx >= prevSpreadIdx ? 1 : -1;
    const group = groups[spreadIdx];

    viewerState.currentSpreadIndex = spreadIdx;
    viewerState.currentIndex = group[0];
    resetZoom();

    const transitionBox = document.getElementById('pageTransitionWrapper');
    const leftImg = document.getElementById('leftPageImg');
    const rightImg = document.getElementById('rightPageImg');

    if (group.length === 2) {
        leftImg.src = viewerState.pages[group[0]].url;
        rightImg.src = viewerState.pages[group[1]].url;
        leftImg.className = 'max-w-[calc(50vw-8px)] max-h-[calc(100vh-20px)] object-contain pointer-events-none select-none shadow-md bg-white dark:bg-zinc-900 spread-gutter-left';
        rightImg.className = 'max-w-[calc(50vw-8px)] max-h-[calc(100vh-20px)] object-contain pointer-events-none select-none shadow-md bg-white dark:bg-zinc-900 spread-gutter-right';
    } else {
        leftImg.src = viewerState.pages[group[0]].url;
        leftImg.className = 'max-w-[calc(100vw-16px)] max-h-[calc(100vh-20px)] object-contain pointer-events-none select-none shadow-md bg-white dark:bg-zinc-900';
        rightImg.className = 'hidden';
        rightImg.removeAttribute('src');
    }

    const effect = viewerState.settings.transition;
    transitionBox.classList.remove('viewer-fade-enter');
    transitionBox.style.transition = 'none';
    transitionBox.style.transform = 'translateX(0)';
    transitionBox.style.opacity = '1';

    if (animate && effect === 'slide') {
        transitionBox.style.transform = `translateX(${direction * 40}px)`;
        transitionBox.style.opacity = '0.4';
        requestAnimationFrame(() => {
            transitionBox.style.transition = 'transform 0.22s ease-out, opacity 0.22s ease-out';
            transitionBox.style.transform = 'translateX(0)';
            transitionBox.style.opacity = '1';
        });
    } else if (animate && effect === 'fade') {
        void transitionBox.offsetWidth;
        transitionBox.classList.add('viewer-fade-enter');
    }

    // 인접 펼침 페이지 프리로드
    [spreadIdx + 1, spreadIdx - 1].forEach(adjIdx => {
        if (adjIdx >= 0 && adjIdx < groups.length) {
            groups[adjIdx].forEach(pIdx => {
                new Image().src = viewerState.pages[pIdx].url;
            });
        }
    });

    updatePageIndicator();
}

function updatePageIndicator() {
    const total = viewerState.pages.length;
    const indicator = document.getElementById('pageIndicator');
    const slider = document.getElementById('pageSlider');

    if (viewerState.settings.readMode === 'page') {
        const group = viewerState.spreadGroups[viewerState.currentSpreadIndex] || [0];
        if (group.length === 2) {
            indicator.textContent = `${group[0] + 1}-${group[1] + 1} / ${total}`;
        } else {
            indicator.textContent = `${group[0] + 1} / ${total}`;
        }
        if (!viewerState.isSliderDragging) {
            slider.value = group[0] + 1;
        }
    } else {
        indicator.textContent = `${viewerState.currentIndex + 1} / ${total}`;
        if (!viewerState.isSliderDragging) {
            slider.value = viewerState.currentIndex + 1;
        }
    }
}

/* ==================== 메뉴 바 및 확대/축소 제어 ==================== */
function toggleViewerMenu() {
    if (viewerState.settings.alwaysShowMenu) {
        viewerState.menuVisible = true;
        updateMenuVisibility();
        return;
    }
    viewerState.menuVisible = !viewerState.menuVisible;
    updateMenuVisibility();
}

function updateMenuVisibility() {
    const topBar = document.getElementById('viewerTopBar');
    const bottomBar = document.getElementById('viewerBottomBar');
    const searchPanel = document.getElementById('viewerSearchPanel');
    const settingsPanel = document.getElementById('viewerSettingsPanel');

    if (viewerState.menuVisible) {
        topBar.style.transform = 'translateY(0)';
        bottomBar.style.transform = 'translateY(0)';
    } else {
        topBar.style.transform = 'translateY(-100%)';
        bottomBar.style.transform = 'translateY(100%)';
        searchPanel.classList.add('hidden');
        settingsPanel.classList.add('hidden');
    }
}

function applyImageZoom() {
    if (viewerState.settings.readMode === 'page') {
        const target = document.getElementById('pageImageZoomTarget');
        target.style.transform = `translate3d(${viewerState.translateX}px, ${viewerState.translateY}px, 0) scale(${viewerState.scale})`;
    } else {
        const target = document.getElementById('scrollImageZoomTarget');
        target.style.transform = `translate3d(${viewerState.translateX}px, 0, 0) scale(${viewerState.scale})`;
    }
}

function resetZoom() {
    viewerState.scale = 1;
    viewerState.translateX = 0;
    viewerState.translateY = 0;
    const pageTarget = document.getElementById('pageImageZoomTarget');
    const scrollTarget = document.getElementById('scrollImageZoomTarget');
    if (pageTarget) pageTarget.style.transform = 'translate3d(0px, 0px, 0) scale(1)';
    if (scrollTarget) scrollTarget.style.transform = 'translate3d(0px, 0px, 0) scale(1)';
}

/* ==================== UI 및 제스처 이벤트 바인딩 ==================== */
export function setupViewerEvents() {
    document.getElementById('viewerBackBtn').addEventListener('click', closeEbookViewer);

    document.getElementById('viewerSearchBtn').addEventListener('click', () => {
        document.getElementById('viewerSettingsPanel').classList.add('hidden');
        const panel = document.getElementById('viewerSearchPanel');
        panel.classList.toggle('hidden');
        if (!panel.classList.contains('hidden')) {
            document.getElementById('pageSearchInput').focus();
        }
    });

    document.getElementById('pageSearchCloseBtn').addEventListener('click', () => {
        document.getElementById('viewerSearchPanel').classList.add('hidden');
    });

    document.getElementById('viewerSettingsBtn').addEventListener('click', () => {
        document.getElementById('viewerSearchPanel').classList.add('hidden');
        document.getElementById('viewerSettingsPanel').classList.toggle('hidden');
    });

    document.getElementById('settingsCloseBtn').addEventListener('click', () => {
        document.getElementById('viewerSettingsPanel').classList.add('hidden');
    });

    const executeSearch = () => {
        const query = document.getElementById('pageSearchInput').value.trim();
        const resultList = document.getElementById('searchResultList');
        resultList.innerHTML = '';
        if (!query) return;

        if (/^\d+$/.test(query)) {
            const pNum = parseInt(query, 10);
            if (pNum >= 1 && pNum <= viewerState.pages.length) {
                goToPage(pNum - 1);
                document.getElementById('viewerSearchPanel').classList.add('hidden');
                return;
            }
        }

        const matched = viewerState.pages.filter(p => p.name.toLowerCase().includes(query.toLowerCase()));
        if (matched.length === 0) {
            resultList.innerHTML = '<p class="py-2 text-gray-400 text-center">일치하는 페이지가 없습니다.</p>';
        } else {
            matched.forEach(m => {
                const item = document.createElement('button');
                item.className = 'w-full text-left py-2 px-2 hover:bg-gray-100 dark:hover:bg-zinc-800 flex justify-between items-center text-gray-700 dark:text-gray-200';
                item.innerHTML = `<span>${m.name}</span><span class="font-bold text-amber-600 dark:text-kakao-yellow">${m.pageNum}p</span>`;
                item.onclick = () => {
                    goToPage(m.pageNum - 1);
                    document.getElementById('viewerSearchPanel').classList.add('hidden');
                };
                resultList.appendChild(item);
            });
        }
    };

    document.getElementById('pageSearchGoBtn').addEventListener('click', executeSearch);
    document.getElementById('pageSearchInput').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') executeSearch();
    });

    document.querySelectorAll('.setting-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const key = btn.getAttribute('data-setting');
            const val = btn.getAttribute('data-value');
            viewerState.settings[key] = val;

            document.querySelectorAll(`.setting-btn[data-setting="${key}"]`).forEach(b => {
                b.className = 'setting-btn py-1.5 text-xs font-medium rounded-md text-gray-500 dark:text-zinc-400';
            });
            btn.className = 'setting-btn py-1.5 text-xs font-bold rounded-md bg-white dark:bg-zinc-700 text-[#191919] dark:text-white shadow-sm';

            if (key === 'readMode' || key === 'pageLayout') {
                renderViewerContent();
            }
        });
    });

    const alwaysToggle = document.getElementById('alwaysShowMenuToggle');
    const alwaysKnob = document.getElementById('alwaysShowMenuKnob');
    alwaysToggle.addEventListener('click', () => {
        viewerState.settings.alwaysShowMenu = !viewerState.settings.alwaysShowMenu;
        const active = viewerState.settings.alwaysShowMenu;
        alwaysToggle.setAttribute('aria-checked', active);
        if (active) {
            alwaysToggle.classList.replace('bg-gray-300', 'bg-kakao-yellow');
            alwaysToggle.classList.replace('dark:bg-zinc-700', 'bg-kakao-yellow');
            alwaysKnob.classList.replace('translate-x-1', 'translate-x-6');
            viewerState.menuVisible = true;
            updateMenuVisibility();
        } else {
            alwaysToggle.classList.replace('bg-kakao-yellow', 'bg-gray-300');
            alwaysToggle.classList.add('dark:bg-zinc-700');
            alwaysKnob.classList.replace('translate-x-6', 'translate-x-1');
        }
    });

    document.getElementById('prevPageBtn').addEventListener('click', () => stepPage(-1));
    document.getElementById('nextPageBtn').addEventListener('click', () => stepPage(1));
    
    const pageSlider = document.getElementById('pageSlider');

    const startSliderDrag = () => {
        viewerState.isSliderDragging = true;
    };

    const endSliderDrag = () => {
        if (!viewerState.isSliderDragging) return;
        viewerState.isSliderDragging = false;
        const targetPage = parseInt(pageSlider.value, 10) - 1;
        goToPage(targetPage, false);
        updatePageIndicator();
    };

    // 드래그 시작 감지 (PC 마우스 + 모바일 터치)
    pageSlider.addEventListener('pointerdown', startSliderDrag);
    pageSlider.addEventListener('touchstart', startSliderDrag, { passive: true });

    // 동그라미 버튼을 누른 채 드래그하는 동안 실시간 페이지 이동
    pageSlider.addEventListener('input', (e) => {
        viewerState.isSliderDragging = true;
        const targetPage = parseInt(e.target.value, 10) - 1;
        goToPage(targetPage, false);
    });

    // 드래그 종료 감지
    pageSlider.addEventListener('change', endSliderDrag);
    window.addEventListener('pointerup', endSliderDrag);
    window.addEventListener('touchend', endSliderDrag);

    document.getElementById('scrollModeContainer').addEventListener('scroll', (e) => {
        if (viewerState.settings.readMode !== 'scroll') return;
        const container = e.target;
        const imgs = container.querySelectorAll('.scroll-page-img');
        const midPoint = container.scrollTop + container.clientHeight / 2;
        imgs.forEach((img, idx) => {
            if (img.offsetTop <= midPoint && img.offsetTop + img.offsetHeight >= midPoint) {
                viewerState.currentIndex = idx;
                updatePageIndicator();
            }
        });
    });

    /* ==================== 브라우저 기본 전체 줌 차단 ==================== */
    ['gesturestart', 'gesturechange', 'gestureend'].forEach(evt => {
        document.addEventListener(evt, (e) => {
            if (viewerState.isOpen) e.preventDefault();
        }, { passive: false });
    });

    document.addEventListener('wheel', (e) => {
        if (viewerState.isOpen && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
        }
    }, { passive: false });

    ['viewerTopBar', 'viewerBottomBar', 'viewerSearchPanel', 'viewerSettingsPanel'].forEach(id => {
        const el = document.getElementById(id);
        el.addEventListener('touchmove', (e) => {
            if (e.touches.length >= 2) e.preventDefault();
        }, { passive: false });
    });

    /* ==================== 터치 / 핀치 / 휠 / 드래그 제스처 ==================== */
    const stage = document.getElementById('viewerStage');
    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;
    let lastTouchTime = 0;
    let initialPinchDist = 0;
    let initialScale = 1;
    let lastPanX = 0;
    let lastPanY = 0;
    let isPinching = false;

    let isMouseDragging = false;
    let hasMouseDragged = false;
    let mouseStartX = 0;
    let mouseStartY = 0;

    function getDistance(t1, t2) {
        return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
    }

    stage.addEventListener('touchstart', (e) => {
        if (e.touches.length === 2) {
            isPinching = true;
            initialPinchDist = getDistance(e.touches[0], e.touches[1]);
            initialScale = viewerState.scale;
        } else if (e.touches.length === 1 && !isPinching) {
            touchStartX = e.touches[0].clientX;
            touchStartY = e.touches[0].clientY;
            touchStartTime = Date.now();
            lastPanX = viewerState.translateX;
            lastPanY = viewerState.translateY;
        }
    }, { passive: false });

    stage.addEventListener('touchmove', (e) => {
        if (e.touches.length === 2) {
            e.preventDefault();
            const currentDist = getDistance(e.touches[0], e.touches[1]);
            if (initialPinchDist > 0) {
                const nextScale = Math.min(Math.max(initialScale * (currentDist / initialPinchDist), 1), 4);
                viewerState.scale = nextScale;
                if (nextScale <= 1.01) {
                    viewerState.scale = 1;
                    viewerState.translateX = 0;
                    viewerState.translateY = 0;
                }
                applyImageZoom();
            }
        } else if (e.touches.length === 1 && viewerState.scale > 1 && !isPinching) {
            e.preventDefault();
            const dx = e.touches[0].clientX - touchStartX;
            const dy = e.touches[0].clientY - touchStartY;
            viewerState.translateX = lastPanX + dx;
            viewerState.translateY = lastPanY + dy;
            applyImageZoom();
        }
    }, { passive: false });

    stage.addEventListener('touchend', (e) => {
        lastTouchTime = Date.now();

        if (isPinching && e.touches.length < 2) {
            if (e.touches.length === 0) isPinching = false;
            return;
        }

        if (e.changedTouches.length === 1 && !isPinching) {
            const dx = e.changedTouches[0].clientX - touchStartX;
            const dy = e.changedTouches[0].clientY - touchStartY;
            const elapsed = Date.now() - touchStartTime;

            if (Math.abs(dx) < 12 && Math.abs(dy) < 12 && elapsed < 350) {
                toggleViewerMenu();
                return;
            }

            if (viewerState.scale === 1 && viewerState.settings.readMode === 'page') {
                if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
                    if (dx < 0) {
                        stepPage(1);
                    } else {
                        stepPage(-1);
                    }
                }
            }
        }
    });

    stage.addEventListener('wheel', (e) => {
        if (!viewerState.isOpen) return;

        if (viewerState.settings.readMode === 'scroll' && !e.ctrlKey && !e.metaKey) {
            return;
        }

        e.preventDefault();

        const zoomStep = 0.15;
        const direction = e.deltaY < 0 ? 1 : -1;
        const nextScale = Math.min(Math.max(viewerState.scale + (direction * zoomStep), 1), 4);

        viewerState.scale = Number(nextScale.toFixed(2));
        if (viewerState.scale === 1) {
            viewerState.translateX = 0;
            viewerState.translateY = 0;
        }
        applyImageZoom();
    }, { passive: false });

    stage.addEventListener('mousedown', (e) => {
        if (e.button !== 0 || viewerState.scale <= 1) return;
        isMouseDragging = true;
        hasMouseDragged = false;
        mouseStartX = e.clientX;
        mouseStartY = e.clientY;
        lastPanX = viewerState.translateX;
        lastPanY = viewerState.translateY;
        stage.style.cursor = 'grabbing';
    });

    window.addEventListener('mousemove', (e) => {
        if (!isMouseDragging) return;
        const dx = e.clientX - mouseStartX;
        const dy = e.clientY - mouseStartY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
            hasMouseDragged = true;
        }
        viewerState.translateX = lastPanX + dx;
        viewerState.translateY = lastPanY + dy;
        applyImageZoom();
    });

    window.addEventListener('mouseup', () => {
        if (!isMouseDragging) return;
        isMouseDragging = false;
        stage.style.cursor = '';
    });

    stage.addEventListener('click', () => {
        if (Date.now() - lastTouchTime < 500) return;
        if (hasMouseDragged) {
            hasMouseDragged = false;
            return;
        }
        toggleViewerMenu();
    });

    document.addEventListener('keydown', (e) => {
        if (!viewerState.isOpen) return;
        if (e.key === 'ArrowRight') stepPage(1);
        if (e.key === 'ArrowLeft') stepPage(-1);
        if (e.key === 'Escape') closeEbookViewer();
    });
}