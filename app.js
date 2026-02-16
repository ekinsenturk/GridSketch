const canvas = document.getElementById("sketch-canvas");
const canvasWrap = document.querySelector(".canvas-wrap");
const ctx = canvas.getContext("2d");

const gridStepValueInput = document.getElementById("grid-step-value");
const gridStepUnitInput = document.getElementById("grid-step-unit");
const gridSpacingInput = document.getElementById("grid-spacing");
const snapGridInput = document.getElementById("snap-grid");
const snapEndpointInput = document.getElementById("snap-endpoint");
const snapMidpointInput = document.getElementById("snap-midpoint");
const orthLockInput = document.getElementById("orth-lock");
const lengthInput = document.getElementById("line-length");
const applyLengthButton = document.getElementById("apply-length");
const zoomInButton = document.getElementById("zoom-in");
const zoomOutButton = document.getElementById("zoom-out");
const zoomResetButton = document.getElementById("zoom-reset");
const zoomLevelEl = document.getElementById("zoom-level");
const statusEl = document.getElementById("status");

const UNIT_TO_METERS = {
  in: 0.0254,
  ft: 0.3048,
  cm: 0.01,
  m: 1,
};

const state = {
  lines: [],
  selectedLineId: null,
  drawing: {
    active: false,
    start: null,
    preview: null,
    orientation: null,
  },
  pointer: { x: 0, y: 0 },
  keyboardLengthBuffer: "",
  nextLineId: 1,
  view: {
    scale: 1,
    minScale: 0.25,
    maxScale: 6,
    baseWidth: 1,
    baseHeight: 1,
  },
};

const SNAP_DISTANCE_PX = 10;
const AXIS_LOCK_THRESHOLD_PX = 4;
const ARROW_SCROLL_STEP = 50;

function getGridSpacingPx() {
  return Math.max(8, Number(gridSpacingInput.value) || 30);
}

function getGridStepMeters() {
  const stepValue = Math.max(0.0001, Number(gridStepValueInput.value) || 1);
  return stepValue * (UNIT_TO_METERS[gridStepUnitInput.value] || 1);
}

function worldLengthFromPixels(pxLength) {
  return (pxLength / getGridSpacingPx()) * getGridStepMeters();
}

function pixelsFromWorldLength(worldLength) {
  return (worldLength / getGridStepMeters()) * getGridSpacingPx();
}

function formatLengthMeters(meters) {
  const unit = gridStepUnitInput.value;
  const unitMeters = UNIT_TO_METERS[unit] || 1;
  return `${(meters / unitMeters).toFixed(2)} ${unit}`;
}

function clampScale(scale) {
  return Math.max(state.view.minScale, Math.min(state.view.maxScale, scale));
}

function worldDistanceFromScreenPx(px) {
  return px / state.view.scale;
}

function toScreen(worldPoint) {
  return {
    x: worldPoint.x * state.view.scale,
    y: worldPoint.y * state.view.scale,
  };
}

function toWorld(canvasPoint) {
  return {
    x: canvasPoint.x / state.view.scale,
    y: canvasPoint.y / state.view.scale,
  };
}

function midpoint(line) {
  return {
    x: (line.start.x + line.end.x) / 2,
    y: (line.start.y + line.end.y) / 2,
  };
}

function clampScroll() {
  const maxX = Math.max(0, canvas.scrollWidth - canvasWrap.clientWidth);
  const maxY = Math.max(0, canvas.scrollHeight - canvasWrap.clientHeight);
  canvasWrap.scrollLeft = Math.max(0, Math.min(maxX, canvasWrap.scrollLeft));
  canvasWrap.scrollTop = Math.max(0, Math.min(maxY, canvasWrap.scrollTop));
}

function updateZoomDisplay() {
  zoomLevelEl.textContent = `${Math.round(state.view.scale * 100)}%`;
}

