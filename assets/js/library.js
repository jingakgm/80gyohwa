import {
    CONFIG,
    naturalAscSort,
    encodeRelativePath,
    buildContentsApiUrl,
    parseCSV
} from './main.js';
import { openEbookViewer } from './viewer.js';

const MARK_LABELS = {
    new: 'NEW',
    popular: '인기'
};

const MARK_PRIORITY = {
    NEW: 1,
    인기: 2
};

function getTodayKST() {
    const kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
    return kst.toISOString().slice(0, 10); // YYYY-MM-DD
}

function getActiveMarkLabel(mark, markPeriod) {
    const key = (mark || '').trim().toLowerCase();
    const label = MARK_LABELS[key];
    if (!label) return '';

    const period = (markPeriod || '').trim();
    if (!period) return label; // 기간 미입력 시 상시 노출

    const [start, end] = period.split('~').map(s => s.trim());
    const today = getTodayKST();

    if (start && today < start) return '';
    if (end && today > end) return '';
    return label;
}

export function renderSkeletons(count = 8) {
    const loadingEl = document.getElementById('loading');
    if (!loadingEl) return;

    let html = '';
    for (let i = 0; i < count; i++) {
        html += `
            <div class="space-y-2.5 animate-pulse-custom">
                <div class="aspect-[3/4] bg-gray-100 dark:bg-zinc-800 rounded-xl"></div>
                <div class="h-4 bg-gray-100 dark:bg-zinc-800 rounded w-3/4"></div>
                <div class="h-3 bg-gray-100 dark:bg-zinc-800 rounded w-1/2"></div>
            </div>
        `;
    }
    loadingEl.innerHTML = html;
}

export async function fetchLibraryData() {
    try {
        const cacheBust = `?t=${Date.now()}`;
        const [catRes, bookRes] = await Promise.all([
            fetch(`${CONFIG.categoriesCsv}${cacheBust}`),
            fetch(`${CONFIG.catalogCsv}${cacheBust}`)
        ]);

        if (!catRes.ok) throw new Error(`categories.csv 조회 실패 (HTTP ${catRes.status})`);
        if (!bookRes.ok) throw new Error(`catalog.csv 조회 실패 (HTTP ${bookRes.status})`);

        const rawCategories = parseCSV(await catRes.text());
        const rawBooks = parseCSV(await bookRes.text());

        const tree = buildLibraryTree(rawCategories, rawBooks);
        renderLibrary(tree);
    } catch (error) {
        console.error('Library Fetch Error:', error);
        document.getElementById('loading').classList.add('hidden');
        document.getElementById('errorDetail').innerHTML = `데이터를 불러오지 못했습니다.<br><span class="text-xs text-gray-400">${error.message}</span>`;
        document.getElementById('errorMsg').classList.remove('hidden');
    }
}

