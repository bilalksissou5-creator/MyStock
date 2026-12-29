// ============================================
// الإشعارات
// ✅ دعم إشعارات الهاتف مع صور مخصصة (Banner)
// ✅ ربط الإشعارات بالعناصر عبر entity_type و entity_id
// ✅ إنشاء روابط التفاصيل تلقائياً
// ✅ [تصحيح] مستمع realtime لحدث UPDATE (تعليم كمقروء)
// ✅ [تصحيح] مستمع realtime لحدث DELETE (حذف)
// ✅ [تصحيح] استخدام getSession بدل getUser (أسرع، بدون API)
// ✅ [تصحيح] شرط UPDATE أكثر مرونة (يدعم is_read = null)
// ✅ [تصحيح] تحديث العدّاد عند عودة التبويب للنشاط
// ============================================

// ============================================
// إنشاء رابط تفاصيل الإشعار
// ============================================

function getNotificationDetailsLink(entityType, entityId, fallbackLink = null) {
  if (!entityType || !entityId) {
    return fallbackLink || null;
  }

  const id = encodeURIComponent(String(entityId));

  const routes = {
    products: `/products/detail.html?id=${id}`,
    product: `/products/detail.html?id=${id}`,

    suppliers: `/suppliers/detail.html?id=${id}`,
    supplier: `/suppliers/detail.html?id=${id}`,

    receipts: `/receipt.html?id=${id}`,
    receipt: `/receipt.html?id=${id}`,

    stock_movements: `/movements/list.html`,
    stock_movement: `/movements/list.html`
  };

  return routes[String(entityType).toLowerCase()] || fallbackLink || null;
}

// ============================================
// الحصول على عدد الإشعارات غير المقروءة
// ============================================

async function getUnreadCount() {
  const { data: { user } } = await db.auth.getUser();
  if (!user) return 0;

  const { count, error } = await db
    .from('notifications')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .eq('is_read', false);

  if (error) return 0;
  return count ?? 0;
}

// ============================================
// ✅ [تصحيح] الحصول على معرف المستخدم من الكاش المحلي (أسرع)
// ============================================

async function getCurrentUserIdFast() {
  try {
    const { data: { session } } = await db.auth.getSession();
    return session?.user?.id || null;
  } catch (_) {
    return null;
  }
}

// ============================================
// إنشاء إشعار لمستخدم واحد
// ============================================

async function createNotification({
  userId,
  orgId,
  title,
  message,
  type = 'info',
  link = null,
  userName = null,
  imageUrl = null,
  entityType = null,
  entityId = null,
}) {
  const detailsLink = getNotificationDetailsLink(
    entityType,
    entityId,
    link
  );

  const { error } = await db.from('notifications').insert({
    user_id: userId,
    organization_id: orgId,
    title,
    message,
    type,
    link: detailsLink,
    user_name: userName,
    image_url: imageUrl,
    entity_type: entityType,
    entity_id: entityId,
  });

  if (error) {
    console.error('Notification error:', error);
    return false;
  }

  return true;
}

// ============================================
// إرسال إشعار لجميع أعضاء المنظمة
// ============================================

async function notifyOrganization({
  orgId,
  title,
  message,
  type = 'info',
  link = null,
  userName = null,
  excludeUserId = null,
  imageUrl = null,
  entityType = null,
  entityId = null,
}) {
  const detailsLink = getNotificationDetailsLink(
    entityType,
    entityId,
    link
  );

  const { data: members, error } = await db
    .from('profiles')
    .select('id')
    .eq('organization_id', orgId);

  if (error || !members) {
    console.error('Failed to fetch members:', error);
    return false;
  }

  const notifications = members
    .filter(m => m.id !== excludeUserId)
    .map(m => ({
      user_id: m.id,
      organization_id: orgId,
      title,
      message,
      type,
      link: detailsLink,
      user_name: userName,
      image_url: imageUrl,
      entity_type: entityType,
      entity_id: entityId,
    }));

  if (notifications.length === 0) return true;

  const { error: insertError } = await db
    .from('notifications')
    .insert(notifications);

  if (insertError) {
    console.error('Bulk notification error:', insertError);
    return false;
  }

  return true;
}

// ============================================
// تسجيل نشاط وإشعار أعضاء المنظمة
// ============================================

async function logActivity({
  orgId = null,
  title,
  message,
  type = 'info',
  link = null,
  userName = null,
  excludeUserId = null,
  imageUrl = null,
  entityType = null,
  entityId = null,
}) {
  if (!orgId || !userName) {
    try {
      const { data: { user } } = await db.auth.getUser();

      if (user) {
        const { data: profile } = await db
          .from('profiles')
          .select('organization_id, full_name')
          .eq('id', user.id)
          .single();

        if (profile) {
          orgId = orgId || profile.organization_id;
          userName = userName || profile.full_name;
        }
      }
    } catch (err) {
      console.error('logActivity: failed to fetch profile', err);
    }
  }

  if (!orgId) return false;

  return await notifyOrganization({
    orgId,
    title,
    message,
    type,
    link,
    userName,
    excludeUserId,
    imageUrl,
    entityType,
    entityId,
  });
}

