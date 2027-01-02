// ============================================
// الهيكل المشترك (Header + Sidebar)
// ✅ إصلاح زر الرجوع للعمل بشكل طبيعي مع الإطار
// ✅ إضافة زر سلة المحذوفات
// ✅ إضافة زر التقارير الرئيسية
// ✅ إخفاء العناصر المحذوفة من البحث الشامل
// ✅ إضافة شريط تحميل تدريجي عند التنقل بين الصفحات
// ✅ مزامنة سجل التنقل الذكي (History) لدعم زر الرجوع بترتيب
// ✅ إضافة محرك البحث المحلي الموحد (bindLocalSearch)
// ✅ سلوك "مثل Google": location.href + replaceState + bfcache
// ✅ إغلاق السايدبار عند النقر خارجه (الهاتف فقط)
// ✅ إغلاق البحث الشامل عند النقر داخل iframe
// ✅ عند النقر على نتيجة → الحقل يُملأ باسمها (مثل Google)
// ✅ [جديد] Cache للنتائج (5 دقائق) — سرعة فورية للبحث المتكرر
// ✅ [جديد] Cancel in-flight — إلغاء الطلب السابق عند الكتابة السريعة
// ============================================

const ALLOWED_PAGES = [
  'payment.html', 'bank-card.html', 'login.html', 'subscription.html',
  'welcome.html', 'register.html', 'register-worker.html', 'index.html',
  'join.html', '',
];

// ============================================
// ✅ التنقل الموحّد داخل iframe
// ============================================
window.__navigateIframe = function (path) {
  if (!path) return;

  if (typeof window.showPageProgress === 'function') {
    window.showPageProgress();
  }

  const iframe = document.getElementById('main-content');
  if (!iframe) return;

  try {
    iframe.contentWindow.location.href = path;
  } catch (err) {
    iframe.src = path;
  }
};

// ============================================
// التحقق من حالة البطاقة والاشتراك
// ============================================

async function autoCheckPaymentBlock() {
  const currentPage = window.location.pathname.split('/').pop() || 'index.html';
  if (ALLOWED_PAGES.includes(currentPage)) return;

  try {
    if (typeof db === 'undefined') return;

    const { data: { session } } = await db.auth.getSession();
    const user = session?.user;
    if (!user) return;

    const { data: profile } = await db.from('profiles')
      .select('role, organization_id, bank_card_last4, bank_card_active, bank_card_deactivated_at, card_warning_sent, full_name')
      .eq('id', user.id)
      .single();

    if (!profile || profile.role !== 'admin' || !profile.organization_id) return;

    if (profile.bank_card_last4) {
      if (profile.bank_card_active === false && profile.bank_card_deactivated_at) {
        const elapsed = Date.now() - new Date(profile.bank_card_deactivated_at).getTime();

        if (elapsed >= 3 * 24 * 60 * 60 * 1000) {
          window.location.replace('/bank-card.html?blocked=1');
          return;
        }

        const warningSent = profile.card_warning_sent || 0;
        let newWarningLevel = 0;
        let warningTitle = '';
        let warningMsg = '';

        if (elapsed >= 2.5 * 24 * 60 * 60 * 1000 && warningSent < 2) {
          newWarningLevel = 2;
          warningTitle = window.t ? window.t('warn_title_3') : '🚨 تبقى 12 ساعة';
          warningMsg = window.t ? window.t('warn_msg_3') : 'تبقى 12 ساعة فقط! أعد تفعيل البطاقة أو أضف بطاقة جديدة الآن.';
        } else if (elapsed >= 1 * 24 * 60 * 60 * 1000 && warningSent < 1) {
          newWarningLevel = 1;
          warningTitle = window.t ? window.t('warn_title_2') : '🔔 تبقى يومان';
          warningMsg = window.t ? window.t('warn_msg_2') : 'مرّ يوم على إلغاء تفعيل البطاقة. تبقى يومان قبل إيقاف التطبيق.';
        }

        if (newWarningLevel > warningSent) {
          if (typeof notifyOrganization === 'function') {
            notifyOrganization({
              orgId: profile.organization_id,
              title: warningTitle,
              message: warningMsg,
              type: 'warning',
              link: '/bank-card.html',
              userName: profile.full_name
            }).then(() => {
              db.from('profiles')
                .update({ card_warning_sent: newWarningLevel })
                .eq('id', user.id);
            });
          }
        }
      }
      return;
    }

    const { data: sub } = await db.from('subscriptions')
      .select('status, started_at')
      .eq('organization_id', profile.organization_id)
      .maybeSingle();

    if (sub?.status === 'active' && sub.started_at) {
      if (Date.now() - new Date(sub.started_at).getTime() >= 3 * 24 * 60 * 60 * 1000) {
        window.location.replace('/bank-card.html?blocked=1');
      }
    }
  } catch (err) {
    console.error(err);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', autoCheckPaymentBlock);
} else {
  autoCheckPaymentBlock();
}

// ============================================
// شريط التحميل التدريجي
// ============================================

window.showPageProgress = function () {
  const progress = document.getElementById('page-progress');
  if (!progress) return;

  progress.classList.remove('page-progress-done');
  progress.classList.remove('page-progress-loading');
  void progress.offsetWidth;
  progress.classList.add('page-progress-loading');
};

window.hidePageProgress = function () {
  const progress = document.getElementById('page-progress');
  if (!progress) return;

  progress.classList.remove('page-progress-loading');
  progress.classList.add('page-progress-done');

  setTimeout(() => {
    if (!progress.classList.contains('page-progress-loading')) {
      progress.classList.remove('page-progress-done');
    }
  }, 300);
};

// ============================================
// ✅ تحديث عدّاد الإشعارات
// ============================================

function refreshNotifCounter() {
  if (typeof window.updateNotifCounter === 'function') {
    try {
      window.updateNotifCounter();
    } catch (e) {
      console.warn('updateNotifCounter failed:', e);
    }
  }
}

window.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'NOTIFICATION_READ') {
    refreshNotifCounter();
  }
});