function buildLibraryTree(rawCategories, rawBooks) {
    const catMap = new Map();

    // 1) visible === 'Y' 인 카테고리 등록
    rawCategories
        .filter(c => (c.visible || 'Y').toUpperCase() === 'Y' && c.id)
        .forEach(c => {
            catMap.set(c.id, {
                id: c.id,
                parentId: c.parent_id || '',
                name: c.name || c.id,
                folder: c.folder || '',
                order: Number(c.order) || 9999,
                children: [],
                books: []
            });
        });

    // 2) 상위 분류 folder와 현재 분류 folder를 자동 조합 (비어 있는 단계는 건너뜀)
    function resolveCategoryFolder(cat) {
        const parentFolder = (cat.parentId && catMap.has(cat.parentId))
            ? resolveCategoryFolder(catMap.get(cat.parentId))
            : '';
        return [parentFolder, cat.folder].filter(Boolean).join('/');
    }

    catMap.forEach(cat => {
        cat.resolvedFolder = resolveCategoryFolder(cat);
    });

    // 3) 도서 매핑: books / {카테고리 folder} / {도서 book_folder}
    rawBooks
        .filter(b => (b.visible || 'Y').toUpperCase() === 'Y' && b.category_id && catMap.has(b.category_id))
        .forEach(b => {
            const cat = catMap.get(b.category_id);
            const bookFolder = b.book_folder || b.title;
            const pathSegments = [
                ...cat.resolvedFolder.split('/').filter(Boolean),
                ...bookFolder.split('/').filter(Boolean)
            ];

            cat.books.push({
                categoryId: cat.id,
                categoryName: cat.name,
                title: b.title || bookFolder,
                pathSegments,
                order: Number(b.order) || 9999,
                pageCount: parseInt(b.page_count, 10) || 0,
                markLabel: getActiveMarkLabel(b.mark, b.mark_period),
                defaultThumb: encodeRelativePath(CONFIG.rootPath, ...pathSegments, 'thumbs', 'page-001.webp')
            });
        });

// 4) 부모-자식 트리 연결 및 정렬 (신규 -> 인기 -> 일반, 동일 마크 내에서는 order 순)
    const roots = [];
    catMap.forEach(cat => {
        cat.books.sort((a, b) => {
            const priorityA = MARK_PRIORITY[a.markLabel] ?? 3;
            const priorityB = MARK_PRIORITY[b.markLabel] ?? 3;
            if (priorityA !== priorityB) return priorityA - priorityB;
            return a.order - b.order;
        });

        if (cat.parentId && catMap.has(cat.parentId)) {
            catMap.get(cat.parentId).children.push(cat);
        } else {
            roots.push(cat);
        }
    });
    
    function sortAndPrune(nodes) {
        nodes.sort((a, b) => a.order - b.order);
        return nodes.filter(node => {
            node.children = sortAndPrune(node.children);
            return node.books.length > 0 || node.children.length > 0;
        });
    }

    return sortAndPrune(roots);
}

async function resolveFallbackCover(imgElement, book) {
    if (imgElement.dataset.fallbackDone) return;
    imgElement.dataset.fallbackDone = '1';

    if (book.pageCount > 0) {
        imgElement.src = encodeRelativePath(CONFIG.rootPath, ...book.pathSegments, CONFIG.spreadsDir, 'page-001.webp');
        return;
    }

    try {
        const res = await fetch(buildContentsApiUrl(CONFIG.rootPath, ...book.pathSegments, CONFIG.spreadsDir));
        if (res.ok) {
            const files = await res.json();
            const webpFiles = files
                .filter(f => f.type === 'file' && /\.(webp|jpg|jpeg|png)$/i.test(f.name))
                .sort(naturalAscSort);

            if (webpFiles.length > 0) {
                imgElement.src = encodeRelativePath(CONFIG.rootPath, ...book.pathSegments, CONFIG.spreadsDir, webpFiles[0].name);
                return;
            }
        }
    } catch (e) {
        console.warn('Cover fallback lookup failed:', e);
    }
    imgElement.src = 'https://via.placeholder.com/300x400/f3f4f6/9ca3af?text=No+Cover';
}

function createBookGridElement(books) {
    const grid = document.createElement('div');
    grid.className = 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-x-4 gap-y-7';

    books.forEach(book => {
        const badgeHtml = book.markLabel
            ? `<span class="absolute top-2 left-2 z-10 bg-[#E62E2D] text-white text-[10px] font-extrabold px-1.5 py-0.5 rounded-[3px] leading-tight tracking-wide shadow-sm">${book.markLabel}</span>`
            : '';

        const card = document.createElement('div');
        card.className = 'book-card group cursor-pointer';
        card.innerHTML = `
            <div class="relative aspect-[3/4] rounded-xl overflow-hidden kakao-book-shadow bg-gray-100 dark:bg-zinc-800 border border-gray-200/60 dark:border-zinc-700/60">
                ${badgeHtml}
                <img src="${book.defaultThumb}"
                     alt="${book.title}"
                     loading="lazy"
                     class="book-cover-img w-full h-full object-cover group-hover:scale-105 transition-transform duration-300">
                <div class="absolute bottom-2.5 right-2.5 opacity-95">
                    <div class="bg-kakao-yellow text-[#191919] px-2.5 py-1 rounded-full shadow-md flex items-center gap-1 text-[11px] font-extrabold">
                        <i data-lucide="book-open" class="w-3 h-3"></i>
                        열람
                    </div>
                </div>
            </div>
            <div class="mt-2.5 px-0.5">
                <h3 class="text-sm font-bold text-[#191919] dark:text-gray-100 line-clamp-1 group-hover:text-amber-600 dark:group-hover:text-kakao-yellow transition-colors">${book.title}</h3>
                <p class="text-[11px] font-medium text-gray-400 dark:text-zinc-500 mt-0.5">${book.categoryName}</p>
            </div>
        `;

        const img = card.querySelector('.book-cover-img');
        img.addEventListener('error', () => resolveFallbackCover(img, book));
        card.addEventListener('click', () => openEbookViewer(book));
        grid.appendChild(card);
    });

    return grid;
}

