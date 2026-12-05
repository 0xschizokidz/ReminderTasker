// Spike B: register a service worker, subscribe to web push, show the subscription.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var ua = navigator.userAgent;
  var isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var standalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  var key = window.VAPID_PUBLIC_KEY || '';
  var keyOk = /^[A-Za-z0-9_-]{80,90}$/.test(key);
  var swReg = null;

  function iosVersion() {
    var m = ua.match(/OS (\d+)_(\d+)/);
    return m ? parseFloat(m[1] + '.' + m[2]) : null;
  }

  function check(label, ok) {
    var li = document.createElement('li');
    li.className = ok ? 'ok' : 'no';
    li.textContent = label;
    $('checks').appendChild(li);
  }

  function say(text) { $('msg').textContent = text; }

  function urlB64ToUint8Array(b64) {
    var pad = '='.repeat((4 - (b64.length % 4)) % 4);
    var raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function showSubscription(sub) {
    $('sub').value = JSON.stringify(sub, null, 2);
    $('subcard').classList.remove('hidden');
    $('local').disabled = false;
    if (navigator.share) $('share').classList.remove('hidden');
  }

  // ----- checks -----
  var iv = iosVersion();
  check('Secure page (HTTPS)', window.isSecureContext);
  check('Service worker supported', 'serviceWorker' in navigator);
  check('Push supported here', 'PushManager' in window);
  if (isIOS) {
    check('iOS ' + (iv || '?') + (iv && iv >= 16.4 ? ' (16.4 or later)' : ' (needs 16.4 or later)'), !!iv && iv >= 16.4);
    check(standalone ? 'Opened from the Home Screen' : 'Opened in Safari, not from the Home Screen', standalone);
    if (!standalone) $('install').classList.remove('hidden');
  } else {
    check('Android / other: ' + (/Chrome\/\d+/.test(ua) ? 'Chrome' : 'browser'), true);
  }
  check(keyOk ? 'Push key is set in config.js' : 'Push key missing: paste it into config.js and redeploy', keyOk);
  check('Notification permission: ' + (window.Notification ? Notification.permission : 'not available'),
        window.Notification && Notification.permission !== 'denied');

  // ----- service worker -----
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').then(function (reg) {
      swReg = reg;
      return navigator.serviceWorker.ready;
    }).then(function (reg) {
      swReg = reg;
      if (reg.pushManager) {
        return reg.pushManager.getSubscription().then(function (sub) {
          if (sub) { showSubscription(sub); say('Already subscribed. You can send a test from the laptop.'); }
        });
      }
    }).catch(function (err) { say('Service worker failed: ' + err.message); });
  }

  // ----- buttons -----
  $('subscribe').addEventListener('click', function () {
    if (!keyOk) { say('The push key is missing in config.js.'); return; }
    if (isIOS && !standalone) { say('Add this page to the Home Screen first, then open it from there.'); return; }
    if (!window.Notification || !swReg || !swReg.pushManager) { say('This browser cannot receive web push.'); return; }
    say('Asking for permission…');
    // requestPermission must run straight from the tap on iPhone.
    Notification.requestPermission().then(function (perm) {
      if (perm !== 'granted') throw new Error('Permission was "' + perm + '". On iPhone: Settings > Notifications > Family test.');
      return swReg.pushManager.getSubscription();
    }).then(function (existing) {
      return existing || swReg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(key) });
    }).then(function (sub) {
      showSubscription(sub);
      say('Subscribed. Now do Step 2.');
    }).catch(function (err) { say('Could not subscribe: ' + err.message); });
  });

  $('local').addEventListener('click', function () {
    if (!swReg) return;
    swReg.showNotification('Family app test', { body: 'Local test: permission works on this phone.', icon: 'icon-192.png' })
      .then(function () { say('Local test sent. If nothing appeared, check the phone\'s notification settings and Focus mode.'); })
      .catch(function (err) { say('Local test failed: ' + err.message); });
  });

  $('copy').addEventListener('click', function () {
    var text = $('sub').value;
    var done = function () { say('Copied.'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { $('sub').select(); document.execCommand('copy'); done(); });
    } else { $('sub').select(); document.execCommand('copy'); done(); }
  });

  $('share').addEventListener('click', function () {
    navigator.share({ title: 'subscription.json', text: $('sub').value }).catch(function () {});
  });
})();
