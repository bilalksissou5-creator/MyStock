
 // ============================================
 // صفحة الإيصال (نمط سوبر ماركت)
 // ✅ دعم كامل للترجمة
 // ✅ إلغاء الإيصال بحذف منطقي
 // ✅ إرجاع الكمية إلى المنتجات الأصلية
 // ✅ الاحتفاظ بالإيصال وعناصره وحركات المخزون
 // ✅ عملية الإلغاء ذرية عبر Supabase RPC
 // ✅ ربط إشعار إلغاء الإيصال بنظام الإشعارات المركزي
 // ============================================

let currentReceipt = null;

document.addEventListener('DOMContentLoaded', async () => {
  const user = await requireAuth();
  if (!user) return;

  if (window.applyLanguage) window.applyLanguage();
  const tr = (key) => (window.t ? window.t(key) : key);

  document.title = tr('rcpt_title_full');

  const params = new URLSearchParams(window.location.search);
  const receiptId = params.get('id');

  if (!receiptId) {
    document.getElementById('receipt-content').innerHTML = `
      <div class="alert alert-error">${tr('rcpt_no_id')}</div>
    `;
    return;
  }

  // جلب الإيصال بشرط ألا يكون ملغى
  const { data: receipt, error } = await db
    .from('receipts')
    .select('*')
    .eq('id', receiptId)
    .is('deleted_at', null)
    .single();

  if (error || !receipt) {
    document.getElementById('receipt-content').innerHTML = `
      <div class="alert alert-error">${tr('rcpt_not_found')}</div>
    `;
    return;
  }

  // الاحتفاظ ببيانات الإيصال لاستخدامها عند الإلغاء
  currentReceipt = receipt;

  // جلب بيانات المنظمة
  const { data: org } = await db
    .from('organizations')
    .select('name, logo_url, logo_shape, show_org_name, currency_code, currency_symbol, show_currency')
    .eq('id', receipt.organization_id)
    .single();

  // جلب عناصر الإيصال
  const { data: items, error: itemsError } = await db
    .from('receipt_items')
    .select('*')
    .eq('receipt_id', receiptId)
    .order('created_at', { ascending: true });

  if (itemsError) {
    console.error('Receipt items error:', itemsError);

    document.getElementById('receipt-content').innerHTML = `
      <div class="alert alert-error">${tr('prod_detail_err')}</div>
    `;
    return;
  }

  receipt.organizations = org;

  renderReceipt({
    receipt,
    items: items ?? [],
  });
});

// ============================================
// عرض الإيصال
// ============================================
function renderReceipt({ receipt, items }) {
  const tr = (key) => (window.t ? window.t(key) : key);
  const lang = window.getCurrentLang ? window.getCurrentLang() : 'ar';

  const localeMap = {
    ar: 'ar-MA',
    fr: 'fr-FR',
    en: 'en-US'
  };

  const locale = localeMap[lang] || 'en-US';

  const container = document.getElementById('receipt-content');
  const org = receipt.organizations;

  const totalValue = Number(receipt.total_value ?? 0);

  const date = new Date(receipt.created_at);
  const dateStr = date.toLocaleDateString(locale);
  const timeStr = date.toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit'
  });

  const logoShape = org?.logo_shape || 'circle';
  const showOrgName = org?.show_org_name !== false;

  const currencySymbol = org?.currency_symbol || '';
  const showCurrency = org?.show_currency !== false;

  const fmtCurrency = (v) =>
    CurrencyUtils.formatCurrency(v, currencySymbol, showCurrency);

  container.innerHTML = `
    <div class="rc-logo-wrap">
      <div class="rc-logo shape-${logoShape}">
        ${
          org?.logo_url
            ? `<img src="${org.logo_url}" alt="logo">`
            : `<div class="rc-logo-placeholder"><i class="fas fa-boxes-stacked"></i></div>`
        }
      </div>
    </div>

    ${showOrgName ? `
      <div class="rc-org-name">${org?.name ?? 'MyStock'}</div>
    ` : ''}

    <div class="rc-divider"></div>

    <div class="rc-receipt-num">
      ${tr('rcpt_number')}
      <strong>${receipt.receipt_number}</strong>
    </div>

    <div class="rc-divider-dashed"></div>

    <div class="rc-table">
      ${
        items.length === 0
          ? `
            <div class="rc-empty">${tr('rcpt_no_items')}</div>
          `
          : items.map(item => `
            <div class="rc-line">
              <span class="rc-name">${item.product_name}</span>
              <span class="rc-qty">${item.qty}</span>
              <span class="rc-price">${fmtCurrency(item.price)}</span>
              <span class="rc-total">${fmtCurrency(item.total)}</span>
            </div>
          `).join('')
      }
    </div>

    <div class="rc-divider"></div>

    <div class="rc-total-row">
      ${tr('rcpt_total')}
      <strong>${fmtCurrency(totalValue)}</strong>
    </div>

    <div class="rc-divider"></div>

    <div class="rc-date">
      ${tr('rcpt_date')} ${dateStr}
    </div>

    <div class="rc-time">
      ${tr('rcpt_time')} ${timeStr}
    </div>

    <div class="rc-divider-dashed"></div>

    <div class="rc-thanks">${tr('rcpt_thanks')}</div>

    <div class="rc-actions no-print">
      <button class="btn-primary" onclick="window.print()">
        <i class="fas fa-print"></i>
        <span>${tr('rcpt_print')}</span>
      </button>

      <!-- زر إلغاء الإيصال -->
      <button
        type="button"
        id="btn-cancel-receipt"
        class="btn-secondary"
        style="background:#fee2e2; color:#dc2626; border-color:#fca5a5; width:100%; justify-content:center; margin-top:10px;"
        onclick="cancelReceipt('${receipt.id}')"
      >
        <i class="fas fa-trash-alt"></i>
        <span>${tr('rcpt_cancel')}</span>
      </button>
    </div>
  `;
}

