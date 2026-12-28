/* ==========================================================================
   js/data.js — Authentic IPL Franchises, Constants & Commentary Templates
   ========================================================================== */
(function (global) {
  'use strict';

  const IPLHC = (global.IPLHC = global.IPLHC || {});

  const IPL_TEAMS = [
    {
      id: 'CSK',
      name: 'Chennai Super Kings',
      short: 'CSK',
      primary: '#F9CD05',
      secondary: '#005DA0',
      textOnPrimary: '#111827',
      crowdColors: ['#F9CD05', '#FFE866', '#005DA0'],
      tagline: 'Whistle Podu'
    },
    {
      id: 'MI',
      name: 'Mumbai Indians',
      short: 'MI',
      primary: '#004BA0',
      secondary: '#D1AB3E',
      textOnPrimary: '#FFFFFF',
      crowdColors: ['#004BA0', '#1D74D6', '#D1AB3E'],
      tagline: 'Duniya Hila Denge'
    },
    {
      id: 'RCB',
      name: 'Royal Challengers Bengaluru',
      short: 'RCB',
      primary: '#D71920',
      secondary: '#1B1F23',
      textOnPrimary: '#FFFFFF',
      crowdColors: ['#D71920', '#FF3B44', '#1F2937'],
      tagline: 'Ee Sala Cup Namde'
    },
    {
      id: 'KKR',
      name: 'Kolkata Knight Riders',
      short: 'KKR',
      primary: '#3A225D',
      secondary: '#D4AF37',
      textOnPrimary: '#FFFFFF',
      crowdColors: ['#4C2C7A', '#3A225D', '#F5D061'],
      tagline: 'Korbo Lorbo Jeetbo'
    },
    {
      id: 'SRH',
      name: 'Sunrisers Hyderabad',
      short: 'SRH',
      primary: '#F26522',
      secondary: '#1A1A1A',
      textOnPrimary: '#FFFFFF',
      crowdColors: ['#F26522', '#FF8547', '#27272A'],
      tagline: 'Rise Up'
    },
    {
      id: 'RR',
      name: 'Rajasthan Royals',
      short: 'RR',
      primary: '#EA1A85',
      secondary: '#1C3F95',
      textOnPrimary: '#FFFFFF',
      crowdColors: ['#EA1A85', '#FF55AC', '#1C3F95'],
      tagline: 'Halla Bol'
    },
    {
      id: 'DC',
      name: 'Delhi Capitals',
      short: 'DC',
      primary: '#17479E',
      secondary: '#EF1B23',
      textOnPrimary: '#FFFFFF',
      crowdColors: ['#17479E', '#3B82F6', '#EF1B23'],
      tagline: 'Roar Macha'
    },
    {
      id: 'PBKS',
      name: 'Punjab Kings',
      short: 'PBKS',
      primary: '#DD1F2D',
      secondary: '#D4AF37',
      textOnPrimary: '#FFFFFF',
      crowdColors: ['#DD1F2D', '#F43F5E', '#E5C158'],
      tagline: 'Sadda Punjab'
    },
    {
      id: 'LSG',
      name: 'Lucknow Super Giants',
      short: 'LSG',
      primary: '#00A8E8',
      secondary: '#E64A19',
      textOnPrimary: '#FFFFFF',
      crowdColors: ['#00A8E8', '#38BDF8', '#F97316'],
      tagline: 'Ab Apni Baari Hai'
    },
    {
      id: 'GT',
      name: 'Gujarat Titans',
      short: 'GT',
      primary: '#1B2133',
      secondary: '#C9A24B',
      textOnPrimary: '#FFFFFF',
      crowdColors: ['#293452', '#1B2133', '#D4AF37'],
      tagline: 'Aava De'
    }
  ];

  const TEAM_MAP = IPL_TEAMS.reduce((acc, t) => {
    acc[t.id] = t;
    return acc;
  }, {});

  const BOT_NAMES = [
    'AI Captain',
    'Robo Dhoni',
    'Bot Kohli',
    'Cyber Rohit',
    'Turbo Gill',
    'Neo Russell',
    'Mecha Rashid',
    'Alpha Iyer',
    'Byte Samson',
    'Omega Buttler'
  ];

  const EMOJIS = ['🔥', '😂', '👏', '😱', '🏏'];

  const COMMENTARY = {
    dot: [
      '{bat} shoulders arms! Calm dot ball to {bowl}.',
      'Left alone outside off — smart cricket from {bat}.',
      'Tight line from {bowl}, {bat} leaves it to the keeper.',
      'No risk taken! {bat} defends solidly with a 0.'
    ],
    1: [
      '{bat} nudges a quick single into the gap!',
      'Soft hands, sharp running — 1 run added.',
      'Worked away to mid-wicket for an easy single.'
    ],
    2: [
      'Punched into the deep! Good hustle for a couple.',
      '{bat} splits the infield, they race back for 2!',
      'Neat placement behind square — 2 runs.'
    ],
    3: [
      'Pierced the gap! They sprint hard for THREE!',
      'Long chase in the outfield, brilliant running for 3!',
      'Timed smoothly into the deep pocket — 3 runs added.'
    ],
    4: [
      'FOUR! Cracked past a diving fielder to the rope!',
      'FOUR! Pure timing from {bat}, races across the turf!',
      'BOUNDARY! {bowl} misses the mark and {bat} punishes it for 4!',
      'Shot of the match! Bullet drive rockets into the fence!'
    ],
    5: [
      'FIVE! Misfield mayhem + brilliant running between the wickets!',
      'Unbelievable! {bat} sneaks a rare FIVE!',
      'Chaos in the deep — FIVE runs to {bat}!'
    ],
    6: [
      'SIX!! Launched MILES into the stands!',
      'MASSIVE MAXIMUM! {bat} sends {bowl} straight into the crowd!',
      'BOOM! Out of the park — huge SIX!',
      'CLEAN STRIKE! Ball sails in orbit right over the rope!'
    ],
    wicket: [
      'OUT!! Timber! {bowl} reads {bat} perfectly — both picked {num}!',
      'WICKET! Stumps shattered! Bails go flying on {num} vs {num}!',
      'BOWLED HIM! Genius mind game by {bowl}, matching {num}!',
      'GONE! Crowd erupts as {bowl} traps {bat} on {num}!'
    ]
  };

  function hexToRgba(hex, alpha) {
    const clean = hex.replace('#', '');
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function getTeam(id) {
    return TEAM_MAP[id] || {
      id: id || 'TBD',
      name: id || 'TBD',
      short: id || 'TBD',
      primary: '#334155',
      secondary: '#94a3b8',
      textOnPrimary: '#FFFFFF',
      crowdColors: ['#475569', '#64748b', '#94a3b8'],
      tagline: ''
    };
  }

  function pickCommentary(outcomeKey, vars) {
    const list = COMMENTARY[outcomeKey] || COMMENTARY.dot;
    const raw = list[Math.floor(Math.random() * list.length)];
    return raw
      .replace(/\{bat\}/g, vars.bat || 'Batter')
      .replace(/\{bowl\}/g, vars.bowl || 'Bowler')
      .replace(/\{num\}/g, String(vars.num ?? ''));
  }

  function formatOvers(balls) {
    const complete = Math.floor(balls / 6);
    const rem = balls % 6;
    return `${complete}.${rem}`;
  }

  function generateRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    return code;
  }

  IPLHC.Data = {
    IPL_TEAMS,
    TEAM_MAP,
    BOT_NAMES,
    EMOJIS,
    hexToRgba,
    getTeam,
    pickCommentary,
    formatOvers,
    generateRoomCode
  };
})(window);
