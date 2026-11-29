
/* ============================================
   طباعة تقرير الأرباح
   MyStock - Profit Report Print

   ✅ اسم المؤسسة في أعلى التقرير
   ✅ نوع الفترة والفترة المختارة
   ✅ تاريخ ووقت الطباعة
   ✅ استبعاد الإيصالات الملغاة
   ✅ الاعتماد على receipt_items.profit المحفوظ
   ✅ جلب جميع النتائج على دفعات
   ✅ حساب إجمالي الكمية والأرباح
   ✅ جدول المبيعات والأرباح
   ✅ التوقيع والختم
   ============================================ */

document.addEventListener('DOMContentLoaded', async () => {
  const container = document.getElementById('print-container');

  if (!container) return;

  // ============================================
  // الترجمة
  // ============================================

  const tr = (key, fallback) =>
    (window.t ? (window.t(key) || fallback) : (fallback || key));

  // ============================================
  // حماية النصوص
  // ============================================

  function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[char]);
  }

  // ============================================
  // قراءة الفترة من الرابط
  // ============================================

  const params = new URLSearchParams(window.location.search);

  const startParam = params.get('start');
  const endParam = params.get('end');
  const periodKey = params.get('period');

  if (!startParam || !endParam) {
    container.innerHTML = `
      <div class="no-data">
        ${tr('reports_no_data', 'No data to print')}
      </div>
    `;
    return;
  }

  const start = new Date(startParam);
  const end = new Date(endParam);

  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    container.innerHTML = `
      <div class="no-data">
        ${tr('reports_no_data', 'Invalid date range')}
      </div>
    `;
    return;
  }

  try {
    // ============================================
    // التحقق من تسجيل الدخول
    // ============================================

    const user = await requireAuth();

    if (!user) return;

    if (window.applyLanguage) {
      window.applyLanguage();
    }

    // ============================================
    // أسماء الفترات
    // ============================================

    const periodMap = {
      today: tr('reports_today', 'اليوم'),
      week: tr('reports_week', 'أسبوع'),
      month: tr('reports_month', 'شهر'),
      year: tr('reports_year', 'سنة'),
      custom: tr('reports_custom', 'مخصص')
    };

    const periodName = periodMap[periodKey] || '—';

    // ============================================
    // جلب المؤسسة المرتبطة بالمستخدم
    // ============================================

    const { data: profile, error: profileError } = await db
      .from('profiles')
      .select('organization_id')
      .eq('id', user.id)
      .single();

    if (profileError || !profile?.organization_id) {
      throw new Error('Organization not found');
    }

    const orgId = profile.organization_id;

    // ============================================
    // جلب معلومات المؤسسة
    // ============================================

    const { data: organization, error: orgError } = await db
      .from('organizations')
      .select('name, currency_symbol, show_currency')
      .eq('id', orgId)
      .single();

    if (orgError) throw orgError;

    const organizationName = organization?.name || '—';

    const currencySymbol = organization?.currency_symbol || 'DH';

    const showCurrency = organization?.show_currency !== false;

    function currencyHTML() {
      if (!showCurrency) return '';

      return `
        <span class="currency-symbol">
          ${escapeHTML(currencySymbol)}
        </span>
      `;
    }

    // ============================================
    // جلب جميع الإيصالات غير الملغاة
    // ============================================

    async function fetchAllReceipts() {
      const allReceipts = [];
      const pageSize = 500;

      let from = 0;

      while (true) {
        const to = from + pageSize - 1;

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
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to);

        if (error) throw error;

        const batch = data || [];

        allReceipts.push(...batch);

        if (batch.length < pageSize) break;

        from += pageSize;
      }

      return allReceipts;
    }

    const receipts = await fetchAllReceipts();

    // ============================================
    // جلب تفاصيل المنتجات لكل الإيصالات
    // ============================================

    async function fetchAllReceiptItems(receiptList) {
      const allItems = [];

      if (!receiptList.length) return allItems;

      const receiptIds = receiptList.map(receipt => receipt.id);

      const receiptMap = new Map(
        receiptList.map(receipt => [receipt.id, receipt])
      );

      const idBatchSize = 100;
      const pageSize = 1000;

      for (
        let i = 0;
        i < receiptIds.length;
        i += idBatchSize
      ) {
        const ids = receiptIds.slice(i, i + idBatchSize);

        let from = 0;

        while (true) {
          const to = from + pageSize - 1;

          const { data, error } = await db
            .from('receipt_items')
            .select(`
              id,
              receipt_id,
              product_name,
              qty,
              price,
              cost_price,
              profit,
              created_at
            `)
            .in('receipt_id', ids)
            .order('created_at', { ascending: true })
            .order('id', { ascending: true })
            .range(from, to);

          if (error) throw error;

          const batch = data || [];

          batch.forEach(item => {
            const receipt = receiptMap.get(item.receipt_id);

            if (!receipt) return;

            allItems.push({
              ...item,
              receipt_number: receipt.receipt_number,
              receipt_created_at: receipt.created_at
            });
          });

          if (batch.length < pageSize) break;

          from += pageSize;
        }
      }

      // ترتيب التفاصيل حسب تاريخ الإيصال ثم تاريخ السطر

      allItems.sort((a, b) => {
        const receiptDate =
          new Date(a.receipt_created_at).getTime() -
          new Date(b.receipt_created_at).getTime();

        if (receiptDate !== 0) return receiptDate;

        return (
          new Date(a.created_at || 0).getTime() -
          new Date(b.created_at || 0).getTime()
        );
      });

      return allItems;
    }

    const items = await fetchAllReceiptItems(receipts);

    // ============================================
    // حساب الإجماليات
    // ============================================

    let totalQty = 0;
    let totalProfit = 0;

    items.forEach(item => {
      totalQty += Number(item.qty || 0);

      // الربح المحفوظ هو المصدر المعتمد
      totalProfit += Number(item.profit || 0);
    });

    // ============================================
    // تنسيق التاريخ والوقت والأرقام
    // ============================================

    function formatDate(date) {
      return date.toLocaleDateString('fr-FR');
    }

    function formatTime(date) {
      return date.toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit'
      });
    }

    function formatNumber(number) {
      return Number(number || 0).toLocaleString('fr-FR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      });
    }

    function formatQuantity(number) {
      return Number(number || 0).toLocaleString('fr-FR', {
        maximumFractionDigits: 2
      });
    }

    // ============================================
    // تاريخ ووقت الطباعة
    // ============================================

    const printDate = new Date();

    // ============================================
    // بناء صفوف الجدول
    // ============================================

    const rows = items.map(item => {
      const date = new Date(item.receipt_created_at);

      const qty = Number(item.qty || 0);
      const sellingPrice = Number(item.price || 0);
      const costPrice = Number(item.cost_price || 0);

      // لا نعيد حساب الربح من الأسعار
      const profit = Number(item.profit || 0);

      return `
        <tr>
          <td>
            ${formatTime(date)}
          </td>

          <td>
            ${formatDate(date)}
          </td>

          <td>
            ${escapeHTML(item.receipt_number || '—')}
          </td>

          <td class="product-name">
            ${escapeHTML(item.product_name || '—')}
          </td>

          <td>
            ${formatQuantity(qty)}
          </td>

          <td>
            ${formatNumber(sellingPrice)}
            ${currencyHTML()}
          </td>

          <td>
            ${formatNumber(costPrice)}
            ${currencyHTML()}
          </td>

          <td class="profit-cell">
            ${formatNumber(profit)}
            ${currencyHTML()}
          </td>
        </tr>
      `;
    }).join('');

    // ============================================
    // عرض التقرير
    // ============================================

    container.innerHTML = `

      <!-- رأس التقرير -->

      <div class="print-header">

        <h1>${escapeHTML(organizationName)}</h1>

        <h2>
          ${tr(
            'reports_profit_title',
            'Profit Report'
          )}
        </h2>

        <div class="print-meta">

          <span>
            <strong>
              ${tr('reports_period_type', 'نوع الفترة')}:
            </strong>

            ${escapeHTML(periodName)}
          </span>

          <span>
            <strong>
              ${tr('reports_date_range', 'الفترة المختارة')}:
            </strong>

            ${formatDate(start)} — ${formatDate(end)}
          </span>

          <span>
            <strong>
              ${tr('reports_print_date', 'Print Date')}:
            </strong>

            ${formatDate(printDate)}
            ${formatTime(printDate)}
          </span>

        </div>

      </div>

      <!-- ملخص التقرير -->

      <div class="summary-row">

        <div class="summary-box">

          <div class="summary-title">
            ${tr(
              'reports_total_qty',
              'Total Quantity'
            )}
          </div>

          <div class="summary-val">
            ${formatQuantity(totalQty)}
          </div>

        </div>

        <div class="summary-box">

          <div class="summary-title">
            ${tr(
              'reports_profit_amount',
              'Total Profit'
            )}
          </div>

          <div class="summary-val" dir="ltr">

            ${formatNumber(totalProfit)}

            ${currencyHTML()}

          </div>

        </div>

      </div>

      <!-- جدول الأرباح -->

      <table class="report-table">

        <thead>
          <tr>

            <th>
              ${tr('reports_time', 'الوقت')}
            </th>

            <th>
              ${tr('reports_date_only', 'التاريخ')}
            </th>

            <th>
              ${tr(
                'reports_receipt_number',
                'رقم الإيصال'
              )}
            </th>

            <th>
              ${tr('reports_product', 'المنتج')}
            </th>

            <th>
              ${tr('reports_qty', 'الكمية')}
            </th>

            <th>
              ${tr('reports_sell_price', 'سعر البيع')}
            </th>

            <th>
              ${tr(
                'reports_cost_price',
                'سعر الشراء'
              )}
            </th>

            <th>
              ${tr(
                'reports_profit_amount',
                'الربح'
              )}
            </th>

          </tr>
        </thead>

        <tbody>
          ${
            rows ||
            `
              <tr>
                <td colspan="8" class="no-data">
                  ${tr(
                    'reports_no_data',
                    'No data for this period'
                  )}
                </td>
              </tr>
            `
          }
        </tbody>

        <tfoot>
          <tr>

            <td colspan="4">
              ${tr(
                'reports_grand_total',
                'المجموع الكلي'
              )}
            </td>

            <td>
              ${formatQuantity(totalQty)}
            </td>

            <td></td>

            <td></td>

            <td class="profit-cell">
              ${formatNumber(totalProfit)}
              ${currencyHTML()}
            </td>

          </tr>
        </tfoot>

      </table>

      <!-- التوقيع والختم -->

      <table class="sig-table">

        <tr>

          <td>
            <div class="sig-line">
              <p>
                ${tr(
                  'reports_manager_sig',
                  'توقيع المسؤول'
                )}
              </p>
            </div>
          </td>

          <td>
            <div class="stamp-circle">
              <p>
                ${tr(
                  'reports_org_stamp',
                  'ختم المؤسسة'
                )}
              </p>
            </div>
          </td>

        </tr>

      </table>

      <!-- زر الطباعة -->

      <div class="no-print" style="text-align:center; margin-top:20px;">

        <button
          type="button"
          onclick="window.print()"
          style="
            border:none;
            background:#000;
            color:#fff;
            padding:10px 25px;
            cursor:pointer;
            border-radius:4px;
            font-size:14px;
          "
        >
          <i class="fas fa-print"></i>

          ${tr('reports_print', 'Print')}

        </button>

      </div>
    `;

    // ============================================
    // عنوان الصفحة
    // ============================================

    document.title = tr(
      'reports_profit_title',
      'Profit Report'
    );

  } catch (err) {

    console.error('Reports Profit Print Error:', err);

    container.innerHTML = `
      <div class="no-data">

        ${tr(
          'reports_error_loading',
          'Error loading report'
        )}

        <br>

        ${escapeHTML(err.message)}

      </div>
    `;
  }
});
