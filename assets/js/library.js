import {
    CONFIG,
    naturalDescSort,
    naturalAscSort,
    encodeRelativePath,
    buildContentsApiUrl
} from './main.js';
import { openEbookViewer } from './viewer.js';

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
        const catRes = await fetch(buildContentsApiUrl(CONFIG.rootPath));
        if (!catRes.ok) throw new Error(`최상위 폴더(${CONFIG.rootPath}) 조회 실패: HTTP ${catRes.status}`);

        const catItems = await catRes.json();
        const categoryFolders = catItems.filter(item => item.type === 'dir').sort(naturalDescSort);

        const libraryGroups = [];

        await Promise.all(categoryFolders.map(async (catFolder) => {
            const booksRes = await fetch(buildContentsApiUrl(CONFIG.rootPath, catFolder.name));
            if (!booksRes.ok) return;

            const bookItems = await booksRes.json();
            const bookFolders = bookItems.filter(item => item.type === 'dir').sort(naturalDescSort);

            const books = bookFolders.map(bookFolder => ({
                category: catFolder.name,
                title: bookFolder.name,
                defaultThumb: encodeRelativePath(CONFIG.rootPath, catFolder.name, bookFolder.name, 'thumbs', 'page-001.webp')
            }));

            libraryGroups.push({
                category: catFolder.name,
                books
            });
        }));

        libraryGroups.sort((a, b) => b.category.localeCompare(a.category, 'ko', { numeric: true }));

        renderLibrary(libraryGroups);
    } catch (error) {
        console.error('Library Fetch Error:', error);
        document.getElementById('loading').classList.add('hidden');
        document.getElementById('errorDetail').innerHTML = `데이터를 불러오지 못했습니다.<br><span class="text-xs text-gray-400">${error.message}</span>`;
        document.getElementById('errorMsg').classList.remove('hidden');
    }
}

async function resolveFallbackCover(imgElement, book) {
    if (imgElement.dataset.fallbackDone) return;
    imgElement.dataset.fallbackDone = '1';

    try {
        const res = await fetch(buildContentsApiUrl(CONFIG.rootPath, book.category, book.title, CONFIG.spreadsDir));
        if (res.ok) {
            const files = await res.json();
            const webpFiles = files
                .filter(f => f.type === 'file' && /\.(webp|jpg|jpeg|png)$/i.test(f.name))
                .sort(naturalAscSort);

            if (webpFiles.length > 0) {
                imgElement.src = encodeRelativePath(CONFIG.rootPath, book.category, book.title, CONFIG.spreadsDir, webpFiles[0].name);
                return;
            }
        }
    } catch (e) {
        console.warn('Cover fallback lookup failed:', e);
    }
    imgElement.src = 'https://via.placeholder.com/300x400/f3f4f6/9ca3af?text=No+Cover';
}

function renderLibrary(groups) {
    const container = document.getElementById('bookContainer');
    const nav = document.getElementById('categoryButtons');
    const loading = document.getElementById('loading');

    loading.classList.add('hidden');
    container.classList.remove('hidden');

    groups.forEach((group, gIdx) => {
        const navBtn = document.createElement('button');
        navBtn.className = `px-4 py-1.5 rounded-full text-xs transition-all ${
            gIdx === 0
            ? 'bg-kakao-yellow text-[#191919] font-extrabold shadow-sm'
            : 'bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-zinc-400 font-medium hover:bg-gray-200 dark:hover:bg-zinc-700'
        }`;
        navBtn.textContent = group.category;
        navBtn.onclick = () => {
            document.querySelectorAll('#categoryButtons button').forEach(b => {
                b.className = 'px-4 py-1.5 rounded-full text-xs transition-all bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-zinc-400 font-medium hover:bg-gray-200 dark:hover:bg-zinc-700';
            });
            navBtn.className = 'px-4 py-1.5 rounded-full text-xs transition-all bg-kakao-yellow text-[#191919] font-extrabold shadow-sm';

            const target = document.getElementById(`section-${gIdx}`);
            const offset = 115;
            window.scrollTo({ top: target.offsetTop - offset, behavior: 'smooth' });
        };
        nav.appendChild(navBtn);

        const section = document.createElement('section');
        section.id = `section-${gIdx}`;
        section.innerHTML = `
            <div class="flex items-center justify-between mb-4">
                <h2 class="text-lg font-extrabold text-[#191919] dark:text-white">${group.category}</h2>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-x-4 gap-y-7">
                ${group.books.map((book, bIdx) => `
                    <div data-bidx="${bIdx}" class="book-card-trigger book-card group cursor-pointer">
                        <div class="relative aspect-[3/4] rounded-xl overflow-hidden kakao-book-shadow bg-gray-100 dark:bg-zinc-800 border border-gray-200/60 dark:border-zinc-700/60">
                            <img src="${book.defaultThumb}" 
                                 alt="${book.title}" 
                                 data-bidx="${bIdx}"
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
                            <p class="text-[11px] font-medium text-gray-400 dark:text-zinc-500 mt-0.5">${book.category}</p>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;
        container.appendChild(section);

        section.querySelectorAll('.book-cover-img').forEach(img => {
            const bIdx = parseInt(img.getAttribute('data-bidx'), 10);
            img.addEventListener('error', () => resolveFallbackCover(img, group.books[bIdx]));
        });

        section.querySelectorAll('.book-card-trigger').forEach(card => {
            card.addEventListener('click', () => {
                const bIdx = parseInt(card.getAttribute('data-bidx'), 10);
                openEbookViewer(group.books[bIdx]);
            });
        });
    });

    if (window.lucide) window.lucide.createIcons();
}