// ============================================
// ✅ مزامنة URL وواجهة المستخدم من iframe
// ============================================
function syncFromIframe() {
  const mainIframe = document.getElementById('main-content');
  if (!mainIframe) return;

  try {
    const iframePath =
      mainIframe.contentWindow.location.pathname +
      mainIframe.contentWindow.search;

    const parentPath = window.location.pathname + window.location.search;
    if (parentPath !== iframePath) {
      window.history.replaceState(null, '', iframePath);
    }

    const shouldStop = iframePath.startsWith('/notifications');
    if (window.__stopNotifPolling !== shouldStop) {
      window.__stopNotifPolling = shouldStop;
      if (!shouldStop && typeof window.startNotifPolling === 'function') {
        window.startNotifPolling();
      }
    }

    refreshNotifCounter();

    document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
    const activeLink = document.querySelector(`.nav-item[href="${iframePath}"]`);
    if (activeLink) activeLink.classList.add('active');

  } catch (e) {
    console.warn('syncFromIframe failed:', e);
  }
}

// ============================================
// الهيكل الرئيسي
// ============================================

function renderLayout(activePage) {
  if (window.self !== window.top) {
    document.documentElement.classList.add('in-iframe');

    const app = document.querySelector('.app');
    if (app) {
      app.innerHTML = `<main class="main" id="main-content"></main>`;
    }

    return;
  }

  const tr = (key) => (window.t ? window.t(key) : key);

  const navItems = [
    { href: '/dashboard.html', labelKey: 'nav_dashboard', icon: 'fa-house' },
    { href: '/products/add.html', labelKey: 'nav_add_product', icon: 'fa-circle-plus' },
    { href: '/movements/out.html', labelKey: 'nav_out_product', icon: 'fa-circle-minus' },
    { href: '/products/list.html', labelKey: 'nav_products', icon: 'fa-box' },
    { href: '/movements/list.html', labelKey: 'nav_movements', icon: 'fa-right-left' },
    { href: '/workers/list.html', labelKey: 'nav_workers', icon: 'fa-users' },
    { href: '/suppliers/list.html', labelKey: 'nav_suppliers', icon: 'fa-truck' },
    { href: '/invoices/list.html', labelKey: 'nav_invoices', icon: 'fa-file-invoice' },
    { href: '/reports-dashboard.html', labelKey: 'nav_reports', icon: 'fa-chart-line' },
    { href: '/settings.html', labelKey: 'nav_settings', icon: 'fa-gear' },
    { href: '/trash.html', labelKey: 'nav_trash', icon: 'fa-trash-can' },
  ];

  const navHTML = navItems.map(item => `
    <a href="${item.href}" target="content-frame" class="nav-item ${activePage === item.href ? 'active' : ''}">
      <i class="fas ${item.icon}"></i>
      <span data-i18n="${item.labelKey}">${tr(item.labelKey)}</span>
    </a>
  `).join('');

  const currentPath = window.location.pathname + window.location.search;

  const layout = `
    <style>
      #page-progress {
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 3px;
        z-index: 99999;
        pointer-events: none;
        opacity: 0;
        overflow: hidden;
        transition: opacity 0.2s ease;
      }

      #page-progress span {
        display: block;
        width: 35%;
        height: 100%;
        background: #111827;
        border-radius: 0 5px 5px 0;
        transform: translateX(-110%);
      }

      #page-progress.page-progress-loading { opacity: 1; }

      #page-progress.page-progress-loading span {
        animation: pageProgressMove 1.2s ease-in-out infinite;
      }

      #page-progress.page-progress-done { opacity: 0; }

      #page-progress.page-progress-done span {
        width: 100%;
        transform: translateX(0);
        transition: width 0.2s ease;
        animation: none;
      }

      @keyframes pageProgressMove {
        0% { transform: translateX(-110%); width: 35%; }
        50% { transform: translateX(100%); width: 45%; }
        100% { transform: translateX(300%); width: 35%; }
      }

      @media (prefers-reduced-motion: reduce) {
        #page-progress.page-progress-loading span { animation-duration: 2.5s; }
      }
    </style>

    <div id="page-progress" class="page-progress-loading">
      <span></span>
    </div>

    <header class="header">
      <button type="button" class="sidebar-toggle" id="sidebar-toggle">
        <i class="fas fa-bars"></i>
      </button>

      <a href="/notifications.html" target="content-frame" class="notif" id="notif-btn">
        <i class="fas fa-bell"></i>
        <span class="notif-count" id="notif-count">0</span>
      </a>

      <div class="search">
        <i class="fas fa-search"></i>
        <input
          type="text"
          id="global-search-input"
          data-i18n-placeholder="nav_search"
          placeholder="${tr('nav_search')}"
          autocomplete="off"
        >
        <div class="global-search-dropdown" id="global-search-dropdown"></div>
      </div>

      <h1 class="logo">MyStock</h1>
    </header>

    <div class="body" id="app-body">
      <aside class="sidebar" id="app-sidebar">
        <nav class="nav">
          ${navHTML}
        </nav>

        <div class="sidebar-footer">
          <a href="/profile.html" target="content-frame" class="nav-item ${activePage === '/profile.html' ? 'active' : ''}">
            <i class="fas fa-user"></i>
            <span data-i18n="nav_profile">${tr('nav_profile')}</span>
          </a>

          <button class="nav-item logout" id="logout-btn">
            <i class="fas fa-right-from-bracket"></i>
            <span data-i18n="nav_logout">${tr('nav_logout')}</span>
          </button>
        </div>
      </aside>

      <iframe
        class="main-iframe"
        id="main-content"
        name="content-frame"
        src="${currentPath}"
      ></iframe>
    </div>
  `;

  const app = document.querySelector('.app');
  if (app) app.innerHTML = layout;

  if (window.applyLanguage) window.applyLanguage();

  const mainIframe = document.getElementById('main-content');

  // ============================================
  // تسجيل الخروج
  // ============================================

  document.querySelectorAll('.logout').forEach(b => {
    b.addEventListener('click', async (e) => {
      e.preventDefault();

      if (typeof logout === 'function') {
        await logout();
      } else {
        await db.auth.signOut();
        window.location.href = '/';
      }
    });
  });

  // ============================================
  // القائمة الجانبية
  // ============================================

  const toggleBtn = document.getElementById('sidebar-toggle');
  const bodyEl = document.getElementById('app-body');
  const isMobile = () => window.matchMedia('(max-width: 768px)').matches;

  const applySidebarState = () => {
    if (isMobile()) {
      bodyEl.classList.remove('sidebar-mini');
      bodyEl.classList.add('sidebar-hidden-mobile');
    } else {
      bodyEl.classList.remove('sidebar-hidden-mobile', 'sidebar-closed');
      const isMini = localStorage.getItem('sidebar_mini') !== 'false';
      if (isMini) bodyEl.classList.add('sidebar-mini');
      else bodyEl.classList.remove('sidebar-mini');
    }
  };

  applySidebarState();

  if (toggleBtn) {
    toggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isMobile()) {
        bodyEl.classList.toggle('sidebar-hidden-mobile');
      } else {
        bodyEl.classList.toggle('sidebar-mini');
        localStorage.setItem('sidebar_mini', bodyEl.classList.contains('sidebar-mini'));
      }
    });
  }

  // ============================================
  // ✅ إغلاق السايدبار عند النقر خارجه (الهاتف فقط)
  // ============================================

  function handleOutsidePointer(e) {
    if (!isMobile()) return;
    if (!bodyEl) return;
    if (bodyEl.classList.contains('sidebar-hidden-mobile')) return;

    const target = e.target;
    if (target && target.closest) {
      if (target.closest('#app-sidebar')) return;
      if (target.closest('#sidebar-toggle')) return;
    }

    bodyEl.classList.add('sidebar-hidden-mobile');
  }

  document.addEventListener('pointerdown', handleOutsidePointer);

  function attachIframeOutsideListener() {
    if (!mainIframe) return;
    try {
      const iframeDoc = mainIframe.contentDocument;
      if (!iframeDoc) return;
      if (iframeDoc.__sidebarOutsideBound) return;
      iframeDoc.__sidebarOutsideBound = true;

      iframeDoc.addEventListener('pointerdown', () => {
        if (!isMobile()) return;
        if (!bodyEl) return;
        if (bodyEl.classList.contains('sidebar-hidden-mobile')) return;
        bodyEl.classList.add('sidebar-hidden-mobile');
      });
    } catch (err) {
      // iframe عبر أصل مختلف — تجاهل
    }
  }

  // ============================================
  // ✅ التنقل بين الصفحات (القائمة الجانبية)
  // ============================================

  document.querySelectorAll('.nav-item').forEach(link => {
    link.addEventListener('click', (e) => {
      if (link.id === 'logout-btn') return;

      e.preventDefault();

      const targetUrl = link.getAttribute('href');
      if (!targetUrl || targetUrl === '#') return;

      try {
        const currentIframePath =
          mainIframe.contentWindow.location.pathname +
          mainIframe.contentWindow.location.search;
        if (currentIframePath === targetUrl) {
          if (isMobile()) bodyEl.classList.add('sidebar-hidden-mobile');
          return;
        }
      } catch (err) {}

      window.__navigateIframe(targetUrl);

      document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
      link.classList.add('active');

      if (isMobile()) {
        bodyEl.classList.add('sidebar-hidden-mobile');
      } else {
        bodyEl.classList.add('sidebar-mini');
        localStorage.setItem('sidebar_mini', 'true');
      }
    });
  });

  // ============================================
  // ✅ مزامنة URL عند تحميل الإطار
  // ============================================
  if (mainIframe) {
    mainIframe.addEventListener('load', () => {
      window.hidePageProgress();
      syncFromIframe();
      attachIframeOutsideListener();
    });

    mainIframe.addEventListener('pageshow', () => {
      window.hidePageProgress();
      syncFromIframe();
    });
  }

  if (typeof startNotifPolling === 'function') {
    startNotifPolling();
  }

  initGlobalSearch();
}