// ============================================
// تحديث عداد الإشعارات
// ============================================

async function updateNotifCounter() {
  const counter = document.getElementById('notif-count');
  if (!counter) return;

  if (window.__stopNotifPolling) {
    counter.classList.remove('has-count');
    return;
  }

  const count = await getUnreadCount();

  if (count > 0) {
    counter.textContent = count > 99 ? '99+' : count;
    counter.classList.add('has-count');
  } else {
    counter.classList.remove('has-count');
  }
}

// ============================================
// 🧠 محرك اختيار الصورة الذكي
// ============================================

function getSmartImage(notification) {
  const baseUrl = window.location.origin;

  if (notification.image_url) return notification.image_url;

  const link = (notification.link || '').toLowerCase();
  const type = (notification.type || '').toLowerCase();

  if (link.includes('/receipt') || link.includes('/out')) {
    return baseUrl + '/assets/img/receipt-banner.png';
  }

  if (link.includes('/invoice') || link.includes('/products/add')) {
    return baseUrl + '/assets/img/product-banner.png';
  }

  if (link.includes('/products')) {
    return baseUrl + '/assets/img/product-banner.png';
  }

  if (link.includes('/worker') || link.includes('/member')) {
    return baseUrl + '/assets/img/worker-banner.png';
  }

  if (link.includes('/bank-card') || link.includes('/subscription')) {
    return baseUrl + '/assets/img/payment-banner.png';
  }

  if (type === 'warning') {
    return baseUrl + '/assets/img/warning-banner.png';
  }

  return baseUrl + '/assets/img/icon-512.png';
}

// ============================================
// التحديث الفوري (Realtime) + إشعارات النظام
// ============================================

let notifRealtimeChannel = null;

function startNotifPolling() {
  if (window.__stopNotifPolling) {
    updateNotifCounter();
    return;
  }

  updateNotifCounter();

  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission();
  }

  if (notifRealtimeChannel) {
    db.removeChannel(notifRealtimeChannel);
    notifRealtimeChannel = null;
  }

  notifRealtimeChannel = db.channel('realtime-notifications-' + Date.now())

    // ============================================
    // ✅ INSERT — إشعار جديد
    // ============================================
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'notifications' },
      async (payload) => {
        updateNotifCounter();

        try {
          const { data: { user } } = await db.auth.getUser();

          if (user && payload.new && payload.new.user_id === user.id) {
            if (typeof window.playNotificationAlerts === 'function') {
              window.playNotificationAlerts();
            }

            if ('Notification' in window && Notification.permission === 'granted') {
              try {
                const reg = await navigator.serviceWorker.ready;
                const baseUrl = window.location.origin;

                const smartImage = getSmartImage(payload.new);

                const notificationLink = getNotificationDetailsLink(
                  payload.new.entity_type,
                  payload.new.entity_id,
                  payload.new.link
                );

                reg.showNotification(payload.new.title || 'إشعار جديد', {
                  body: payload.new.message || '',
                  icon: baseUrl + '/assets/img/icon-192.png',
                  image: smartImage,
                  badge: baseUrl + '/assets/img/badge.png',
                  vibrate: [200, 100, 200],
                  data: {
                    url: notificationLink || '/'
                  }
                });

              } catch (err) {
                console.warn('فشل إظهار إشعار النظام:', err);
              }
            }
          }
        } catch (err) {
          console.warn('Error checking notification user:', err);
        }
      }
    )

    // ============================================
    // ✅ [تصحيح] UPDATE — تعليم كمقروء (فردي أو جماعي)
    // ============================================
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'notifications' },
      async (payload) => {
        try {
          const userId = await getCurrentUserIdFast();

          if (
            userId &&
            payload.new &&
            payload.new.user_id === userId &&
            payload.new.is_read === true &&
            payload.old &&
            payload.old.is_read !== true
          ) {
            updateNotifCounter();
          }
        } catch (err) {
          console.warn('Realtime UPDATE error:', err);
        }
      }
    )

    // ============================================
    // ✅ [تصحيح] DELETE — حذف إشعار
    // ============================================
    .on(
      'postgres_changes',
      { event: 'DELETE', schema: 'public', table: 'notifications' },
      async (payload) => {
        try {
          const userId = await getCurrentUserIdFast();

          if (userId && payload.old && payload.old.user_id === userId) {
            updateNotifCounter();
          }
        } catch (err) {
          console.warn('Realtime DELETE error:', err);
        }
      }
    )

    .subscribe();
}

// ============================================
// ✅ [تصحيح] تحديث العدّاد عند عودة التبويب للنشاط
// ============================================
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !window.__stopNotifPolling) {
    updateNotifCounter();
  }
});