// ============================================
// إلغاء الإيصال (حذف منطقي)
// ============================================
// لا نحذف الإيصال أو عناصره أو حركات المخزون.
// لا نعدل المنتجات من JavaScript.
// دالة قاعدة البيانات تتولى العملية كاملة.
// ============================================
async function cancelReceipt(receiptId) {
  const tr = (key) => (window.t ? window.t(key) : key);

  if (!confirm(tr('rcpt_cancel_confirm'))) {
    return;
  }

  const btn = document.getElementById('btn-cancel-receipt');

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `
      <i class="fas fa-spinner fa-spin"></i>
      <span>${tr('loading')}</span>
    `;
  }

  try {
    // تنفيذ الإلغاء الذري عبر قاعدة البيانات
    const { error } = await db.rpc('delete_receipt', {
      p_receipt_id: receiptId
    });

    if (error) {
      throw error;
    }

    // ========================================
    // إنشاء إشعار حذف الإيصال
    // ========================================
    // الإشعار مرتبط بمعرف الإيصال ونوعه
    // حتى تتمكن عملية الاستعادة من تحديده.
    // ========================================
    try {
      if (
        typeof notifyOrganization === 'function' &&
        currentReceipt?.organization_id
      ) {
        const { data: profile, error: profileError } = await db
          .from('profiles')
          .select('organization_id, full_name')
          .eq('id', (await db.auth.getUser()).data.user.id)
          .single();

        if (profileError) {
          console.error('Receipt notification profile error:', profileError);
        }

        await notifyOrganization({
          orgId: currentReceipt.organization_id,
          title: tr('rcpt_cancel'),
          message: `${profile?.full_name || tr('prod_detail_user')} ${tr('rcpt_cancelled')} "${currentReceipt.receipt_number}"`,
          type: 'danger',
          link: '/movements/list.html',
          userName: profile?.full_name || null,
          entityType: 'receipt',
          entityId: receiptId,
        });
      }
    } catch (notificationError) {
      // لا نلغي نجاح الإيصال إذا فشل إرسال الإشعار
      console.error('Receipt notification error:', notificationError);
    }

    // نجاح الإلغاء
    alert(tr('rcpt_cancelled'));

    // العودة إلى قائمة الحركات
    window.location.href = '/movements/list.html';

  } catch (err) {
    console.error('Cancel receipt error:', err);

    alert(
      tr('prod_detail_err') +
      ' ' +
      (err.message || '')
    );

    if (btn) {
      btn.disabled = false;
      btn.innerHTML = `
        <i class="fas fa-trash-alt"></i>
        <span>${tr('rcpt_cancel')}</span>
      `;
    }
  }
}

// ============================================
// إتاحة الدالة لزر HTML
// ============================================
window.cancelReceipt = cancelReceipt;
