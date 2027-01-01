// ============================================
// صفحة إضافة منتجات
// ✅ Skeleton Screen قبل تحميل البيانات
// ✅ الحاويات الوهمية بلون مختلف عن العناصر الوهمية
// ✅ الحفاظ على ترتيب الهاتف والشاشات الكبيرة
// ✅ المسح يملأ الحقول فقط (الإضافة عبر زر "تم")
// ✅ إصلاح تفريغ حقل الفئة بعد الإضافة
// ✅ ربط حركة المخزون بالفاتورة (invoice_id)
// ✅ الذاكرة المؤقتة (barcode_cache) لتسريع المسح المتكرر
// ✅ استنتاج بلد الصنع من بادئة الباركود (GS1)
// ✅ addToCart async + جلب صورة من منتج موجود بنفس الاسم
// ✅ saveAllBtn: تحديث sku + image_url عند المطابقة
// ✅ saveAllBtn: مطابقة بالاسم فقط كـ fallback
// ✅ handleScan: مسح الحقول عند فشل API + رسالة واضحة
// ✅ [نهائي] lookupProductByBarcode: استراتيجية تتابع ذكي شاملة
//   الطبقات: كاش → Open*Facts → مصادر عامة → محلي → تبغ → SI5
// ============================================

// ============================================
// ✅ [نهائي] جلب المنتج — Waterfall متعدد المصادر
// الطبقة 0: كاش محلي (فوري)
// الطبقة 1: Open*Facts (4 قواعد متوازية)
// الطبقة 2: UPCitemdb + tn3w + tingbok + GS1 + Google Books + Barcodes.gg
// الطبقة 3: Moroccan Food API (محلي)
// الطبقة 4: apizero.cn (تبغ - يتطلب مفتاح)
// الطبقة 5: SI5 Global (يتطلب توكن)
// ============================================
async function lookupProductByBarcode(barcode, organizationId) {
  const code = String(barcode).trim();
  if (!code) return null;

  console.log('🔍 Waterfall lookup:', code);

  // ════════════════════════════════════════════════════════════
  // الطبقة 0: الكاش المحلي (فوري)
  // ════════════════════════════════════════════════════════════
  if (organizationId && typeof db !== 'undefined') {
    try {
      const { data: cached } = await db
        .from('barcode_cache')
        .select('name, brand, category, image_url, quantity')
        .eq('organization_id', organizationId)
        .eq('barcode', code)
        .maybeSingle();

      if (cached && (cached.name || cached.brand)) {
        console.log('✅ [0/5] من الكاش المحلي');
        return {
          source: 'local-cache',
          detectedType: 'general',
          name: cached.name || '',
          brand: cached.brand || '',
          category: cached.category || '',
          image: cached.image_url || '',
          quantity: cached.quantity || ''
        };
      }
    } catch (e) { /* تجاهل */ }
  }

  const fetchWithTimeout = async (url, options = {}, ms = 6000) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  };

  // ════════════════════════════════════════════════════════════
  // الطبقة 1: Open*Facts (4 قواعد متوازية — مجاني تمامًا)
  // ════════════════════════════════════════════════════════════
  const openFactsResults = [];
  const openFactsDomains = [
    { domain: 'world.openfoodfacts.org',     label: 'food',     source: 'openfoodfacts' },
    { domain: 'world.openbeautyfacts.org',   label: 'cosmetic', source: 'openbeautyfacts' },
    { domain: 'world.openpetfoodfacts.org',  label: 'pet_food', source: 'openpetfoodfacts' },
    { domain: 'world.openproductsfacts.org', label: 'product',  source: 'openproductsfacts' },
  ];

  await Promise.allSettled(
    openFactsDomains.map(({ domain, label, source }) =>
      (async () => {
        try {
          const res = await fetchWithTimeout(
            `https://${domain}/api/v2/product/${encodeURIComponent(code)}.json`
          );
          if (!res.ok) return;
          const json = await res.json();
          if (json.status === 1 && json.product) {
            const p = json.product;
            openFactsResults.push({
              source,
              detectedType: label,
              name: p.product_name_ar || p.product_name || p.product_name_en || '',
              brand: p.brands || '',
              category: p.categories ? p.categories.split(',')[0].trim() : '',
              image: p.image_front_url || p.image_url || '',
              quantity: p.quantity || ''
            });
          }
        } catch (e) { /* تجاهل */ }
      })()
    )
  );

  if (openFactsResults.length > 0) {
    console.log('✅ [1/5] من Open*Facts');
    return mergeResults(openFactsResults);
  }

  // ════════════════════════════════════════════════════════════
  // الطبقة 2: مصادر عامة (UPCitemdb + tn3w + tingbok + GS1 + Google Books + Barcodes.gg)
  // ════════════════════════════════════════════════════════════
  const step2Results = [];

  await Promise.allSettled([
    // UPCitemdb (شامل — 100/يوم)
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(code)}`
        );
        if (!res.ok) return;
        const json = await res.json();
        if (json.code === 'OK' && json.items?.length) {
          const item = json.items[0];
          if (!item.title && !item.brand) return;
          step2Results.push({
            source: 'upcitemdb',
            detectedType: 'general',
            name: item.title || '',
            brand: item.brand || '',
            category: item.category || '',
            image: item.images?.[0] || '',
            quantity: item.size || ''
          });
        }
      } catch (e) { /* تجاهل */ }
    })(),

    // tn3w/barcode (مفتوح)
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://barcode.tn3w.dev/api/v1/product/${encodeURIComponent(code)}`
        );
        if (!res.ok) return;
        const item = await res.json();
        if (item && (item.name || item.brand)) {
          step2Results.push({
            source: 'tn3w',
            detectedType: 'general',
            name: item.name || '',
            brand: item.brand || '',
            category: item.category || '',
            image: item.image || item.image_url || '',
            quantity: ''
          });
        }
      } catch (e) { /* تجاهل */ }
    })(),

    // tingbok (مفتوح)
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://tingbok.plann.no/api/ean/${encodeURIComponent(code)}`
        );
        if (!res.ok) return;
        const item = await res.json();
        if (item && (item.name || item.brand)) {
          step2Results.push({
            source: 'tingbok',
            detectedType: 'general',
            name: item.name || '',
            brand: item.brand || '',
            category: item.category || '',
            image: item.image || item.image_url || '',
            quantity: ''
          });
        }
      } catch (e) { /* تجاهل */ }
    })(),

    // GS1 Resolver (بيانات الشركة — بدون صور)
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://id.gs1.org/01/${encodeURIComponent(code)}`
        );
        if (!res.ok) return;
        console.log('GS1 Resolver status: OK (data company-level)');
      } catch (e) { /* تجاهل */ }
    })(),

    // Google Books (ISBN)
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://www.googleapis.com/books/v1/volumes?q=isbn:${encodeURIComponent(code)}`
        );
        if (!res.ok) return;
        const json = await res.json();
        if (json.totalItems > 0 && json.items?.[0]?.volumeInfo) {
          const v = json.items[0].volumeInfo;
          step2Results.push({
            source: 'google-books',
            detectedType: 'book',
            name: v.title || '',
            brand: v.authors?.join(', ') || '',
            category: v.categories?.[0] || '',
            image: v.imageLinks?.thumbnail || '',
            quantity: ''
          });
        }
      } catch (e) { /* تجاهل */ }
    })(),

    // Barcodes.gg (أحذية وملابس)
    (async () => {
      try {
        const res = await fetchWithTimeout(
          `https://barcodes.gg/api/v1/lookup/${encodeURIComponent(code)}`
        );
        if (!res.ok) return;
        const item = await res.json();
        if (item && (item.name || item.brand)) {
          step2Results.push({
            source: 'barcodesgg',
            detectedType: 'general',
            name: item.name || '',
            brand: item.brand || '',
            category: item.category || 'fashion',
            image: item.image || '',
            quantity: item.size || ''
          });
        }
      } catch (e) { /* تجاهل */ }
    })()
  ]);

  if (step2Results.length > 0) {
    console.log('✅ [2/5] من المصادر العامة');
    return mergeResults(step2Results);
  }

  // ════════════════════════════════════════════════════════════
  // الطبقة 3: Moroccan Food API (للمنتجات المحلية)
  // ════════════════════════════════════════════════════════════
  try {
    const res = await fetchWithTimeout(
      `https://marocain-food-api.vercel.app/api/products/${encodeURIComponent(code)}`
    );
    if (res.ok) {
      const json = await res.json();
      if (json.success && json.product) {
        const p = json.product;
        console.log('✅ [3/5] من Moroccan Food API');
        return {
          source: 'moroccan-food-api',
          detectedType: 'food',
          name: p.name || '',
          brand: p.brand || '',
          category: p.category || 'food',
          image: p.image_url || '',
          quantity: p.quantity || ''
        };
      }
    }
  } catch (e) { /* تجاهل */ }

  // ════════════════════════════════════════════════════════════
  // الطبقة 4: apizero.cn (التبغ — يتطلب مفتاح)
  // ════════════════════════════════════════════════════════════
  const apizeroKey = localStorage.getItem('apizero_key') || '';
  if (apizeroKey) {
    try {
      const res = await fetchWithTimeout(
        `https://v1.apizero.cn/api/barcode-lookup?barcode=${encodeURIComponent(code)}`,
        { headers: { Authorization: `Bearer ${apizeroKey}` } }
      );
      if (res.ok) {
        const json = await res.json();
        if (json.code === 0 && json.data?.found) {
          const d = json.data;
          console.log('✅ [4/5] من apizero.cn');
          return {
            source: 'apizero',
            detectedType: 'general',
            name: d.name || '',
            brand: d.brand || '',
            category: d.category || '',
            image: '',
            quantity: d.spec || ''
          };
        }
      }
    } catch (e) { /* تجاهل */ }
  }

  // ════════════════════════════════════════════════════════════
  // الطبقة 5: SI5 Global (البرازيل — يتطلب توكن)
  // ════════════════════════════════════════════════════════════
  const si5Token = localStorage.getItem('si5_token') || '';
  if (si5Token) {
    try {
      const res = await fetchWithTimeout(
        `https://global.si5.com.br/api/produtos/${encodeURIComponent(code)}`,
        { headers: { Authorization: `Bearer ${si5Token}`, Accept: 'application/json' } }
      );
      if (res.ok) {
        const item = await res.json();
        if (item && (item.nome || item.marca)) {
          console.log('✅ [5/5] من SI5 Global');
          return {
            source: 'si5-global',
            detectedType: 'general',
            name: item.nome || item.descricao || '',
            brand: item.marca || '',
            category: item.categoria || '',
            image: item.imagem || '',
            quantity: ''
          };
        }
      }
    } catch (e) { /* تجاهل */ }
  }

  console.log('❌ لم يُعثر على المنتج في أي مصدر');
  return null;
}

