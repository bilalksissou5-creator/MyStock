// ============================================
// صفحة الإشعارات
// ✅ تحديد متعدد
// ✅ تأثير التمرير
// ✅ الضغط المطول لتفعيل التحديد
// ✅ تعليم الإشعار كمقروء عند فتحه
// ✅ فتح صفحة تفاصيل العنصر عبر الرابط المحفوظ
// ✅ تحديث عدّاد الإشعارات (badge) فورًا
// ✅ التعامل مع bfcache عند الرجوع
// ============================================

document.addEventListener('DOMContentLoaded', async () => {
  const user = await requireAuth();
  if (!user) return;

  window.__stopNotifPolling = true;

  // ✅ أوقف polling في النافذة الأم أيضًا (نفس الأصل)
  try {
    if (window.parent && window.parent !== window) {
      window.parent.__stopNotifPolling = true;
    }
  } catch (_) {}

  renderLayout('notifications.html');
  if (window.applyLanguage) window.applyLanguage();

  const tr = (key) => (window.t ? window.t(key) : key);
  document.title = tr('ntf_title_full');

  const main = document.getElementById('main-content');

  const currentLang = window.getCurrentLang
    ? window.getCurrentLang()
    : (localStorage.getItem('app_lang') || 'ar');

  const isRTL = currentLang === 'ar';

  main.innerHTML = `
    <div class="notifications-header">
      <h1>${tr('ntf_title')}</h1>
    </div>

    <div class="notifications-selection-header" id="selection-header">
      <button type="button" id="cancel-selection-btn" class="selection-pill-btn">
        ${tr('ntf_cancel')}
      </button>

      <div class="selection-center-text" id="selection-center-text">
        ${(tr('ntf_selected') || 'Selected: {n}').replace('{n}', 0)}
      </div>

      <button type="button" id="select-all-btn" class="selection-pill-btn right-pill">
        <span class="pill-count" id="pill-count">0</span>
        <span class="selection-all-circle" id="select-all-circle">
          <i class="fas fa-check"></i>
        </span>
      </button>
    </div>

    <div id="notifications-list" class="notifications-list">
      <p style="text-align:center; color:#737373;">${tr('loading')}</p>
    </div>

    <div class="notifications-action-bar" id="notif-action-bar">
      <button type="button" id="mark-read-btn" class="action-bar-btn">
        <i class="fas fa-check-double"></i>
        <span>${tr('ntf_mark_read')}</span>
      </button>

      <button type="button" id="delete-selected-btn" class="action-bar-btn danger">
        <i class="fas fa-trash"></i>
        <span>${tr('ntf_delete')}</span>
      </button>

      <button type="button" id="cancel-selection-btn-bar" class="action-bar-btn">
        <i class="fas fa-xmark"></i>
        <span>${tr('ntf_cancel')}</span>
      </button>
    </div>
  `;

  // ============================================
  // محاذاة عنوان الصفحة
  // ============================================

  const notificationsHeader = main.querySelector('.notifications-header');

  if (notificationsHeader) {
    notificationsHeader.style.direction = isRTL ? 'rtl' : 'ltr';
    notificationsHeader.style.textAlign = isRTL ? 'right' : 'left';

    const headerTitle = notificationsHeader.querySelector('h1');

    if (headerTitle) {
      headerTitle.style.textAlign = isRTL ? 'right' : 'left';
      headerTitle.style.direction = isRTL ? 'rtl' : 'ltr';
    }
  }

  let currentNotifications = [];
  let selectionMode = false;

  const selectedIds = new Set();

  // ============================================
  // عناصر DOM
  // ============================================

  const selectionHeader = document.getElementById('selection-header');
  const centerText = document.getElementById('selection-center-text');
  const pillCount = document.getElementById('pill-count');
  const selectAllCircle = document.getElementById('select-all-circle');
  const selectAllBtn = document.getElementById('select-all-btn');
  const cancelBtn = document.getElementById('cancel-selection-btn');
  const cancelBtnBar = document.getElementById('cancel-selection-btn-bar');
  const deleteBtn = document.getElementById('delete-selected-btn');
  const markReadBtn = document.getElementById('mark-read-btn');

  const scrollContainer = document.querySelector('.main');

  // ============================================
  // ✅ تحديث عدّاد الإشعارات في الواجهة
  // ============================================
  async function refreshNotificationBadge() {
    // 1) إن كانت هناك دالة عامة في layout/global.js
    if (typeof window.updateNotificationBadge === 'function') {
      try {
        await window.updateNotificationBadge();
      } catch (e) {
        console.warn('updateNotificationBadge failed:', e);
      }
    }

    // 2) احسب العدد من قاعدة البيانات (المصدر الحقيقي)
    try {
      const { count, error } = await db
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .eq('is_read', false);

      if (error) {
        console.error('Badge count error:', error);
        return;
      }

      // ✅ حدّث أي عنصر badge موجود في الصفحة (بما في ذلك #notif-count)
      const selectors = [
        '#notif-count',          // ✅ badge في layout.js
        '.notif-count',          // ✅ احتياطي
        '#ntf-badge',
        '.notif-badge',
        '.notifications-badge',
        '.notification-badge',
        '[data-notif-badge]',
        '[data-notifications-badge]'
      ];

      const badges = document.querySelectorAll(selectors.join(','));

      badges.forEach(badge => {
        badge.textContent = count;
        badge.style.display = count > 0 ? '' : 'none';
      });

      // 3) أطلق حدثًا عامًا ليستمع له أي مكوّن آخر (مثل الـ navbar)
      window.dispatchEvent(new CustomEvent('notifications:count-changed', {
        detail: { count }
      }));

    } catch (e) {
      console.error('refreshNotificationBadge failed:', e);
    }
  }

  await markAllAsSeen();
  await loadNotifications();

  // ============================================
  // ✅ التعامل مع الرجوع من bfcache
  // ============================================
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      loadNotifications();
      refreshNotificationBadge();
    }
  });

  // ============================================
  // تأثير التمرير
  // ============================================

  if (scrollContainer) {
    scrollContainer.addEventListener('scroll', () => {
      if (scrollContainer.scrollTop > 20) {
        selectionHeader.classList.add('is-scrolled');
      } else {
        selectionHeader.classList.remove('is-scrolled');
      }
    });
  }

  // ============================================
  // تحديث واجهة التحديد
  // ============================================

  function updateSelectionUI() {
    const count = selectedIds.size;

    const template = tr('ntf_selected') || 'Selected: {n}';

    centerText.textContent = template.replace('{n}', count);
    pillCount.textContent = count;

    if (count === currentNotifications.length && count > 0) {
      selectAllCircle.classList.add('active');
    } else {
      selectAllCircle.classList.remove('active');
    }
  }

  // ============================================
  // الدخول إلى وضع التحديد
  // ============================================

  function enterSelectionMode(initialId = null) {
    selectionMode = true;

    document.body.classList.add('notif-selection-mode');

    if (scrollContainer) {
      scrollContainer.scrollTop = 0;
      selectionHeader.classList.remove('is-scrolled');
    }

    if (initialId) {
      selectedIds.add(initialId);

      const el = document.querySelector(
        `.notification-item[data-id="${initialId}"]`
      );

      if (el) el.classList.add('selected');
    }

    updateSelectionUI();

    if (navigator.vibrate) navigator.vibrate(30);
  }

  // ============================================
  // الخروج من وضع التحديد
  // ============================================

  function exitSelectionMode() {
    selectionMode = false;

    selectedIds.clear();

    document.body.classList.remove('notif-selection-mode');

    document.querySelectorAll('.notification-item.selected').forEach(el => {
      el.classList.remove('selected');
    });
  }

  // ============================================
  // تحديد / إلغاء تحديد إشعار
  // ============================================

  function toggleSelection(id, item) {
    if (selectedIds.has(id)) {
      selectedIds.delete(id);
      item.classList.remove('selected');
    } else {
      selectedIds.add(id);
      item.classList.add('selected');
    }

    if (selectedIds.size === 0) {
      exitSelectionMode();
    } else {
      updateSelectionUI();
    }
  }

  // ============================================
  // تحديد الكل
  // ============================================

  selectAllBtn.addEventListener('click', () => {
    if (selectedIds.size === currentNotifications.length) {
      selectedIds.clear();

      document.querySelectorAll('.notification-item.selected').forEach(el => {
        el.classList.remove('selected');
      });

      updateSelectionUI();
    } else {
      currentNotifications.forEach(n => selectedIds.add(n.id));

      document.querySelectorAll('.notification-item').forEach(el => {
        el.classList.add('selected');
      });

      updateSelectionUI();
    }
  });

  cancelBtn.addEventListener('click', exitSelectionMode);
  cancelBtnBar.addEventListener('click', exitSelectionMode);

  // ============================================
  // حذف الإشعارات المحددة
  // ============================================

  deleteBtn.addEventListener('click', async () => {
    const count = selectedIds.size;

    if (count === 0) return;

    const msg = (
      tr('ntf_confirm_delete') || 'Delete {n} notifications?'
    ).replace('{n}', count);

    if (!confirm(msg)) return;

    deleteBtn.disabled = true;

    try {
      const idsToRemove = Array.from(selectedIds);

      const { error } = await db
        .from('notifications')
        .delete()
        .in('id', idsToRemove)
        .eq('user_id', user.id);

      if (error) throw error;

      currentNotifications = currentNotifications.filter(
        n => !selectedIds.has(n.id)
      );

      idsToRemove.forEach(id => {
        const el = document.querySelector(
          `.notification-item[data-id="${id}"]`
        );

        if (el) el.remove();
      });

      exitSelectionMode();

      // ✅ حدّث العدّاد بعد الحذف
      await refreshNotificationBadge();

      if (currentNotifications.length === 0) {
        document.getElementById('notifications-list').innerHTML = `
          <div class="notifications-empty">
            <i class="fas fa-bell-slash"></i>
            <p>${tr('ntf_empty')}</p>
          </div>
        `;
      }

    } catch (err) {
      alert((tr('prod_detail_err') || 'Error: ') + err.message);
    } finally {
      deleteBtn.disabled = false;
    }
  });

  // ============================================
  // تعليم الإشعارات المحددة كمقروءة
  // ============================================

  markReadBtn.addEventListener('click', async () => {
    const count = selectedIds.size;

    if (count === 0) return;

    markReadBtn.disabled = true;

    try {
      const idsToUpdate = Array.from(selectedIds);

      const { error } = await db
        .from('notifications')
        .update({
          is_read: true,
          seen: true
        })
        .in('id', idsToUpdate)
        .eq('user_id', user.id);

      if (error) throw error;

      selectedIds.forEach(id => {
        const el = document.querySelector(
          `.notification-item[data-id="${id}"]`
        );

        if (el) el.classList.add('read', 'seen');
      });

      currentNotifications = currentNotifications.map(n => {
        if (selectedIds.has(n.id)) {
          return {
            ...n,
            is_read: true,
            seen: true
          };
        }

        return n;
      });

      exitSelectionMode();

      // ✅ حدّث العدّاد بعد التعليم الجماعي
      await refreshNotificationBadge();

    } catch (err) {
      alert((tr('prod_detail_err') || 'Error: ') + err.message);
    } finally {
      markReadBtn.disabled = false;
    }
  });

  // ============================================
  // الضغط المطول
  // ============================================

  function attachLongPress(item, id) {
    let timer = null;
    let startX = 0;
    let startY = 0;
    let moved = false;
    let longPressTriggered = false;

    const start = (e) => {
      if (selectionMode) return;

      const point = e.touches ? e.touches[0] : e;

      startX = point.clientX;
      startY = point.clientY;

      moved = false;
      longPressTriggered = false;

      timer = setTimeout(() => {
        if (!moved && !selectionMode) {
          longPressTriggered = true;
          enterSelectionMode(id);
        }
      }, 600);
    };

    const cancel = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const move = (e) => {
      if (!timer) return;

      const point = e.touches ? e.touches[0] : e;

      if (
        Math.abs(point.clientX - startX) > 10 ||
        Math.abs(point.clientY - startY) > 10
      ) {
        moved = true;
        cancel();
      }
    };

    item.addEventListener('touchstart', start, { passive: true });
    item.addEventListener('touchmove', move, { passive: true });
    item.addEventListener('touchend', cancel);
    item.addEventListener('touchcancel', cancel);

    item.addEventListener('mousedown', (e) => {
      if (e.button === 0) start(e);
    });

    item.addEventListener('mousemove', move);
    item.addEventListener('mouseup', cancel);
    item.addEventListener('mouseleave', cancel);

    item._longPressCheck = () => {
      const result = longPressTriggered;
      longPressTriggered = false;
      return result;
    };
  }

  // ============================================
  // تحميل الإشعارات
  // ============================================

  async function loadNotifications() {
    const lang = window.getCurrentLang
      ? window.getCurrentLang()
      : 'ar';

    const localeMap = {
      ar: 'ar-MA',
      fr: 'fr-FR',
      en: 'en-US'
    };

    const locale = localeMap[lang] || 'en-US';

    const {
      data: { user: authUser }
    } = await db.auth.getUser();

    const container = document.getElementById('notifications-list');

    if (!authUser) {
      container.innerHTML = `
        <div class="alert alert-error">
          ${tr('prod_detail_err')}
        </div>
      `;
      return;
    }

    const { data, error } = await db
      .from('notifications')
      .select('*')
      .eq('user_id', authUser.id)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      container.innerHTML = `
        <div class="alert alert-error">
          ${tr('prod_detail_err')} ${error.message}
        </div>
      `;
      return;
    }

    currentNotifications = data || [];

    if (!currentNotifications.length) {
      container.innerHTML = `
        <div class="notifications-empty">
          <i class="fas fa-bell-slash"></i>
          <p>${tr('ntf_empty')}</p>
        </div>
      `;
      return;
    }

    container.innerHTML = currentNotifications.map(n => {
      const icons = {
        info: 'fa-circle-info',
        success: 'fa-circle-check',
        warning: 'fa-triangle-exclamation',
        danger: 'fa-circle-exclamation'
      };

      const icon = icons[n.type] || icons.info;

      const time = formatTime(n.created_at, tr, locale);

      const seenClass = n.seen ? 'seen' : '';
      const readClass = n.is_read ? 'read' : '';

      return `
        <div
          class="notification-item ${seenClass} ${readClass}"
          data-id="${n.id}"
          ${n.link ? 'data-has-link="true"' : ''}
        >
          <div class="notification-icon ${n.type || 'info'}">
            <i class="fas ${icon}"></i>
          </div>

          <div class="notification-content">
            <div class="notification-title">
              ${escapeNotificationText(n.title || '')}
              ${
                n.user_name
                  ? `<span class="notification-user">• ${escapeNotificationText(n.user_name)}</span>`
                  : ''
              }
            </div>

            ${
              n.message
                ? `<div class="notification-message">${escapeNotificationText(n.message)}</div>`
                : ''
            }

            <div class="notification-time">${time}</div>
          </div>

          <div class="notification-checks">
            <i class="fas fa-check"></i>
            <i class="fas fa-check"></i>
          </div>

          <div class="notif-select-circle">
            <i class="fas fa-check"></i>
          </div>
        </div>
      `;
    }).join('');

    container.querySelectorAll('.notification-item').forEach(item => {
      const id = item.dataset.id;

      attachLongPress(item, id);

      item.addEventListener('click', (e) => {
        if (item._longPressCheck()) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }

        if (selectionMode) {
          e.preventDefault();
          e.stopPropagation();

          toggleSelection(id, item);
        } else {
          handleItemClick(id);
        }
      });
    });
  }

  // ============================================
  // التحقق من رابط الإشعار
  // ============================================

  function getSafeNotificationLink(link) {
    if (!link || typeof link !== 'string') return null;

    try {
      const url = new URL(link, window.location.origin);

      // السماح فقط بالروابط الداخلية لنفس الموقع
      if (url.origin !== window.location.origin) {
        return null;
      }

      return url.pathname + url.search + url.hash;

    } catch (error) {
      console.error('Invalid notification link:', error);
      return null;
    }
  }

  // ============================================
  // فتح الإشعار وصفحة تفاصيل العنصر
  // ============================================

  async function handleItemClick(id) {
    try {
      const { data, error } = await db
        .from('notifications')
        .select('link, is_read')
        .eq('id', id)
        .eq('user_id', user.id)
        .single();

      if (error) throw error;

      if (!data) return;

      // تعليم الإشعار كمقروء
      if (!data.is_read) {
        const { error: updateError } = await db
          .from('notifications')
          .update({
            is_read: true,
            seen: true
          })
          .eq('id', id)
          .eq('user_id', user.id);

        if (updateError) throw updateError;

        const item = document.querySelector(
          `.notification-item[data-id="${id}"]`
        );

        if (item) {
          item.classList.add('read', 'seen');
        }

        currentNotifications = currentNotifications.map(n => {
          if (n.id === id) {
            return {
              ...n,
              is_read: true,
              seen: true
            };
          }

          return n;
        });

        // ✅ حدّث العدّاد فورًا قبل التنقل
        await refreshNotificationBadge();
      }

      // استخراج الرابط الآمن
      const safeLink = getSafeNotificationLink(data.link);

      // فتح صفحة التفاصيل
      if (safeLink) {
        setTimeout(() => {
          window.location.href = safeLink;
        }, 250);
      }

    } catch (err) {
      console.error('Notification click error:', err);

      alert(
        (tr('prod_detail_err') || 'Error: ') +
        (err.message || '')
      );
    }
  }
});

// ============================================
// تحديث حالة مشاهدة الإشعارات
// ============================================

async function markAllAsSeen() {
  const {
    data: { user }
  } = await db.auth.getUser();

  if (!user) return;

  await db
    .from('notifications')
    .update({ seen: true })
    .eq('user_id', user.id)
    .eq('seen', false);
}

// ============================================
// حماية النصوص المعروضة داخل HTML
// ============================================

function escapeNotificationText(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// ============================================
// تنسيق وقت الإشعار
// ============================================

function formatTime(iso, tr, locale) {
  const date = new Date(iso);
  const now = new Date();

  const diff = Math.floor((now - date) / 1000);

  if (diff < 60) {
    return tr('ntf_now');
  }

  if (diff < 3600) {
    return `${tr('ntf_min_ago')} ${Math.floor(diff / 60)} ${tr('ntf_min')}`;
  }

  if (diff < 86400) {
    return `${tr('ntf_hour_ago')} ${Math.floor(diff / 3600)} ${tr('ntf_hour')}`;
  }

  if (diff < 604800) {
    return `${tr('ntf_day_ago')} ${Math.floor(diff / 86400)} ${tr('ntf_day')}`;
  }

  return date.toLocaleDateString(locale);
}