function setCanvasSize() {
  const cssWidth = Math.max(1, Math.round(state.view.baseWidth * state.view.scale));
  const cssHeight = Math.max(1, Math.round(state.view.baseHeight * state.view.scale));
  const dpr = window.devicePixelRatio || 1;

  canvas.style.width = `${cssWidth}px`;
  canvas.style.height = `${cssHeight}px`;
  canvas.width = Math.floor(cssWidth * dpr);
  canvas.height = Math.floor(cssHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  clampScroll();
}

function resizeCanvas() {
  const prevCenter = {
    x: canvasWrap.scrollLeft + canvasWrap.clientWidth / 2,
    y: canvasWrap.scrollTop + canvasWrap.clientHeight / 2,
  };
  const prevCenterWorld = {
    x: prevCenter.x / state.view.scale,
    y: prevCenter.y / state.view.scale,
  };

  state.view.baseWidth = Math.max(1, canvasWrap.clientWidth);
  state.view.baseHeight = Math.max(1, canvasWrap.clientHeight);

  setCanvasSize();

  canvasWrap.scrollLeft = prevCenterWorld.x * state.view.scale - canvasWrap.clientWidth / 2;
  canvasWrap.scrollTop = prevCenterWorld.y * state.view.scale - canvasWrap.clientHeight / 2;
  clampScroll();

  updateZoomDisplay();
  draw();
}

function zoomAt(viewportPoint, factor) {
  const oldScale = state.view.scale;
  const newScale = clampScale(oldScale * factor);
  if (newScale === oldScale) {
    return;
  }

  const worldAnchor = {
    x: (canvasWrap.scrollLeft + viewportPoint.x) / oldScale,
    y: (canvasWrap.scrollTop + viewportPoint.y) / oldScale,
  };

  state.view.scale = newScale;
  setCanvasSize();

  canvasWrap.scrollLeft = worldAnchor.x * newScale - viewportPoint.x;
  canvasWrap.scrollTop = worldAnchor.y * newScale - viewportPoint.y;
  clampScroll();

  if (state.drawing.active) {
    updatePreview(state.pointer);
  }

  updateZoomDisplay();
  draw();
}

function zoomFromButtons(direction) {
  const center = {
    x: canvasWrap.clientWidth / 2,
    y: canvasWrap.clientHeight / 2,
  };
  zoomAt(center, direction > 0 ? 1.15 : 1 / 1.15);
}

function resetZoom() {
  state.view.scale = 1;
  setCanvasSize();
  canvasWrap.scrollLeft = 0;
  canvasWrap.scrollTop = 0;
  clampScroll();

  if (state.drawing.active) {
    updatePreview(state.pointer);
  }

  updateZoomDisplay();
  draw();
}

function getCanvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  };
}

function getViewportPoint(event) {
  const rect = canvasWrap.getBoundingClientRect();
  return {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  };
}

function snapToGrid(point) {
  const spacing = getGridSpacingPx();
  return {
    x: Math.round(point.x / spacing) * spacing,
    y: Math.round(point.y / spacing) * spacing,
  };
}

function getSnapCandidates() {
  const candidates = [];
  if (snapEndpointInput.checked) {
    for (const line of state.lines) {
      candidates.push({ ...line.start, type: "endpoint" });
      candidates.push({ ...line.end, type: "endpoint" });
    }
  }

  if (snapMidpointInput.checked) {
    for (const line of state.lines) {
      candidates.push({ ...midpoint(line), type: "midpoint" });
    }
  }

  return candidates;
}

function snapPoint(rawPoint) {
  const threshold = worldDistanceFromScreenPx(SNAP_DISTANCE_PX);
  let best = null;
  let bestDist = Infinity;

  for (const candidate of getSnapCandidates()) {
    const dist = Math.hypot(candidate.x - rawPoint.x, candidate.y - rawPoint.y);
    if (dist <= threshold && dist < bestDist) {
      best = { x: candidate.x, y: candidate.y, source: candidate.type };
      bestDist = dist;
    }
  }

  if (best) {
    return best;
  }

  if (snapGridInput.checked) {
    return { ...snapToGrid(rawPoint), source: "grid" };
  }

  return { x: rawPoint.x, y: rawPoint.y, source: "none" };
}

function applyOrthLock(start, point) {
  if (!orthLockInput.checked) {
    return { ...point };
  }

  let orientation = state.drawing.orientation;
  const dx = point.x - start.x;
  const dy = point.y - start.y;
  const threshold = worldDistanceFromScreenPx(AXIS_LOCK_THRESHOLD_PX);

  if (!orientation && (Math.abs(dx) > threshold || Math.abs(dy) > threshold)) {
    orientation = Math.abs(dx) >= Math.abs(dy) ? "horizontal" : "vertical";
    state.drawing.orientation = orientation;
  }

  if (orientation === "horizontal") {
    return { x: point.x, y: start.y };
  }
  if (orientation === "vertical") {
    return { x: start.x, y: point.y };
  }

  return { ...point };
}

function startDrawing(point) {
  state.drawing.active = true;
  state.drawing.start = point;
  state.drawing.preview = point;
  state.drawing.orientation = null;
  state.keyboardLengthBuffer = "";
  lengthInput.value = "";
  state.selectedLineId = null;
  updateStatus("Start point set. Move mouse to set direction, then click end point or type length and press Enter.");
}