// ============================================
// ✅ دمج النتائج (أول قيمة غير فارغة لكل حقل)
// ============================================
function mergeResults(results) {
  const primaryType = results[0]?.detectedType || 'general';
  return {
    source: results.map(r => r.source).join('+'),
    detectedType: primaryType,
    name: results.find(r => r.name?.trim())?.name || '',
    brand: results.find(r => r.brand?.trim())?.brand || '',
    category: results.find(r => r.category?.trim())?.category || '',
    image: results.find(r => r.image?.trim())?.image || '',
    quantity: results.find(r => r.quantity?.trim())?.quantity || ''
  };
}

// ============================================
// ✅ استنتاج بلد الصنع من بادئة GS1
// ============================================
function suggestFromBarcode(barcode) {
  const code = String(barcode).replace(/\D/g, '');
  if (code.length < 8) return null;

  const prefix3 = code.substring(0, 3);
  const prefix2 = code.substring(0, 2);

  const countryMap = {
    '611': 'المغرب',
    '613': 'الجزائر',
    '619': 'تونس',
    '628': 'السعودية',
    '629': 'الإمارات',
    '60': 'جنوب أفريقيا',
    '890': 'الهند',
    '69': 'الصين',
    '45': 'اليابان',
    '00': 'أمريكا',
    '30': 'فرنسا',
    '40': 'ألمانيا',
    '800': 'إيطاليا',
    '841': 'إسبانيا',
    '50': 'المملكة المتحدة'
  };

  const country = countryMap[prefix3] || countryMap[prefix2] || 'غير معروف';
  return { country, prefix: prefix3 };
}

