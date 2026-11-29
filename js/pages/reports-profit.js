
/* ============================================
   MyStock - تقرير الأرباح (Reports Profit)

   ✅ الفلترة حسب اليوم / الأسبوع / الشهر / السنة
   ✅ فترة مخصصة باستخدام Flatpickr
   ✅ التنقل بين الفترات السابقة والتالية
   ✅ ترقيم الصفحات: 20 عملية
   ✅ الاعتماد على receipt_items.profit المحفوظ
   ✅ استبعاد الإيصالات الملغاة
   ✅ احترام organization_id
   ✅ فتح صفحة الطباعة المستقلة
   ============================================ */

document.addEventListener('DOMContentLoaded', async () => {
  const user = await requireAuth();
  if (!user) return;

  renderLayout('reports-profit.html');

  if (window.applyLanguage) {
    window.applyLanguage();
  }

  const tr = (key, fallback) =>
    (window.t ? (window.t(key) || fallback) : (fallback || key));

  document.title = tr('reports_profit_title', 'Profit Report');

  const main = document.getElementById('main-content');

  if (!main) {
    console.error('main-content not found');
    return;
  }

  // ============================================
  // جلب المنظمة
  // ============================================

  const {
    data: profile,
    error: profileError
  } = await db
    .from('profiles')
    .select('organization_id')
    .eq('id', user.id)
    .single();

  if (profileError || !profile?.organization_id) {
    main.innerHTML = `
      <div class="alert alert-error">
        ${tr('organization_not_found', 'Organization not found')}
      </div>
    `;
    return;
  }

  const orgId = profile.organization_id;

  // ============================================
  // إعدادات التقرير
  // ============================================

  let currentPeriod = 'today';
  let currentPage = 1;

  const PAGE_SIZE = 20;

  let totalItems = 0;
  let allItems = [];

  let anchorDate = new Date();

  let currentStartDate = null;
  let currentEndDate = null;

  let fp = null;

  let currencySymbol = 'DH';
  let showCurrency = true;

  // ============================================
  // جلب إعدادات العملة
  // ============================================

  try {
    const { data: organization, error } = await db
      .from('organizations')
      .select('currency_symbol, show_currency')
      .eq('id', orgId)
      .single();

    if (!error && organization) {
      currencySymbol = organization.currency_symbol || 'DH';
      showCurrency = organization.show_currency !== false;
    }
  } catch (err) {
    console.error('Currency settings error:', err);
  }

  const currencyHTML = () => {
    if (!showCurrency) return '';

    return `
      <span class="currency-symbol">
        ${escapeHTML(currencySymbol)}
      </span>
    `;
  };

  // ============================================
  // واجهة التقرير
  // ============================================

  main.innerHTML = `
    <div class="page-header">
      <h2>${tr('reports_profit_title', 'Profit Report')}</h2>
    </div>

    <div class="reports-wrapper">

      <!-- الفلاتر -->

      <div class="filters-card">

        <h3 class="filters-title">
          <i class="fas fa-chart-line" style="color:#16a34a;"></i>
          ${tr('reports_profit_title', 'Profit Report')}
        </h3>

        <div class="period-tabs">

          <button class="period-tab active" data-period="today">
            ${tr('reports_today', 'Today')}
          </button>

          <button class="period-tab" data-period="week">
            ${tr('reports_week', 'Week')}
          </button>

          <button class="period-tab" data-period="month">
            ${tr('reports_month', 'Month')}
          </button>

          <button class="period-tab" data-period="year">
            ${tr('reports_year', 'Year')}
          </button>

          <button class="period-tab" data-period="custom">
            <i class="fas fa-calendar-alt" style="margin-inline-end:4px;"></i>
            ${tr('reports_custom', 'Custom')}
          </button>

        </div>

        <div
          class="custom-date-range"
          id="custom-date-range"
          style="display:none;"
        >
          <label>
            ${tr('reports_date_range', 'Date Range')}
          </label>

          <input
            type="text"
            id="date-picker"
            placeholder="${tr('reports_select_dates', 'Select dates...')}"
            readonly
          >
        </div>

        <div class="date-range-display" id="date-range-display">
          <i class="fas fa-calendar-alt"></i>
          <span id="date-range-text">—</span>
        </div>

      </div>

      <!-- ملخص الأرباح -->

      <div class="summary-grid">

        <div class="summary-card">

          <div class="summary-label">
            <i class="fas fa-coins" style="color:#16a34a;"></i>
            ${tr('reports_profit_total', 'Total Profit')}
          </div>

          <div class="summary-value highlight" id="sum-profit">
            —
          </div>

        </div>

      </div>

      <!-- جدول التفاصيل -->

      <div class="table-card">

        <div class="table-header">

          <h3 class="table-title">
            ${tr('reports_details_table', 'Details Table')}
          </h3>

          <button
            class="btn-primary"
            id="print-btn"
            style="display:flex;align-items:center;gap:8px;"
          >
            <i class="fas fa-print"></i>
            ${tr('reports_print', 'Print')}
          </button>

        </div>

        <div class="table-wrapper">

          <table class="reports-table">

            <thead>
              <tr>
                <th>${tr('reports_time', 'Time')}</th>
                <th>${tr('reports_date_only', 'Date')}</th>
                <th>${tr('reports_receipt_number', 'Receipt Number')}</th>
                <th>${tr('reports_product', 'Product')}</th>
                <th>${tr('reports_qty', 'Quantity')}</th>
                <th>${tr('reports_sell_price', 'Selling Price')}</th>
                <th>${tr('reports_cost_price', 'Cost Price')}</th>
                <th>${tr('reports_profit_amount', 'Profit')}</th>
              </tr>
            </thead>

            <tbody id="reports-tbody">

              <tr>
                <td
                  colspan="8"
                  style="text-align:center;padding:40px;color:#a3a3a3;"
                >
                  ${tr('loading', 'Loading...')}
                </td>
              </tr>

            </tbody>

            <tfoot id="reports-tfoot">

              <tr>

                <td colspan="7" class="footer-label">
                  ${tr('reports_grand_total', 'Grand Total')}
                </td>

                <td
                  class="footer-total highlight"
                  id="footer-profit"
                  dir="ltr"
                >
                  0.00 ${currencyHTML()}
                </td>

              </tr>

            </tfoot>

          </table>

        </div>

        <div class="pagination" id="pagination"></div>

      </div>

    </div>
  `;

  // ============================================
  // عناصر الصفحة
  // ============================================

  const tbody = document.getElementById('reports-tbody');

  const dateRangeText = document.getElementById('date-range-text');

  const paginationContainer =
    document.getElementById('pagination');

  const customDateRange =
    document.getElementById('custom-date-range');

  const datePickerInput =
    document.getElementById('date-picker');

  const printBtn =
    document.getElementById('print-btn');

  // ============================================
  // حماية النصوص القادمة من قاعدة البيانات
  // ============================================

  function escapeHTML(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // ============================================
  // تنسيق الأرقام
  // ============================================

  function formatMoney(value) {
    return Number(value || 0).toLocaleString('fr-FR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  function formatDate(date) {
    return date.toLocaleDateString('fr-FR');
  }

  function formatTime(date) {
    return date.toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  // ============================================
  // تحديد نطاق التاريخ
  // ============================================

  function getDateRange(period) {

    if (period === 'custom') {
      return {
        start: currentStartDate,
        end: currentEndDate
      };
    }

    const now = new Date(anchorDate);

    let start;
    let end;

    if (period === 'today') {

      start = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        0, 0, 0
      );

      end = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        23, 59, 59, 999
      );

    } else if (period === 'week') {

      const dayOfWeek = now.getDay();
      const diff = now.getDate() - dayOfWeek;

      start = new Date(
        now.getFullYear(),
        now.getMonth(),
        diff,
        0, 0, 0
      );

      end = new Date(
        now.getFullYear(),
        now.getMonth(),
        diff + 6,
        23, 59, 59, 999
      );

    } else if (period === 'month') {

      start = new Date(
        now.getFullYear(),
        now.getMonth(),
        1,
        0, 0, 0
      );

      end = new Date(
        now.getFullYear(),
        now.getMonth() + 1,
        0,
        23, 59, 59, 999
      );

    } else if (period === 'year') {

      start = new Date(
        now.getFullYear(),
        0,
        1,
        0, 0, 0
      );

      end = new Date(
        now.getFullYear(),
        11,
        31,
        23, 59, 59, 999
      );

    }

    return { start, end };
  }

  // ============================================
  // جلب جميع الإيصالات على دفعات
  // مع استبعاد الإيصالات الملغاة
  // ============================================

  async function fetchReceipts(start, end) {

    const receipts = [];

    const batchSize = 500;

    let from = 0;

    while (true) {

      const to = from + batchSize - 1;

      const { data, error } = await db
        .from('receipts')
        .select(`
          id,
          receipt_number,
          created_at
        `)
        .eq('organization_id', orgId)
        .is('deleted_at', null)
        .gte('created_at', start.toISOString())
        .lte('created_at', end.toISOString())
        .order('created_at', { ascending: false })
        .range(from, to);

      if (error) throw error;

      const batch = data || [];

      receipts.push(...batch);

      if (batch.length < batchSize) {
        break;
      }

      from += batchSize;
    }

    return receipts;
  }

  // ============================================
  // جلب تفاصيل الإيصالات على دفعات
  // ============================================

  async function fetchReceiptItems(receipts) {

    const items = [];

    const receiptBatchSize = 100;
    const itemPageSize = 1000;

    for (
      let i = 0;
      i < receipts.length;
      i += receiptBatchSize
    ) {

      const receiptBatch = receipts.slice(
        i,
        i + receiptBatchSize
      );

      const receiptIds = receiptBatch.map(r => r.id);

      const receiptMap = new Map(
        receiptBatch.map(r => [r.id, r])
      );

      let from = 0;

      while (true) {

        const to = from + itemPageSize - 1;

        const { data, error } = await db
          .from('receipt_items')
          .select(`
            id,
            receipt_id,
            product_name,
            qty,
            price,
            cost_price,
            profit
          `)
          .in('receipt_id', receiptIds)
          .range(from, to);

        if (error) throw error;

        const batch = data || [];

        batch.forEach(item => {

          const receipt = receiptMap.get(item.receipt_id);

          if (!receipt) return;

          items.push({
            ...item,
            receipt
          });

        });

        if (batch.length < itemPageSize) {
          break;
        }

        from += itemPageSize;
      }

    }

    return items;
  }

  // ============================================
  // إنشاء صف في الجدول
  // ============================================

  function buildTableRow(item) {

    const receipt = item.receipt || {};

    const productName = item.product_name || '—';

    const qty = Number(item.qty || 0);

    const sellPrice = Number(item.price || 0);

    const costPrice = Number(item.cost_price || 0);

    // الربح من القيمة المحفوظة فقط
    const profit = Number(item.profit || 0);

    const dateObj = new Date(receipt.created_at);

    const dateStr = formatDate(dateObj);

    const timeStr = formatTime(dateObj);

    const receiptNumber = receipt.receipt_number || '—';

    return `
      <tr>

        <td class="time-cell" dir="ltr">
          ${timeStr}
        </td>

        <td class="date-cell">
          ${dateStr}
        </td>

        <td class="receipt-cell">
          ${escapeHTML(receiptNumber)}
        </td>

        <td class="product-cell">
          ${escapeHTML(productName)}
        </td>

        <td class="qty-cell">
          ${qty.toLocaleString()}
        </td>

        <td class="price-cell" dir="ltr">
          ${formatMoney(sellPrice)}
          ${currencyHTML()}
        </td>

        <td class="price-cell" dir="ltr">
          ${formatMoney(costPrice)}
          ${currencyHTML()}
        </td>

        <td class="profit-cell" dir="ltr">
          ${formatMoney(profit)}
          ${currencyHTML()}
        </td>

      </tr>
    `;
  }

  // ============================================
  // تحميل التقرير
  // ============================================

  async function loadReport() {

    tbody.innerHTML = `
      <tr>
        <td
          colspan="8"
          style="text-align:center;padding:40px;color:#a3a3a3;"
        >
          <i class="fas fa-spinner fa-spin"></i>
          ${tr('loading', 'Loading...')}
        </td>
      </tr>
    `;

    paginationContainer.innerHTML = '';

    const { start, end } = getDateRange(currentPeriod);

    if (!start || !end) return;

    currentStartDate = start;
    currentEndDate = end;

    dateRangeText.textContent =
      `${formatDate(start)} — ${formatDate(end)}`;

    try {

      // جلب الإيصالات غير الملغاة
      const receipts = await fetchReceipts(start, end);

      // جلب تفاصيل كل الإيصالات
      allItems = await fetchReceiptItems(receipts);

      // ترتيب التفاصيل حسب تاريخ الإيصال
      allItems.sort((a, b) => {
        return new Date(b.receipt.created_at) -
          new Date(a.receipt.created_at);
      });

      totalItems = allItems.length;

      // ========================================
      // حساب مجموع الأرباح المحفوظة
      // ========================================

      let totalProfit = 0;

      allItems.forEach(item => {
        totalProfit += Number(item.profit || 0);
      });

      // بطاقة إجمالي الأرباح
      document.getElementById('sum-profit').innerHTML = `
        <span dir="ltr" style="display:inline-flex;align-items:baseline;gap:4px;">
          ${formatMoney(totalProfit)}
          ${currencyHTML()}
        </span>
      `;

      // إجمالي الجدول
      document.getElementById('footer-profit').innerHTML = `
        ${formatMoney(totalProfit)}
        ${currencyHTML()}
      `;

      // ========================================
      // لا توجد بيانات
      // ========================================

      if (totalItems === 0) {

        tbody.innerHTML = `
          <tr>
            <td colspan="8">
              <div class="reports-empty">
                <i class="fas fa-chart-line"></i>
                <p>
                  ${tr('reports_no_data', 'No data for this period')}
                </p>
              </div>
            </td>
          </tr>
        `;

        renderPagination(0, 0, 0);

        return;
      }

      // ========================================
      // ترقيم الصفحات
      // ========================================

      const totalPages = Math.ceil(totalItems / PAGE_SIZE);

      if (currentPage > totalPages) {
        currentPage = totalPages;
      }

      const startIndex = (currentPage - 1) * PAGE_SIZE;

      const pageItems = allItems.slice(
        startIndex,
        startIndex + PAGE_SIZE
      );

      tbody.innerHTML = pageItems
        .map(buildTableRow)
        .join('');

      renderPagination(
        totalPages,
        startIndex,
        pageItems.length
      );

    } catch (err) {

      console.error('Profit report error:', err);

      tbody.innerHTML = `
        <tr>
          <td colspan="8" class="alert alert-error">
            ${escapeHTML(err.message || 'Unknown error')}
          </td>
        </tr>
      `;

      document.getElementById('sum-profit').textContent = '—';

      document.getElementById('footer-profit').textContent = '—';

      renderPagination(0, 0, 0);
    }

  }

  // ============================================
  // ترقيم الصفحات والتنقل
  // ============================================

  function renderPagination(
    totalPages,
    startIndex,
    pageItemsCount
  ) {

    const isArabic =
      window.getCurrentLang &&
      window.getCurrentLang() === 'ar';

    const prevIcon = isArabic ? 'right' : 'left';

    const nextIcon = isArabic ? 'left' : 'right';

    let html = `
      <div class="pagination-controls">

        <button
          class="pagination-btn period-nav-btn"
          data-period-nav="prev"
        >
          <i class="fas fa-chevron-${prevIcon}"></i>
        </button>
    `;

    if (totalPages > 1) {

      html += `<div class="pagination-pages">`;

      let startPage = Math.max(1, currentPage - 2);

      let endPage = Math.min(totalPages, currentPage + 2);

      if (startPage > 1) {

        html += `
          <button class="pagination-btn" data-page="1">
            1
          </button>
        `;

        if (startPage > 2) {
          html += `
            <span style="align-self:center;color:#737373;">
              ...
            </span>
          `;
        }
      }

      for (let i = startPage; i <= endPage; i++) {

        html += `
          <button
            class="pagination-btn ${i === currentPage ? 'active' : ''}"
            data-page="${i}"
          >
            ${i}
          </button>
        `;

      }

      if (endPage < totalPages) {

        if (endPage < totalPages - 1) {
          html += `
            <span style="align-self:center;color:#737373;">
              ...
            </span>
          `;
        }

        html += `
          <button
            class="pagination-btn"
            data-page="${totalPages}"
          >
            ${totalPages}
          </button>
        `;
      }

      html += `</div>`;
    }

    html += `
        <button
          class="pagination-btn period-nav-btn"
          data-period-nav="next"
        >
          <i class="fas fa-chevron-${nextIcon}"></i>
        </button>

      </div>
    `;

    if (totalItems > 0) {

      html += `
        <div class="pagination-info">
          ${tr('reports_showing', 'Showing')}
          ${startIndex + 1}–${startIndex + pageItemsCount}
          ${tr('reports_of', 'of')}
          ${totalItems}
          ${tr('reports_operations', 'operations')}
        </div>
      `;

    }

    paginationContainer.innerHTML = html;

    paginationContainer
      .querySelector('[data-period-nav="prev"]')
      .addEventListener('click', () => movePeriod(-1));

    paginationContainer
      .querySelector('[data-period-nav="next"]')
      .addEventListener('click', () => movePeriod(1));

    paginationContainer
      .querySelectorAll('[data-page]')
      .forEach(btn => {

        btn.addEventListener('click', () => {

          currentPage = Number(btn.dataset.page);

          loadReport();

        });

      });

  }

  // ============================================
  // تحريك الفترة السابقة والتالية
  // ============================================

  function movePeriod(direction) {

    if (currentPeriod === 'custom') {

      if (!currentStartDate || !currentEndDate) return;

      const startDay = new Date(
        currentStartDate.getFullYear(),
        currentStartDate.getMonth(),
        currentStartDate.getDate()
      );

      const endDay = new Date(
        currentEndDate.getFullYear(),
        currentEndDate.getMonth(),
        currentEndDate.getDate()
      );

      const days = Math.round(
        (endDay - startDay) / 86400000
      );

      const shiftDays = days + 1;

      currentStartDate.setDate(
        currentStartDate.getDate() + direction * shiftDays
      );

      currentEndDate.setDate(
        currentEndDate.getDate() + direction * shiftDays
      );

      if (fp) {
        fp.setDate(
          [currentStartDate, currentEndDate],
          false
        );
      }

    } else if (currentPeriod === 'today') {

      anchorDate.setDate(
        anchorDate.getDate() + direction
      );

    } else if (currentPeriod === 'week') {

      anchorDate.setDate(
        anchorDate.getDate() + (direction * 7)
      );

    } else if (currentPeriod === 'month') {

      anchorDate.setMonth(
        anchorDate.getMonth() + direction
      );

    } else if (currentPeriod === 'year') {

      anchorDate.setFullYear(
        anchorDate.getFullYear() + direction
      );

    }

    currentPage = 1;

    loadReport();
  }

  // ============================================
  // أزرار الفترات
  // ============================================

  document.querySelectorAll('.period-tab').forEach(tab => {

    tab.addEventListener('click', () => {

      document
        .querySelectorAll('.period-tab')
        .forEach(t => t.classList.remove('active'));

      tab.classList.add('active');

      currentPeriod = tab.dataset.period;

      currentPage = 1;

      if (currentPeriod === 'custom') {

        customDateRange.style.display = 'block';

        if (!fp && typeof flatpickr !== 'undefined') {
          initDatePicker();
        }

        if (fp) fp.open();

      } else {

        customDateRange.style.display = 'none';

        anchorDate = new Date();

        loadReport();

      }

    });

  });

  // ============================================
  // التقويم المخصص
  // ============================================

  function initDatePicker() {

    if (fp) fp.destroy();

    const lang = window.getCurrentLang
      ? window.getCurrentLang()
      : 'ar';

    const locale =
      (lang === 'ar' && flatpickr.l10ns.ar)
        ? flatpickr.l10ns.ar
        : 'default';

    fp = flatpickr(datePickerInput, {

      mode: 'range',

      dateFormat: 'Y-m-d',

      locale: locale,

      onChange: function(selectedDates) {

        if (selectedDates.length === 2) {

          currentPeriod = 'custom';

          currentPage = 1;

          currentStartDate = new Date(selectedDates[0]);

          currentStartDate.setHours(0, 0, 0, 0);

          currentEndDate = new Date(selectedDates[1]);

          currentEndDate.setHours(23, 59, 59, 999);

          loadReport();

        }

      }

    });

  }

  // ============================================
  // الطباعة
  // ============================================

  function printReport() {

    if (!currentStartDate || !currentEndDate) {

      alert(
        tr('reports_no_data', 'No data to print')
      );

      return;
    }

    const startIso = currentStartDate.toISOString();

    const endIso = currentEndDate.toISOString();

    const url =
      `/reports-profit-print.html?start=${encodeURIComponent(startIso)}&end=${encodeURIComponent(endIso)}&period=${encodeURIComponent(currentPeriod)}`;

    window.open(url, '_blank');
  }

  printBtn.addEventListener('click', printReport);

  // ============================================
  // تشغيل التقرير
  // ============================================

  if (typeof flatpickr !== 'undefined') {
    initDatePicker();
  }

  await loadReport();

});
