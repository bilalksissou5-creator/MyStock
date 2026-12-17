// ============================================
// صفحة إضافة منتجات MyStock
// ✅ Skeleton Screen
// ✅ الحفاظ على تصميم الهاتف والشاشات الكبيرة
// ✅ المسح يملأ الحقول فقط (الإضافة عبر زر "تم")
// ✅ البحث المحلي أولاً
// ✅ البحث في عدة قواعد بيانات عالمية مجانية
// ✅ Open Food Facts API v3 + جميع أنواع المنتجات
// ✅ ProductGuru
// ✅ UPCitemdb
// ✅ Datakick
// ✅ دمج الاسم والصورة والعلامة التجارية والتصنيف
// ✅ عدم توقف البحث عند تعطل أحد المصادر
// ✅ إصلاح تفريغ حقل الفئة بعد الإضافة
// ✅ ربط حركة المخزون بالفاتورة
// ============================================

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
  // إعدادات البحث الخارجي
  // ============================================

  const PRODUCT_LOOKUP_TIMEOUT = 9000;

  // منع تكرار البحث عن نفس الباركود خلال فترة قصيرة
  const productLookupCache = new Map();

  // ============================================
  // أدوات مساعدة للبحث الخارجي
  // ============================================

  function cleanText(value) {
    if (value == null) return '';

    if (typeof value === 'object') {
      if (Array.isArray(value)) {
        return value
          .map(cleanText)
          .filter(Boolean)
          .join(', ');
      }

      return '';
    }

    return String(value)
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function firstText(...values) {
    for (const value of values) {
      const result = cleanText(value);
      if (result) return result;
    }
    return '';
  }

  function validImageUrl(value) {
    const url = cleanText(value);

    if (!url) return '';

    try {
      const parsed = new URL(url);

      if (
        parsed.protocol !== 'https:' &&
        parsed.protocol !== 'http:'
      ) {
        return '';
      }

      return url;
    } catch (e) {
      return '';
    }
  }

  function extractImage(product) {
    if (!product || typeof product !== 'object') return '';

    const images = product.images || {};

    const imageCandidates = [
      product.image_url,
      product.image,
      product.imageUrl,
      product.thumbnail,
      product.photo,
      product.picture,
      product.front_image_url,
      product.front_img_url,
      product.front_image,
      product.frontImage,
      product.large_image,
      product.small_image,
      product.image_front_url,
      product.image_front,
      product.img,
      product.images?.front,
      product.images?.main,
      product.images?.large,
      product.images?.small,
      product.images?.thumbnail,
      product.images?.front?.url,
      product.images?.front?.display?.url,
      product.images?.front?.small?.url,
      product.images?.front?.thumb?.url
    ];

    for (const candidate of imageCandidates) {
      const valid = validImageUrl(candidate);
      if (valid) return valid;
    }

    // صور Open Food Facts
    const offImages = [
      product.selected_images?.front?.display?.en,
      product.selected_images?.front?.display?.fr,
      product.selected_images?.front?.display?.ar,
      product.selected_images?.front?.small?.en,
      product.selected_images?.front?.small?.fr,
      product.selected_images?.front?.small?.ar,
      product.selected_images?.front?.thumb?.en,
      product.selected_images?.front?.thumb?.fr,
      product.selected_images?.front?.thumb?.ar
    ];

    for (const candidate of offImages) {
      const valid = validImageUrl(candidate);
      if (valid) return valid;
    }

    return '';
  }

  function extractCategory(product) {
    if (!product || typeof product !== 'object') return '';

    return firstText(
      product.category_name,
      product.category,
      product.categoryName,
      product.categories_tags?.[0],
      product.categories_hierarchy?.[0],
      product.categories?.split?.(',')?.[0],
      product.main_category,
      product.main_category_en,
      product.product_type,
      product.department
    );
  }

  function extractBrand(product) {
    if (!product || typeof product !== 'object') return '';

    return firstText(
      product.brand,
      product.brand_name,
      product.brandName,
      product.brands,
      product.manufacturer,
      product.manufacturer_name,
      product.maker
    );
  }

  function normalizeProduct(raw, source) {
    if (!raw || typeof raw !== 'object') return null;

    const product = raw.product || raw.item || raw;

    const name = firstText(
      product.product_name_ar,
      product.product_name,
      product.product_name_en,
      product.name,
      product.title,
      product.description,
      product.product,
      product.item_name,
      product.product_title
    );

    const brand = extractBrand(product);
    const category = extractCategory(product);
    const image = extractImage(product);

    const quantity = firstText(
      product.quantity,
      product.product_quantity,
      product.package_size,
      product.net_weight,
      product.size
    );

    const barcode = firstText(
      product.code,
      product.barcode,
      product.ean,
      product.upc,
      product.gtin
    );

    const ingredients = firstText(
      product.ingredients_text,
      product.ingredients,
      product.composition
    );

    const description = firstText(
      product.generic_name,
      product.description,
      product.product_description,
      product.long_description
    );

    if (!name && !brand && !category && !image) {
      return null;
    }

    return {
      name,
      brand,
      category,
      image,
      quantity,
      barcode,
      ingredients,
      description,
      source
    };
  }

  // ============================================
  // طلب HTTP مع مهلة زمنية
  // ============================================

  async function fetchJson(url, options = {}) {
    const controller = new AbortController();

    const timeout = setTimeout(() => {
      controller.abort();
    }, PRODUCT_LOOKUP_TIMEOUT);

    try {
      const response = await fetch(url, {
        method: 'GET',
        mode: 'cors',
        cache: 'no-store',
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          ...(options.headers || {})
        }
      });

      if (!response.ok) {
        throw new Error(
          `HTTP ${response.status}`
        );
      }

      return await response.json();

    } finally {
      clearTimeout(timeout);
    }
  }

  // ============================================
  // المصدر 1: Open Food Facts
  // يشمل Food / Beauty / Pet Food / Products
  // ============================================

  async function searchOpenFacts(barcode) {
    const url =
      'https://world.openfoodfacts.org/api/v3/product/' +
      encodeURIComponent(barcode) +
      '?product_type=all&fields=code,product_name,product_name_ar,product_name_en,brands,categories,categories_tags,categories_hierarchy,image_url,image_front_url,image_front_small_url,image_front_thumb_url,selected_images,quantity,generic_name,ingredients_text,product_type';

    const json = await fetchJson(url);

    if (!json || !json.product) return null;

    if (
      json.status === 0 &&
      !json.product.product_name &&
      !json.product.image_url
    ) {
      return null;
    }

    return normalizeProduct(
      json.product,
      'Open Facts'
    );
  }

  // ============================================
  // المصدر 2: ProductGuru
  // ============================================

  async function searchProductGuru(barcode) {
    const url =
      'https://myproduct.guru/lookup/' +
      encodeURIComponent(barcode) +
      '.json';

    const json = await fetchJson(url);

    if (!json) return null;

    if (
      json.found === false ||
      json.success === false
    ) {
      return null;
    }

    return normalizeProduct(
      json.product || json,
      'ProductGuru'
    );
  }

  // ============================================
  // المصدر 3: UPCitemdb
  // مجاني بدون مفتاح، بحدود يومية
  // ============================================

  async function searchUPCItemDB(barcode) {
    const url =
      'https://api.upcitemdb.com/prod/trial/lookup?upc=' +
      encodeURIComponent(barcode);

    const json = await fetchJson(url);

    if (!json) return null;

    const items = Array.isArray(json.items)
      ? json.items
      : [];

    if (!items.length) return null;

    return normalizeProduct(
      items[0],
      'UPCitemdb'
    );
  }

  // ============================================
  // المصدر 4: Datakick / GTIN Search
  // ============================================

  async function searchDatakick(barcode) {
    const url =
      'https://www.gtinsearch.org/api/items/' +
      encodeURIComponent(barcode);

    const json = await fetchJson(url);

    if (!json) return null;

    if (
      json.error ||
      json.status === 'not_found' ||
      json.found === false
    ) {
      return null;
    }

    return normalizeProduct(
      json.item || json.product || json,
      'Datakick'
    );
  }

  // ============================================
  // دمج بيانات المصادر
  // ============================================

  function mergeExternalProducts(results) {
    const validResults = results.filter(Boolean);

    if (!validResults.length) return null;

    const merged = {
      name: '',
      brand: '',
      category: '',
      image: '',
      quantity: '',
      barcode: '',
      ingredients: '',
      description: '',
      sources: []
    };

    // نعطي الأولوية للمصدر الذي يحتوي على بيانات
    for (const item of validResults) {
      if (!item) continue;

      if (!merged.name && item.name) {
        merged.name = item.name;
      }

      if (!merged.brand && item.brand) {
        merged.brand = item.brand;
      }

      if (!merged.category && item.category) {
        merged.category = item.category;
      }

      if (!merged.image && item.image) {
        merged.image = item.image;
      }

      if (!merged.quantity && item.quantity) {
        merged.quantity = item.quantity;
      }

      if (!merged.barcode && item.barcode) {
        merged.barcode = item.barcode;
      }

      if (!merged.ingredients && item.ingredients) {
        merged.ingredients = item.ingredients;
      }

      if (!merged.description && item.description) {
        merged.description = item.description;
      }

      if (
        item.source &&
        !merged.sources.includes(item.source)
      ) {
        merged.sources.push(item.source);
      }
    }

    if (
      !merged.name &&
      !merged.brand &&
      !merged.category &&
      !merged.image
    ) {
      return null;
    }

    return merged;
  }

  // ============================================
  // البحث في جميع المصادر الخارجية
  // ============================================

  async function searchAllProductSources(barcode) {
    const cached = productLookupCache.get(barcode);

    if (
      cached &&
      Date.now() - cached.time < 5 * 60 * 1000
    ) {
      return cached.result;
    }

    const sources = [
      {
        name: 'Open Facts',
        search: searchOpenFacts
      },
      {
        name: 'ProductGuru',
        search: searchProductGuru
      },
      {
        name: 'UPCitemdb',
        search: searchUPCItemDB
      },
      {
        name: 'Datakick',
        search: searchDatakick
      }
    ];

    // تشغيل المصادر بالتوازي حتى لا ننتظر واحداً تلو الآخر
    const requests = sources.map(async (source) => {
      try {
        return await source.search(barcode);

      } catch (error) {
        console.warn(
          `${source.name} lookup error:`,
          error.message || error
        );

        return null;
      }
    });

    const results = await Promise.all(requests);

    const merged = mergeExternalProducts(results);

    productLookupCache.set(barcode, {
      time: Date.now(),
      result: merged
    });

    return merged;
  }

  // ============================================
  // Skeleton Screen — صفحة إضافة المنتجات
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
    const { error } = await db
      .from('product_barcodes')
      .select('id')
      .limit(1);

    hasBarcodeTable = !error;
  } catch (e) {
    hasBarcodeTable = false;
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
  // البحث المحلي ثم البحث العالمي
  // ============================================

  async function handleScan(barcode) {
    const value = String(barcode || '').trim();
    if (!value) return;

    hideAlerts();

    scannedImageUrl = null;

    // لا نغير السعر إذا كان المستخدم قد أدخل سعراً مسبقاً
    const previousPrice = priceInput.value;

    nameInput.value = '';
    categoryInput.value = '';
    skuInput.value = value;
    qtyInput.value = '1';

    scannerHint.textContent = tr(
      'prod_add_searching',
      'Searching for product...'
    );

    // ============================================
    // 1. البحث في منتجات المؤسسة
    // ============================================

    let localProduct = null;

    try {
      const { data } = await db
        .from('products')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('sku', value)
        .limit(1)
        .maybeSingle();

      if (data) localProduct = data;

    } catch (error) {
      console.warn('Local SKU lookup error:', error);
    }

    // ============================================
    // 2. البحث في الباركودات البديلة
    // ============================================

    if (!localProduct && hasBarcodeTable) {
      try {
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
            .eq('organization_id', organizationId)
            .maybeSingle();

          if (prod) localProduct = prod;
        }

      } catch (error) {
        console.warn('Local barcode alias error:', error);
      }
    }

    // ============================================
    // إذا وجدنا المنتج محلياً
    // ============================================

    if (localProduct) {
      nameInput.value = localProduct.name ?? '';

      priceInput.value = Number(
        localProduct.price ?? 0
      ).toFixed(2);

      categoryInput.value = localProduct.category ?? '';
      qtyInput.value = '1';
      skuInput.value = value;

      scannedImageUrl = localProduct.image_url || null;

      scannerHint.textContent = tr(
        'prod_add_local_found',
        'Product found in your stock'
      );

      return;
    }

    // ============================================
    // 3. البحث في المصادر الخارجية
    // ============================================

    scannerHint.textContent = tr(
      'prod_add_searching',
      'Searching global product databases...'
    );

    try {
      const product = await searchAllProductSources(value);

      if (product) {
        // الاسم
        if (product.name) {
          nameInput.value = product.name;
        }

        // الفئة
        if (product.category) {
          categoryInput.value = product.category;
        }

        // الصورة
        if (product.image) {
          scannedImageUrl = product.image;
        }

        // لا نغير السعر؛ السعر يحدده المستخدم
        if (!priceInput.value) {
          priceInput.value = previousPrice || '0';
        }

        skuInput.value = value;
        qtyInput.value = '1';

        const sourceText = product.sources.length
          ? product.sources.join(' + ')
          : '';

        scannerHint.textContent = sourceText
          ? `${tr('prod_add_found', 'Product found')} (${sourceText})`
          : tr('prod_add_found', 'Product found');

        // تسجيل المعلومات الإضافية في وحدة التحكم للتشخيص
        console.info('MyStock product lookup:', {
          barcode: value,
          product
        });

        return;
      }

    } catch (error) {
      console.warn('Global product lookup error:', error);
    }

    // ============================================
    // لم يتم العثور على المنتج
    // ============================================

    skuInput.value = value;
    scannedImageUrl = null;

    scannerHint.textContent = tr(
      'prod_add_not_found',
      'Product not found. Enter the product details manually.'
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
            onerror="this.style.display='none';this.nextElementSibling.style.display='block';"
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
  // إضافة المنتج إلى السلة
  // ============================================

  function addToCart() {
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

        if (!item.category && category) {
          item.category = category;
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

  doneBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    addToCart();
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

        let productId;

        if (matchedProduct) {
          productId = matchedProduct.id;

          const newQty =
            Number(matchedProduct.qty || 0) + Number(p.qty);

          const { error: updErr } = await db
            .from('products')
            .update({
              invoice_id: invoiceNumber,
              qty: newQty
            })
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

        // ============================================
        // إنشاء حركة المخزون وربطها بالفاتورة
        // ============================================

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

        // ============================================
        // تسجيل العملية في سجل التقارير
        // ============================================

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