// ============================================
// البحث الذكي الشامل
// ============================================

async function initGlobalSearch() {
  const input = document.getElementById('global-search-input');
  const dropdown = document.getElementById('global-search-dropdown');

  if (!input || !dropdown) return;
  if (input.dataset.searchReady === '1') return;

  input.dataset.searchReady = '1';

  const tr = (key, fallback) => {
    if (window.t) {
      const v = window.t(key);
      if (v && v !== key) return v;
    }
    return fallback || key;
  };

  let debounceTimer = null;
  let activeIndex = -1;
  let currentQuery = '';

  // ============================================
  // ✅ [جديد] Cache للنتائج (5 دقائق)
  // ============================================
  const searchCache = new Map();
  const CACHE_TTL = 5 * 60 * 1000; // 5 دقائق

  function getFromCache(query) {
    const key = query.trim().toLowerCase();
    const entry = searchCache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.time > CACHE_TTL) {
      searchCache.delete(key);
      return null;
    }
    return entry.results;
  }

  function saveToCache(query, results) {
    const key = query.trim().toLowerCase();
    searchCache.set(key, { time: Date.now(), results });
    // نظّف الإدخالات القديمة (أكثر من 50)
    if (searchCache.size > 50) {
      const oldest = [...searchCache.entries()]
        .sort((a, b) => a[1].time - b[1].time)
        .slice(0, 10);
      oldest.forEach(([k]) => searchCache.delete(k));
    }
  }

  // ============================================
  // ✅ [جديد] Cancel in-flight — إلغاء الطلب السابق
  // ============================================
  let searchAbortController = null;

  function normArabic(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .replace(/ـ/g, '')
      .replace(/[^\w\u0600-\u06FF\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const escapeHtml = (str) => {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  const hideDropdown = () => {
    dropdown.classList.remove('show');
    activeIndex = -1;
  };

  function scoreMatch(normQuery, text) {
    if (!text) return 0;
    const normText = normArabic(text);
    if (!normText || !normQuery) return 0;
    if (normText === normQuery) return 100;
    if (normText.startsWith(normQuery)) return 85;
    const words = normText.split(' ');
    if (words.some(w => w === normQuery)) return 80;
    if (words.some(w => w.startsWith(normQuery))) return 70;
    if (normText.includes(normQuery)) return 50;
    if (/^[a-z0-9]+$/.test(normQuery) && normQuery.length >= 3) {
      if (Math.abs(normText.length - normQuery.length) <= 3) {
        let i = 0;
        for (const ch of normText) {
          if (ch === normQuery[i]) i++;
          if (i === normQuery.length) return 30;
        }
      }
    }
    return 0;
  }

  const HISTORY_KEY = 'global_search_history_v1';
  const MAX_HISTORY = 5;

  function getHistory() {
    try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); } catch (e) { return []; }
  }

  function saveToHistory(query) {
    const q = query.trim();
    if (q.length < 2) return;
    let h = getHistory().filter(x => normArabic(x) !== normArabic(q));
    h.unshift(q);
    h = h.slice(0, MAX_HISTORY);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(h));
  }

  function showHistory() {
    const h = getHistory();
    if (!h.length) return;

    let html = `
      <div class="search-result-group">
        <div class="search-result-group-title">
          ${tr('search_recent', 'عمليات البحث الأخيرة')}
        </div>
    `;
    h.forEach(q => {
      html += `
        <div class="search-result-item search-history-item" data-query="${escapeHtml(q)}">
          <div class="search-result-icon" style="background:#f3f4f6;color:#6b7280;">
            <i class="fas fa-history"></i>
          </div>
          <div class="search-result-info">
            <div class="search-result-title">${escapeHtml(q)}</div>
          </div>
          <i class="fas fa-arrow-left" style="color:#d4d4d4;font-size:12px;"></i>
        </div>
      `;
    });
    html += `</div>`;
    dropdown.innerHTML = html;
    dropdown.classList.add('show');

    dropdown.querySelectorAll('.search-history-item').forEach(el => {
      el.addEventListener('mousedown', (e) => {
        e.preventDefault();
        input.value = el.dataset.query;
        performSearch(el.dataset.query);
      });
    });
  }

  function highlight(text, query) {
    if (!text) return '';
    const esc = escapeHtml(text);
    if (!query) return esc;
    const normQ = normArabic(query);
    if (!normQ) return esc;
    const origQ = query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!origQ) return esc;
    try {
      return esc.replace(new RegExp(origQ, 'gi'), m =>
        `<mark style="background:#fef08a;color:inherit;padding:0 2px;border-radius:2px;">${m}</mark>`
      );
    } catch (e) {
      return esc;
    }
  }

  function renderResults(groups) {
    const total = groups.reduce((s, g) => s + g.items.length, 0);
    if (total === 0) {
      dropdown.innerHTML = `
        <div class="search-no-results">
          <i class="fas fa-search" style="display:block;font-size:24px;color:#d4d4d4;margin-bottom:8px;"></i>
          ${tr('search_no_results', 'لا توجد نتائج لـ')} "${escapeHtml(currentQuery)}"
        </div>
      `;
      dropdown.classList.add('show');
      return;
    }

    let html = '';
    groups.forEach(g => {
      if (!g.items.length) return;
      html += `<div class="search-result-group"><div class="search-result-group-title">${g.title}</div>`;
      g.items.forEach(item => {
        html += `
          <a href="${escapeHtml(item.url)}" target="content-frame" class="search-result-item" style="text-decoration:none;color:inherit;">
            <div class="search-result-icon ${item.type}">
              <i class="fas ${item.icon}"></i>
            </div>
            <div class="search-result-info">
              <div class="search-result-title">${item.highlighted}</div>
              <div class="search-result-subtitle">${escapeHtml(item.subtitle || '')}</div>
            </div>
          </a>
        `;
      });
      html += `</div>`;
    });

    dropdown.innerHTML = html;
    dropdown.classList.add('show');
    activeIndex = -1;

    dropdown.querySelectorAll('.search-result-item').forEach(el => {
      el.addEventListener('mousedown', (e) => {
        e.preventDefault();

        const url = el.getAttribute('href');
        if (!url) return;

        // ✅ 1) املأ الحقل باسم النتيجة أولاً
        const titleEl = el.querySelector('.search-result-title');
        const resultText = titleEl ? titleEl.textContent.trim() : '';
        if (resultText) {
          input.value = resultText;
          input.blur();
        }

        // ✅ 2) أغلق القائمة
        hideDropdown();

        // ✅ 3) احفظ في السجل وانتقل
        saveToHistory(currentQuery);
        window.__navigateIframe(url);

        document.querySelectorAll('.nav-item').forEach(nav => nav.classList.remove('active'));

        const bodyEl = document.getElementById('app-body');
        if (bodyEl && !window.matchMedia('(max-width: 768px)').matches) {
          bodyEl.classList.add('sidebar-mini');
          localStorage.setItem('sidebar_mini', 'true');
        } else if (bodyEl) {
          bodyEl.classList.add('sidebar-hidden-mobile');
        }
      });
    });
  }

  async function performSearch(query) {
    const q = query.trim();
    const normQ = normArabic(q);
    if (normQ.length < 1) { hideDropdown(); return; }

    // ✅ [جديد] افحص الكاش أولاً (نتيجة فورية!)
    const cached = getFromCache(q);
    if (cached) {
      currentQuery = q;
      renderResults(cached);
      return;
    }

    // ✅ [جديد] ألغِ الطلب السابق (إن وُجد)
    if (searchAbortController) {
      searchAbortController.abort();
    }
    searchAbortController = new AbortController();
    const signal = searchAbortController.signal;

    currentQuery = q;
    dropdown.innerHTML = `<div class="search-loading"><i class="fas fa-spinner fa-spin"></i></div>`;
    dropdown.classList.add('show');

    try {
      const { data: { user: authUser } } = await db.auth.getUser();
      if (!authUser) return;

      const { data: profile } = await db.from('profiles').select('organization_id, role').eq('id', authUser.id).single();
      if (!profile?.organization_id) return;

      const orgId = profile.organization_id;
      const canSeeWorkers = profile.role === 'admin' || profile.role === 'deputy';

      const safeQ = q.replace(/[%_,()]/g, '').trim();
      if (!safeQ) { hideDropdown(); return; }

      const term = `%${safeQ}%`;
      const isNumericQuery = /^\d{4,}$/.test(safeQ);

      // ✅ [جديد] استخدم signal للطلبات (قابل للإلغاء)
      const [productsRes, suppliersRes, invoicesRes, receiptsRes, workersRes, barcodesRes] = await Promise.all([
        db.from('products').select('id, name, sku, qty, category, price').eq('organization_id', orgId).is('deleted_at', null).or(`name.ilike.${term},sku.ilike.${term},category.ilike.${term}`).limit(15).abortSignal(signal),
        db.from('suppliers').select('id, name, specialty, phone').eq('organization_id', orgId).is('deleted_at', null).or(`name.ilike.${term},specialty.ilike.${term},phone.ilike.${term}`).limit(10).abortSignal(signal),
        db.from('invoices').select('id, invoice_number, created_at').eq('organization_id', orgId).ilike('invoice_number', term).limit(10).abortSignal(signal),
        db.from('receipts').select('id, receipt_number, created_at').eq('organization_id', orgId).ilike('receipt_number', term).limit(10).abortSignal(signal),
        canSeeWorkers ? db.from('profiles').select('id, full_name, role, phone').eq('organization_id', orgId).or(`full_name.ilike.${term},phone.ilike.${term}`).limit(10).abortSignal(signal) : Promise.resolve({ data: [] }),
        isNumericQuery ? db.from('product_barcodes').select('product_id, barcode').eq('organization_id', orgId).ilike('barcode', term).limit(10).abortSignal(signal) : Promise.resolve({ data: [] })
      ]);

      // ✅ [جديد] إذا أُلغي الطلب — توقف
      if (signal.aborted) {
        console.log('🔍 Search aborted (newer query)');
        return;
      }

      const productMap = new Map();
      (productsRes.data || []).forEach(p => { productMap.set(p.id, { ...p, _scores: [] }); });

      const missingIds = (barcodesRes.data || []).map(b => b.product_id).filter(id => !productMap.has(id));
      if (missingIds.length > 0) {
        const { data: extraProducts } = await db.from('products').select('id, name, sku, qty, category, price').is('deleted_at', null).in('id', missingIds);
        (extraProducts || []).forEach(p => { productMap.set(p.id, { ...p, _scores: [], _viaBarcode: true }); });
      }

      const scoredProducts = [];
      for (const p of productMap.values()) {
        const scores = [ scoreMatch(normQ, p.name) * 1.0, scoreMatch(normQ, p.sku) * 0.9, scoreMatch(normQ, p.category || '') * 0.6 ];
        if (p._viaBarcode) scores.push(scoreMatch(normQ, (barcodesRes.data || []).find(b => b.product_id === p.id)?.barcode || '') * 0.9);
        const best = Math.max(...scores);
        if (best > 0) scoredProducts.push({ ...p, score: best });
      }
      scoredProducts.sort((a, b) => b.score - a.score);
      const topProducts = scoredProducts.slice(0, 5);

      const scoredSuppliers = (suppliersRes.data || []).map(s => ({
        ...s,
        score: Math.max( scoreMatch(normQ, s.name) * 1.0, scoreMatch(normQ, s.specialty || '') * 0.6, scoreMatch(normQ, s.phone || '') * 0.7 )
      })).filter(s => s.score > 0).sort((a, b) => b.score - a.score).slice(0, 3);

      const topInvoices = (invoicesRes.data || []).slice(0, 3);
      const topReceipts = (receiptsRes.data || []).slice(0, 3);
      const topWorkers = (workersRes.data || []).slice(0, 3);
      const groups = [];

      if (topProducts.length) groups.push({ title: tr('search_group_products', 'المنتجات'), items: topProducts.map(p => ({ type: 'product', icon: 'fa-box', highlighted: highlight(p.name, q), subtitle: `${p.sku || '—'} • ${p.qty ?? 0}`, url: `/products/detail.html?id=${p.id}` })) });
      if (scoredSuppliers.length) groups.push({ title: tr('search_group_suppliers', 'الموردون'), items: scoredSuppliers.map(s => ({ type: 'supplier', icon: 'fa-truck', highlighted: highlight(s.name, q), subtitle: s.specialty || s.phone || '', url: `/suppliers/detail.html?id=${s.id}` })) });
      if (topInvoices.length) groups.push({ title: tr('search_group_invoices', 'الفواتير'), items: topInvoices.map(inv => ({ type: 'invoice', icon: 'fa-file-invoice', highlighted: highlight(inv.invoice_number, q), subtitle: new Date(inv.created_at).toLocaleDateString(), url: `/invoice.html?id=${encodeURIComponent(inv.invoice_number)}` })) });
      if (topReceipts.length) groups.push({ title: tr('search_group_receipts', 'الإيصالات'), items: topReceipts.map(r => ({ type: 'receipt', icon: 'fa-receipt', highlighted: highlight(r.receipt_number, q), subtitle: new Date(r.created_at).toLocaleDateString(), url: `/receipt.html?id=${r.id}` })) });
      if (topWorkers.length) groups.push({ title: tr('search_group_workers', 'العمال'), items: topWorkers.map(w => ({ type: 'worker', icon: 'fa-user', highlighted: highlight(w.full_name, q), subtitle: (w.role === 'admin' ? tr('mp_role_admin', 'مدير') : tr('wk_role_worker', 'عامل')) + (w.phone ? ` • ${w.phone}` : ''), url: `/member-profile.html?id=${w.id}` })) });

      if (groups.length === 0 && safeQ.length > 3) {
        const shortQ = safeQ.slice(0, Math.max(3, Math.floor(safeQ.length * 0.6)));
        return performShortSearch(shortQ, q, orgId, canSeeWorkers, groups);
      }

      // ✅ [جديد] احفظ في الكاش
      saveToCache(q, groups);

      renderResults(groups);
    } catch (err) {
      // ✅ [جديد] تجاهل أخطاء الإلغاء
      if (err?.name === 'AbortError' || signal.aborted) {
        console.log('🔍 Search aborted');
        return;
      }
      console.error('Search error:', err);
      dropdown.innerHTML = `<div class="search-no-results">${tr('search_error', 'خطأ في البحث')}</div>`;
    }
  }

  async function performShortSearch(shortQ, originalQuery, orgId, canSeeWorkers, existingGroups) {
    try {
      const term = `%${shortQ}%`;
      const { data: products } = await db.from('products').select('id, name, sku, qty').eq('organization_id', orgId).is('deleted_at', null).or(`name.ilike.${term},sku.ilike.${term}`).limit(5);
      if (products?.length) {
        existingGroups.push({ title: tr('search_group_products', 'المنتجات') + ` (${tr('search_approx', 'قد تقصد')})`, items: products.map(p => ({ type: 'product', icon: 'fa-box', highlighted: highlight(p.name, originalQuery), subtitle: `${p.sku || '—'} • ${p.qty ?? 0}`, url: `/products/detail.html?id=${p.id}` })) });
      }
      renderResults(existingGroups);
    } catch (e) {
      renderResults(existingGroups);
    }
  }

  input.addEventListener('input', (e) => {
    clearTimeout(debounceTimer);
    const q = e.target.value;
    if (q.trim().length === 0) { showHistory(); return; }
    if (q.trim().length < 1) { hideDropdown(); return; }
    debounceTimer = setTimeout(() => performSearch(q), 250);
  });

  input.addEventListener('focus', () => {
    if (input.value.trim().length === 0) showHistory();
    else if (input.value.trim().length >= 1) performSearch(input.value);
  });

  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.search')) hideDropdown();
  });

  // ✅ إغلاق البحث عند النقر داخل iframe
  (function attachIframeSearchClose() {
    const searchIframe = document.getElementById('main-content');
    if (!searchIframe) return;

    const tryAttach = () => {
      try {
        const iframeDoc = searchIframe.contentDocument;
        if (!iframeDoc) return;
        if (iframeDoc.__searchCloseBound) return;
        iframeDoc.__searchCloseBound = true;

        iframeDoc.addEventListener('pointerdown', () => {
          hideDropdown();
        });
      } catch (err) {
        // cross-origin — تجاهل
      }
    };

    searchIframe.addEventListener('load', tryAttach);
    tryAttach();
  })();

  input.addEventListener('keydown', (e) => {
    const items = dropdown.querySelectorAll('.search-result-item');
    if (e.key === 'Escape') { hideDropdown(); input.blur(); }
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!items.length) return;
      activeIndex = (activeIndex + 1) % items.length;
      items.forEach((el, i) => el.classList.toggle('active', i === activeIndex));
      items[activeIndex]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!items.length) return;
      activeIndex = (activeIndex - 1 + items.length) % items.length;
      items.forEach((el, i) => el.classList.toggle('active', i === activeIndex));
      items[activeIndex]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = items[activeIndex] || items[0];
      if (target) {
        const url = target.getAttribute('href');
        if (url) {
          // ✅ 1) املأ الحقل باسم النتيجة أولاً
          const titleEl = target.querySelector('.search-result-title');
          const resultText = titleEl ? titleEl.textContent.trim() : '';
          if (resultText) {
            input.value = resultText;
            input.blur();
          }

          // ✅ 2) أغلق القائمة
          saveToHistory(currentQuery || input.value);
          hideDropdown();

          // ✅ 3) انتقل
          window.__navigateIframe(url);

          document.querySelectorAll('.nav-item').forEach(nav => nav.classList.remove('active'));
          const bodyEl = document.getElementById('app-body');
          if (bodyEl && !window.matchMedia('(max-width: 768px)').matches) {
            bodyEl.classList.add('sidebar-mini');
            localStorage.setItem('sidebar_mini', 'true');
          } else if (bodyEl) {
            bodyEl.classList.add('sidebar-hidden-mobile');
          }
        } else if (target.dataset.query) {
          input.value = target.dataset.query;
          performSearch(target.dataset.query);
        }
      }
    }
  });
  input.value = '';
}

