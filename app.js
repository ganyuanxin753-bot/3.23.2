﻿(() => {
  "use strict";

  const COLS = 32;
  const ONE_HOUR_MS = 60 * 60 * 1000;

  const SHAPES = [
    [[1, 1, 1, 1]],
    [[1, 1], [1, 1]],
    [[0, 1, 0], [1, 1, 1]],
    [[1, 0, 0], [1, 1, 1]],
    [[0, 0, 1], [1, 1, 1]],
    [[0, 1, 1], [1, 1, 0]],
    [[1, 1, 0], [0, 1, 1]]
  ];

  const CELL_THEMES = [
    {
      kind: "forest",
      base: "#5c6d43",
      accent: "#8fa46a",
      detail: "#b77248",
      glow: "#eef4d3"
    },
    {
      kind: "stone",
      base: "#8c847a",
      accent: "#7da06a",
      detail: "#c6d7cf",
      glow: "#eef2f0"
    },
    {
      kind: "autumn",
      base: "#f0e7d3",
      accent: "#d7a14b",
      detail: "#b8673f",
      glow: "#fbf6e8"
    },
    {
      kind: "flora",
      base: "#edf1e9",
      accent: "#9caf6c",
      detail: "#8f89c8",
      glow: "#ffffff"
    }
  ];

  const canvas = document.getElementById("board") || document.getElementById("gameLayer");
  if (!canvas) {
    console.error("Canvas not found: #board or #gameLayer is required.");
    return;
  }
  const ctx = canvas.getContext("2d", { alpha: true });

  const bgm = document.getElementById("bgm");
  const voiceStatusEl = document.getElementById("voiceStatus");
  const audioStatusEl = document.getElementById("audioStatus");
  const unlockBtn = document.getElementById("unlockBtn");

  let viewW = window.innerWidth;
  let viewH = window.innerHeight;
  let rows = 0;
  let cellW = 0;
  let cellH = 0;
  let boardHeight = 0;

  updateBoardMetrics();

  const state = {
    board: createBoard(),
    active: null,
    blockCount: 0,
    filled: false,
    lastTick: performance.now(),
    dropAccumulator: 0
  };

  let recognition = null;
  let voiceEnabled = true;
  let voiceReady = false;
  let mediaActive = false;
  let commandQueue = [];
  let queueRunning = false;
  let lastRecognizedKey = "";
  let lastRecognizedAt = 0;
  let lastCommandAtByType = {};

  const COMMAND_STEP_MS = 40;
  const COMMAND_DEDUP_MS = 420;
  const COMMAND_COOLDOWN_MS = {
    left: 950,
    right: 950,
    rotate: 950
  };

  function updateBoardMetrics() {
    const nextCellSize = viewW / COLS;
    rows = Math.max(1, Math.floor(viewH / nextCellSize));
    cellW = nextCellSize;
    cellH = nextCellSize;
    boardHeight = rows * cellH;
  }

  function getDropStepMs() {
    return ONE_HOUR_MS / rows;
  }

  function setStatus(el, text) {
    if (el) {
      el.textContent = text;
    } else {
      console.log(text);
    }
  }

  function createBoard() {
    return Array.from({ length: rows }, () => Array(COLS).fill(null));
  }

  function cloneShape(shape) {
    return shape.map((row) => row.slice());
  }

  function rotateCCW(matrix) {
    const h = matrix.length;
    const w = matrix[0].length;
    const out = Array.from({ length: w }, () => Array(h).fill(null));
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        out[w - 1 - x][y] = matrix[y][x];
      }
    }
    return out;
  }

  function createCellStyle() {
    return {
      themeIndex: Math.floor(Math.random() * CELL_THEMES.length),
      seed: Math.floor(Math.random() * 0x7fffffff),
      resinAlpha: 0.68 + Math.random() * 0.14,
      glossAlpha: 0.18 + Math.random() * 0.14
    };
  }

  function createCellStyleMatrix(matrix) {
    return matrix.map((row) => row.map((value) => (value ? createCellStyle() : null)));
  }

  function createPiece() {
    const idx = Math.floor(Math.random() * SHAPES.length);
    const matrix = cloneShape(SHAPES[idx]);
    return {
      matrix,
      cellStyles: createCellStyleMatrix(matrix),
      x: Math.floor((COLS - matrix[0].length) / 2),
      y: 0
    };
  }

  function canPlace(matrix, ox, oy) {
    for (let y = 0; y < matrix.length; y += 1) {
      for (let x = 0; x < matrix[y].length; x += 1) {
        if (!matrix[y][x]) continue;
        const bx = ox + x;
        const by = oy + y;
        if (bx < 0 || bx >= COLS || by >= rows) return false;
        if (by >= 0 && state.board[by][bx]) return false;
      }
    }
    return true;
  }

  function spawnPiece() {
    const piece = createPiece();
    if (!canPlace(piece.matrix, piece.x, piece.y)) {
      state.filled = true;
      state.active = null;
      return;
    }
    state.active = piece;
  }

  function lockPiece() {
    if (!state.active) return;
    const { matrix, cellStyles, x: px, y: py } = state.active;
    for (let y = 0; y < matrix.length; y += 1) {
      for (let x = 0; x < matrix[y].length; x += 1) {
        if (!matrix[y][x]) continue;
        const by = py + y;
        const bx = px + x;
        if (by >= 0 && by < rows && bx >= 0 && bx < COLS) {
          state.board[by][bx] = cellStyles[y][x];
        }
      }
    }
    state.blockCount += 1;
    spawnPiece();
  }

  function moveActive(dx) {
    if (!state.active || state.filled) return;
    const nx = state.active.x + dx;
    if (canPlace(state.active.matrix, nx, state.active.y)) {
      state.active.x = nx;
    }
  }

  function rotateActive() {
    if (!state.active || state.filled) return;
    const rotated = rotateCCW(state.active.matrix);
    const kicks = [0, -1, 1, -2, 2];
    const minVisibleY = Math.min(
      ...rotated.map((row, y) => (row.some(Boolean) ? y : Infinity)).filter(Number.isFinite)
    );
    for (let i = 0; i < kicks.length; i += 1) {
      const k = kicks[i];
      const nextY = Math.max(0, state.active.y - minVisibleY);
      if (canPlace(rotated, state.active.x + k, nextY)) {
        state.active.matrix = rotated;
        state.active.cellStyles = rotateCCW(state.active.cellStyles);
        state.active.x += k;
        state.active.y = nextY;
        return;
      }
    }
  }

  function softDropOnce() {
    if (!state.active || state.filled) return;
    const ny = state.active.y + 1;
    if (canPlace(state.active.matrix, state.active.x, ny)) {
      state.active.y = ny;
    } else {
      lockPiece();
    }
  }

  function toRgba(hex, alpha) {
    const clean = hex.replace("#", "");
    const value = parseInt(clean, 16);
    const r = (value >> 16) & 255;
    const g = (value >> 8) & 255;
    const b = value & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function createPrng(seed) {
    let value = seed >>> 0;
    return () => {
      value = (value * 1664525 + 1013904223) >>> 0;
      return value / 4294967296;
    };
  }

  function roundedRectPath(px, py, w, h, radius) {
    const r = Math.max(1, Math.min(radius, w * 0.5, h * 0.5));
    ctx.beginPath();
    ctx.moveTo(px + r, py);
    ctx.arcTo(px + w, py, px + w, py + h, r);
    ctx.arcTo(px + w, py + h, px, py + h, r);
    ctx.arcTo(px, py + h, px, py, r);
    ctx.arcTo(px, py, px + w, py, r);
    ctx.closePath();
  }

  function drawForestMotif(px, py, w, h, theme, rand) {
    for (let i = 0; i < 2; i += 1) {
      const startX = px + w * (0.2 + rand() * 0.6);
      const startY = py + h * (0.95 - rand() * 0.15);
      const topY = py + h * (0.15 + rand() * 0.25);
      ctx.strokeStyle = toRgba(theme.accent, 0.34);
      ctx.lineWidth = Math.max(1, w * 0.045);
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.quadraticCurveTo(startX - w * 0.08, py + h * 0.55, startX + w * 0.06, topY);
      ctx.stroke();
    }

    ctx.fillStyle = toRgba(theme.detail, 0.28);
    for (let i = 0; i < 3; i += 1) {
      const mx = px + w * (0.18 + rand() * 0.64);
      const my = py + h * (0.32 + rand() * 0.5);
      const rw = w * (0.12 + rand() * 0.12);
      const rh = h * (0.08 + rand() * 0.1);
      ctx.beginPath();
      ctx.ellipse(mx, my, rw, rh, rand() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = toRgba(theme.glow, 0.24);
    ctx.lineWidth = Math.max(1, w * 0.022);
    for (let i = 0; i < 3; i += 1) {
      const fx = px + w * (0.16 + rand() * 0.68);
      const fy = py + h * (0.24 + rand() * 0.54);
      const len = h * (0.12 + rand() * 0.12);
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx + w * 0.1, fy + len);
      ctx.moveTo(fx, fy + len * 0.3);
      ctx.lineTo(fx - w * 0.06, fy + len * 0.55);
      ctx.moveTo(fx + w * 0.04, fy + len * 0.56);
      ctx.lineTo(fx + w * 0.11, fy + len * 0.78);
      ctx.stroke();
    }
  }

  function drawStoneMotif(px, py, w, h, theme, rand) {
    ctx.strokeStyle = toRgba(theme.base, 0.28);
    ctx.lineWidth = Math.max(1, w * 0.04);
    for (let i = 0; i < 3; i += 1) {
      const y1 = py + h * (0.18 + rand() * 0.64);
      ctx.beginPath();
      ctx.moveTo(px + w * rand() * 0.3, y1);
      ctx.lineTo(px + w * (0.35 + rand() * 0.2), y1 + h * (-0.08 + rand() * 0.16));
      ctx.lineTo(px + w * (0.65 + rand() * 0.2), y1 + h * (-0.04 + rand() * 0.14));
      ctx.stroke();
    }

    ctx.fillStyle = toRgba(theme.accent, 0.24);
    ctx.beginPath();
    ctx.ellipse(px + w * (0.25 + rand() * 0.2), py + h * 0.84, w * 0.22, h * 0.11, 0.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = toRgba(theme.detail, 0.14);
    for (let i = 0; i < 5; i += 1) {
      const cx = px + w * (0.12 + rand() * 0.76);
      const cy = py + h * (0.12 + rand() * 0.72);
      const rw = w * (0.04 + rand() * 0.05);
      const rh = h * (0.02 + rand() * 0.04);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rw, rh, rand() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawAutumnMotif(px, py, w, h, theme, rand) {
    for (let i = 0; i < 2; i += 1) {
      const cx = px + w * (0.28 + rand() * 0.46);
      const cy = py + h * (0.28 + rand() * 0.42);
      const size = w * (0.17 + rand() * 0.08);
      ctx.fillStyle = toRgba(i === 0 ? theme.accent : theme.detail, 0.26);
      ctx.beginPath();
      ctx.moveTo(cx, cy - size);
      ctx.bezierCurveTo(cx + size * 0.8, cy - size * 0.3, cx + size * 0.7, cy + size * 0.6, cx, cy + size);
      ctx.bezierCurveTo(cx - size * 0.7, cy + size * 0.6, cx - size * 0.8, cy - size * 0.3, cx, cy - size);
      ctx.fill();

      ctx.strokeStyle = toRgba(theme.detail, 0.22);
      ctx.lineWidth = Math.max(1, w * 0.02);
      ctx.beginPath();
      ctx.moveTo(cx, cy - size * 0.88);
      ctx.lineTo(cx, cy + size * 0.84);
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + size * 0.42, cy - size * 0.16);
      ctx.moveTo(cx, cy + size * 0.18);
      ctx.lineTo(cx - size * 0.4, cy + size * 0.04);
      ctx.stroke();
    }
  }

  function drawFloraMotif(px, py, w, h, theme, rand) {
    ctx.strokeStyle = toRgba(theme.accent, 0.3);
    ctx.lineWidth = Math.max(1, w * 0.036);
    ctx.beginPath();
    ctx.moveTo(px + w * 0.5, py + h * 0.92);
    ctx.quadraticCurveTo(px + w * (0.35 + rand() * 0.3), py + h * 0.54, px + w * (0.44 + rand() * 0.12), py + h * 0.26);
    ctx.stroke();

    ctx.fillStyle = toRgba(theme.detail, 0.32);
    for (let i = 0; i < 4; i += 1) {
      const fx = px + w * (0.2 + rand() * 0.6);
      const fy = py + h * (0.18 + rand() * 0.66);
      ctx.beginPath();
      ctx.arc(fx, fy, w * 0.045, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = toRgba(theme.accent, 0.18);
    ctx.beginPath();
    ctx.ellipse(px + w * 0.5, py + h * 0.9, w * 0.32, h * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawResinDetails(px, py, w, h, theme, style) {
    const rand = createPrng(style.seed);

    if (theme.kind === "forest") drawForestMotif(px, py, w, h, theme, rand);
    if (theme.kind === "stone") drawStoneMotif(px, py, w, h, theme, rand);
    if (theme.kind === "autumn") drawAutumnMotif(px, py, w, h, theme, rand);
    if (theme.kind === "flora") drawFloraMotif(px, py, w, h, theme, rand);

    for (let i = 0; i < 8; i += 1) {
      ctx.fillStyle = toRgba(theme.glow, 0.04 + rand() * 0.05);
      ctx.beginPath();
      ctx.arc(
        px + w * (0.08 + rand() * 0.84),
        py + h * (0.08 + rand() * 0.84),
        w * (0.01 + rand() * 0.02),
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  }

  function drawCell(x, y, style) {
    const px = x * cellW;
    const py = y * cellH;
    const w = cellW;
    const h = cellH;
    const r = Math.max(2, Math.min(w, h) * 0.22);
    const theme = CELL_THEMES[style.themeIndex % CELL_THEMES.length];

    roundedRectPath(px, py, w, h, r);
    ctx.save();
    ctx.clip();

    const baseGrad = ctx.createLinearGradient(px, py, px + w, py + h);
    baseGrad.addColorStop(0, toRgba(theme.glow, style.resinAlpha * 0.58));
    baseGrad.addColorStop(0.48, toRgba(theme.base, style.resinAlpha));
    baseGrad.addColorStop(1, toRgba(theme.accent, style.resinAlpha * 0.84));
    ctx.fillStyle = baseGrad;
    ctx.fillRect(px, py, w, h);

    drawResinDetails(px, py, w, h, theme, style);

    const mistGrad = ctx.createLinearGradient(px, py, px, py + h);
    mistGrad.addColorStop(0, toRgba("#ffffff", style.glossAlpha));
    mistGrad.addColorStop(0.55, toRgba("#ffffff", 0.03));
    mistGrad.addColorStop(1, toRgba(theme.base, 0.08));
    ctx.fillStyle = mistGrad;
    ctx.fillRect(px, py, w, h);

    ctx.fillStyle = toRgba("#ffffff", style.glossAlpha * 0.9);
    ctx.beginPath();
    ctx.ellipse(px + w * 0.34, py + h * 0.24, w * 0.28, h * 0.12, -0.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = toRgba("#ffffff", 0.18);
    ctx.lineWidth = Math.max(1, w * 0.025);
    ctx.beginPath();
    ctx.moveTo(px + w * 0.18, py + h * 0.14);
    ctx.lineTo(px + w * 0.78, py + h * 0.14);
    ctx.stroke();

    ctx.restore();

    roundedRectPath(px, py, w, h, r);
    ctx.strokeStyle = "rgba(246, 248, 243, 0.52)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  function drawBoard() {
    ctx.clearRect(0, 0, viewW, viewH);

    ctx.strokeStyle = "rgba(232, 241, 234, 0.16)";
    ctx.lineWidth = 1;

    for (let x = 0; x <= COLS; x += 1) {
      const px = x * cellW;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, boardHeight);
      ctx.stroke();
    }

    for (let y = 0; y <= rows; y += 1) {
      const py = y * cellH;
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(viewW, py);
      ctx.stroke();
    }

    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < COLS; x += 1) {
        const cellStyle = state.board[y][x];
        if (cellStyle) drawCell(x, y, cellStyle);
      }
    }

    if (state.active) {
      const { matrix, cellStyles, x: ox, y: oy } = state.active;
      for (let y = 0; y < matrix.length; y += 1) {
        for (let x = 0; x < matrix[y].length; x += 1) {
          if (!matrix[y][x]) continue;
          const by = oy + y;
          if (by < 0) continue;
          drawCell(ox + x, by, cellStyles[y][x]);
        }
      }
    }
  }

  function resizeCanvas() {
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const prevRows = rows;
    const prevBoard = state.board;
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    updateBoardMetrics();

    if (prevBoard && prevRows !== rows) {
      const nextBoard = createBoard();
      const copyRows = Math.min(prevBoard.length, nextBoard.length);
      for (let y = 0; y < copyRows; y += 1) {
        for (let x = 0; x < COLS; x += 1) {
          nextBoard[y][x] = prevBoard[y][x];
        }
      }
      state.board = nextBoard;
      if (state.active && state.active.y >= rows) {
        state.active.y = rows - 1;
      }
    }

    canvas.width = Math.floor(viewW * dpr);
    canvas.height = Math.floor(viewH * dpr);
    canvas.style.width = `${viewW}px`;
    canvas.style.height = `${viewH}px`;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  const commandMap = {
    left: {
      keywords: [
        "向左移动", "往左移动", "往左挪", "左边", "靠左", "左一点", "向左", "往左", "左移", "左",
        "moveleft", "goleft", "left", "to the left"
      ],
      handler: () => moveActive(-1)
    },
    right: {
      keywords: [
        "向右移动", "往右移动", "往右挪", "右边", "靠右", "右一点", "向右", "往右", "右移", "右",
        "moveright", "goright", "right", "to the right"
      ],
      handler: () => moveActive(1)
    },
    rotate: {
      keywords: [
        "旋转", "转一下", "翻转", "换方向", "转动", "旋一下", "转",
        "rotate", "turn", "spin", "flip"
      ],
      handler: () => rotateActive()
    }
  };

  const keywordMatchers = (() => {
    const entries = [];
    Object.entries(commandMap).forEach(([command, cfg]) => {
      cfg.keywords.forEach((kw) => {
        const normalized = normalizeText(kw);
        if (normalized) entries.push({ command, keyword: normalized });
      });
    });

    entries.sort((a, b) => b.keyword.length - a.keyword.length);
    return entries;
  })();

  function normalizeText(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/[\s,，。.!！?？;；:'"`“”‘’、\-_/\\|]+/g, "");
  }

  function parseVoiceCommands(transcript) {
    const compact = normalizeText(transcript);
    if (!compact) return [];

    const commands = [];
    let i = 0;

    while (i < compact.length) {
      let hit = null;
      for (let j = 0; j < keywordMatchers.length; j += 1) {
        const m = keywordMatchers[j];
        if (compact.startsWith(m.keyword, i)) {
          hit = m;
          break;
        }
      }

      if (hit) {
        commands.push(hit.command);
        i += hit.keyword.length;
      } else {
        i += 1;
      }
    }

    return commands;
  }

  function runCommandQueue() {
    if (queueRunning) return;
    queueRunning = true;

    const next = () => {
      if (!commandQueue.length) {
        queueRunning = false;
        return;
      }

      const cmd = commandQueue.shift();
      const cfg = commandMap[cmd];
      if (cfg && typeof cfg.handler === "function") {
        cfg.handler();
      }

      setTimeout(next, COMMAND_STEP_MS);
    };

    next();
  }

  function enqueueCommands(commands) {
    if (!commands.length) return;
    const now = performance.now();
    const filtered = commands.filter((cmd) => {
      const cooldown = COMMAND_COOLDOWN_MS[cmd] || 0;
      const lastAt = lastCommandAtByType[cmd] || 0;
      if (cooldown && now - lastAt < cooldown) {
        return false;
      }
      lastCommandAtByType[cmd] = now;
      return true;
    });
    if (!filtered.length) return;
    commandQueue.push(...filtered);
    runCommandQueue();
  }

  function parseVoiceCommandsRobust(transcript) {
    const commands = parseVoiceCommands(transcript);
    if (commands.length) return commands;

    const raw = String(transcript || "").toLowerCase();
    if (!raw) return [];

    const leftWords = ["左", "向左", "往左", "左移", "左边", "靠左", "left", "moveleft", "goleft"];
    const rightWords = ["右", "向右", "往右", "右移", "右边", "靠右", "right", "moveright", "goright"];
    const rotateWords = ["旋转", "转一下", "翻转", "换方向", "转动", "旋", "转", "rotate", "turn", "spin"];

    const hasAny = (arr) => arr.some((w) => raw.includes(w));
    const latestPos = (arr) => arr.reduce((max, w) => Math.max(max, raw.lastIndexOf(w)), -1);

    const hasLeft = hasAny(leftWords) || /[佐左做坐作昨]/.test(raw);
    const hasRight = hasAny(rightWords) || /[右佑又幼柚油友由]/.test(raw);
    const hasRotate = hasAny(rotateWords);

    const out = [];
    if (hasLeft || hasRight) {
      if (hasLeft && hasRight) {
        out.push(latestPos(leftWords) >= latestPos(rightWords) ? "left" : "right");
      } else {
        out.push(hasLeft ? "left" : "right");
      }
    }
    if (hasRotate) out.push("rotate");
    return out;
  }

  function setupVoiceRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      voiceReady = false;
      setStatus(voiceStatusEl, "语音：当前浏览器不支持 Web Speech API");
      return;
    }

    if (window.location.protocol === "file:") {
      setStatus(voiceStatusEl, "语音：建议用 http://localhost 打开，避免 file:// 权限限制");
    }

    recognition = new SpeechRecognition();
    recognition.lang = "zh-CN";
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.maxAlternatives = 8;

    recognition.onstart = () => {
      voiceReady = true;
      setStatus(voiceStatusEl, "语音：监听中（自然语言）");
    };

    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (!result || !result.isFinal || !result[0] || !result[0].transcript) continue;

        const matchedTranscript = result[0].transcript;
        const matchedCommands = parseVoiceCommandsRobust(matchedTranscript);

        if (!matchedCommands.length) {
          continue;
        }

        const now = performance.now();
        const key = matchedCommands.join(",");
        if (key === lastRecognizedKey && now - lastRecognizedAt < COMMAND_DEDUP_MS) {
          continue;
        }

        lastRecognizedKey = key;
        lastRecognizedAt = now;
        enqueueCommands(matchedCommands);
        setStatus(voiceStatusEl, `语音：识别到 ${matchedCommands.join(" -> ")}（${matchedTranscript}）`);
      }
    };

    recognition.onerror = (event) => {
      if (event && event.error === "not-allowed") {
        voiceEnabled = false;
        mediaActive = false;
        setStatus(voiceStatusEl, "语音：麦克风权限被拒绝，请允许后点击页面重试");
        updateToggleButton();
      } else {
        setStatus(voiceStatusEl, "语音：识别异常，自动重试中...");
      }
    };

    recognition.onend = () => {
      if (!voiceEnabled || !mediaActive) return;
      voiceReady = false;
      setTimeout(startVoice, 180);
    };

    setStatus(voiceStatusEl, "语音：准备中，点击按钮后持续启动");
  }

  function startVoice() {
    if (!recognition || !voiceEnabled) return;
    try {
      recognition.start();
    } catch (_e) {
      // Ignore invalid state errors from repeated start calls.
    }
  }

  function stopVoice() {
    voiceEnabled = false;
    voiceReady = false;
    if (!recognition) return;
    try {
      recognition.stop();
    } catch (_e) {
      // Ignore invalid state errors from repeated stop calls.
    }
  }

  function startAudio() {
    if (!bgm) return;
    bgm.volume = 0.55;

    const p = bgm.play();
    if (p && typeof p.then === "function") {
      p.then(() => {
        setStatus(audioStatusEl, "音乐：播放中（循环）");
      }).catch(() => {
        setStatus(audioStatusEl, "音乐：等待点击页面以播放");
      });
    } else {
      setStatus(audioStatusEl, "音乐：播放中（循环）");
    }
  }

  function stopAudio() {
    if (!bgm) return;
    bgm.pause();
    bgm.currentTime = 0;
    setStatus(audioStatusEl, "音乐：已暂停");
  }

  function updateToggleButton() {
    if (!unlockBtn) return;
    unlockBtn.textContent = mediaActive ? "点击暂停音乐与语音" : "点击启用音乐与语音";
  }

  function activateMedia() {
    voiceEnabled = true;
    mediaActive = true;
    startAudio();
    startVoice();
    setStatus(voiceStatusEl, "语音：已启用，持续监听中");
    updateToggleButton();
  }

  function deactivateMedia() {
    mediaActive = false;
    stopAudio();
    stopVoice();
    setStatus(voiceStatusEl, "语音：已暂停");
    updateToggleButton();
  }

  function toggleMedia() {
    if (mediaActive) {
      deactivateMedia();
    } else {
      activateMedia();
    }
  }

  function setupActivation() {
    if (unlockBtn) {
      unlockBtn.addEventListener("click", toggleMedia);
    }
    updateToggleButton();
  }

  function setupKeyboardBackup() {
    window.addEventListener("keydown", (e) => {
      const key = e.key.toLowerCase();
      if (key === "arrowleft" || key === "a") moveActive(-1);
      if (key === "arrowright" || key === "d") moveActive(1);
      if (key === "arrowup") rotateActive();

      if (["arrowleft", "arrowright", "arrowup", "a", "d"].includes(key)) {
        e.preventDefault();
      }
    });
  }

  function tick(now) {
    const dt = now - state.lastTick;
    state.lastTick = now;

    if (!state.filled && state.active) {
      state.dropAccumulator += dt;
      while (state.dropAccumulator >= getDropStepMs()) {
        state.dropAccumulator -= getDropStepMs();
        softDropOnce();
        if (state.filled) break;
      }
    }

    drawBoard();
    requestAnimationFrame(tick);
  }

  function init() {
    resizeCanvas();
    spawnPiece();
    setupVoiceRecognition();
    setupActivation();
    setupKeyboardBackup();

    setStatus(audioStatusEl, "音乐：等待启用");
    setStatus(voiceStatusEl, "语音：等待启用");
    requestAnimationFrame((t) => {
      state.lastTick = t;
      requestAnimationFrame(tick);
    });

    window.addEventListener("resize", resizeCanvas);
  }

  init();
})();