function finalizeLine(start, end) {
  const lengthPx = Math.hypot(end.x - start.x, end.y - start.y);
  if (lengthPx < 0.5) {
    updateStatus("Line too short; ignored.");
    return;
  }

  state.lines.push({ id: state.nextLineId++, start, end });

  state.drawing.active = false;
  state.drawing.start = null;
  state.drawing.preview = null;
  state.drawing.orientation = null;
  state.keyboardLengthBuffer = "";
  lengthInput.value = "";

  updateStatus(`Line created (${formatLengthMeters(worldLengthFromPixels(lengthPx))}).`);
}

function updatePreview(worldPoint) {
  if (!state.drawing.active) {
    return;
  }

  const snapped = snapPoint(worldPoint);
  state.drawing.preview = applyOrthLock(state.drawing.start, snapped);
}

function distancePointToSegment(point, a, b) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const apx = point.x - a.x;
  const apy = point.y - a.y;
  const abLenSq = abx * abx + aby * aby;

  if (abLenSq === 0) {
    return Math.hypot(apx, apy);
  }

  const t = Math.max(0, Math.min(1, (apx * abx + apy * aby) / abLenSq));
  const cx = a.x + abx * t;
  const cy = a.y + aby * t;
  return Math.hypot(point.x - cx, point.y - cy);
}

function findLineAtPoint(point) {
  const threshold = worldDistanceFromScreenPx(8);
  for (let i = state.lines.length - 1; i >= 0; i--) {
    const line = state.lines[i];
    if (distancePointToSegment(point, line.start, line.end) <= threshold) {
      return line;
    }
  }
  return null;
}

function findSnapAnchorAtPoint(point) {
  const threshold = worldDistanceFromScreenPx(SNAP_DISTANCE_PX);
  let best = null;
  let bestDist = Infinity;

  for (const line of state.lines) {
    const anchors = [
      { x: line.start.x, y: line.start.y, type: "endpoint" },
      { x: line.end.x, y: line.end.y, type: "endpoint" },
      { ...midpoint(line), type: "midpoint" },
    ];

    for (const anchor of anchors) {
      const dist = Math.hypot(anchor.x - point.x, anchor.y - point.y);
      if (dist <= threshold && dist < bestDist) {
        best = anchor;
        bestDist = dist;
      }
    }
  }

  return best;
}

function handleCanvasClick(event) {
  const worldPoint = toWorld(getCanvasPoint(event));
  const snapped = snapPoint(worldPoint);

  if (!state.drawing.active) {
    const anchorHit = findSnapAnchorAtPoint(worldPoint);
    if (anchorHit) {
      startDrawing({ x: anchorHit.x, y: anchorHit.y });
      draw();
      return;
    }

    const hitLine = findLineAtPoint(worldPoint);
    if (hitLine) {
      state.selectedLineId = hitLine.id;
      updateStatus("Line selected. Press Delete to remove.");
      draw();
      return;
    }

    startDrawing({ x: snapped.x, y: snapped.y });
    draw();
    return;
  }

  finalizeLine(state.drawing.start, applyOrthLock(state.drawing.start, snapped));
  draw();
}

function applyTypedLength(rawValue = lengthInput.value) {
  if (!state.drawing.active) {
    updateStatus("Set a start point first.");
    return;
  }

  const lengthValue = Number(rawValue);
  if (!Number.isFinite(lengthValue) || lengthValue <= 0) {
    updateStatus("Enter a valid positive length.");
    return;
  }

  const unit = gridStepUnitInput.value;
  const lengthMeters = lengthValue * (UNIT_TO_METERS[unit] || 1);
  const lengthPx = pixelsFromWorldLength(lengthMeters);

  let orientation = state.drawing.orientation;
  if (!orientation) {
    const dx = state.pointer.x - state.drawing.start.x;
    const dy = state.pointer.y - state.drawing.start.y;
    orientation = Math.abs(dx) >= Math.abs(dy) ? "horizontal" : "vertical";
  }

  const direction = orientation === "horizontal"
    ? (state.pointer.x >= state.drawing.start.x ? 1 : -1)
    : (state.pointer.y >= state.drawing.start.y ? 1 : -1);

  const end = {
    x: state.drawing.start.x + (orientation === "horizontal" ? lengthPx * direction : 0),
    y: state.drawing.start.y + (orientation === "vertical" ? lengthPx * direction : 0),
  };

  const snappedEnd = snapPoint(end);
  finalizeLine(state.drawing.start, { x: snappedEnd.x, y: snappedEnd.y });
  draw();
}

function getTypedLengthDisplay() {
  if (!state.keyboardLengthBuffer) {
    return "";
  }
  return `${state.keyboardLengthBuffer} ${gridStepUnitInput.value}`;
}