window.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'PRODUCT_SELECTED' && data.productId) {
    const url = `/products/detail.html?id=${encodeURIComponent(data.productId)}`;
    window.__navigateIframe(url);
  }
});

// ============================================
// محرك التنبيهات (نغمات متعددة + اهتزاز)
// ============================================

window.__audioCtx = null;

function unlockAudio() {
  if (!window.__audioCtx) {
    try {
      window.__audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    } catch (e) { return; }
  }
  if (window.__audioCtx.state === 'suspended') window.__audioCtx.resume();
}

['click', 'touchstart', 'keydown'].forEach(evt => document.addEventListener(evt, unlockAudio, { passive: true }));

window.playNotificationAlerts = async function () {
  const masterOn = localStorage.getItem('notif_master') !== 'false';
  const soundOn = localStorage.getItem('notif_sound') !== 'false';
  const vibrateOn = localStorage.getItem('notif_vibrate') !== 'false';
  const selectedTone = localStorage.getItem('notif_tone') || 'default';

  if (!masterOn) return;

  if (soundOn && selectedTone !== 'none') {
    try {
      if (!window.__audioCtx) window.__audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (window.__audioCtx.state === 'suspended') await window.__audioCtx.resume();

      const now = window.__audioCtx.currentTime;
      const osc = window.__audioCtx.createOscillator();
      const gain = window.__audioCtx.createGain();
      osc.connect(gain);
      gain.connect(window.__audioCtx.destination);

      if (selectedTone === 'default') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, now);
        osc.frequency.setValueAtTime(1320, now + 0.15);
        gain.gain.setValueAtTime(0.4, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
        osc.start(now); osc.stop(now + 0.4);
      } else if (selectedTone === 'chime') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(600, now);
        osc.frequency.exponentialRampToValueAtTime(800, now + 0.2);
        osc.frequency.exponentialRampToValueAtTime(600, now + 0.4);
        gain.gain.setValueAtTime(0.3, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
        osc.start(now); osc.stop(now + 0.6);
      } else if (selectedTone === 'alert') {
        osc.type = 'square';
        osc.frequency.setValueAtTime(1000, now);
        gain.gain.setValueAtTime(0.1, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
        for (let i = 0; i < 3; i++) { osc.start(now + (i * 0.2)); osc.stop(now + (i * 0.2) + 0.1); }
      } else if (selectedTone === 'bell') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1200, now);
        gain.gain.setValueAtTime(0.4, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
        osc.start(now); osc.stop(now + 1.2);
      }
    } catch (e) { console.error(e); }
  }

  if (vibrateOn && navigator.vibrate) navigator.vibrate([200, 100, 200]);
};

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', event => {
    if (event.data && event.data.type === 'NAVIGATE') window.location.href = event.data.url;
  });
}

