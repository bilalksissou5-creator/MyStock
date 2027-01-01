// ============================================
// صفحة إعدادات الإشعارات (كود كامل ومترجم)
// ✅ المفتاح الرئيسي للإشعارات
// ✅ إعداد الصوت والاهتزاز
// ✅ اختبار أصوات الإشعارات
// ✅ صوت ماسح الباركود بمفتاح مستقل
// ✅ نفس صوت ماسح الباركود الأصلي
// ✅ نفس مستوى الصوت والتردد والمدة
// ============================================

document.addEventListener('DOMContentLoaded', async () => {
  const user = await requireAuth();
  if (!user) return;

  renderLayout('settings.html');

  if (window.applyLanguage) window.applyLanguage();
  const tr = (key) => (window.t ? window.t(key) : key);

  document.title = tr('stg_notifications') || 'Notifications Settings';

  const main = document.getElementById('main-content');

  const masterOn = localStorage.getItem('notif_master') !== 'false';
  const soundOn = localStorage.getItem('notif_sound') !== 'false';
  const vibrateOn = localStorage.getItem('notif_vibrate') !== 'false';
  const scannerSoundOn = localStorage.getItem('scanner_sound') !== 'false';

  // ============================================
  // اسم نغمة الإشعارات الحالية
  // ============================================

  function getCurrentToneName() {
    const tones = {
      default: tr('notif_tone_default'),
      chime: tr('notif_tone_chime'),
      alert: tr('notif_tone_alert'),
      bell: tr('notif_tone_bell'),
      none: tr('notif_tone_none')
    };

    const current = localStorage.getItem('notif_tone') || 'default';
    return tones[current] || tones.default;
  }

  // ============================================
  // إنشاء صوت ماسح الباركود
  // نفس الصوت الأصلي في صفحة إضافة المنتجات
  // ============================================

  let scannerAudioContext = null;

  window.playScannerSound = async function () {
    // احترام إعداد التشغيل والإيقاف
    if (localStorage.getItem('scanner_sound') === 'false') {
      return;
    }

    try {
      const AudioContext =
        window.AudioContext || window.webkitAudioContext;

      if (!AudioContext) return;

      if (!scannerAudioContext || scannerAudioContext.state === 'closed') {
        scannerAudioContext = new AudioContext();
      }

      if (scannerAudioContext.state === 'suspended') {
        await scannerAudioContext.resume();
      }

      const now = scannerAudioContext.currentTime;

      const oscillator = scannerAudioContext.createOscillator();
      const gain = scannerAudioContext.createGain();

      oscillator.connect(gain);
      gain.connect(scannerAudioContext.destination);

      // نفس إعدادات الصوت الأصلي
      oscillator.type = 'square';
      oscillator.frequency.setValueAtTime(2800, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.25, now + 0.002);
      gain.gain.setValueAtTime(0.25, now + 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

      oscillator.start(now);
      oscillator.stop(now + 0.16);

      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
      };

    } catch (error) {
      console.warn('Scanner sound error:', error);
    }
  };

  // ============================================
  // واجهة الإعدادات
  // ============================================

  main.innerHTML = `
    <div class="settings-wrapper">

      <!-- ترويسة الصفحة -->
      <div class="page-header" style="justify-content: flex-start;">
        <h2>${tr('stg_notifications')}</h2>
      </div>

      <!-- 1. المفتاح الرئيسي -->
      <div class="settings-card">
        <div class="settings-item">
          <div class="settings-item-left">
            <div class="settings-icon icon-red">
              <i class="fas fa-bell"></i>
            </div>

            <div class="settings-text">
              <div class="settings-title">
                ${tr('notif_master_title')}
              </div>

              <div class="settings-subtitle">
                ${tr('notif_master_sub')}
              </div>
            </div>
          </div>

          <label class="toggle-switch">
            <input
              type="checkbox"
              id="toggle-master"
              ${masterOn ? 'checked' : ''}
            >
            <span class="toggle-slider"></span>
          </label>
        </div>
      </div>

      <!-- 2. الصوت والاهتزاز -->
      <div class="settings-card">

        <!-- بطاقة صوت الإشعارات -->
        <div
          class="settings-item"
          onclick="window.location.href='/notification-sounds.html'"
        >
          <div class="settings-item-left">
            <div class="settings-icon icon-blue">
              <i class="fas fa-volume-up"></i>
            </div>

            <div class="settings-text">
              <div class="settings-title">
                ${tr('notif_sound_title')}
              </div>

              <div class="settings-subtitle">
                ${getCurrentToneName()}
              </div>
            </div>
          </div>

          <div onclick="event.stopPropagation();">
            <label class="toggle-switch">
              <input
                type="checkbox"
                id="toggle-sound"
                ${soundOn ? 'checked' : ''}
                ${!masterOn ? 'disabled' : ''}
              >
              <span class="toggle-slider"></span>
            </label>
          </div>
        </div>

        <!-- بطاقة الاهتزاز -->
        <div class="settings-item">
          <div class="settings-item-left">
            <div class="settings-icon icon-purple">
              <i class="fas fa-mobile-alt"></i>
            </div>

            <div class="settings-text">
              <div class="settings-title">
                ${tr('notif_vibrate_title')}
              </div>

              <div class="settings-subtitle">
                ${tr('notif_vibrate_sub')}
              </div>
            </div>
          </div>

          <label class="toggle-switch">
            <input
              type="checkbox"
              id="toggle-vibrate"
              ${vibrateOn ? 'checked' : ''}
              ${!masterOn ? 'disabled' : ''}
            >
            <span class="toggle-slider"></span>
          </label>
        </div>

      </div>

      <!-- 3. اختبار الإشعارات -->
      <div class="settings-card">
        <button
          type="button"
          id="test-alerts-btn"
          class="settings-item"
          style="
            width:100%;
            border:none;
            background:transparent;
            cursor:pointer;
            text-align:start;
          "
        >
          <div class="settings-item-left">
            <div class="settings-icon icon-green">
              <i class="fas fa-play"></i>
            </div>

            <div class="settings-text">
              <div class="settings-title">
                ${tr('notif_test_alerts_title')}
              </div>

              <div class="settings-subtitle">
                ${tr('notif_test_alerts_sub')}
              </div>
            </div>
          </div>
        </button>
      </div>

      <!-- 4. صوت ماسح الباركود -->
      <div class="settings-card">
        <div class="settings-item">

          <div class="settings-item-left">
            <div class="settings-icon icon-blue">
              <i class="fas fa-barcode"></i>
            </div>

            <div class="settings-text">
              <div class="settings-title">
                ${tr('scanner_sound_title')}
              </div>

              <div class="settings-subtitle">
                ${tr('scanner_sound_sub')}
              </div>
            </div>
          </div>

          <label class="toggle-switch">
            <input
              type="checkbox"
              id="toggle-scanner-sound"
              ${scannerSoundOn ? 'checked' : ''}
            >
            <span class="toggle-slider"></span>
          </label>

        </div>

        <!-- اختبار صوت الماسح -->
        <button
          type="button"
          id="test-scanner-sound"
          class="settings-item"
          style="
            width:100%;
            border:none;
            background:transparent;
            cursor:pointer;
            text-align:start;
          "
          ${!scannerSoundOn ? 'disabled' : ''}
        >
          <div class="settings-item-left">
            <div class="settings-icon icon-green">
              <i class="fas fa-play"></i>
            </div>

            <div class="settings-text">
              <div class="settings-title">
                ${tr('scanner_sound_test') === 'scanner_sound_test'
                  ? 'اختبار صوت الماسح'
                  : tr('scanner_sound_test')}
              </div>

              <div class="settings-subtitle">
                ${tr('scanner_sound_test_sub') === 'scanner_sound_test_sub'
                  ? 'اضغط للاستماع إلى صوت قراءة الباركود'
                  : tr('scanner_sound_test_sub')}
              </div>
            </div>
          </div>
        </button>

      </div>

    </div>
  `;

  // ============================================
  // ربط عناصر الإعدادات
  // ============================================

  const masterToggle = document.getElementById('toggle-master');
  const soundToggle = document.getElementById('toggle-sound');
  const vibrateToggle = document.getElementById('toggle-vibrate');
  const testBtn = document.getElementById('test-alerts-btn');

  const scannerSoundToggle =
    document.getElementById('toggle-scanner-sound');

  const testScannerBtn =
    document.getElementById('test-scanner-sound');

  // ============================================
  // 1. المفتاح الرئيسي
  // ============================================

  masterToggle.addEventListener('change', (e) => {
    const isChecked = e.target.checked;

    localStorage.setItem(
      'notif_master',
      isChecked ? 'true' : 'false'
    );

    soundToggle.disabled = !isChecked;
    vibrateToggle.disabled = !isChecked;
  });

  // ============================================
  // 2. صوت الإشعارات
  // ============================================

  soundToggle.addEventListener('change', (e) => {
    localStorage.setItem(
      'notif_sound',
      e.target.checked ? 'true' : 'false'
    );

    if (e.target.checked) {
      setTimeout(() => {
        if (typeof window.playNotificationAlerts === 'function') {
          window.playNotificationAlerts();
        }
      }, 100);
    }
  });

  // ============================================
  // 3. الاهتزاز
  // ============================================

  vibrateToggle.addEventListener('change', (e) => {
    localStorage.setItem(
      'notif_vibrate',
      e.target.checked ? 'true' : 'false'
    );

    if (e.target.checked && navigator.vibrate) {
      navigator.vibrate(200);
    }
  });

  // ============================================
  // 4. اختبار أصوات الإشعارات
  // ============================================

  testBtn.addEventListener('click', () => {
    if (typeof window.playNotificationAlerts === 'function') {
      window.playNotificationAlerts();
    }
  });

  // ============================================
  // 5. تشغيل وإيقاف صوت ماسح الباركود
  // ============================================

  scannerSoundToggle.addEventListener('change', (e) => {
    const isChecked = e.target.checked;

    localStorage.setItem(
      'scanner_sound',
      isChecked ? 'true' : 'false'
    );

    testScannerBtn.disabled = !isChecked;
  });

  // ============================================
  // 6. اختبار صوت ماسح الباركود
  // ============================================

  testScannerBtn.addEventListener('click', () => {
    window.playScannerSound();
  });

});