function deleteSelectedLine() {
  if (state.selectedLineId == null) {
    return;
  }

  const before = state.lines.length;
  state.lines = state.lines.filter((line) => line.id !== state.selectedLineId);
  state.selectedLineId = null;

  if (before !== state.lines.length) {
    updateStatus("Selected line deleted.");
    draw();
  }
}

function drawGrid() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const spacing = getGridSpacingPx();

  ctx.fillStyle = "#eef3fa";
  ctx.fillRect(0, 0, width, height);

  const worldMaxX = state.view.baseWidth;
  const worldMaxY = state.view.baseHeight;

  ctx.fillStyle = "#9eb0c9";
  const radius = Math.max(1, Math.min(2.2, 1.3 * Math.sqrt(state.view.scale)));

  for (let y = 0; y <= worldMaxY; y += spacing) {
    for (let x = 0; x <= worldMaxX; x += spacing) {
      const s = toScreen({ x, y });
      ctx.beginPath();
      ctx.arc(s.x, s.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawLine(line, selected = false, preview = false) {
  const start = toScreen(line.start);
  const end = toScreen(line.end);

  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(end.x, end.y);
  ctx.lineWidth = selected ? 3 : 2;
  ctx.strokeStyle = selected ? "#d6472f" : preview ? "#2850d8" : "#1f5eff";
  ctx.setLineDash(preview ? [6, 6] : []);
  ctx.stroke();
  ctx.setLineDash([]);

  const worldLength = Math.hypot(line.end.x - line.start.x, line.end.y - line.start.y);
  const label = formatLengthMeters(worldLengthFromPixels(worldLength));
  const mid = toScreen(midpoint(line));

  ctx.font = "12px 'Segoe UI', sans-serif";
  ctx.fillStyle = "#15325f";
  ctx.fillText(label, mid.x + 6, mid.y - 6);

  if (!preview) {
    ctx.fillStyle = "#163a8a";
    ctx.beginPath();
    ctx.arc(start.x, start.y, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(end.x, end.y, 3, 0, Math.PI * 2);
    ctx.fill();

    const midPoint = toScreen(midpoint(line));
    ctx.fillStyle = "#2f6ea1";
    ctx.fillRect(midPoint.x - 2, midPoint.y - 2, 4, 4);
  }
}

function drawPointerMarker() {
  const snapped = toScreen(snapPoint(state.pointer));
  ctx.strokeStyle = "#44679d";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(snapped.x, snapped.y, 6, 0, Math.PI * 2);
  ctx.stroke();
}

function drawLengthTypingOverlay() {
  if (!state.drawing.active) {
    return;
  }

  const typedDisplay = getTypedLengthDisplay();
  if (!typedDisplay) {
    return;
  }

  const anchor = toScreen(state.drawing.start || state.pointer);
  const x = Math.min(canvas.clientWidth - 220, Math.max(8, anchor.x + 12));
  const y = Math.min(canvas.clientHeight - 10, Math.max(24, anchor.y - 12));

  ctx.font = "13px 'Segoe UI', sans-serif";
  ctx.fillStyle = "#15325f";
  ctx.fillText(`Typed: ${typedDisplay} (Enter to apply)`, x, y);
}

function draw() {
  drawGrid();

  for (const line of state.lines) {
    drawLine(line, state.selectedLineId === line.id, false);
  }

  if (state.drawing.active && state.drawing.start && state.drawing.preview) {
    drawLine({ start: state.drawing.start, end: state.drawing.preview }, false, true);
  }

  drawPointerMarker();
  drawLengthTypingOverlay();
}

function updateStatus(message) {
  statusEl.textContent = message;
}

function onPointerMove(event) {
  const worldPoint = toWorld(getCanvasPoint(event));
  state.pointer = worldPoint;
  updatePreview(worldPoint);

  if (state.drawing.active) {
    const preview = state.drawing.preview || state.drawing.start;
    const previewLength = Math.hypot(preview.x - state.drawing.start.x, preview.y - state.drawing.start.y);
    const typed = getTypedLengthDisplay();
    if (typed) {
      updateStatus(`Drawing... ${formatLengthMeters(worldLengthFromPixels(previewLength))} | Typed: ${typed} (Enter to apply)`);
    } else {
      updateStatus(`Drawing... ${formatLengthMeters(worldLengthFromPixels(previewLength))}`);
    }
  }

  draw();
}

function resetDrawingIfNeeded() {
  if (!state.drawing.active) {
    draw();
    return;
  }

  state.drawing.orientation = null;
  updatePreview(state.pointer);
  draw();
}

function isTextInputFocused() {
  return (
    document.activeElement === lengthInput ||
    document.activeElement === gridStepValueInput ||
    document.activeElement === gridSpacingInput
  );
}

function panViewport(dx, dy) {
  canvasWrap.scrollLeft += dx;
  canvasWrap.scrollTop += dy;
  clampScroll();
}

canvas.addEventListener("click", handleCanvasClick);
canvas.addEventListener("mousemove", onPointerMove);

canvasWrap.addEventListener(
  "wheel",
  (event) => {
    if (!event.ctrlKey) {
      return;
    }

    event.preventDefault();
    const viewportPoint = getViewportPoint(event);
    const factor = Math.exp(-event.deltaY * 0.0025);
    zoomAt(viewportPoint, factor);
  },
  { passive: false },
);

window.addEventListener("keydown", (event) => {
  const typingInField = isTextInputFocused();

  if (!typingInField && (event.key === "+" || (event.key === "=" && event.shiftKey) || event.code === "NumpadAdd")) {
    event.preventDefault();
    zoomFromButtons(1);
    return;
  }

  if (!typingInField && (event.key === "-" || event.code === "NumpadSubtract")) {
    event.preventDefault();
    zoomFromButtons(-1);
    return;
  }

  if (!typingInField && (event.key === "0" || event.code === "Numpad0")) {
    event.preventDefault();
    resetZoom();
    return;
  }

  const keyOrCode = event.key || event.code;
  if (!typingInField && (keyOrCode.startsWith("Arrow") || keyOrCode === "Up" || keyOrCode === "Down" || keyOrCode === "Left" || keyOrCode === "Right")) {
    event.preventDefault();
    if (keyOrCode === "ArrowLeft" || keyOrCode === "Left") {
      panViewport(-ARROW_SCROLL_STEP, 0);
    }
    if (keyOrCode === "ArrowRight" || keyOrCode === "Right") {
      panViewport(ARROW_SCROLL_STEP, 0);
    }
    if (keyOrCode === "ArrowUp" || keyOrCode === "Up") {
      panViewport(0, -ARROW_SCROLL_STEP);
    }
    if (keyOrCode === "ArrowDown" || keyOrCode === "Down") {
      panViewport(0, ARROW_SCROLL_STEP);
    }
    return;
  }

  if (state.drawing.active && !typingInField) {
    if (/^[0-9]$/.test(event.key)) {
      state.keyboardLengthBuffer += event.key;
      lengthInput.value = state.keyboardLengthBuffer;
      event.preventDefault();
      draw();
      return;
    }

    if (event.key === "." && !state.keyboardLengthBuffer.includes(".")) {
      state.keyboardLengthBuffer = state.keyboardLengthBuffer ? `${state.keyboardLengthBuffer}.` : "0.";
      lengthInput.value = state.keyboardLengthBuffer;
      event.preventDefault();
      draw();
      return;
    }

    if (event.key === "Backspace" && state.keyboardLengthBuffer.length > 0) {
      state.keyboardLengthBuffer = state.keyboardLengthBuffer.slice(0, -1);
      lengthInput.value = state.keyboardLengthBuffer;
      event.preventDefault();
      draw();
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      applyTypedLength(state.keyboardLengthBuffer || lengthInput.value);
      return;
    }
  }

  if (event.key === "Delete" || event.key === "Backspace") {
    event.preventDefault();
    deleteSelectedLine();
  }

  if (event.key === "Escape" && state.drawing.active) {
    state.drawing.active = false;
    state.drawing.start = null;
    state.drawing.preview = null;
    state.drawing.orientation = null;
    state.keyboardLengthBuffer = "";
    updateStatus("Drawing canceled.");
    draw();
  }

  if (event.key === "Enter" && (document.activeElement === lengthInput || document.activeElement === applyLengthButton)) {
    applyTypedLength();
  }
});

for (const input of [
  gridStepValueInput,
  gridStepUnitInput,
  gridSpacingInput,
  snapGridInput,
  snapEndpointInput,
  snapMidpointInput,
  orthLockInput,
]) {
  input.addEventListener("input", resetDrawingIfNeeded);
  input.addEventListener("change", resetDrawingIfNeeded);
}

zoomInButton.addEventListener("click", () => zoomFromButtons(1));
zoomOutButton.addEventListener("click", () => zoomFromButtons(-1));
zoomResetButton.addEventListener("click", resetZoom);
applyLengthButton.addEventListener("click", applyTypedLength);

window.addEventListener("resize", resizeCanvas);
resizeCanvas();
updateStatus("Ready. Click the canvas to start drawing.");
