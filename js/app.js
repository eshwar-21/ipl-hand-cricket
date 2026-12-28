/* ==========================================================================
   js/app.js — IPL Hand Cricket Tournament Simulator Controller
   Coordinates Lobby, Exclusive Team Locking, Toss, Hidden Simultaneous Reveal,
   Live Match / Spectator Mode, AI Bots, Post-Match, Bracket & Champion Podium
   ========================================================================== */
(function (global) {
  'use strict';

  const { Data, Audio, Tournament, Sync, StadiumCanvas } = global.IPLHC;

  const $ = (id) => document.getElementById(id);

  // Local client ephemeral state
  const local = {
    room: null,
    myName: '',
    mySubmittedPick: null,
    mySubmittedBallKey: null,
    lastAnimatedBallKey: null,
    lastTossKey: null,
    lastSoundedBallKey: null,
    toastTimer: null,
    timerInterval: null,
    lastUrgentSec: -1,
    hostPrivatePicks: { batter: null, bowler: null },
    hostBotTimers: [],
    hostPostMatchTimer: null,
    hostPostMatchCountdown: null,
    hostRevealTimer: null,
    hostInningsTimer: null,
    hostAutoBotTossTimer: null,
    recentBatterPicks: [],
    stadium: null,
    confettiRaf: null,
    confettiParticles: [],
    scannerStream: null,
    scannerRaf: null,
    scannerActive: false,
    jsQrLoading: null
  };

  /* ------------------------------------------------------------------------
     Initialization & Event Wiring
     ------------------------------------------------------------------------ */
  function init() {
    local.stadium = new StadiumCanvas($('stadiumCanvas'), $('stadiumFrame'));
    local.stadium.start();

    try {
      const savedName = localStorage.getItem('iplhc_player_name');
      if (savedName) $('inputPlayerName').value = savedName;
    } catch (_) {}

    renderLobbyFranchiseStrip();
    updateMuteIcon();
    updateSyncBadge();

    // Sync callbacks
    Sync.configureHandlers({
      onState: (state) => applyRemoteState(state),
      onIntent: (intent) => hostHandleIntent(intent),
      onReaction: (rx) => spawnFloatingEmoji(rx.emoji, rx.senderName),
      onRoomClosed: () => {
        showToast('Host closed the room.');
        leaveToLobby(true);
      }
    });

    bindUI();
    checkUrlInvite();
  }

  function bindUI() {
    // Lobby
    $('btnCreateRoom').addEventListener('click', () => {
      Audio.playClick();
      handleCreateRoom();
    });
    $('btnJoinRoom').addEventListener('click', () => {
      Audio.playClick();
      handleJoinRoom();
    });
    $('inputRoomCode').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') handleJoinRoom();
    });
    $('inputRoomCode').addEventListener('input', (e) => {
      e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
    });
    $('btnQuickSolo').addEventListener('click', () => {
      Audio.playClick();
      handleQuickSolo();
    });
    $('btnFirebaseModal').addEventListener('click', () => {
      Audio.playClick();
      $('inputFirebaseUrl').value = Sync.firebaseUrl || '';
      openModal('modalFirebase');
    });
    $('btnRulesModal').addEventListener('click', () => {
      Audio.playClick();
      openModal('modalRules');
    });

    // Firebase modal
    // Refresh inline QR automatically when user toggles Firebase Cloud Sync
    $('btnSaveFirebase').addEventListener('click', () => {
      const url = $('inputFirebaseUrl').value.trim();
      if (url && !/^https:\/\/.+/i.test(url)) {
        showToast('Enter a valid https:// Firebase RTDB URL.');
        return;
      }
      Sync.setFirebaseUrl(url);
      updateSyncBadge();
      closeModal('modalFirebase');
      if (local.room && local.room.phase === 'room') renderInlineQR();
      showToast(url ? 'Cloud Sync (Firebase) enabled!' : 'Switched to Local Multi-Tab Sync.');
    });
    $('btnClearFirebase').addEventListener('click', () => {
      Sync.setFirebaseUrl('');
      $('inputFirebaseUrl').value = '';
      updateSyncBadge();
      closeModal('modalFirebase');
      if (local.room && local.room.phase === 'room') renderInlineQR();
      showToast('Using Local Multi-Tab Sync.');
    });

    // Header
    $('btnMute').addEventListener('click', () => {
      Audio.toggleMute();
      updateMuteIcon();
    });
    $('roomCodeChip').addEventListener('click', () => copyRoomCode());
    $('btnShowQR').addEventListener('click', () => {
      Audio.playClick();
      openQRInvite();
    });
    $('btnShowQRRoster').addEventListener('click', () => {
      Audio.playClick();
      openQRInvite();
    });
    $('btnExpandQR').addEventListener('click', () => {
      Audio.playClick();
      openQRInvite();
    });
    $('inlineQrTap').addEventListener('click', () => {
      Audio.playClick();
      openQRInvite();
    });
    $('btnInlineCopyLink').addEventListener('click', () => {
      const url = buildInviteUrl();
      if (!url) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).catch(() => {});
      }
      showToast('Invite link copied!');
    });
    $('btnInlineShareLink').addEventListener('click', () => {
      $('btnShareInvite').click();
    });
    $('btnInlineCloudCfg').addEventListener('click', () => {
      Audio.playClick();
      $('inputFirebaseUrl').value = Sync.firebaseUrl || '';
      openModal('modalFirebase');
    });
    $('inlineQrImg').addEventListener('error', () => {
      $('inlineQrImg').classList.add('hidden');
      $('inlineQrFallback').classList.remove('hidden');
    });
    $('inlineQrImg').addEventListener('load', () => {
      $('inlineQrImg').classList.remove('hidden');
      $('inlineQrFallback').classList.add('hidden');
    });
    $('btnLeaveRoom').addEventListener('click', () => {
      Audio.playClick();
      leaveToLobby(false);
    });
    $('btnTournamentHub').addEventListener('click', () => {
      Audio.playClick();
      renderTournamentHub();
      openModal('modalTournament');
    });

    // QR Invite & Scanner controls
    $('btnScanQR').addEventListener('click', () => {
      Audio.playClick();
      openQRScanner();
    });
    $('btnCloseScanner').addEventListener('click', () => {
      closeModal('modalScanner');
    });
    $('btnDismissInvite').addEventListener('click', () => {
      $('inviteBanner').classList.add('hidden');
      clearUrlQuery();
    });
    $('btnCopyInvite').addEventListener('click', () => {
      const url = buildInviteUrl();
      if (!url) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).catch(() => {});
      }
      showToast('Invite link copied!');
    });
    $('btnShareInvite').addEventListener('click', async () => {
      const url = buildInviteUrl();
      if (!url || !local.room) return;
      if (navigator.share) {
        try {
          await navigator.share({
            title: 'Join my IPL Hand Cricket Room!',
            text: `Join Room ${local.room.code} in IPL Hand Cricket Tournament!`,
            url
          });
          return;
        } catch (_) {}
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).catch(() => {});
      }
      showToast('Invite link copied to share!');
    });
    $('qrCodeImg').addEventListener('error', () => {
      $('qrCodeImg').classList.add('hidden');
      $('qrFallbackMsg').classList.remove('hidden');
    });
    $('qrCodeImg').addEventListener('load', () => {
      $('qrCodeImg').classList.remove('hidden');
      $('qrFallbackMsg').classList.add('hidden');
    });

    // Room settings (Host)
    ['selectOvers', 'selectWickets', 'selectClock'].forEach((id) => {
      $(id).addEventListener('change', () => {
        if (!Sync.isHost || !local.room) return;
        local.room.settings = {
          overs: parseInt($('selectOvers').value, 10),
          wickets: parseInt($('selectWickets').value, 10),
          shotClock: parseInt($('selectClock').value, 10)
        };
        commitAndBroadcast();
      });
    });

    // Bots
    $('btnAddBot').addEventListener('click', () => hostAddBots(1));
    $('btnFillFour').addEventListener('click', () => hostFillBotsTo(4));
    $('btnFillSix').addEventListener('click', () => hostFillBotsTo(6));
    $('btnRemoveBot').addEventListener('click', () => hostRemoveLastBot());
    $('btnStartTournament').addEventListener('click', () => hostStartTournament());

    // Toss controls
    $('btnCallHeads').addEventListener('click', () => {
      Audio.playClick();
      Sync.sendIntent({ type: 'TOSS_CALL', call: 'HEADS' });
    });
    $('btnCallTails').addEventListener('click', () => {
      Audio.playClick();
      Sync.sendIntent({ type: 'TOSS_CALL', call: 'TAILS' });
    });
    $('btnChooseBat').addEventListener('click', () => {
      Audio.playClick();
      Sync.sendIntent({ type: 'TOSS_DECISION', choice: 'BAT' });
    });
    $('btnChooseBowl').addEventListener('click', () => {
      Audio.playClick();
      Sync.sendIntent({ type: 'TOSS_DECISION', choice: 'BOWL' });
    });

    // 0-6 number picker buttons
    $('numGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('.num-btn');
      if (!btn || btn.disabled) return;
      const num = parseInt(btn.dataset.num, 10);
      submitMyPick(num);
    });

    // Emoji reaction bar
    $('emojiBar').addEventListener('click', (e) => {
      const btn = e.target.closest('.emoji-btn');
      if (!btn) return;
      Audio.playClick();
      Sync.sendReaction(btn.dataset.emoji, local.myName || 'Fan');
    });

    // Post-match buttons
    $('btnViewStandingsFromPM').addEventListener('click', () => {
      Audio.playClick();
      renderTournamentHub();
      openModal('modalTournament');
    });
    $('btnNextMatch').addEventListener('click', () => {
      if (!Sync.isHost) {
        showToast('Host will start the next match shortly.');
        return;
      }
      Audio.playClick();
      hostAdvanceFromPostMatch();
    });

    // Champion buttons
    $('btnChampBracket').addEventListener('click', () => {
      Audio.playClick();
      renderTournamentHub();
      openModal('modalTournament');
    });
    $('btnNewTournament').addEventListener('click', () => {
      Audio.playClick();
      if (Sync.isHost && local.room) {
        hostResetToRoom();
      } else {
        leaveToLobby(false);
      }
    });

    // Modals close & tabs
    document.querySelectorAll('[data-close]').forEach((el) => {
      el.addEventListener('click', () => closeModal(el.dataset.close));
    });
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
        btn.classList.add('active');
        $(btn.dataset.tab).classList.add('active');
      });
    });

    // Keyboard shortcuts 0-6 for desktop players during active match
    global.addEventListener('keydown', (e) => {
      if (!local.room || local.room.phase !== 'match') return;
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      if (/^[0-6]$/.test(e.key)) {
        const myRole = getMyMatchRole();
        if (myRole && local.room.match && local.room.match.stage === 'picking' && local.mySubmittedBallKey !== getCurrentBallKey()) {
          submitMyPick(parseInt(e.key, 10));
        }
      }
    });
  }

  /* ------------------------------------------------------------------------
     Helpers: Screens, Modals, Toast, Player Identity
     ------------------------------------------------------------------------ */
  function showScreen(screenId) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
    $(screenId).classList.add('active');
    const inLobby = screenId === 'screenLobby';
    $('topHeader').classList.toggle('hidden', inLobby);
    if (screenId === 'screenMatch') {
      requestAnimationFrame(() => local.stadium.resize());
    }
    if (screenId === 'screenChampion') {
      startChampionConfetti();
    } else {
      stopChampionConfetti();
    }
  }

  function openModal(id) {
    $(id).classList.remove('hidden');
  }

  function closeModal(id) {
    $(id).classList.add('hidden');
    if (id === 'modalScanner') {
      stopQRScanner();
    }
  }

  function showToast(msg, duration) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(local.toastTimer);
    local.toastTimer = setTimeout(() => el.classList.add('hidden'), duration || 2800);
  }

  function updateMuteIcon() {
    $('iconSoundOn').classList.toggle('hidden', Audio.muted);
    $('iconSoundOff').classList.toggle('hidden', !Audio.muted);
  }

  function updateSyncBadge() {
    const badge = $('syncBadge');
    badge.textContent = Sync.getModeLabel();
    badge.classList.toggle('cloud', Sync.isCloudMode());
  }

  function getPlayerNameInput() {
    const raw = $('inputPlayerName').value.trim();
    const name = raw || `Captain${Math.floor(Math.random() * 90 + 10)}`;
    local.myName = name;
    try {
      localStorage.setItem('iplhc_player_name', name);
    } catch (_) {}
    return name;
  }

  function copyRoomCode() {
    if (!local.room) return;
    const code = local.room.code;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).catch(() => {});
    }
    $('copyHint').textContent = 'COPIED!';
    setTimeout(() => { $('copyHint').textContent = 'COPY'; }, 1500);
    showToast(`Room code ${code} copied! Share with friends or open another tab.`);
  }

  /* ------------------------------------------------------------------------
     QR Code Invite, URL Auto-Join & In-App Camera Scanner
     ------------------------------------------------------------------------ */
  function clearUrlQuery() {
    try {
      if (global.history && global.history.replaceState) {
        global.history.replaceState({}, document.title, global.location.pathname);
      }
    } catch (_) {}
  }

  function buildInviteUrl() {
    if (!local.room) return '';
    const base = global.location.href.split('?')[0].split('#')[0];
    const params = new URLSearchParams();
    params.set('room', local.room.code);
    if (Sync.isCloudMode() && Sync.firebaseUrl) {
      params.set('fb', Sync.firebaseUrl);
    }
    return `${base}?${params.toString()}`;
  }

  function openQRInvite() {
    if (!local.room) return;
    const url = buildInviteUrl();
    $('qrRoomCode').textContent = local.room.code;
    $('qrInviteLink').textContent = url;

    const notice = $('qrSyncNotice');
    if (Sync.isCloudMode()) {
      notice.className = 'qr-notice cloud';
      notice.textContent = 'Cloud Sync active — friends on any phone can scan this QR and join instantly!';
    } else {
      notice.className = 'qr-notice local';
      notice.textContent = 'Local Sync mode: works across browser tabs on this device. To let friends scan from different phones, add a free Firebase URL in Cloud Sync Config (it will be embedded in this QR automatically).';
    }

    $('qrFallbackMsg').classList.add('hidden');
    $('qrCodeImg').classList.remove('hidden');
    $('qrCodeImg').src = `https://api.qrserver.com/v1/create-qr-code/?size=260x260&margin=10&data=${encodeURIComponent(url)}`;
    openModal('modalQR');
  }

  function checkUrlInvite() {
    let params;
    try {
      params = new URLSearchParams(global.location.search || '');
    } catch (_) {
      return;
    }
    const roomParam = (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
    const fbParam = (params.get('fb') || '').trim();

    if (fbParam && /^https:\/\/.+/i.test(fbParam)) {
      Sync.setFirebaseUrl(fbParam);
      updateSyncBadge();
    }

    if (roomParam.length === 5) {
      $('inputRoomCode').value = roomParam;
      $('inviteBannerTitle').textContent = `Invited to Room ${roomParam}`;
      const hasName = Boolean($('inputPlayerName').value.trim());
      $('inviteBannerSub').textContent = fbParam
        ? 'Cloud Sync configured automatically — tap Join to enter!'
        : hasName
        ? 'Tap Join below to jump straight into the room!'
        : 'Enter your display name and tap Join!';
      $('inviteBanner').classList.remove('hidden');

      if (hasName) {
        // Focus Join button for quick 1-tap entry
        setTimeout(() => $('btnJoinRoom').focus(), 120);
      } else {
        setTimeout(() => $('inputPlayerName').focus(), 120);
      }
    }
  }

  function loadJsQR() {
    if (typeof global.jsQR === 'function') return Promise.resolve(true);
    if (local.jsQrLoading) return local.jsQrLoading;
    local.jsQrLoading = new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js';
      script.async = true;
      script.onload = () => resolve(typeof global.jsQR === 'function');
      script.onerror = () => resolve(false);
      document.head.appendChild(script);
    });
    return local.jsQrLoading;
  }

  async function openQRScanner() {
    openModal('modalScanner');
    const status = $('scannerStatus');
    const video = $('scannerVideo');
    const canvas = $('scannerCanvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      status.textContent = 'Camera unavailable here. Point your phone Camera app at the QR code or type the 5-char code.';
      return;
    }

    status.textContent = 'Requesting camera permission...';
    local.scannerActive = true;

    let detector = null;
    if (typeof global.BarcodeDetector === 'function') {
      try {
        detector = new global.BarcodeDetector({ formats: ['qr_code'] });
      } catch (_) {
        detector = null;
      }
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false
      });
      if (!local.scannerActive) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      local.scannerStream = stream;
      video.srcObject = stream;
      await video.play();
    } catch (_) {
      status.textContent = 'Camera permission denied. Allow camera access or enter the room code manually.';
      return;
    }

    let hasJsQr = false;
    if (!detector) {
      status.textContent = 'Loading QR decoder...';
      hasJsQr = await loadJsQR();
      if (!local.scannerActive) return;
      if (!hasJsQr) {
        status.textContent = 'Use your phone Camera app to scan the QR code, or enter the 5-char code manually.';
        return;
      }
    }

    status.textContent = 'Point camera at a Room QR code...';

    const scanLoop = async () => {
      if (!local.scannerActive) return;
      if (video.readyState >= 2 && video.videoWidth > 0) {
        try {
          if (detector) {
            const codes = await detector.detect(video);
            if (codes && codes.length > 0 && codes[0].rawValue) {
              handleScannedQRValue(codes[0].rawValue);
              return;
            }
          } else if (hasJsQr && typeof global.jsQR === 'function') {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const decoded = global.jsQR(imgData.data, imgData.width, imgData.height, { inversionAttempts: 'dontInvert' });
            if (decoded && decoded.data) {
              handleScannedQRValue(decoded.data);
              return;
            }
          }
        } catch (_) {}
      }
      local.scannerRaf = requestAnimationFrame(scanLoop);
    };
    local.scanLoopFn = scanLoop;
    local.scannerRaf = requestAnimationFrame(scanLoop);
  }

  function stopQRScanner() {
    local.scannerActive = false;
    if (local.scannerRaf) {
      cancelAnimationFrame(local.scannerRaf);
      local.scannerRaf = null;
    }
    if (local.scannerStream) {
      local.scannerStream.getTracks().forEach((t) => t.stop());
      local.scannerStream = null;
    }
    const video = $('scannerVideo');
    if (video) {
      video.srcObject = null;
    }
  }

  function handleScannedQRValue(rawValue) {
    const raw = String(rawValue || '').trim();
    let code = '';
    let fbUrl = '';

    // Parse full invite URL (?room=ABC12&fb=...)
    if (/^https?:\/\//i.test(raw)) {
      try {
        const parsed = new URL(raw);
        code = (parsed.searchParams.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
        fbUrl = (parsed.searchParams.get('fb') || '').trim();
      } catch (_) {}
    }
    // Or allow plain 5-char room code QR
    if (!code && /^[A-Z0-9]{5}$/i.test(raw)) {
      code = raw.toUpperCase();
    }

    if (code.length !== 5) {
      $('scannerStatus').textContent = 'Not an IPL Hand Cricket room QR — keep scanning...';
      setTimeout(() => {
        if (local.scannerActive) {
          $('scannerStatus').textContent = 'Point camera at a Room QR code...';
          local.scannerRaf = requestAnimationFrame(scanLoopRetry);
        }
      }, 1200);
      return;
    }

    if (fbUrl && /^https:\/\/.+/i.test(fbUrl)) {
      Sync.setFirebaseUrl(fbUrl);
      updateSyncBadge();
    }

    Audio.playLock();
    if (navigator.vibrate) navigator.vibrate(70);
    closeModal('modalScanner');
    $('inputRoomCode').value = code;
    $('inviteBanner').classList.add('hidden');
    showToast(`Scanned Room ${code}! Joining...`);
    handleJoinRoom();
  }

  function scanLoopRetry() {
    if (!local.scannerActive) return;
    // Re-invoke openQRScanner's active loop? Better: expose local.scanLoopFn
    if (local.scanLoopFn) local.scanLoopFn();
  }

  function renderLobbyFranchiseStrip() {
    const strip = $('lobbyFranchiseStrip');
    strip.innerHTML = Data.IPL_TEAMS.map((t) => {
      return `<span class="mini-team-chip" style="background:${Data.hexToRgba(t.primary, 0.28)};border-color:${t.primary};color:${t.id === 'CSK' ? '#fde047' : '#fff'}">${t.short}</span>`;
    }).join('');
  }

  function getTeamOwner(teamId) {
    if (!local.room) return null;
    return local.room.players.find((p) => p.teamId === teamId) || null;
  }

  function getCurrentBallKey() {
    const m = local.room && local.room.match;
    if (!m) return null;
    return `${m.fixtureId}_I${m.inningsNumber}_S${m.isSuperOver ? 1 : 0}_B${m.ballSequence}`;
  }

  function getMyMatchRole() {
    if (!local.room || !local.room.match) return null;
    const me = local.room.players.find((p) => p.id === Sync.clientId);
    if (!me || !me.teamId) return null;
    const inn = local.room.match.innings;
    if (me.teamId === inn.battingTeam) return 'batter';
    if (me.teamId === inn.bowlingTeam) return 'bowler';
    return null;
  }

  function clearHostTimers() {
    local.hostBotTimers.forEach((t) => clearTimeout(t));
    local.hostBotTimers = [];
    clearTimeout(local.hostPostMatchTimer);
    clearInterval(local.hostPostMatchCountdown);
    clearTimeout(local.hostRevealTimer);
    clearTimeout(local.hostInningsTimer);
    clearTimeout(local.hostAutoBotTossTimer);
    local.hostPostMatchTimer = null;
    local.hostPostMatchCountdown = null;
    local.hostRevealTimer = null;
    local.hostInningsTimer = null;
    local.hostAutoBotTossTimer = null;
  }

  function scheduleHostTimeout(fn, ms) {
    const id = setTimeout(fn, ms);
    local.hostBotTimers.push(id);
    return id;
  }

  /* ------------------------------------------------------------------------
     Lobby Actions: Create / Join / Quick Solo
     ------------------------------------------------------------------------ */
  function buildInitialRoomState(code, hostName) {
    return {
      code,
      hostId: Sync.clientId,
      phase: 'room', // room | toss | match | postMatch | champion
      settings: { overs: 2, wickets: 3, shotClock: 10 },
      players: [
        { id: Sync.clientId, name: hostName, teamId: null, isBot: false }
      ],
      tournament: null,
      toss: null,
      match: null,
      lastPostMatch: null,
      updatedAt: Date.now()
    };
  }

  async function handleCreateRoom() {
    const name = getPlayerNameInput();
    const code = Data.generateRoomCode();
    const state = buildInitialRoomState(code, name);
    try {
      await Sync.createRoom(code, state);
      local.room = state;
      $('headerRoomCode').textContent = code;
      updateSyncBadge();
      renderAll();
      showToast(`Room ${code} created! Pick your IPL team.`);
    } catch (err) {
      showToast(`Failed to create room: ${err.message}`);
    }
  }

  async function handleJoinRoom() {
    const name = getPlayerNameInput();
    const code = $('inputRoomCode').value.trim().toUpperCase();
    if (code.length !== 5) {
      showToast('Enter a valid 5-character room code.');
      return;
    }
    try {
      const state = await Sync.joinRoom(code);
      $('inviteBanner').classList.add('hidden');
      clearUrlQuery();
      updateSyncBadge();
      applyRemoteState(state);
      await Sync.sendIntent({ type: 'JOIN_ROOM', name });
      showToast(`Joined room ${code}! Lock your team.`);
    } catch (err) {
      showToast(err.message || 'Could not join room.');
    }
  }

  async function handleQuickSolo() {
    const name = getPlayerNameInput();
    const code = Data.generateRoomCode();
    const state = buildInitialRoomState(code, name);
    // Assign user CSK and add 3 rival AI franchises right away
    state.players[0].teamId = 'CSK';
    const rivals = ['MI', 'RCB', 'KKR'];
    rivals.forEach((teamId, i) => {
      state.players.push({
        id: `bot_${teamId}_${i}`,
        name: Data.BOT_NAMES[i + 1] || `${teamId} Bot`,
        teamId,
        isBot: true
      });
    });
    try {
      await Sync.createRoom(code, state);
      local.room = state;
      $('headerRoomCode').textContent = code;
      updateSyncBadge();
      hostStartTournament();
    } catch (err) {
      showToast(`Could not start solo tournament: ${err.message}`);
    }
  }

  function leaveToLobby(skipNotify) {
    clearHostTimers();
    clearInterval(local.timerInterval);
    if (!skipNotify && local.room) {
      if (!Sync.isHost) {
        Sync.sendIntent({ type: 'LEAVE_ROOM' });
      }
      Sync.leave();
    }
    local.room = null;
    local.mySubmittedPick = null;
    local.mySubmittedBallKey = null;
    local.lastAnimatedBallKey = null;
    $('btnTournamentHub').classList.add('hidden');
    showScreen('screenLobby');
  }

  /* ------------------------------------------------------------------------
     Host Authority: Intent Processing & Broadcasting
     ------------------------------------------------------------------------ */
  function commitAndBroadcast() {
    if (!Sync.isHost || !local.room) return;
    Sync.publishState(local.room);
    renderAll();
  }

  function applyRemoteState(state) {
    if (!state) return;
    // Firebase RTDB strips empty arrays — restore safe defaults on remote clients
    if (state.players && !Array.isArray(state.players)) state.players = Object.values(state.players);
    if (!state.players) state.players = [];
    if (state.tournament) {
      if (state.tournament.teamIds && !Array.isArray(state.tournament.teamIds)) {
        state.tournament.teamIds = Object.values(state.tournament.teamIds);
      }
      if (state.tournament.fixtures && !Array.isArray(state.tournament.fixtures)) {
        state.tournament.fixtures = Object.values(state.tournament.fixtures);
      }
      (state.tournament.fixtures || []).forEach((fx) => {
        if (fx.restingTeams && !Array.isArray(fx.restingTeams)) {
          fx.restingTeams = Object.values(fx.restingTeams);
        }
        if (!fx.restingTeams) fx.restingTeams = [];
      });
    }
    if (state.match) {
      if (state.match.recentBalls && !Array.isArray(state.match.recentBalls)) {
        state.match.recentBalls = Object.values(state.match.recentBalls);
      }
      if (!state.match.recentBalls) state.match.recentBalls = [];
      if (state.match.log && !Array.isArray(state.match.log)) {
        state.match.log = Object.values(state.match.log);
      }
      if (!state.match.log) state.match.log = [];
      if (!state.match.pendingPicks) {
        state.match.pendingPicks = { batterLocked: false, bowlerLocked: false };
      }
    }
    local.room = state;
    $('headerRoomCode').textContent = state.code || '-----';
    renderAll();
  }

  function hostHandleIntent(intent) {
    if (!Sync.isHost || !local.room || !intent) return;
    const room = local.room;

    switch (intent.type) {
      case 'SYNC_REQUEST':
        commitAndBroadcast();
        break;

      case 'JOIN_ROOM': {
        let existing = room.players.find((p) => p.id === intent.playerId);
        if (!existing) {
          room.players.push({
            id: intent.playerId,
            name: (intent.name || 'Player').slice(0, 16),
            teamId: null,
            isBot: false
          });
        } else if (intent.name) {
          existing.name = intent.name.slice(0, 16);
        }
        commitAndBroadcast();
        break;
      }

      case 'LEAVE_ROOM': {
        if (room.phase === 'room') {
          room.players = room.players.filter((p) => p.id !== intent.playerId);
          commitAndBroadcast();
        }
        break;
      }

      case 'CLAIM_TEAM': {
        if (room.phase !== 'room') return;
        const player = room.players.find((p) => p.id === intent.playerId);
        if (!player) return;
        const teamId = intent.teamId;
        const taken = room.players.find((p) => p.teamId === teamId && p.id !== player.id);
        if (taken) return; // Exclusive team locking enforced
        player.teamId = player.teamId === teamId ? null : teamId;
        commitAndBroadcast();
        break;
      }

      case 'TOSS_CALL': {
        if (room.phase !== 'toss' || !room.toss || room.toss.stage !== 'awaiting_call') return;
        const callerTeam = room.toss.callerTeam;
        const owner = room.players.find((p) => p.teamId === callerTeam);
        if (!owner || (owner.id !== intent.playerId && !owner.isBot)) return;
        hostExecuteCoinFlip(intent.call);
        break;
      }

      case 'TOSS_DECISION': {
        if (room.phase !== 'toss' || !room.toss || room.toss.stage !== 'awaiting_decision') return;
        const winnerTeam = room.toss.winnerTeam;
        const owner = room.players.find((p) => p.teamId === winnerTeam);
        if (!owner || (owner.id !== intent.playerId && !owner.isBot)) return;
        hostStartMatchWithDecision(intent.choice);
        break;
      }

      case 'SUBMIT_PICK': {
        if (room.phase !== 'match' || !room.match || room.match.stage !== 'picking') return;
        const num = parseInt(intent.num, 10);
        if (isNaN(num) || num < 0 || num > 6) return;
        const player = room.players.find((p) => p.id === intent.playerId);
        if (!player || !player.teamId) return;
        const inn = room.match.innings;
        let role = null;
        if (player.teamId === inn.battingTeam) role = 'batter';
        else if (player.teamId === inn.bowlingTeam) role = 'bowler';
        if (!role) return;
        hostRecordSecretPick(role, num);
        break;
      }
    }
  }

  /* ------------------------------------------------------------------------
     Host: AI Bot Management
     ------------------------------------------------------------------------ */
  function hostAddBots(count) {
    if (!Sync.isHost || !local.room || local.room.phase !== 'room') return;
    Audio.playClick();
    for (let i = 0; i < count; i++) {
      const taken = new Set(local.room.players.filter((p) => p.teamId).map((p) => p.teamId));
      const free = Data.IPL_TEAMS.find((t) => !taken.has(t.id));
      if (!free) {
        showToast('All 10 IPL teams are locked!');
        break;
      }
      const botIdx = local.room.players.filter((p) => p.isBot).length;
      local.room.players.push({
        id: `bot_${free.id}_${Date.now().toString(36).slice(-3)}`,
        name: Data.BOT_NAMES[botIdx % Data.BOT_NAMES.length],
        teamId: free.id,
        isBot: true
      });
    }
    commitAndBroadcast();
  }

  function hostFillBotsTo(targetCount) {
    if (!Sync.isHost || !local.room || local.room.phase !== 'room') return;
    const lockedCount = local.room.players.filter((p) => p.teamId).length;
    const need = Math.max(0, targetCount - lockedCount);
    if (need === 0) {
      showToast(`Already ${lockedCount} teams locked.`);
      return;
    }
    hostAddBots(need);
  }

  function hostRemoveLastBot() {
    if (!Sync.isHost || !local.room || local.room.phase !== 'room') return;
    const idx = local.room.players.map((p) => p.isBot).lastIndexOf(true);
    if (idx >= 0) {
      Audio.playClick();
      local.room.players.splice(idx, 1);
      commitAndBroadcast();
    }
  }

  /* ------------------------------------------------------------------------
     Host: Tournament Launch & Toss Flow
     ------------------------------------------------------------------------ */
  function hostStartTournament() {
    if (!Sync.isHost || !local.room) return;
    const lockedPlayers = local.room.players.filter((p) => p.teamId);
    if (lockedPlayers.length < 2) {
      showToast('Lock at least 2 IPL teams to start!');
      return;
    }
    Audio.playClick();
    // Shuffle seed order slightly for fun varied schedules
    const teamIds = lockedPlayers.map((p) => p.teamId);
    for (let i = teamIds.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [teamIds[i], teamIds[j]] = [teamIds[j], teamIds[i]];
    }
    local.room.tournament = Tournament.createTournament(teamIds, local.room.settings);
    hostPrepareToss(local.room.tournament.activeFixtureId);
  }

  function hostPrepareToss(fixtureId) {
    clearHostTimers();
    const fx = local.room.tournament.fixtures.find((f) => f.id === fixtureId);
    if (!fx) return;
    fx.status = 'active';
    local.room.tournament.activeFixtureId = fx.id;

    const callerTeam = Math.random() < 0.5 ? fx.teamA : fx.teamB;
    local.room.phase = 'toss';
    local.room.match = null;
    local.room.toss = {
      fixtureId: fx.id,
      stageLabel: fx.stageLabel,
      teamA: fx.teamA,
      teamB: fx.teamB,
      callerTeam,
      call: null,
      coinResult: null,
      winnerTeam: null,
      decision: null,
      stage: 'awaiting_call', // awaiting_call | flipping | awaiting_decision | done
      flipKey: `${fx.id}_${Date.now()}`
    };
    commitAndBroadcast();

    // Auto-call if caller is a Bot
    const callerOwner = getTeamOwner(callerTeam);
    if (callerOwner && callerOwner.isBot) {
      local.hostAutoBotTossTimer = setTimeout(() => {
        hostExecuteCoinFlip(Math.random() < 0.5 ? 'HEADS' : 'TAILS');
      }, 1100);
    }
  }

  function hostExecuteCoinFlip(call) {
    const toss = local.room.toss;
    if (!toss || toss.stage !== 'awaiting_call') return;
    toss.call = call;
    const coinResult = Math.random() < 0.5 ? 'HEADS' : 'TAILS';
    toss.coinResult = coinResult;
    toss.stage = 'flipping';
    toss.winnerTeam = call === coinResult ? toss.callerTeam : (toss.callerTeam === toss.teamA ? toss.teamB : toss.teamA);
    commitAndBroadcast();

    local.hostAutoBotTossTimer = setTimeout(() => {
      if (!local.room || !local.room.toss) return;
      local.room.toss.stage = 'awaiting_decision';
      commitAndBroadcast();

      const winnerOwner = getTeamOwner(local.room.toss.winnerTeam);
      if (winnerOwner && winnerOwner.isBot) {
        local.hostAutoBotTossTimer = setTimeout(() => {
          // Slight chase preference like modern IPL captains
          hostStartMatchWithDecision(Math.random() < 0.55 ? 'BOWL' : 'BAT');
        }, 1200);
      }
    }, 1350);
  }

  function hostStartMatchWithDecision(choice) {
    const toss = local.room.toss;
    if (!toss) return;
    toss.decision = choice;
    toss.stage = 'done';

    const winner = toss.winnerTeam;
    const loser = winner === toss.teamA ? toss.teamB : toss.teamA;
    const battingFirst = choice === 'BAT' ? winner : loser;
    const bowlingFirst = battingFirst === winner ? loser : winner;

    const settings = local.room.tournament.settings;
    local.room.phase = 'match';
    local.room.match = {
      fixtureId: toss.fixtureId,
      stageLabel: toss.stageLabel,
      teamA: toss.teamA,
      teamB: toss.teamB,
      battingFirst,
      bowlingFirst,
      oversLimit: settings.overs,
      wicketsLimit: settings.wickets,
      shotClock: settings.shotClock,
      inningsNumber: 1,
      isSuperOver: false,
      target: null,
      stage: 'picking', // picking | revealed | innings_break
      ballSequence: 1,
      deadlineTs: Date.now() + settings.shotClock * 1000,
      pendingPicks: { batterLocked: false, bowlerLocked: false },
      lastReveal: null,
      innings1Summary: null,
      innings: createInningsObj(battingFirst, bowlingFirst),
      recentBalls: [],
      log: [
        {
          ov: '0.0',
          badge: 'TOSS',
          text: `${winner} won the toss and elected to ${choice === 'BAT' ? 'bat' : 'bowl'} first!`
        }
      ]
    };
    local.hostPrivatePicks = { batter: null, bowler: null };
    local.recentBatterPicks = [];
    commitAndBroadcast();
    hostScheduleBotPicks();
    hostScheduleShotClockExpiry();
  }

  function createInningsObj(battingTeam, bowlingTeam) {
    return {
      battingTeam,
      bowlingTeam,
      runs: 0,
      wickets: 0,
      balls: 0
    };
  }

  /* ------------------------------------------------------------------------
     Host: Hidden Simultaneous Pick Engine + Shot Clock Auto-Pick + AI Bots
     ------------------------------------------------------------------------ */
  function hostRecordSecretPick(role, num) {
    const m = local.room && local.room.match;
    if (!m || m.stage !== 'picking') return;
    if (local.hostPrivatePicks[role] !== null) return;

    local.hostPrivatePicks[role] = num;
    m.pendingPicks[role === 'batter' ? 'batterLocked' : 'bowlerLocked'] = true;

    if (local.hostPrivatePicks.batter !== null && local.hostPrivatePicks.bowler !== null) {
      hostResolveCurrentBall();
    } else {
      commitAndBroadcast();
    }
  }

  function hostScheduleShotClockExpiry() {
    clearTimeout(local.hostRevealTimer);
    const m = local.room && local.room.match;
    if (!m || m.stage !== 'picking') return;
    const msLeft = Math.max(250, m.deadlineTs - Date.now());
    const expectedKey = getCurrentBallKey();
    local.hostRevealTimer = setTimeout(() => {
      if (!local.room || !local.room.match || local.room.match.stage !== 'picking') return;
      if (getCurrentBallKey() !== expectedKey) return;
      // Auto-pick random 0-6 for whichever side hasn't locked in
      if (local.hostPrivatePicks.batter === null) {
        local.hostPrivatePicks.batter = Math.floor(Math.random() * 7);
        local.room.match.pendingPicks.batterLocked = true;
      }
      if (local.hostPrivatePicks.bowler === null) {
        local.hostPrivatePicks.bowler = Math.floor(Math.random() * 7);
        local.room.match.pendingPicks.bowlerLocked = true;
      }
      hostResolveCurrentBall();
    }, msLeft + 80);
  }

  function hostScheduleBotPicks() {
    local.hostBotTimers.forEach((t) => clearTimeout(t));
    local.hostBotTimers = [];
    const m = local.room && local.room.match;
    if (!m || m.stage !== 'picking') return;
    const expectedKey = getCurrentBallKey();

    ['batter', 'bowler'].forEach((role) => {
      const teamId = role === 'batter' ? m.innings.battingTeam : m.innings.bowlingTeam;
      const owner = getTeamOwner(teamId);
      if (owner && owner.isBot) {
        const thinkMs = 750 + Math.random() * 1100;
        scheduleHostTimeout(() => {
          if (!local.room || !local.room.match || local.room.match.stage !== 'picking') return;
          if (getCurrentBallKey() !== expectedKey) return;
          const pick = computeBotPick(role, m);
          hostRecordSecretPick(role, pick);
        }, thinkMs);
      }
    });
  }

  function computeBotPick(role, match) {
    const inn = match.innings;
    const wicketsLeft = match.wicketsLimit - inn.wickets;

    if (role === 'batter') {
      // Aggressive if chasing high RRR, careful on last wicket
      let weights = [10, 14, 16, 12, 20, 10, 18]; // 0..6
      if (match.inningsNumber === 2 && match.target && match.oversLimit > 0) {
        const need = match.target - inn.runs;
        const ballsLeft = match.oversLimit * 6 - inn.balls;
        if (ballsLeft > 0 && need / ballsLeft > 3.5) {
          weights = [2, 6, 8, 8, 28, 12, 36];
        } else if (need <= 2) {
          weights = [6, 30, 26, 14, 14, 4, 6];
        }
      } else if (wicketsLeft === 1) {
        weights = [14, 20, 18, 14, 18, 6, 10];
      }
      return weightedRandom(weights);
    } else {
      // Bowler mixes numbers & occasionally baits batter's common pick
      const weights = [10, 14, 15, 13, 19, 10, 19];
      if (local.recentBatterPicks.length >= 2 && Math.random() < 0.3) {
        const recent = local.recentBatterPicks[local.recentBatterPicks.length - 1];
        weights[recent] += 18;
      }
      return weightedRandom(weights);
    }
  }

  function weightedRandom(weights) {
    const total = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r <= 0) return i;
    }
    return Math.floor(Math.random() * weights.length);
  }

  function hostResolveCurrentBall() {
    clearTimeout(local.hostRevealTimer);
    const m = local.room.match;
    const batNum = local.hostPrivatePicks.batter;
    const bowlNum = local.hostPrivatePicks.bowler;
    const inn = m.innings;

    local.recentBatterPicks.push(batNum);
    if (local.recentBatterPicks.length > 6) local.recentBatterPicks.shift();

    inn.balls += 1;
    let outcome = 'dot';
    let runsAdded = 0;
    let chip = '0';
    let bannerText = 'DOT BALL';
    let commKey = 'dot';

    if (batNum === bowlNum) {
      outcome = 'wicket';
      inn.wickets += 1;
      chip = 'W';
      bannerText = 'WICKET!';
      commKey = 'wicket';
    } else if (batNum === 0) {
      outcome = 'dot';
      chip = '0';
      bannerText = 'DOT BALL';
      commKey = 'dot';
    } else if (batNum === 4) {
      outcome = 'four';
      runsAdded = 4;
      inn.runs += 4;
      chip = '4';
      bannerText = 'FOUR!';
      commKey = '4';
    } else if (batNum === 6) {
      outcome = 'six';
      runsAdded = 6;
      inn.runs += 6;
      chip = '6';
      bannerText = 'SIX!';
      commKey = '6';
    } else {
      outcome = 'runs';
      runsAdded = batNum;
      inn.runs += batNum;
      chip = String(batNum);
      bannerText = `+${batNum} ${batNum === 1 ? 'RUN' : 'RUNS'}`;
      commKey = String(batNum);
    }

    const commentary = Data.pickCommentary(commKey, {
      bat: inn.battingTeam,
      bowl: inn.bowlingTeam,
      num: batNum
    });

    const ovStr = Data.formatOvers(inn.balls);
    const ballKey = getCurrentBallKey();

    // Publish simultaneous reveal to EVERYONE
    m.stage = 'revealed';
    m.lastReveal = {
      ballKey,
      batterNum: batNum,
      bowlerNum: bowlNum,
      outcome,
      runs: runsAdded,
      bannerText,
      commentary,
      chip
    };

    m.recentBalls.push(chip);
    if (m.recentBalls.length > 12) m.recentBalls.shift();
    m.log.unshift({ ov: ovStr, badge: chip, text: `${commentary} (${batNum} vs ${bowlNum})` });
    if (m.log.length > 40) m.log.pop();

    commitAndBroadcast();

    // Decide what happens after ball animation completes
    const maxBalls = m.oversLimit > 0 ? m.oversLimit * 6 : Infinity;
    const isAllOut = inn.wickets >= m.wicketsLimit;
    const oversDone = inn.balls >= maxBalls;
    const chaseComplete = m.inningsNumber === 2 && m.target !== null && inn.runs >= m.target;
    const inningsOver = isAllOut || oversDone || chaseComplete;

    const animDelay = outcome === 'runs' ? 2050 : outcome === 'six' ? 1950 : 1750;
    local.hostRevealTimer = setTimeout(() => {
      if (!local.room || !local.room.match) return;
      if (!inningsOver) {
        // Next ball!
        m.stage = 'picking';
        m.ballSequence += 1;
        m.deadlineTs = Date.now() + m.shotClock * 1000;
        m.pendingPicks = { batterLocked: false, bowlerLocked: false };
        local.hostPrivatePicks = { batter: null, bowler: null };
        commitAndBroadcast();
        hostScheduleBotPicks();
        hostScheduleShotClockExpiry();
      } else if (m.inningsNumber === 1) {
        // Transition to innings break -> 2nd innings
        m.stage = 'innings_break';
        m.innings1Summary = Object.assign({}, inn);
        m.target = inn.runs + 1;
        commitAndBroadcast();

        local.hostInningsTimer = setTimeout(() => {
          if (!local.room || !local.room.match) return;
          m.inningsNumber = 2;
          m.innings = createInningsObj(m.bowlingFirst, m.battingFirst);
          m.recentBalls = [];
          m.ballSequence += 1;
          m.stage = 'picking';
          m.deadlineTs = Date.now() + m.shotClock * 1000;
          m.pendingPicks = { batterLocked: false, bowlerLocked: false };
          m.lastReveal = null;
          m.log.unshift({
            ov: '0.0',
            badge: 'TGT',
            text: `2nd Innings! ${m.innings.battingTeam} need ${m.target} runs${m.oversLimit > 0 ? ` in ${m.oversLimit * 6} balls` : ''}.`
          });
          local.hostPrivatePicks = { batter: null, bowler: null };
          local.recentBatterPicks = [];
          commitAndBroadcast();
          hostScheduleBotPicks();
          hostScheduleShotClockExpiry();
        }, 2800);
      } else {
        // Match complete!
        hostFinalizeMatch();
      }
    }, animDelay);
  }

  function hostFinalizeMatch() {
    const m = local.room.match;
    const fx = local.room.tournament.fixtures.find((f) => f.id === m.fixtureId);
    const inn1 = m.innings1Summary;
    const inn2 = m.innings;
    const isKnockout = fx && fx.stage !== 'LEAGUE';

    // Handle Knockout / Final Tie -> Super Over!
    if (inn1.runs === inn2.runs && isKnockout) {
      m.isSuperOver = true;
      m.oversLimit = 1;
      m.wicketsLimit = 2;
      m.inningsNumber = 1;
      m.target = null;
      m.innings1Summary = null;
      m.battingFirst = inn2.battingTeam;
      m.bowlingFirst = inn2.bowlingTeam;
      m.innings = createInningsObj(m.battingFirst, m.bowlingFirst);
      m.recentBalls = [];
      m.ballSequence += 1;
      m.stage = 'picking';
      m.deadlineTs = Date.now() + m.shotClock * 1000;
      m.pendingPicks = { batterLocked: false, bowlerLocked: false };
      m.lastReveal = null;
      m.log.unshift({
        ov: 'SO',
        badge: 'TIE',
        text: `SCORES LEVEL! It's a dramatic 1-over SUPER OVER (2 wickets)!`
      });
      local.hostPrivatePicks = { batter: null, bowler: null };
      commitAndBroadcast();
      showToast('TIED! Super Over started!');
      hostScheduleBotPicks();
      hostScheduleShotClockExpiry();
      return;
    }

    let winner = null;
    let loser = null;
    let isTie = false;
    let winBy = null;
    let margin = 0;
    let ballsRemaining = 0;

    if (inn1.runs > inn2.runs) {
      winner = inn1.battingTeam;
      loser = inn2.battingTeam;
      winBy = 'runs';
      margin = inn1.runs - inn2.runs;
    } else if (inn2.runs > inn1.runs) {
      winner = inn2.battingTeam;
      loser = inn1.battingTeam;
      winBy = 'wickets';
      margin = Math.max(1, m.wicketsLimit - inn2.wickets);
      ballsRemaining = m.oversLimit > 0 ? Math.max(0, m.oversLimit * 6 - inn2.balls) : 0;
    } else {
      isTie = true;
    }

    const result = {
      winner,
      loser,
      isTie,
      winBy,
      margin,
      ballsRemaining,
      superOverWinner: m.isSuperOver && Boolean(winner),
      innings1: inn1,
      innings2: inn2
    };

    // Save result & update standings / bracket progression
    Tournament.recordMatchResult(local.room.tournament, m.fixtureId, result);
    const nextFx = Tournament.getNextFixtureAfter(local.room.tournament, m.fixtureId);

    local.room.lastPostMatch = {
      fixtureId: m.fixtureId,
      stageLabel: m.stageLabel,
      result,
      marginText: Tournament.formatMargin(result),
      nextFixture: nextFx
        ? { id: nextFx.id, stageLabel: nextFx.stageLabel, teamA: nextFx.teamA, teamB: nextFx.teamB }
        : null,
      tournamentComplete: Boolean(local.room.tournament.champion),
      autoAdvanceAt: Date.now() + 7500
    };

    local.room.phase = 'postMatch';
    local.room.match = null;
    commitAndBroadcast();

    // Auto-transition countdown
    clearTimeout(local.hostPostMatchTimer);
    local.hostPostMatchTimer = setTimeout(() => {
      if (local.room && local.room.phase === 'postMatch') {
        hostAdvanceFromPostMatch();
      }
    }, 7500);
  }

  function hostAdvanceFromPostMatch() {
    clearTimeout(local.hostPostMatchTimer);
    clearInterval(local.hostPostMatchCountdown);
    local.hostPostMatchCountdown = null;
    if (!local.room || !local.room.tournament) return;
    if (local.room.tournament.champion) {
      local.room.phase = 'champion';
      commitAndBroadcast();
      Audio.playChampion();
    } else if (local.room.tournament.activeFixtureId) {
      hostPrepareToss(local.room.tournament.activeFixtureId);
    }
  }

  function hostResetToRoom() {
    clearHostTimers();
    if (!local.room) return;
    local.mySubmittedPick = null;
    local.mySubmittedBallKey = null;
    local.lastAnimatedBallKey = null;
    local.lastSoundedBallKey = null;
    local.lastTossKey = null;
    local.recentBatterPicks = [];
    local.room.phase = 'room';
    local.room.tournament = null;
    local.room.toss = null;
    local.room.match = null;
    local.room.lastPostMatch = null;
    commitAndBroadcast();
  }

  /* ------------------------------------------------------------------------
     User Actions: Team Lock, Pick Submit, Emoji
     ------------------------------------------------------------------------ */
  function submitMyPick(num) {
    const m = local.room && local.room.match;
    if (!m || m.stage !== 'picking') return;
    const role = getMyMatchRole();
    if (!role) return;
    const ballKey = getCurrentBallKey();
    if (local.mySubmittedBallKey === ballKey) return;

    local.mySubmittedPick = num;
    local.mySubmittedBallKey = ballKey;
    Audio.playLock();
    renderPickerControls();
    renderRevealCards();
    Sync.sendIntent({ type: 'SUBMIT_PICK', num });
  }

  function spawnFloatingEmoji(emoji, senderName) {
    const layer = $('emojiLayer');
    if (!layer) return;
    const node = document.createElement('div');
    node.className = 'floating-emoji';
    node.textContent = emoji;
    node.style.left = `${12 + Math.random() * 76}%`;
    node.title = senderName || 'Fan';
    layer.appendChild(node);
    setTimeout(() => node.remove(), 2500);
  }

  /* ------------------------------------------------------------------------
     Master Renderer
     ------------------------------------------------------------------------ */
  function renderAll() {
    if (!local.room) return;
    const phase = local.room.phase;
    $('btnTournamentHub').classList.toggle('hidden', !local.room.tournament);

    if (phase === 'room') {
      showScreen('screenRoom');
      renderRoomLobby();
    } else if (phase === 'toss') {
      showScreen('screenToss');
      renderToss();
    } else if (phase === 'match') {
      showScreen('screenMatch');
      renderMatch();
    } else if (phase === 'postMatch') {
      showScreen('screenPostMatch');
      renderPostMatch();
    } else if (phase === 'champion') {
      showScreen('screenChampion');
      renderChampion();
    }

    // Refresh hub if currently open
    if (!$('modalTournament').classList.contains('hidden')) {
      renderTournamentHub();
    }
  }

  function renderInlineQR() {
    if (!local.room) return;
    const url = buildInviteUrl();
    const imgEl = $('inlineQrImg');
    const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&margin=8&data=${encodeURIComponent(url)}`;
    $('inlineQrCodeText').textContent = local.room.code;
    if (imgEl.getAttribute('data-url') !== qrSrc) {
      imgEl.setAttribute('data-url', qrSrc);
      $('inlineQrFallback').classList.add('hidden');
      imgEl.classList.remove('hidden');
      imgEl.src = qrSrc;
    }
    const statusEl = $('inlineQrSyncStatus');
    if (Sync.isCloudMode()) {
      statusEl.className = 'qr-notice cloud';
      statusEl.textContent = 'Cloud Sync active — friends scan this QR from any phone to join!';
      $('btnInlineCloudCfg').classList.add('hidden');
    } else {
      statusEl.className = 'qr-notice local';
      statusEl.textContent = 'Cross-phone scanning needs a free Firebase URL. Tap below to enable Cloud Sync!';
      $('btnInlineCloudCfg').classList.remove('hidden');
    }
  }

  /* ---------------------- Room Lobby Renderer ---------------------- */
  function renderRoomLobby() {
    const room = local.room;
    renderInlineQR();
    const me = room.players.find((p) => p.id === Sync.clientId);
    const lockedCount = room.players.filter((p) => p.teamId).length;

    $('playerCount').textContent = String(lockedCount);
    $('teamLockSummary').textContent = me && me.teamId
      ? `You locked ${me.teamId}. Click again to switch or release.`
      : 'Pick your IPL franchise. Locked teams become unavailable.';

    // 10 IPL Team Cards
    $('teamGrid').innerHTML = Data.IPL_TEAMS.map((t) => {
      const owner = getTeamOwner(t.id);
      const isMe = owner && owner.id === Sync.clientId;
      const isOther = owner && !isMe;
      const cls = isMe ? 'selected-me' : isOther ? 'locked-other' : '';
      let ownerBadge = '';
      if (isMe) ownerBadge = `<span class="team-owner-tag me">YOU</span>`;
      else if (owner && owner.isBot) ownerBadge = `<span class="team-owner-tag bot">BOT</span>`;
      else if (owner) ownerBadge = `<span class="team-owner-tag other">${escapeHtml(owner.name)}</span>`;

      return `
        <button class="team-card ${cls}"
                data-team="${t.id}"
                style="--tc-primary:${t.primary};--tc-secondary:${t.secondary};--tc-primary-alpha:${Data.hexToRgba(t.primary, 0.24)}"
                ${isOther ? 'disabled' : ''}>
          <div class="team-emblem" style="background:${t.primary};color:${t.textOnPrimary}">${t.short}</div>
          <div class="team-card-info">
            <div class="team-code-row">
              <span class="team-short">${t.short}</span>
              ${ownerBadge}
            </div>
            <div class="team-full-name">${t.name}</div>
          </div>
        </button>
      `;
    }).join('');

    $('teamGrid').querySelectorAll('.team-card:not(:disabled)').forEach((btn) => {
      btn.addEventListener('click', () => {
        Audio.playClick();
        Sync.sendIntent({ type: 'CLAIM_TEAM', teamId: btn.dataset.team });
      });
    });

    // Settings controls (Host editable, non-host read-only)
    const isHost = Sync.isHost;
    $('selectOvers').value = String(room.settings.overs);
    $('selectWickets').value = String(room.settings.wickets);
    $('selectClock').value = String(room.settings.shotClock);
    $('selectOvers').disabled = !isHost;
    $('selectWickets').disabled = !isHost;
    $('selectClock').disabled = !isHost;
    $('hostStatusTag').textContent = isHost ? 'HOST' : 'VIEW ONLY';
    $('botControls').classList.toggle('hidden', !isHost);
    $('btnStartTournament').classList.toggle('hidden', !isHost);
    $('waitingHostNote').classList.toggle('hidden', isHost);

    $('formatPreview').innerHTML = Tournament.formatLabel(lockedCount);

    if (isHost) {
      $('btnStartTournament').disabled = lockedCount < 2;
      $('startBtnSub').textContent = lockedCount < 2
        ? 'Need 2+ teams locked'
        : `Launch ${lockedCount}-team tournament!`;
    }

    // Roster List
    $('rosterList').innerHTML = room.players.map((p) => {
      const team = p.teamId ? Data.getTeam(p.teamId) : null;
      const dotColor = team ? team.primary : '#475569';
      const role = p.id === room.hostId ? 'HOST' : p.isBot ? 'AI BOT' : 'PLAYER';
      return `
        <li class="roster-item">
          <div class="roster-left">
            <span class="roster-dot" style="background:${dotColor}"></span>
            <span class="roster-name">${escapeHtml(p.name)}${p.id === Sync.clientId ? ' (You)' : ''}</span>
          </div>
          <span class="roster-role">${team ? team.short + ' • ' : ''}${role}</span>
        </li>
      `;
    }).join('');
  }

  /* ---------------------- Toss Renderer ---------------------- */
  function renderToss() {
    const toss = local.room.toss;
    if (!toss) return;
    const tA = Data.getTeam(toss.teamA);
    const tB = Data.getTeam(toss.teamB);
    const callerTeam = Data.getTeam(toss.callerTeam);
    const winnerTeam = toss.winnerTeam ? Data.getTeam(toss.winnerTeam) : null;

    $('tossStageBadge').textContent = toss.stageLabel;
    $('tossTeamA').innerHTML = `
      <div class="toss-badge" style="background:${tA.primary};color:${tA.textOnPrimary}">${tA.short}</div>
      <span class="toss-team-name">${tA.name}</span>
    `;
    $('tossTeamB').innerHTML = `
      <div class="toss-badge" style="background:${tB.primary};color:${tB.textOnPrimary}">${tB.short}</div>
      <span class="toss-team-name">${tB.name}</span>
    `;

    const me = local.room.players.find((p) => p.id === Sync.clientId);
    const myTeam = me ? me.teamId : null;
    const isPlaying = myTeam === toss.teamA || myTeam === toss.teamB;
    const isCaller = myTeam === toss.callerTeam;
    const isWinner = toss.winnerTeam && myTeam === toss.winnerTeam;

    const coinEl = $('tossCoin');
    if (toss.stage === 'flipping' && local.lastTossKey !== toss.flipKey) {
      local.lastTossKey = toss.flipKey;
      coinEl.classList.remove('flipping-heads', 'flipping-tails');
      void coinEl.offsetWidth;
      coinEl.classList.add(toss.coinResult === 'HEADS' ? 'flipping-heads' : 'flipping-tails');
      Audio.playCoinFlip();
    } else if (toss.stage === 'awaiting_call') {
      coinEl.classList.remove('flipping-heads', 'flipping-tails');
    }

    $('tossCallControls').classList.toggle('hidden', !(toss.stage === 'awaiting_call' && isCaller));
    $('tossDecisionControls').classList.toggle('hidden', !(toss.stage === 'awaiting_decision' && isWinner));

    if (toss.stage === 'awaiting_call') {
      $('tossStatusText').textContent = isCaller
        ? `Your call, ${callerTeam.short}! Heads or Tails?`
        : `${callerTeam.short} is calling the coin toss...`;
    } else if (toss.stage === 'flipping') {
      $('tossStatusText').textContent = `${callerTeam.short} called ${toss.call}! Flipping...`;
    } else if (toss.stage === 'awaiting_decision') {
      $('tossStatusText').textContent = isWinner
        ? `It's ${toss.coinResult}! ${winnerTeam.short} won the toss — Bat or Bowl?`
        : `It's ${toss.coinResult}! ${winnerTeam.short} won the toss and is deciding...`;
    } else {
      $('tossStatusText').textContent = `${winnerTeam ? winnerTeam.short : ''} chose to ${toss.decision === 'BAT' ? 'Bat' : 'Bowl'} First!`;
    }

    const specBanner = $('tossSpectatorBanner');
    if (!isPlaying) {
      specBanner.classList.remove('hidden');
      specBanner.textContent = `SPECTATING LIVE — Toss between ${tA.short} & ${tB.short}`;
    } else {
      specBanner.classList.add('hidden');
    }
  }

  /* ---------------------- Live Match / Spectator Renderer ---------------------- */
  function renderMatch() {
    const m = local.room.match;
    if (!m) return;
    const inn = m.innings;
    const batTeam = Data.getTeam(inn.battingTeam);
    const bowlTeam = Data.getTeam(inn.bowlingTeam);

    // Sync canvas colors
    local.stadium.setTeams(batTeam, bowlTeam);
    local.stadium.setChoosing(m.stage === 'picking');

    // Scoreboard header
    $('sbStageBadge').textContent = m.isSuperOver ? `${m.stageLabel} • SUPER OVER` : m.stageLabel;
    $('sbInningsTag').textContent = m.inningsNumber === 1 ? '1ST INNINGS' : '2ND INNINGS • CHASE';

    $('sbBatBadge').textContent = batTeam.short;
    $('sbBatBadge').style.background = batTeam.primary;
    $('sbBatBadge').style.color = batTeam.textOnPrimary;
    $('sbRuns').textContent = String(inn.runs);
    $('sbWickets').textContent = String(inn.wickets);
    $('sbOvers').textContent = `(${Data.formatOvers(inn.balls)}${m.oversLimit > 0 ? '/' + m.oversLimit : ''})`;
    $('sbBatName').textContent = `${batTeam.name} • BAT`;

    $('sbBowlBadge').textContent = bowlTeam.short;
    $('sbBowlBadge').style.background = bowlTeam.primary;
    $('sbBowlBadge').style.color = bowlTeam.textOnPrimary;
    $('sbBowlName').textContent = `${bowlTeam.name} • BOWL`;

    if (m.inningsNumber === 2 && m.innings1Summary) {
      $('sbBowlInfo').textContent = `${bowlTeam.short} ${m.innings1Summary.runs}/${m.innings1Summary.wickets}`;
    } else {
      $('sbBowlInfo').textContent = `WKT LEFT: ${Math.max(0, m.wicketsLimit - inn.wickets)}`;
    }

    // CRR & RRR
    const oversFaced = inn.balls / 6;
    const crr = oversFaced > 0 ? (inn.runs / oversFaced).toFixed(2) : '0.00';
    $('sbCRR').textContent = crr;

    if (m.inningsNumber === 2 && m.target !== null) {
      const need = Math.max(0, m.target - inn.runs);
      const ballsLeft = m.oversLimit > 0 ? Math.max(0, m.oversLimit * 6 - inn.balls) : null;
      $('sbChaseBar').classList.remove('hidden');
      $('sbChaseBar').textContent = ballsLeft !== null
        ? `${batTeam.short} need ${need} ${need === 1 ? 'run' : 'runs'} in ${ballsLeft} ${ballsLeft === 1 ? 'ball' : 'balls'} (Target ${m.target})`
        : `${batTeam.short} need ${need} ${need === 1 ? 'run' : 'runs'} to win (Target ${m.target})`;

      if (ballsLeft !== null && ballsLeft > 0) {
        const rrr = (need / (ballsLeft / 6)).toFixed(2);
        $('sbRRR').textContent = rrr;
        $('sbRRRBox').classList.remove('hidden');
      } else {
        $('sbRRRBox').classList.add('hidden');
      }
    } else {
      $('sbChaseBar').classList.add('hidden');
      $('sbRRRBox').classList.add('hidden');
    }

    // Normalize Firebase RTDB snapshots (Firebase drops empty arrays/null keys)
    if (m.recentBalls && !Array.isArray(m.recentBalls)) m.recentBalls = Object.values(m.recentBalls);
    if (!m.recentBalls) m.recentBalls = [];
    if (m.log && !Array.isArray(m.log)) m.log = Object.values(m.log);
    if (!m.log) m.log = [];
    if (!m.pendingPicks) m.pendingPicks = { batterLocked: false, bowlerLocked: false };

    // This Over chips
    $('recentBalls').innerHTML = m.recentBalls.length === 0
      ? '<span class="panel-sub">—</span>'
      : m.recentBalls.map((b) => `<span class="ball-chip b-${b}">${b}</span>`).join('');

    // Match rules mini
    $('matchRulesMini').textContent = `${m.oversLimit > 0 ? m.oversLimit + ' ov' : 'All Out'} • ${m.wicketsLimit} wkts • ${m.shotClock}s clock`;

    // Commentary ticker + log
    const topComm = m.log[0] ? m.log[0].text : 'Ready for the first ball!';
    $('commentaryText').textContent = topComm;
    $('commentaryLog').innerHTML = m.log.slice(0, 18).map((entry) => `
      <li class="log-item">
        <span class="log-ov">${entry.ov}</span>
        <span class="ball-chip b-${entry.badge}">${entry.badge}</span>
        <span class="log-text">${escapeHtml(entry.text)}</span>
      </li>
    `).join('');

    // Trigger canvas animation & sound ONCE per revealed ball
    if (m.stage === 'revealed' && m.lastReveal && local.lastAnimatedBallKey !== m.lastReveal.ballKey) {
      local.lastAnimatedBallKey = m.lastReveal.ballKey;
      const rev = m.lastReveal;
      local.stadium.playBallAnimation(rev.outcome, rev.runs);
      showOutcomeBanner(rev.bannerText, rev.outcome);

      if (local.lastSoundedBallKey !== rev.ballKey) {
        local.lastSoundedBallKey = rev.ballKey;
        if (rev.outcome === 'dot') Audio.playDot();
        else if (rev.outcome === 'runs') Audio.playRuns(rev.runs);
        else if (rev.outcome === 'four') Audio.playFour();
        else if (rev.outcome === 'six') Audio.playSix();
        else if (rev.outcome === 'wicket') Audio.playWicket();
      }
    }

    // Innings break overlay
    const ib = $('inningsBreakOverlay');
    if (m.stage === 'innings_break' && m.innings1Summary) {
      ib.classList.remove('hidden');
      const s1 = m.innings1Summary;
      $('ibScoreTitle').textContent = `${s1.battingTeam} ${s1.runs}/${s1.wickets} (${Data.formatOvers(s1.balls)})`;
      const ballsTxt = m.oversLimit > 0 ? `from ${m.oversLimit * 6} balls` : 'before all out';
      $('ibTargetText').innerHTML = `${s1.bowlingTeam} need <strong>${m.target} runs</strong> ${ballsTxt}`;
      const rrr = m.oversLimit > 0 ? (m.target / m.oversLimit).toFixed(2) : 'Unlimited';
      $('ibMeta').textContent = `Required Run Rate: ${rrr}`;
    } else {
      ib.classList.add('hidden');
    }

    renderRevealCards();
    renderPickerControls();
    startOrUpdateShotClockUI();
  }

  function showOutcomeBanner(text, outcome) {
    const el = $('outcomeBanner');
    el.textContent = text;
    el.className = `outcome-banner ${outcome}`;
    setTimeout(() => {
      el.classList.add('hidden');
    }, 1400);
  }

  function renderRevealCards() {
    const m = local.room && local.room.match;
    if (!m) return;
    const myRole = getMyMatchRole();
    const ballKey = getCurrentBallKey();
    const iLockedThisBall = local.mySubmittedBallKey === ballKey;

    $('revealBatTeam').textContent = m.innings.battingTeam;
    $('revealBowlTeam').textContent = m.innings.bowlingTeam;

    const batCard = $('revealBatCard');
    const bowlCard = $('revealBowlCard');
    batCard.className = 'reveal-card';
    bowlCard.className = 'reveal-card';

    if (m.stage === 'revealed' && m.lastReveal) {
      const r = m.lastReveal;
      $('revealBatNum').textContent = String(r.batterNum);
      $('revealBowlNum').textContent = String(r.bowlerNum);
      $('revealBatState').textContent = r.outcome === 'wicket' ? 'OUT!' : r.outcome === 'dot' ? 'DOT' : `+${r.runs}`;
      $('revealBowlState').textContent = r.outcome === 'wicket' ? 'WICKET!' : 'BALL';
      batCard.classList.add(r.outcome === 'wicket' ? 'out' : 'revealed');
      bowlCard.classList.add(r.outcome === 'wicket' ? 'out' : 'revealed');
      return;
    }

    // Hidden simultaneous mode: NEVER reveal opponent's number!
    const batLocked = m.pendingPicks.batterLocked;
    const bowlLocked = m.pendingPicks.bowlerLocked;

    if (myRole === 'batter' && iLockedThisBall) {
      $('revealBatNum').textContent = String(local.mySubmittedPick);
      $('revealBatState').textContent = 'Your pick';
      batCard.classList.add('locked');
    } else {
      $('revealBatNum').textContent = batLocked ? '●' : '?';
      $('revealBatState').textContent = batLocked ? 'Locked in!' : 'Choosing...';
      if (batLocked) batCard.classList.add('locked');
    }

    if (myRole === 'bowler' && iLockedThisBall) {
      $('revealBowlNum').textContent = String(local.mySubmittedPick);
      $('revealBowlState').textContent = 'Your pick';
      bowlCard.classList.add('locked');
    } else {
      $('revealBowlNum').textContent = bowlLocked ? '●' : '?';
      $('revealBowlState').textContent = bowlLocked ? 'Locked in!' : 'Choosing...';
      if (bowlLocked) bowlCard.classList.add('locked');
    }
  }

  function renderPickerControls() {
    const m = local.room && local.room.match;
    if (!m) return;
    const myRole = getMyMatchRole();

    if (!myRole) {
      // Spectator Mode!
      $('playerControls').classList.add('hidden');
      $('spectatorBanner').classList.remove('hidden');
      const nextFx = Tournament.getNextFixtureAfter(local.room.tournament, m.fixtureId);
      if (nextFx && nextFx.teamA && nextFx.teamB) {
        $('spectatorUpNext').textContent = `Up Next: ${nextFx.teamA} vs ${nextFx.teamB} (${nextFx.stageLabel})`;
      } else if (nextFx) {
        $('spectatorUpNext').textContent = `Up Next: ${nextFx.stageLabel}`;
      } else {
        $('spectatorUpNext').textContent = 'Grand Final — Trophy on the line!';
      }
      return;
    }

    // Active Player controls
    $('playerControls').classList.remove('hidden');
    $('spectatorBanner').classList.add('hidden');

    const roleBadge = $('myRoleBadge');
    roleBadge.textContent = myRole === 'batter' ? 'YOU ARE BATTING' : 'YOU ARE BOWLING';
    roleBadge.classList.toggle('bowling', myRole === 'bowler');

    const ballKey = getCurrentBallKey();
    const isPicking = m.stage === 'picking';
    const hasLocked = local.mySubmittedBallKey === ballKey;

    if (!isPicking) {
      $('pickerPrompt').textContent = m.stage === 'innings_break' ? 'Switching innings...' : 'Revealing result...';
    } else if (hasLocked) {
      $('pickerPrompt').textContent = `Locked ${local.mySubmittedPick}! Waiting for opponent...`;
    } else {
      $('pickerPrompt').textContent = myRole === 'batter'
        ? 'Pick 0–6 to score (avoid matching!)'
        : 'Pick 0–6 to take a wicket!';
    }

    $('numGrid').querySelectorAll('.num-btn').forEach((btn) => {
      const val = parseInt(btn.dataset.num, 10);
      btn.disabled = !isPicking || hasLocked;
      btn.classList.toggle('selected', hasLocked && local.mySubmittedPick === val);
    });
  }

  function startOrUpdateShotClockUI() {
    clearInterval(local.timerInterval);
    const tick = () => {
      const m = local.room && local.room.match;
      if (!m || m.stage !== 'picking') {
        $('sbTimer').textContent = '--';
        $('clockRingFg').style.strokeDashoffset = '0';
        $('sbClockWrap').classList.remove('urgent');
        return;
      }
      const totalMs = m.shotClock * 1000;
      const remMs = Math.max(0, m.deadlineTs - Date.now());
      const sec = Math.ceil(remMs / 1000);
      $('sbTimer').textContent = String(sec);
      const frac = 1 - remMs / totalMs;
      const circ = 97.4;
      $('clockRingFg').style.strokeDashoffset = String(Math.max(0, Math.min(circ, circ * frac)));
      const urgent = sec <= 3 && sec > 0;
      $('sbClockWrap').classList.toggle('urgent', urgent);
      if (urgent && local.lastUrgentSec !== sec && getMyMatchRole()) {
        local.lastUrgentSec = sec;
        Audio.playTickUrgent();
      }
    };
    tick();
    local.timerInterval = setInterval(tick, 120);
  }

  /* ---------------------- Post-Match Renderer ---------------------- */
  function renderPostMatch() {
    const pm = local.room.lastPostMatch;
    if (!pm) return;
    const res = pm.result;
    const winnerTeam = res.winner ? Data.getTeam(res.winner) : null;

    $('pmStageBadge').textContent = `${pm.stageLabel} • RESULT`;
    const badge = $('pmWinnerBadge');
    if (winnerTeam) {
      badge.textContent = winnerTeam.short;
      badge.style.background = winnerTeam.primary;
      badge.style.color = winnerTeam.textOnPrimary;
    } else {
      badge.textContent = 'TIE';
      badge.style.background = '#334155';
      badge.style.color = '#fff';
    }

    $('pmHeadline').textContent = pm.marginText;
    $('pmMargin').textContent = res.superOverWinner ? 'Decided by a thrilling Super Over!' : 'Points Table & NRR updated!';

    const i1 = res.innings1;
    const i2 = res.innings2;
    $('pmScores').innerHTML = `
      <div class="pm-score-box">
        <div class="team">${i1.battingTeam}</div>
        <div class="val">${i1.runs}/${i1.wickets}</div>
        <div class="ov">${Data.formatOvers(i1.balls)} overs</div>
      </div>
      <div class="pm-score-box">
        <div class="team">${i2.battingTeam}</div>
        <div class="val">${i2.runs}/${i2.wickets}</div>
        <div class="ov">${Data.formatOvers(i2.balls)} overs</div>
      </div>
    `;

    if (pm.tournamentComplete) {
      $('pmUpNext').innerHTML = '🏆 <strong>Champion crowned!</strong> Head to the Trophy Podium!';
      $('btnNextMatch').textContent = 'Open Trophy Podium';
    } else if (pm.nextFixture && pm.nextFixture.teamA && pm.nextFixture.teamB) {
      $('pmUpNext').innerHTML = `Up Next: <strong>${pm.nextFixture.teamA} vs ${pm.nextFixture.teamB}</strong> (${pm.nextFixture.stageLabel})`;
    } else if (pm.nextFixture) {
      $('pmUpNext').innerHTML = `Up Next: <strong>${pm.nextFixture.stageLabel}</strong>`;
    }

    clearInterval(local.hostPostMatchCountdown);
    const updateCd = () => {
      const s = Math.max(0, Math.ceil((pm.autoAdvanceAt - Date.now()) / 1000));
      if (!pm.tournamentComplete) {
        $('btnNextMatch').innerHTML = Sync.isHost
          ? `Next Match (${s}s)`
          : `Starting in ${s}s...`;
      }
      $('btnNextMatch').disabled = !Sync.isHost;
    };
    updateCd();
    local.hostPostMatchCountdown = setInterval(updateCd, 300);
  }

  /* ---------------------- Champion Podium Renderer ---------------------- */
  function renderChampion() {
    const t = local.room.tournament;
    if (!t || !t.champion) return;
    const champ = Data.getTeam(t.champion);
    const runner = Data.getTeam(t.runnerUp);

    $('champBadge').textContent = champ.short;
    $('champBadge').style.background = champ.primary;
    $('champBadge').style.color = champ.textOnPrimary;
    $('champName').textContent = champ.name;
    $('champSub').textContent = champ.tagline ? `${champ.tagline}! — Champions!` : 'Lifted the IPL Hand Cricket Trophy!';

    $('podiumRow').innerHTML = `
      <div class="podium-box">
        <span>CHAMPION</span>
        <strong style="color:#ffe066">🥇 ${champ.short}</strong>
      </div>
      <div class="podium-box">
        <span>RUNNER-UP</span>
        <strong>🥈 ${runner.short}</strong>
      </div>
    `;

    // Fun tournament highlight stats
    const allStats = Object.values(t.stats || {});
    const bestScore = allStats.slice().sort((a, b) => b.highestScore - a.highestScore)[0];
    const mostRuns = allStats.slice().sort((a, b) => b.totalRuns - a.totalRuns)[0];
    const mostWkts = allStats.slice().sort((a, b) => b.totalWickets - a.totalWickets)[0];
    $('champStats').innerHTML = `
      Highest Total: <strong>${bestScore ? bestScore.teamId + ' (' + bestScore.highestScore + ')' : '—'}</strong> •
      Most Runs: <strong>${mostRuns ? mostRuns.teamId + ' (' + mostRuns.totalRuns + ')' : '—'}</strong> •
      Most Wickets: <strong>${mostWkts ? mostWkts.teamId + ' (' + mostWkts.totalWickets + ')' : '—'}</strong>
    `;

    $('btnNewTournament').textContent = Sync.isHost ? 'Rematch / Back to Room' : 'Leave to Lobby';
  }

  /* ---------------------- Tournament Hub (Fixtures, Bracket, Points) ---------------------- */
  function renderTournamentHub() {
    const t = local.room && local.room.tournament;
    if (!t) return;

    // Bracket cards (for Finals & Playoffs)
    const playoffFixtures = t.fixtures.filter((f) => f.stage !== 'LEAGUE');
    $('bracketView').innerHTML = playoffFixtures.map((f) => {
      const aLabel = f.teamA || f.placeholderA || 'TBD';
      const bLabel = f.teamB || f.placeholderB || 'TBD';
      const winA = f.result && f.result.winner === f.teamA;
      const winB = f.result && f.result.winner === f.teamB;
      const cls = f.status === 'active' ? 'active' : f.status === 'completed' ? 'done' : '';
      return `
        <div class="bracket-card ${cls}">
          <div class="bk-stage">${f.stageLabel}</div>
          <div class="bk-team ${winA ? 'winner' : ''}"><span>${aLabel}</span><span>${winA ? '✓' : ''}</span></div>
          <div class="bk-team ${winB ? 'winner' : ''}"><span>${bLabel}</span><span>${winB ? '✓' : ''}</span></div>
          ${f.result ? `<div class="bk-res">${Tournament.formatMargin(f.result)}</div>` : ''}
        </div>
      `;
    }).join('');

    // Complete Match Schedule with Resting Teams pills
    $('fixturesList').innerHTML = t.fixtures.map((f) => {
      const statusCls = f.status === 'active' ? 'active' : f.status === 'completed' ? 'completed' : '';
      const tag = f.status === 'active'
        ? '<span class="fx-tag live">LIVE</span>'
        : f.status === 'completed'
        ? '<span class="fx-tag done">DONE</span>'
        : f.status === 'locked'
        ? '<span class="fx-tag">TBD</span>'
        : '<span class="fx-tag">UPCOMING</span>';
      const aLabel = f.teamA || f.placeholderA || 'TBD';
      const bLabel = f.teamB || f.placeholderB || 'TBD';
      const restTxt = f.restingTeams && f.restingTeams.length > 0
        ? `Resting: ${f.restingTeams.join(', ')}`
        : '';
      const resTxt = f.result ? Tournament.formatMargin(f.result) : '';
      return `
        <div class="fixture-row ${statusCls}">
          <div class="fx-top">
            <div class="fx-matchup">${f.number}. ${aLabel} <span style="color:var(--text-muted);font-size:11px">vs</span> ${bLabel}</div>
            ${tag}
          </div>
          <div class="fx-sub">
            <span>${f.stageLabel}${resTxt ? ' • ' + resTxt : ''}</span>
            <span>${restTxt}</span>
          </div>
        </div>
      `;
    }).join('');

    // Points & NRR Table
    const rows = Tournament.computeStandings(t);
    const leagueDone = t.fixtures.filter((f) => f.stage === 'LEAGUE').every((f) => f.status === 'completed');
    const qualifyCutoff = t.format === 'IPL_PLAYOFFS' ? 4 : 2;

    $('pointsTableBody').innerHTML = rows.map((r, idx) => {
      const team = Data.getTeam(r.teamId);
      const isQual = idx < qualifyCutoff;
      const nrrStr = (r.nrr >= 0 ? '+' : '') + r.nrr.toFixed(3);
      const nrrCls = r.nrr >= 0 ? 'nrr-pos' : 'nrr-neg';
      let badge = '';
      if (leagueDone && t.format !== 'DIRECT_FINAL') {
        badge = isQual
          ? '<span class="pt-badge">Q</span>'
          : '<span class="pt-badge elim">E</span>';
      }
      return `
        <tr class="${isQual && t.format !== 'DIRECT_FINAL' ? 'qualified' : leagueDone ? 'eliminated' : ''}">
          <td>${idx + 1}</td>
          <td>
            <div class="pt-team">
              <span class="pt-dot" style="background:${team.primary}"></span>
              <span>${team.short}</span>
              ${badge}
            </div>
          </td>
          <td>${r.mp}</td>
          <td>${r.won}</td>
          <td>${r.lost}</td>
          <td>${r.tied}</td>
          <td><strong>${r.pts}</strong></td>
          <td class="${nrrCls}">${nrrStr}</td>
        </tr>
      `;
    }).join('');
  }

  /* ---------------------- Champion Confetti Canvas ---------------------- */
  function startChampionConfetti() {
    stopChampionConfetti();
    const canvas = $('confettiCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const resize = () => {
      const r = canvas.parentElement.getBoundingClientRect();
      canvas.width = r.width || 500;
      canvas.height = r.height || 400;
    };
    resize();

    const champTeam = local.room && local.room.tournament ? Data.getTeam(local.room.tournament.champion) : null;
    const colors = champTeam
      ? [champTeam.primary, champTeam.secondary, '#ffe066', '#ffffff', '#f59e0b']
      : ['#ffe066', '#38bdf8', '#f472b6', '#22c55e'];

    local.confettiParticles = Array.from({ length: 75 }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height - canvas.height * 0.4,
      vx: (Math.random() - 0.5) * 60,
      vy: 55 + Math.random() * 90,
      size: 5 + Math.random() * 6,
      rot: Math.random() * Math.PI,
      vrot: (Math.random() - 0.5) * 6,
      color: colors[Math.floor(Math.random() * colors.length)]
    }));

    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      local.confettiParticles.forEach((p) => {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vrot * dt;
        if (p.y > canvas.height + 12) {
          p.y = -12;
          p.x = Math.random() * canvas.width;
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.55);
        ctx.restore();
      });
      local.confettiRaf = requestAnimationFrame(tick);
    };
    local.confettiRaf = requestAnimationFrame(tick);
  }

  function stopChampionConfetti() {
    if (local.confettiRaf) {
      cancelAnimationFrame(local.confettiRaf);
      local.confettiRaf = null;
    }
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[c]));
  }

  // Boot once DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