function renderCategoryBranch(node, depth = 0) {
    const wrapper = document.createElement('div');
    wrapper.className = depth === 0 ? 'space-y-6' : 'space-y-4';

    if (depth === 1) {
        const subHeader = document.createElement('h3');
        subHeader.className = 'text-base font-bold text-gray-800 dark:text-zinc-200 border-l-4 border-kakao-yellow pl-2.5';
        subHeader.textContent = node.name;
        wrapper.appendChild(subHeader);
    } else if (depth >= 2) {
        const subHeader = document.createElement('h4');
        subHeader.className = 'text-xs font-bold text-gray-500 dark:text-zinc-400 uppercase tracking-wide';
        subHeader.textContent = node.name;
        wrapper.appendChild(subHeader);
    }

    if (node.books.length > 0) {
        wrapper.appendChild(createBookGridElement(node.books));
    }

    node.children.forEach(child => {
        wrapper.appendChild(renderCategoryBranch(child, depth + 1));
    });

    return wrapper;
}

function renderLibrary(rootCategories) {
    const container = document.getElementById('bookContainer');
    const nav = document.getElementById('categoryButtons');
    const loading = document.getElementById('loading');

    container.innerHTML = '';
    nav.innerHTML = '';
    loading.classList.add('hidden');
    container.classList.remove('hidden');

    const ACTIVE_BTN_CLASS = 'px-4 py-1.5 rounded-full text-xs transition-all bg-kakao-yellow text-[#191919] font-extrabold shadow-sm';
    const INACTIVE_BTN_CLASS = 'px-4 py-1.5 rounded-full text-xs transition-all bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-zinc-400 font-medium hover:bg-gray-200 dark:hover:bg-zinc-700';

    function setActiveTab(selectedBtn, targetId) {
        // 1) 버튼 스타일 갱신
        nav.querySelectorAll('button').forEach(b => {
            b.className = INACTIVE_BTN_CLASS;
        });
        selectedBtn.className = ACTIVE_BTN_CLASS;

        // 2) 섹션 필터링 및 상단 여백 제어
        container.querySelectorAll('section').forEach(sec => {
            if (targetId === 'all' || sec.id === targetId) {
                sec.classList.remove('hidden');
                // 특정 분류만 볼 때는 상단 마진 강제 제거
                sec.style.marginTop = targetId === 'all' ? '' : '0px';
            } else {
                sec.classList.add('hidden');
                sec.style.marginTop = '';
            }
        });

        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    // 1) '모두 보기' 버튼 추가 (맨 앞, 기본 활성)
    const allBtn = document.createElement('button');
    allBtn.className = ACTIVE_BTN_CLASS;
    allBtn.textContent = '모두 보기';
    allBtn.onclick = () => setActiveTab(allBtn, 'all');
    nav.appendChild(allBtn);

    // 2) 대분류별 탭 버튼 및 섹션 생성
    rootCategories.forEach((rootCat, gIdx) => {
        const sectionId = `section-${gIdx}`;

        const navBtn = document.createElement('button');
        navBtn.className = INACTIVE_BTN_CLASS;
        navBtn.textContent = rootCat.name;
        navBtn.onclick = () => setActiveTab(navBtn, sectionId);
        nav.appendChild(navBtn);

        const section = document.createElement('section');
        section.id = sectionId;
        section.className = 'space-y-5';

        const header = document.createElement('div');
        header.className = 'flex items-center justify-between';
        header.innerHTML = `<h2 class="text-lg font-extrabold text-[#191919] dark:text-white">${rootCat.name}</h2>`;
        section.appendChild(header);

        section.appendChild(renderCategoryBranch(rootCat, 0));
        container.appendChild(section);
    });

    if (window.lucide) window.lucide.createIcons();
}