// ============================================
// ✅ محرك البحث المحلي الموحد (Local Search)
// ============================================
window.bindLocalSearch = function (opts) {
  const {
    inputId,
    getItems,
    maxResults = 10,
    onSelect = null,
  } = opts;

  const input = document.getElementById(inputId);
  if (!input) return;
  if (input.dataset.localSearchBound === '1') return;
  input.dataset.localSearchBound = '1';

  let dropdown = document.getElementById('lsd-' + inputId);
  if (!dropdown) {
    dropdown = document.createElement('div');
    dropdown.id = 'lsd-' + inputId;
    dropdown.className = 'global-search-dropdown';
    dropdown.style.cssText =
      'position:absolute;top:calc(100% + 8px);left:0;right:0;background:#fff;' +
      'border-radius:12px;box-shadow:0 10px 40px rgba(0,0,0,0.18);' +
      'max-height:60vh;overflow-y:auto;display:none;z-index:999;border:1px solid #eee;';
    const parent = input.parentElement;
    if (!parent) return;
    if (getComputedStyle(parent).position === 'static') {
      parent.style.position = 'relative';
    }
    parent.appendChild(dropdown);
  }

  let activeIndex = -1;
  let currentResults = [];

  const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

  const markText = (text, query) => {
    const e = esc(text);
    if (!query) return e;
    const q = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try {
      return e.replace(new RegExp(q, 'gi'), m =>
        `<mark style="background:#fef08a;color:inherit;padding:0 2px;border-radius:2px;">${m}</mark>`
      );
    } catch (_) { return e; }
  };

  const hide = () => {
    dropdown.style.display = 'none';
    activeIndex = -1;
  };

  const navigate = (item) => {
    if (onSelect) { onSelect(item); return; }
    if (!item.url) return;
    if (window.self !== window.top) {
      try {
        window.location.href = item.url;
      } catch (err) {
        window.location.href = item.url;
      }
    } else {
      window.location.href = item.url;
    }
  };

  const select = (item) => {
    input.value = item.name || '';
    hide();
    navigate(item);
  };

  const render = (results, query) => {
    if (!results.length) {
      dropdown.innerHTML = `<div class="search-no-results">
        <i class="fas fa-search" style="display:block;font-size:24px;color:#d4d4d4;margin-bottom:8px;"></i>
        لا توجد نتائج لـ "${esc(query)}"
      </div>`;
      dropdown.style.display = 'block';
      return;
    }

    dropdown.innerHTML = results.map((item, i) => `
      <div class="search-result-item" data-index="${i}">
        <div class="search-result-icon ${item.type || 'product'}">
          <i class="fas ${item.icon || 'fa-box'}"></i>
        </div>
        <div class="search-result-info">
          <div class="search-result-title">${markText(item.name || '', query)}</div>
          <div class="search-result-subtitle">${esc(item.subtitle || '')}</div>
        </div>
      </div>
    `).join('');

    dropdown.style.display = 'block';
    activeIndex = -1;

    dropdown.querySelectorAll('.search-result-item').forEach(el => {
      el.addEventListener('mousedown', (e) => {
        e.preventDefault();
        const idx = Number(el.dataset.index);
        if (currentResults[idx]) select(currentResults[idx]);
      });
    });
  };

  const doSearch = () => {
    const q = input.value.trim();
    if (!q) { hide(); return; }
    const items = (typeof getItems === 'function' ? getItems() : []) || [];
    const ql = q.toLowerCase();
    const results = items.filter(item => {
      const haystack = ((item.name || '') + ' ' + (item.subtitle || '')).toLowerCase();
      return haystack.includes(ql);
    }).slice(0, maxResults);
    currentResults = results;
    render(results, q);
  };

  input.addEventListener('input', doSearch);
  input.addEventListener('focus', () => { if (input.value.trim()) doSearch(); });

  input.addEventListener('keydown', (e) => {
    const items = dropdown.querySelectorAll('.search-result-item');
    if (e.key === 'Escape') { hide(); input.blur(); }
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!items.length) return;
      activeIndex = (activeIndex + 1) % items.length;
      items.forEach((el, i) => el.classList.toggle('active', i === activeIndex));
      items[activeIndex]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!items.length) return;
      activeIndex = (activeIndex - 1 + items.length) % items.length;
      items.forEach((el, i) => el.classList.toggle('active', i === activeIndex));
      items[activeIndex]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = items[activeIndex] || items[0];
      if (target) {
        const idx = Number(target.dataset.index);
        if (currentResults[idx]) select(currentResults[idx]);
      }
    }
  });

  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#' + inputId) && !e.target.closest('#' + dropdown.id)) {
      hide();
    }
  });
};