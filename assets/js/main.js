import { renderSkeletons, fetchLibraryData } from './library.js';
import { setupViewerEvents } from './viewer.js';

/**
 * 1. CONFIGURATION
 */
export const CONFIG = {
    username: 'jingakgm',
    repo: '80gyohwa',
    rootPath: 'books',
    spreadsDir: 'spreads',
    branch: 'main',
    categoriesCsv: './data/categories.csv',
    catalogCsv: './data/catalog.csv',
    visitorApiUrl: '' // Google Apps Script 웹 앱 URL 입력
};

/* ==================== 공용 유틸리티 ==================== */
export function naturalDescSort(a, b) {
    return b.name.localeCompare(a.name, 'ko', { numeric: true, sensitivity: 'base' });
}

export function naturalAscSort(a, b) {
    return a.name.localeCompare(b.name, 'ko', { numeric: true, sensitivity: 'base' });
}

export function encodeRelativePath(...segments) {
    return './' + segments.map(s => encodeURIComponent(s)).join('/');
}

export function buildContentsApiUrl(...segments) {
    const encoded = segments.map(s => encodeURIComponent(s)).join('/');
    return `https://api.github.com/repos/${CONFIG.username}/${CONFIG.repo}/contents/${encoded}?ref=${CONFIG.branch}`;
}

export function parseCSV(text) {
    const cleanText = text.replace(/^\uFEFF/, '').trim();
    if (!cleanText) return [];

    const rows = [];
    let current = '';
    let inQuotes = false;
    let row = [];

    for (let i = 0; i < cleanText.length; i++) {
        const ch = cleanText[i];
        const next = cleanText[i + 1];

        if (ch === '"' && inQuotes && next === '"') {
            current += '"';
            i++;
        } else if (ch === '"') {
            inQuotes = !inQuotes;
        } else if (ch === ',' && !inQuotes) {
            row.push(current.trim());
            current = '';
        } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
            if (ch === '\r' && next === '\n') i++;
            row.push(current.trim());
            if (row.some(cell => cell !== '')) rows.push(row);
            row = [];
            current = '';
        } else {
            current += ch;
        }
    }
    row.push(current.trim());
    if (row.some(cell => cell !== '')) rows.push(row);

    const headers = rows.shift();
    return rows.map(values => {
        const obj = {};
        headers.forEach((h, idx) => {
            obj[h] = values[idx] ?? '';
        });
        return obj;
    });
}

/* ==================== 테마 관리 (메인 + 뷰어 동기화) ==================== */
function initTheme() {
    const savedTheme = localStorage.getItem('kyohwa-theme') || 'light';
    applyTheme(savedTheme);

    document.querySelectorAll('.theme-toggle-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const isDark = document.documentElement.classList.contains('dark');
            applyTheme(isDark ? 'light' : 'dark');
        });
    });
}

function applyTheme(theme) {
    const html = document.documentElement;
    const isDark = theme === 'dark';

    html.classList.toggle('dark', isDark);

    document.querySelectorAll('.theme-icon').forEach(icon => {
        icon.setAttribute('data-lucide', isDark ? 'sun' : 'moon');
    });

    localStorage.setItem('kyohwa-theme', theme);
    if (window.lucide) window.lucide.createIcons();
}

/* ==================== 방문자 수 집계 (KST 기준 1일 1IP 중복 방지) ==================== */
async function sha256Hex(text) {
    const data = new TextEncoder().encode(text);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuffer))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');
}

async function initVisitorCounter() {
    if (!CONFIG.visitorApiUrl) return;

    const todayEl = document.getElementById('todayVisitors');
    const totalEl = document.getElementById('totalVisitors');
    if (!todayEl || !totalEl) return;

    try {
        let ipHash = '';
        try {
            const ipRes = await fetch('https://api.ipify.org?format=json');
            if (ipRes.ok) {
                const { ip } = await ipRes.json();
                ipHash = await sha256Hex(ip);
            }
        } catch (e) {
            console.warn('IP lookup skipped:', e);
        }

        const query = ipHash ? `?ipHash=${encodeURIComponent(ipHash)}` : '';
        const res = await fetch(`${CONFIG.visitorApiUrl}${query}`);
        if (!res.ok) return;

        const data = await res.json();
        todayEl.textContent = Number(data.today ?? 0).toLocaleString('ko-KR');
        totalEl.textContent = Number(data.total ?? 0).toLocaleString('ko-KR');
    } catch (error) {
        console.warn('Visitor Counter Error:', error);
    }
}

/* ==================== PWA 설정 ==================== */
let deferredPrompt = null;

function setupPWA() {
    if ('serviceWorker' in navigator) {
        const swCode = `
            const CACHE_NAME = 'kyohwa-archive-v11';
            self.addEventListener('install', (e) => self.skipWaiting());
            self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
            self.addEventListener('fetch', (e) => {});
        `;
        const blob = new Blob([swCode], { type: 'text/javascript' });
        const swUrl = URL.createObjectURL(blob);
        navigator.serviceWorker.register(swUrl).catch(err => console.log('SW failed', err));
    }

    const installBtn = document.getElementById('installBtn');
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredPrompt = e;
        installBtn.classList.remove('hidden');
    });

    installBtn.addEventListener('click', async () => {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === 'accepted') installBtn.classList.add('hidden');
        deferredPrompt = null;
    });
}

/* ==================== 앱 실행 진입점 ==================== */
document.addEventListener('DOMContentLoaded', () => {
    renderSkeletons();
    initTheme();
    if (window.lucide) window.lucide.createIcons();
    setupPWA();
    setupViewerEvents();
    fetchLibraryData();
    initVisitorCounter();
});