document.addEventListener('DOMContentLoaded', async () => {
  if (window.__productAddLoaded) return;
  window.__productAddLoaded = true;

  const user = await requireAuth();
  if (!user) return;

  renderLayout('products/add.html');
  if (window.applyLanguage) window.applyLanguage();

  const tr = (key, fallback) => {
    if (window.t) {
      const val = window.t(key);
      if (val && val !== key) return val;
    }
    return fallback !== undefined ? fallback : key;
  };

  const escapeHtml = (str) => {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  };

  const normalizeName = (s) => String(s || '')
    .trim().toLowerCase().replace(/\s+/g, ' ')
    .replace(/[\u0640\u064B-\u065F]/g, '');

  const pricesEqual = (a, b) =>
    Math.abs(Number(a) - Number(b)) < 0.01;

  document.title = tr('prod_add_title_full', 'Add Products');

  // ============================================
  // Skeleton Screen
  // ============================================

  const main = document.getElementById('main-content');
  if (!main) return;

  function renderAddSkeleton() {
    const shape = (className = '') =>
      `<span class="add-skeleton-shape ${className}"></span>`;

    main.innerHTML = `
      <div class="add-form add-skeleton-loading">

        <div class="form-left-col">

          <div class="page-header">
            ${shape('add-skeleton-heading')}
            ${shape('add-skeleton-scan')}
          </div>

          <div class="product-input-card card-supplier">
            <div class="form-group supplier-group">
              ${shape('add-skeleton-label')}
              ${shape('add-skeleton-input')}
            </div>
          </div>

          <div class="product-input-card card-fields">

            <div class="form-grid">
              <div class="form-group">
                ${shape('add-skeleton-label')}
                ${shape('add-skeleton-input')}
              </div>

              <div class="form-group">
                ${shape('add-skeleton-label')}
                ${shape('add-skeleton-input')}
              </div>

              <div class="form-group">
                ${shape('add-skeleton-label')}
                ${shape('add-skeleton-input')}
              </div>
            </div>

            <div class="form-group">
              ${shape('add-skeleton-label')}
              ${shape('add-skeleton-input')}
            </div>

            <div class="form-group">
              ${shape('add-skeleton-label')}
              ${shape('add-skeleton-input')}
            </div>

            ${shape('add-skeleton-done')}
          </div>

          <div class="form-summary card-summary">
            <div class="summary-row">
              ${shape('add-skeleton-summary-label')}
              ${shape('add-skeleton-summary-value')}
            </div>

            <div class="summary-row">
              ${shape('add-skeleton-summary-label')}
              ${shape('add-skeleton-summary-value')}
            </div>

            <div class="summary-row highlight">
              ${shape('add-skeleton-summary-label')}
              ${shape('add-skeleton-summary-value')}
            </div>
          </div>

          <div class="form-actions card-actions">
            ${shape('add-skeleton-action')}
            ${shape('add-skeleton-action')}
          </div>

        </div>

        <div class="form-right-col">
          <div class="added-products-section card-added">

            ${shape('add-skeleton-section-title')}

            <div class="added-products">
              <div class="add-skeleton-empty">
                ${shape('add-skeleton-empty-icon')}
                ${shape('add-skeleton-empty-text')}
              </div>
            </div>

          </div>
        </div>
      </div>
    `;
  }

  renderAddSkeleton();

  // ============================================
  // تحميل بيانات المؤسسة والموردين
  // ============================================

  const {
    data: userProfile,
    error: profileErr
  } = await db
    .from('profiles')
    .select('organization_id, full_name')
    .eq('id', user.id)
    .single();

  if (profileErr || !userProfile?.organization_id) {
    main.innerHTML = `
      <div class="alert alert-error">
        ${escapeHtml(tr('prod_add_err_org', 'Organization not found'))}
      </div>
    `;
    return;
  }

  const organizationId = userProfile.organization_id;

  const { data: suppliers } = await db
    .from('suppliers')
    .select('*')
    .eq('organization_id', organizationId)
    .order('name');

  let hasBarcodeTable = false;
  try {
    const { error } = await db.from('product_barcodes').select('id').limit(1);
    hasBarcodeTable = !error;
  } catch (e) {
    hasBarcodeTable = false;
  }

  let hasCacheTable = false;
  try {
    const { error } = await db.from('barcode_cache').select('barcode').limit(1);
    hasCacheTable = !error;
  } catch (e) {
    hasCacheTable = false;
  }

  // ============================================
  // عرض الواجهة الحقيقية
  // ============================================

  main.innerHTML = `
    <div class="add-form">

      <div class="form-left-col">

        <div class="page-header">
          <h2>${tr('prod_add_title')}</h2>

          <button type="button" class="btn-primary scan-btn" id="scan-btn">
            <i class="fas fa-barcode"></i>
            <span>${tr('prod_add_scan')}</span>
          </button>
        </div>

        <div class="alert alert-error" id="form-error" style="display:none;"></div>
        <div class="alert alert-success" id="form-success" style="display:none;"></div>

        <div class="product-input-card card-supplier">
          <div class="form-group supplier-group">
            <label>${tr('prod_add_supplier')}</label>
            <input
              type="text"
              id="supplier-input"
              placeholder="${tr('prod_add_supplier_ph')}"
              autocomplete="off"
            >
            <div id="supplier-suggestions" class="suggestions-box"></div>
            <input type="hidden" id="supplier_id">
          </div>
        </div>

        <div class="product-input-card card-fields">

          <div class="form-grid">

            <div class="form-group">
              <label>${tr('prod_add_name')}</label>
              <input
                type="text"
                id="product-name"
                placeholder="${tr('prod_add_name_ph')}"
              >
            </div>

            <div class="form-group">
              <label>${tr('prod_add_qty')}</label>
              <input type="number" id="product-qty" value="1" min="1">
            </div>

            <div class="form-group">
              <label>${tr('prod_add_price')}</label>
              <input
                type="number"
                id="product-price"
                value="0"
                min="0"
                step="0.01"
              >
            </div>

          </div>

          <div class="form-group">
            <label>${tr('prod_add_category')}</label>
            <input
              type="text"
              id="product-category"
              placeholder="${tr('prod_add_category_ph')}"
            >
          </div>

          <div class="form-group">
            <label>${tr('prod_add_barcode')}</label>
            <input
              type="text"
              id="product-sku"
              placeholder="${tr('prod_add_barcode_ph')}"
              dir="ltr"
            >
          </div>

          <button type="button" class="btn-primary add-product-btn" id="done-btn">
            <i class="fas fa-check"></i>
            <span>${tr('prod_add_done')}</span>
          </button>

        </div>

        <div class="form-summary card-summary">
          <div class="summary-row">
            <span>${tr('prod_add_sum_count')}</span>
            <strong id="sum-rows">0</strong>
          </div>

          <div class="summary-row">
            <span>${tr('prod_add_sum_qty')}</span>
            <strong id="sum-qty">0</strong>
          </div>

          <div class="summary-row highlight">
            <span>${tr('prod_add_sum_total')}</span>
            <strong id="sum-total">0.00</strong>
          </div>
        </div>

        <div class="form-actions card-actions">
          <button type="button" class="btn-primary" id="save-all-btn">
            <i class="fas fa-save"></i>
            <span>${tr('prod_add_save')}</span>
          </button>

          <a href="/products/list.html" class="btn-secondary">
            ${tr('prod_add_cancel')}
          </a>
        </div>
      </div>

      <div class="form-right-col">
        <div class="added-products-section card-added">
          <label class="section-label">${tr('prod_add_added')}</label>
          <div id="added-products" class="added-products">
            <div class="empty-added">
              <i class="fas fa-box-open"></i>
              <p>${tr('prod_add_empty')}</p>
            </div>
          </div>

        </div>
      </div>

    </div>

    <div class="scanner-modal" id="scanner-modal" style="display:none;">
      <div class="scanner-box">

        <div class="scanner-header">
          <h3>${tr('prod_add_scan_title')}</h3>
          <button type="button" class="scanner-close" id="scanner-close">
            <i class="fas fa-xmark"></i>
          </button>
        </div>

        <div id="scanner-reader" class="scanner-reader"></div>

        <div class="scanner-actions">
          <button type="button" class="scanner-flip" id="scanner-flip">
            <i class="fas fa-camera-rotate"></i>
          </button>
        </div>

        <p class="scanner-hint" id="scanner-hint">
          ${tr('prod_add_scan_hint')}
        </p>

      </div>
    </div>
  `;

  // ============================================
  // عناصر الصفحة
  // ============================================

  const supplierInput = document.getElementById('supplier-input');
  const supplierIdInput = document.getElementById('supplier_id');
  const suggestions = document.getElementById('supplier-suggestions');
  const addedContainer = document.getElementById('added-products');

  const nameInput = document.getElementById('product-name');
  const qtyInput = document.getElementById('product-qty');
  const priceInput = document.getElementById('product-price');
  const categoryInput = document.getElementById('product-category');
  const skuInput = document.getElementById('product-sku');

  const doneBtn = document.getElementById('done-btn');
  const saveAllBtn = document.getElementById('save-all-btn');
  const scanBtn = document.getElementById('scan-btn');

  const scannerModal = document.getElementById('scanner-modal');
  const scannerReader = document.getElementById('scanner-reader');
  const scannerClose = document.getElementById('scanner-close');
  const scannerFlipBtn = document.getElementById('scanner-flip');
  const scannerHint = document.getElementById('scanner-hint');

  const errBox = document.getElementById('form-error');
  const successBox = document.getElementById('form-success');

  const addedProducts = [];

  let selectedSupplier = null;
  let currentSupplierId = null;
  let isSaving = false;
  let isScanning = false;
  let html5QrCode = null;
  let scannedImageUrl = null;
  let currentFacingMode = 'environment';
  let lastScannedBarcode = '';

  // ============================================
  // التنبيهات
  // ============================================

  function showErr(msg) {
    errBox.textContent = msg;
    errBox.style.display = 'block';
    successBox.style.display = 'none';
  }

  function showSuccess(msg) {
    successBox.textContent = msg;
    successBox.style.display = 'block';
    errBox.style.display = 'none';
  }

  function hideAlerts() {
    errBox.style.display = 'none';
    successBox.style.display = 'none';
  }

  // ============================================
  // الموردون والاقتراحات
  // ============================================

  function showSuggestions(filter) {
    const q = filter.trim().toLowerCase();

    if (q.length < 1) {
      suggestions.innerHTML = '';
      suggestions.style.display = 'none';
      return;
    }

    const filtered = (suppliers ?? [])
      .filter(s => (s.name ?? '').toLowerCase().includes(q))
      .slice(0, 5);

    const exactMatch = (suppliers ?? [])
      .some(s => (s.name ?? '').toLowerCase() === q);

    let html = filtered.map(s => `
      <div
        class="suggestion-card"
        data-id="${escapeHtml(s.id)}"
        data-name="${escapeHtml(s.name)}"
        data-specialty="${escapeHtml(s.specialty ?? '')}"
      >
        <div class="suggestion-image">
          <i class="fas fa-truck"></i>
        </div>

        <div class="suggestion-info">
          <strong>${escapeHtml(s.name)}</strong>
          ${s.specialty
            ? `<span class="suggestion-sku">${escapeHtml(s.specialty)}</span>`
            : ''
          }
        </div>
      </div>
    `).join('');

    if (!exactMatch && filter.trim()) {
      html += `
        <div
          class="suggestion-card new-supplier"
          data-new="true"
          data-name="${escapeHtml(filter.trim())}"
        >
          <div
            class="suggestion-image"
            style="background:#dcfce7;color:#16a34a;"
          >
            <i class="fas fa-plus"></i>
          </div>

          <div class="suggestion-info">
            <strong>${tr('prod_add_new_supplier')}</strong>
            <span class="suggestion-sku">
              "${escapeHtml(filter.trim())}"
            </span>
          </div>
        </div>
      `;
    }

    suggestions.innerHTML = html ||
      `<div class="suggestion-empty">${tr('prod_add_no_results')}</div>`;

    suggestions.style.display = 'block';

    suggestions.querySelectorAll('.suggestion-card').forEach(card => {
      card.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();

        const newId = card.dataset.new === 'true'
          ? null
          : card.dataset.id;

        const newName = card.dataset.name;

        if (currentSupplierId !== newId && addedProducts.length > 0) {
          const ok = confirm(
            tr(
              'prod_add_supplier_change_warn',
              'تغيير المورد سيمسح المنتجات المضافة. متابعة؟'
            )
          );

          if (!ok) {
            suggestions.style.display = 'none';
            return;
          }

          addedProducts.length = 0;
          renderAddedProducts();
        }

        if (card.dataset.new === 'true') {
          selectedSupplier = null;
          supplierInput.value = newName;
          supplierIdInput.value = '';

          supplierInput.dataset.isNew = 'true';
          supplierInput.dataset.newName = newName;

          currentSupplierId = null;
          categoryInput.value = '';

        } else {
          selectedSupplier = (suppliers ?? [])
            .find(s => s.id === newId) || null;

          supplierInput.value = newName;
          supplierIdInput.value = newId;

          supplierInput.dataset.isNew = 'false';
          supplierInput.dataset.newName = '';

          currentSupplierId = newId;

          if (selectedSupplier?.specialty) {
            categoryInput.value = selectedSupplier.specialty;
          }
        }

        suggestions.style.display = 'none';
      });
    });
  }

  supplierInput.addEventListener('input', () => {
    selectedSupplier = null;
    supplierIdInput.value = '';

    supplierInput.dataset.isNew = 'false';
    supplierInput.dataset.newName = '';

    showSuggestions(supplierInput.value);
  });

  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.supplier-group')) {
      suggestions.style.display = 'none';
    }
  });

  // ============================================
  // الماسح الضوئي
  // ============================================

  async function startCameraWithMode(mode) {
    if (html5QrCode) {
      try {
        await html5QrCode.stop();
        await html5QrCode.clear();
      } catch (e) {}
    }

    scannerReader.innerHTML = '';

    html5QrCode = new Html5Qrcode('scanner-reader');

    const qrSize = Math.max(
      125,
      Math.min(180, Math.floor(window.innerWidth * 0.6))
    );

    const config = {
      fps: 10,
      qrbox: {
        width: qrSize,
        height: qrSize
      },
      aspectRatio: 1.0
    };

    await html5QrCode.start(
      { facingMode: mode },
      config,
      async (decodedText) => {
        if (isScanning) return;

        isScanning = true;

        try {
          await handleScan(decodedText);
        } finally {
          await stopScanner();
          isScanning = false;
        }
      },
      () => {}
    );
  }

  async function startScanner() {
    if (typeof Html5Qrcode === 'undefined') {
      showErr(tr('prod_add_scanner_err', 'Scanner library not loaded'));
      return;
    }

    scannerModal.style.display = 'flex';
    scannerHint.textContent = tr('prod_add_scan_hint');

    try {
      await startCameraWithMode(currentFacingMode);

    } catch (err) {
      showErr(
        tr('prod_add_camera_err', 'Camera error') +
        ' ' +
        (err.message || '')
      );

      scannerModal.style.display = 'none';

      if (html5QrCode) {
        try {
          await html5QrCode.clear();
        } catch (e) {}

        html5QrCode = null;
      }
    }
  }

  async function stopScanner() {
    if (html5QrCode) {
      try {
        await html5QrCode.stop();
        await html5QrCode.clear();
      } catch (e) {}

      html5QrCode = null;
    }

    scannerModal.style.display = 'none';
  }

  scannerFlipBtn.addEventListener('click', async () => {
    if (!html5QrCode) return;

    currentFacingMode = currentFacingMode === 'environment'
      ? 'user'
      : 'environment';

    try {
      await startCameraWithMode(currentFacingMode);

    } catch (err) {
      console.error('Camera flip error:', err);

      currentFacingMode = currentFacingMode === 'environment'
        ? 'user'
        : 'environment';

      try {
        await startCameraWithMode(currentFacingMode);
      } catch (e) {}
    }
  });

  // ============================================
  // المسح: محلي → product_barcodes → كاش → waterfall
  // ============================================

  async function handleScan(barcode) {
    const value = String(barcode).trim();
    if (!value) return;

    hideAlerts();

    lastScannedBarcode = value;

    // 1) البحث في products.sku
    let { data: localProduct } = await db
      .from('products')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('sku', value)
      .limit(1)
      .maybeSingle();

    // 2) البحث في product_barcodes
    if (!localProduct && hasBarcodeTable) {
      const { data: aliasRow } = await db
        .from('product_barcodes')
        .select('product_id')
        .eq('organization_id', organizationId)
        .eq('barcode', value)
        .limit(1)
        .maybeSingle();

      if (aliasRow?.product_id) {
        const { data: prod } = await db
          .from('products')
          .select('*')
          .eq('id', aliasRow.product_id)
          .single();

        if (prod) localProduct = prod;
      }
    }

    if (localProduct) {
      nameInput.value = localProduct.name ?? '';
      priceInput.value = Number(localProduct.price ?? 0).toFixed(2);
      categoryInput.value = localProduct.category ?? '';
      qtyInput.value = '1';
      skuInput.value = value;

      scannedImageUrl = localProduct.image_url || null;
      console.log('✅ Found locally');
      showSuccess(`✅ المنتج موجود مسبقًا: ${localProduct.name || '—'}`);
      return;
    }

    // 3) البحث في barcode_cache
    if (hasCacheTable) {
      try {
        const { data: cached } = await db
          .from('barcode_cache')
          .select('*')
          .eq('organization_id', organizationId)
          .eq('barcode', value)
          .maybeSingle();

        if (cached) {
          if (cached.name) nameInput.value = cached.name;
          if (cached.category) categoryInput.value = cached.category;
          if (cached.image_url) scannedImageUrl = cached.image_url;

          skuInput.value = value;
          qtyInput.value = '1';

          console.log('✅ Found in cache');
          showSuccess(`✅ تم الجلب من الذاكرة المؤقتة`);
          return;
        }
      } catch (e) {
        console.warn('Cache read error:', e);
      }
    }

    // 4) Waterfall (Open*Facts → مصادر عامة → محلي → تبغ → SI5)
    scannerHint.textContent = tr('prod_add_searching');

    try {
      const found = await lookupProductByBarcode(value, organizationId);

      if (found) {
        console.log('📦 Found:', found);

        if (found.name) nameInput.value = found.name;
        if (found.category) categoryInput.value = found.category;
        if (found.image) scannedImageUrl = found.image;

        skuInput.value = value;
        qtyInput.value = '1';

        // حفظ في الكاش
        if (hasCacheTable) {
          try {
            await db.from('barcode_cache').upsert({
              barcode: value,
              organization_id: organizationId,
              name: found.name || '',
              brand: found.brand || '',
              category: found.category || '',
              image_url: found.image || '',
              quantity: found.quantity || '',
              source: found.source
            }, { onConflict: 'barcode' });
          } catch (cacheErr) {
            console.warn('Cache write error:', cacheErr);
          }
        }

        const typeLabels = {
          food:     '🍎 غذائي',
          cosmetic: '💄 تجميل',
          pet_food: '🐾 طعام حيوانات',
          product:  '📦 منتج',
          general:  '🌐 منتج',
          book:     '📚 كتاب'
        };
        const typeLabel = typeLabels[found.detectedType] || '📦 منتج';
        const displayName = found.name || found.brand || '—';
        showSuccess(`✅ تم الجلب: ${displayName} (${typeLabel})`);

        return;
      }

    } catch (err) {
      console.warn('Lookup error:', err);
    }

    // 5) لم يُعثر
    const hint = suggestFromBarcode(value);
    if (hint && hint.country !== 'غير معروف') {
      scannerHint.textContent =
        `المنتج غير موجود في القواعد. قد يكون من: ${hint.country}`;
    } else {
      scannerHint.textContent =
        'المنتج غير موجود في القواعد. أدخل المعلومات يدويًا';
    }

    nameInput.value = '';
    categoryInput.value = '';
    priceInput.value = '0';
    qtyInput.value = '1';
    scannedImageUrl = null;
    skuInput.value = value;

    showErr(
      'لم يُعثر على المنتج تلقائيًا. اكتب الاسم يدويًا — ' +
      'إذا كان المنتج موجودًا مسبقًا بنفس الاسم، ستُجلب صورته تلقائيًا'
    );
  }

  scanBtn.addEventListener('click', startScanner);
  scannerClose.addEventListener('click', stopScanner);

  scannerModal.addEventListener('click', (e) => {
    if (e.target === scannerModal) stopScanner();
  });

  // ============================================
  // عرض المنتجات المضافة إلى السلة
  // ============================================

  function renderAddedProducts() {
    if (addedProducts.length === 0) {
      addedContainer.innerHTML = `
        <div class="empty-added">
          <i class="fas fa-box-open"></i>
          <p>${tr('prod_add_empty')}</p>
        </div>
      `;

      updateSummary();
      return;
    }

    addedContainer.innerHTML = addedProducts.map((p, index) => {
      const barcodes = (p.skus && p.skus.length)
        ? p.skus
        : (p.sku ? [p.sku] : []);

      const barcodeTags = barcodes
        .map(b => `<code class="barcode-tag">${escapeHtml(b)}</code>`)
        .join(' ');

      const imgHtml = p.image_url
        ? `
          <img
            src="${escapeHtml(p.image_url)}"
            alt="${escapeHtml(p.name)}"
          >
          <i class="fas fa-box-open" style="display:none;"></i>
        `
        : `<i class="fas fa-box-open"></i>`;

      return `
        <div class="added-product-card">

          <div class="added-product-image">
            ${imgHtml}
          </div>

          <div class="added-product-info">
            <strong>${escapeHtml(p.name)}</strong>

            <span>
              ${p.category ? escapeHtml(p.category) + ' • ' : ''}
              ${barcodeTags}
            </span>
          </div>

          <div class="added-product-stats">

            <div class="stat-mini">
              <span>${tr('products_qty')}</span>
              <b>${Number(p.qty)}</b>
            </div>

            <div class="stat-mini">
              <span>${tr('products_price')}</span>
              <b>${Number(p.price).toFixed(2)}</b>
            </div>

            <div class="stat-mini highlight">
              <span>${tr('products_total')}</span>
              <b>
                ${(Number(p.qty) * Number(p.price)).toFixed(2)}
              </b>
            </div>

          </div>

          <button
            type="button"
            class="added-product-delete"
            data-index="${index}"
            title="${tr('prod_add_delete')}"
          >
            <i class="fas fa-xmark"></i>
          </button>

        </div>
      `;
    }).join('');

    addedContainer
      .querySelectorAll('.added-product-delete')
      .forEach(btn => {
        btn.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          e.stopPropagation();

          addedProducts.splice(Number(btn.dataset.index), 1);
          renderAddedProducts();
        });
      });

    updateSummary();
  }

  // ============================================
  // تحديث الملخص
  // ============================================

  function updateSummary() {
    let totalQty = 0;
    let totalValue = 0;

    addedProducts.forEach(p => {
      totalQty += Number(p.qty);
      totalValue += Number(p.qty) * Number(p.price);
    });

    document.getElementById('sum-rows').textContent =
      addedProducts.length;

    document.getElementById('sum-qty').textContent =
      totalQty;

    document.getElementById('sum-total').textContent =
      totalValue.toFixed(2);
  }

  // ============================================
  // إضافة المنتج إلى السلة (async + جلب صورة بالاسم)
  // ============================================

  async function addToCart() {
    if (doneBtn.dataset.busy === '1' || doneBtn.disabled) return;

    doneBtn.dataset.busy = '1';
    doneBtn.disabled = true;

    try {
      hideAlerts();

      const name = nameInput.value.trim();
      const qty = Number(qtyInput.value) || 0;
      const price = Number(priceInput.value) || 0;
      const category = categoryInput.value.trim();
      const skuValue = skuInput.value.trim();

      if (!name) {
        showErr(tr('prod_add_err_name'));
        nameInput.focus();
        return;
      }

      if (qty <= 0) {
        showErr(tr('prod_add_err_qty'));
        qtyInput.focus();
        return;
      }

      // جلب صورة من منتج موجود بنفس الاسم
      if (!scannedImageUrl && name) {
        try {
          const { data: existingForImage } = await db
            .from('products')
            .select('image_url')
            .eq('organization_id', organizationId)
            .ilike('name', name)
            .not('image_url', 'is', null)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

          if (existingForImage?.image_url) {
            scannedImageUrl = existingForImage.image_url;
            console.log('✅ صورة مستخرجة من منتج موجود بنفس الاسم');
          }
        } catch (e) {
          console.warn('Image lookup by name failed:', e);
        }
      }

      const existingIndex = addedProducts.findIndex(p => {
        const pSkus = (p.skus && p.skus.length)
          ? p.skus
          : (p.sku ? [p.sku] : []);

        if (skuValue && pSkus.includes(skuValue)) return true;
        if (skuValue && p.sku === skuValue) return true;

        return (
          normalizeName(p.name) === normalizeName(name) &&
          pricesEqual(p.price, price)
        );
      });

      if (existingIndex !== -1) {
        const item = addedProducts[existingIndex];

        item.qty = Number(item.qty || 0) + Number(qty);
        item.skus = item.skus || (item.sku ? [item.sku] : []);

        if (skuValue && !item.skus.includes(skuValue)) {
          item.skus.push(skuValue);
        }

        if (skuValue) item.sku = skuValue;

        if (scannedImageUrl && !item.image_url) {
          item.image_url = scannedImageUrl;
        }

      } else {
        const finalSku = skuValue ||
          ('SKU-' + Date.now() + '-' + Math.floor(Math.random() * 10000));

        addedProducts.push({
          name,
          qty: Number(qty),
          price: Number(price),
          category,
          sku: finalSku,
          skus: skuValue ? [skuValue] : [finalSku],
          image_url: scannedImageUrl
        });
      }

      // حفظ في الكاش
      if (hasCacheTable && skuValue) {
        (async () => {
          try {
            await db.from('barcode_cache').upsert({
              barcode: skuValue,
              organization_id: organizationId,
              name: name,
              category: category,
              image_url: scannedImageUrl || '',
              source: 'manual'
            }, { onConflict: 'barcode' });
          } catch (e) {
            console.warn('Cache save error:', e);
          }
        })();
      }

      nameInput.value = '';
      qtyInput.value = '1';
      priceInput.value = '0';
      skuInput.value = '';
      categoryInput.value = '';

      scannedImageUrl = null;

      renderAddedProducts();

    } finally {
      doneBtn.dataset.busy = '';
      doneBtn.disabled = false;
    }
  }

  doneBtn.addEventListener('click', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    await addToCart();
  });

  // ============================================
  // حفظ المنتجات والفاتورة
  // ============================================

  saveAllBtn.addEventListener('click', async (e) => {
    e.preventDefault();
    e.stopPropagation();

    if (isSaving || saveAllBtn.disabled) return;

    if (addedProducts.length === 0) {
      showErr(tr('prod_add_err_empty'));
      return;
    }

    isSaving = true;
    saveAllBtn.disabled = true;

    hideAlerts();

    saveAllBtn.querySelector('span').textContent =
      tr('prod_add_saving', '...');

    try {
      const {
        data: authData,
        error: authErr
      } = await db.auth.getUser();

      const authUser = authData?.user;

      if (authErr || !authUser) {
        throw new Error(tr('prod_add_err_auth', 'Authentication error'));
      }

      const {
        data: profile,
        error: profErr
      } = await db
        .from('profiles')
        .select('organization_id, full_name')
        .eq('id', authUser.id)
        .single();

      if (profErr || !profile?.organization_id) {
        throw new Error(tr('prod_add_err_org', 'Organization not found'));
      }

      let finalSupplierId = supplierIdInput.value || null;

      const typedSupplierName = supplierInput.value.trim();
      const isNewFlag = supplierInput.dataset.isNew === 'true';
      const savedNewName = supplierInput.dataset.newName || '';

      const candidateNewName = isNewFlag
        ? (savedNewName || typedSupplierName)
        : typedSupplierName;

      if (!finalSupplierId && candidateNewName) {
        const {
          data: existingSupplier,
          error: findSupErr
        } = await db
          .from('suppliers')
          .select('id')
          .eq('organization_id', profile.organization_id)
          .ilike('name', candidateNewName)
          .limit(1)
          .maybeSingle();

        if (findSupErr) {
          throw new Error(
            tr('prod_add_err_find') + ' ' + findSupErr.message
          );
        }

        if (existingSupplier) {
          finalSupplierId = existingSupplier.id;

        } else {
          const {
            data: createdSupplier,
            error: supErr
          } = await db
            .from('suppliers')
            .insert({
              organization_id: profile.organization_id,
              name: candidateNewName,
              specialty: categoryInput.value.trim() || null,
              created_by: authUser.id
            })
            .select()
            .single();

          if (supErr) {
            throw new Error(
              tr('prod_add_err_supplier') + ' ' + supErr.message
            );
          }

          if (createdSupplier) {
            finalSupplierId = createdSupplier.id;
          }
        }
      }

      const invoiceNumber =
        'INV-' + Date.now() + '-' + Math.floor(Math.random() * 1000);

      const itemResults = [];

      for (const p of addedProducts) {
        const allBarcodes = (p.skus && p.skus.length)
          ? p.skus
          : (p.sku ? [p.sku] : []);

        let matchedProduct = null;

        if (hasBarcodeTable && allBarcodes.length) {
          const { data: aliasRows } = await db
            .from('product_barcodes')
            .select('product_id')
            .eq('organization_id', profile.organization_id)
            .in('barcode', allBarcodes)
            .limit(1);

          if (aliasRows?.[0]?.product_id) {
            const { data: prod } = await db
              .from('products')
              .select('*')
              .eq('id', aliasRows[0].product_id)
              .single();

            if (prod) matchedProduct = prod;
          }
        }

        if (!matchedProduct && allBarcodes.length) {
          const { data: bySku } = await db
            .from('products')
            .select('*')
            .eq('organization_id', profile.organization_id)
            .in('sku', allBarcodes)
            .limit(1);

          if (bySku?.[0]) matchedProduct = bySku[0];
        }

        // مطابقة بالاسم + السعر
        if (!matchedProduct) {
          let q = db
            .from('products')
            .select('*')
            .eq('organization_id', profile.organization_id)
            .eq('price', Number(p.price))
            .ilike('name', p.name.trim());

          q = finalSupplierId
            ? q.eq('supplier_id', finalSupplierId)
            : q.is('supplier_id', null);

          const {
            data: byName,
            error: nameErr
          } = await q
            .order('created_at', { ascending: true })
            .limit(1);

          if (nameErr) {
            throw new Error(
              tr('prod_add_err_find') + ' ' + nameErr.message
            );
          }

          if (byName?.[0]) matchedProduct = byName[0];
        }

        // Fallback: مطابقة بالاسم فقط
        if (!matchedProduct) {
          let q2 = db
            .from('products')
            .select('*')
            .eq('organization_id', profile.organization_id)
            .ilike('name', p.name.trim());

          q2 = finalSupplierId
            ? q2.eq('supplier_id', finalSupplierId)
            : q2.is('supplier_id', null);

          const { data: byNameOnly } = await q2
            .order('created_at', { ascending: true })
            .limit(1);

          if (byNameOnly?.[0]) {
            matchedProduct = byNameOnly[0];
            console.log('✅ طابق بالاسم فقط (تجاهل السعر)');
          }
        }

        let productId;

        if (matchedProduct) {
          productId = matchedProduct.id;

          const newQty =
            Number(matchedProduct.qty || 0) + Number(p.qty);

          const updateData = {
            invoice_id: invoiceNumber,
            qty: newQty
          };

          // تحديث sku إن كان مُولَّدًا
          const realBarcode = allBarcodes.find(
            bc => bc && !String(bc).startsWith('SKU-')
          );
          if (realBarcode &&
              (!matchedProduct.sku || String(matchedProduct.sku).startsWith('SKU-'))) {
            updateData.sku = realBarcode;
          }

          // حفظ الصورة إن كانت مفقودة
          if (!matchedProduct.image_url && p.image_url) {
            updateData.image_url = p.image_url;
          }

          const { error: updErr } = await db
            .from('products')
            .update(updateData)
            .eq('id', productId);

          if (updErr) {
            throw new Error(
              tr('prod_add_err_link') + ' ' + updErr.message
            );
          }

        } else {
          const {
            data: newProduct,
            error: insertError
          } = await db
            .from('products')
            .insert({
              organization_id: profile.organization_id,
              name: p.name,
              supplier_id: finalSupplierId,
              sku: p.sku,
              qty: Number(p.qty),
              price: Number(p.price),
              category: p.category || null,
              image_url: p.image_url || null,
              invoice_id: invoiceNumber,
              created_by: authUser.id
            })
            .select()
            .single();

          if (insertError) {
            throw new Error(
              tr('prod_add_err_insert') + ' ' + insertError.message
            );
          }

          productId = newProduct.id;
        }

        if (hasBarcodeTable && allBarcodes.length) {
          const aliasRows = allBarcodes.map((bc, i) => ({
            organization_id: profile.organization_id,
            product_id: productId,
            barcode: bc,
            is_primary: i === 0,
            source: 'scan'
          }));

          await db
            .from('product_barcodes')
            .upsert(
              aliasRows,
              {
                onConflict: 'organization_id,barcode',
                ignoreDuplicates: true
              }
            );
        }

        // حركة المخزون
        const {
          data: newMovement,
          error: movementErr
        } = await db
          .from('stock_movements')
          .insert({
            organization_id: profile.organization_id,
            product_id: productId,
            invoice_id: invoiceNumber,
            type: 'in',
            method: 'manual',
            quantity: Number(p.qty),
            performed_by: authUser.id
          })
          .select('id')
          .single();

        if (movementErr || !newMovement?.id) {
          throw new Error(
            'فشل تسجيل حركة المخزون: ' +
            (movementErr?.message || 'لم يتم إرجاع معرّف الحركة')
          );
        }

        // سجل التقارير
        const { error: logErr } = await db
          .from('operation_logs')
          .insert({
            organization_id: profile.organization_id,
            operation_type: 'add',
            entity_type: 'stock_movement',
            product_id: productId,
            supplier_id: finalSupplierId,
            movement_id: newMovement.id,
            performed_by: authUser.id,
            field_name: null,
            old_value: null,
            new_value: {
              quantity: Number(p.qty),
              invoice_number: invoiceNumber
            }
          });

        if (logErr) {
          throw new Error(
            'تم إنشاء حركة المخزون، لكن فشل تسجيلها في سجل التقارير: ' +
            logErr.message
          );
        }

        itemResults.push({
          productId,
          name: p.name,
          qty: Number(p.qty),
          price: Number(p.price),
          inserted: !matchedProduct
        });
      }

      const totalQty = addedProducts.reduce(
        (s, p) => s + Number(p.qty),
        0
      );

      const totalValue = addedProducts.reduce(
        (s, p) => s + Number(p.qty) * Number(p.price),
        0
      );

      const {
        data: newInvoice,
        error: invoiceErr
      } = await db
        .from('invoices')
        .insert({
          invoice_number: invoiceNumber,
          organization_id: profile.organization_id,
          supplier_id: finalSupplierId,
          created_by: authUser.id,
          total_qty: totalQty,
          total_value: totalValue
        })
        .select()
        .single();

      if (invoiceErr) {
        throw new Error(
          tr('prod_add_err_invoice') + ' ' + invoiceErr.message
        );
      }

      const invoiceItems = itemResults.map(r => ({
        invoice_id: newInvoice.id,
        product_id: r.productId,
        product_name: r.name,
        qty: r.qty,
        price: r.price,
        total: r.qty * r.price
      }));

      const { error: itemsErr } = await db
        .from('invoice_items')
        .insert(invoiceItems);

      if (itemsErr) {
        throw new Error(
          tr('prod_add_err_items', 'Failed to save invoice items') +
          ' ' +
          itemsErr.message
        );
      }

      if (typeof notifyOrganization === 'function') {
        try {
          await notifyOrganization({
            orgId: profile.organization_id,
            title: tr('prod_add_notif_title'),
            message:
              `${profile.full_name || tr('prod_detail_user')} ` +
              `${tr('prod_add_notif_msg')} ` +
              `${invoiceNumber} (${totalQty} - ${totalValue.toFixed(2)})`,
            type: 'success',
            link: `/invoice.html?id=${encodeURIComponent(invoiceNumber)}`,
            userName: profile.full_name || null
          });

        } catch (notifErr) {
          console.error('Notification error:', notifErr);
        }
      }

      const insertedCount =
        itemResults.filter(r => r.inserted).length;

      const updatedCount =
        itemResults.filter(r => !r.inserted).length;

      addedProducts.length = 0;
      renderAddedProducts();

      supplierInput.dataset.newName = '';
      supplierInput.dataset.isNew = 'false';
      supplierIdInput.value = finalSupplierId || '';

      showSuccess(
        `${tr('prod_add_new_count')} ${insertedCount} | ` +
        `${tr('prod_add_upd_count')} ${updatedCount} | ` +
        `${tr('prod_add_invoice_count')} ${invoiceNumber}`
      );

      if (window.self !== window.top && itemResults.length) {
        window.parent.postMessage({
          type: 'NEW_PRODUCTS_SAVED',
          productIds: itemResults.map(r => r.productId)
        }, '*');
      }

      setTimeout(() => {
        window.location.replace(
          `/invoice.html?id=${encodeURIComponent(invoiceNumber)}`
        );
      }, 1500);

    } catch (error) {
      console.error('Save error:', error);

      showErr(error.message || 'Save failed');

      saveAllBtn.disabled = false;
      saveAllBtn.querySelector('span').textContent =
        tr('prod_add_save');

      isSaving = false;
    }
  });

  // ============================================
  // استقبال اختيار منتج من صفحة أخرى
  // ============================================

  window.addEventListener('message', (event) => {
    const data = event.data;

    if (!data || typeof data !== 'object') return;

    if (data.type === 'PRODUCT_SELECTED' && data.productId) {
      const detailIframe = document.getElementById('detail-iframe');

      if (detailIframe) {
        detailIframe.src =
          `/products/detail.html?id=${encodeURIComponent(data.productId)}`;
      }
    }
  });

  // ============================================
  // التهيئة النهائية
  // ============================================

  renderAddedProducts();

});